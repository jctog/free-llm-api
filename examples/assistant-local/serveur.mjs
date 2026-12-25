// Petit serveur web : sert la page de discussion et parle au modèle.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { config } from "./config.mjs";
import { chargerIndex, chercher } from "./recherche.mjs";
import { discuter } from "./modele.mjs";

await chargerIndex();

async function lireCorps(req) {
  let s = "";
  for await (const c of req) s += c;
  return JSON.parse(s || "{}");
}

// Si MOT_DE_PASSE est défini (sur un serveur public), le navigateur le demandera.
function autorise(req) {
  if (!config.motDePasse) return true;
  const entete = req.headers.authorization || "";
  const [, b64 = ""] = entete.split(" ");
  const [, mdp = ""] = Buffer.from(b64, "base64").toString().split(":");
  return mdp === config.motDePasse;
}

const serveur = createServer(async (req, res) => {
  try {
    if (req.url !== "/sante" && !autorise(req)) {
      res.writeHead(401, { "WWW-Authenticate": 'Basic realm="Mon LLM"' });
      return res.end("Mot de passe requis");
    }
    if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(await readFile(`${config.dossierPublic}/index.html`));
    }
    if (req.method === "GET" && req.url === "/sante") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: true, modele: config.modele }));
    }
    if (req.method === "POST" && req.url === "/api/chat") {
      const { historique = [] } = await lireCorps(req);
      const derniere = historique.at(-1)?.content || "";
      const extraits = await chercher(derniere);
      const contexte = extraits.length
        ? "Extraits de mes documents :\n\n" +
          extraits.map((e, i) => `[${i + 1}] (${e.source})\n${e.texte}`).join("\n\n")
        : "Aucun extrait de document trouvé.";

      const messages = [
        { role: "system", content: `${config.consigne}\n\n${contexte}` },
        ...historique.slice(-10),
      ];

      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      for await (const bout of discuter(messages)) res.write(bout);
      if (extraits.length) {
        const sources = [...new Set(extraits.map((e) => e.source))].join(", ");
        res.write(`\n\n— Sources : ${sources}`);
      }
      return res.end();
    }
    res.writeHead(404);
    res.end("Introuvable");
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(`\n[Erreur] ${err.message}`);
  }
});

serveur.listen(config.port, () => {
  console.log(`Assistant prêt sur http://localhost:${config.port} (modèle ${config.modele}, API ${config.apiUrl})`);
});
