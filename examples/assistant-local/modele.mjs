// Parle à n'importe quelle API compatible OpenAI : Ollama en local, ou LibreRoute.
import { config } from "./config.mjs";

function entetes() {
  const h = { "Content-Type": "application/json" };
  if (config.apiKey) h.Authorization = `Bearer ${config.apiKey}`;
  return h;
}

// Transforme des textes en vecteurs (pour la recherche dans tes documents).
export async function vectoriser(textes) {
  const rep = await fetch(`${config.apiUrl}/embeddings`, {
    method: "POST",
    headers: entetes(),
    body: JSON.stringify({ model: config.modeleEmbed, input: textes }),
  });
  if (!rep.ok) throw new Error(`/embeddings : ${rep.status} ${await rep.text()}`);
  const data = await rep.json();
  return data.data.sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).map((d) => d.embedding);
}

// Demande une réponse au modèle, morceau par morceau (flux SSE).
export async function* discuter(messages) {
  const corps = { model: config.modele, messages, stream: true };
  if (config.reflexion) corps.reasoning_effort = config.reflexion;
  let rep = await envoyer(corps);
  if (rep.status === 400 && corps.reasoning_effort) {
    // Certains modèles refusent ce réglage : on réessaie sans.
    delete corps.reasoning_effort;
    rep = await envoyer(corps);
  }
  if (!rep.ok) throw new Error(`/chat/completions : ${rep.status} ${await rep.text()}`);

  const decodeur = new TextDecoder();
  let reste = "";
  for await (const morceau of rep.body) {
    reste += decodeur.decode(morceau, { stream: true });
    const lignes = reste.split("\n");
    reste = lignes.pop();
    for (const ligne of lignes) {
      const texte = lireLigne(ligne);
      if (texte) yield texte;
    }
  }
  const texte = lireLigne(reste);
  if (texte) yield texte;
}

function lireLigne(ligne) {
  const l = ligne.trim();
  if (!l.startsWith("data:")) return "";
  const donnees = l.slice(5).trim();
  if (!donnees || donnees === "[DONE]") return "";
  const obj = JSON.parse(donnees);
  return obj.choices?.[0]?.delta?.content || "";
}

function envoyer(corps) {
  return fetch(`${config.apiUrl}/chat/completions`, {
    method: "POST",
    headers: entetes(),
    body: JSON.stringify(corps),
  });
}
