// Test sans vrai modèle : une fausse API compatible OpenAI répond.
// Vérifie l'indexation, la recherche, la discussion en flux et le mot de passe.
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { rm, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import assert from "node:assert";

const ici = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT_API = 11999, PORT_APP = 3999;
const INDEX = join(ici, "test", "index-test.json");
let corpsRecu = null, cleRecue = null, essais = 0;

const fausseApi = createServer(async (req, res) => {
  let s = ""; for await (const c of req) s += c;
  const corps = JSON.parse(s);
  cleRecue = req.headers.authorization;
  if (req.url === "/v1/embeddings") {
    const entrees = Array.isArray(corps.input) ? corps.input : [corps.input];
    const vec = (t) => [t.includes("Ollama") ? 1 : 0, t.length % 7, 1];
    res.writeHead(200, { "Content-Type": "application/json" });
    // Ordre inversé exprès : le code doit trier par "index".
    const data = entrees.map((t, index) => ({ index, embedding: vec(t) })).reverse();
    return res.end(JSON.stringify({ data }));
  }
  if (req.url === "/v1/chat/completions") {
    essais++;
    if (corps.reasoning_effort) { // simule un modèle qui refuse ce réglage
      res.writeHead(400); return res.end("reasoning_effort non pris en charge");
    }
    corpsRecu = corps;
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    for (const m of ["Bonjour", " depuis", " le faux modèle"]) {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: m } }] })}\n\n`);
    }
    return res.end("data: [DONE]\n\n");
  }
  res.writeHead(404); res.end();
}).listen(PORT_API);

const env = {
  ...process.env,
  API_URL: `http://127.0.0.1:${PORT_API}/v1/`,
  API_KEY: "cle-test",
  PORT: String(PORT_APP),
  FICHIER_INDEX: INDEX,
  MOT_DE_PASSE: "secret",
};
const lancer = (script) =>
  spawn(process.execPath, [script], { cwd: ici, env, stdio: ["ignore", "pipe", "inherit"] });

try {
  // 1. Indexation
  await new Promise((ok, ko) =>
    lancer("indexer.mjs").on("exit", (c) => (c === 0 ? ok() : ko(new Error("l'indexation a échoué")))));
  const index = JSON.parse(await readFile(INDEX, "utf8"));
  assert.ok(index.extraits.length > 0, "l'index doit contenir des extraits");
  assert.strictEqual(cleRecue, "Bearer cle-test", "la clé API doit être envoyée");

  // 2. Serveur
  const app = lancer("serveur.mjs");
  try {
    await new Promise((ok) => app.stdout.on("data", (d) => d.toString().includes("prêt") && ok()));
    const base = `http://127.0.0.1:${PORT_APP}`;
    const auth = { Authorization: "Basic " + Buffer.from("moi:secret").toString("base64") };

    assert.strictEqual((await fetch(`${base}/`)).status, 401, "sans mot de passe : refus");
    assert.strictEqual((await fetch(`${base}/sante`)).status, 200, "/sante reste ouvert");
    assert.strictEqual((await fetch(`${base}/`, { headers: auth })).status, 200);

    const rep = await fetch(`${base}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...auth },
      body: JSON.stringify({ historique: [{ role: "user", content: "Que fait Ollama ?" }] }),
    });
    const texte = await rep.text();
    assert.ok(texte.startsWith("Bonjour depuis le faux modèle"), `réponse inattendue : ${texte}`);
    assert.ok(texte.includes("Sources"), "les sources doivent apparaître");
    assert.strictEqual(essais, 2, "un second essai sans reasoning_effort est attendu");
    assert.ok(corpsRecu.messages[0].content.includes("Extraits de mes documents"));
    assert.strictEqual(corpsRecu.model, "qwen3.5:4b");
  } finally {
    app.kill();
  }
  console.log("✓ Tous les tests passent");
} finally {
  fausseApi.close();
  await rm(INDEX, { force: true });
}
