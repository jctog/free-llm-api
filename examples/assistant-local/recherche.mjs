// Trouve les extraits de tes documents les plus proches d'une question.
import { readFile } from "node:fs/promises";
import { config } from "./config.mjs";
import { vectoriser } from "./modele.mjs";

let index = null;

export async function chargerIndex() {
  try {
    index = JSON.parse(await readFile(config.fichierIndex, "utf8"));
    if (index.modeleEmbed !== config.modeleEmbed) {
      console.warn("Attention : l'index a été fait avec un autre modèle d'embedding. Relance npm run indexer.");
    }
    console.log(`Index chargé : ${index.extraits.length} extraits.`);
  } catch {
    index = { extraits: [] };
    console.log("Pas d'index : l'assistant répondra sans tes documents. Lance npm run indexer pour en créer un.");
  }
}

function similarite(a, b) {
  let p = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    p += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return p / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}

export async function chercher(question) {
  if (!index || index.extraits.length === 0) return [];
  const [vq] = await vectoriser([question]);
  return index.extraits
    .map((e) => ({ ...e, score: similarite(vq, e.vecteur) }))
    .sort((x, y) => y.score - x.score)
    .slice(0, config.nbExtraits);
}
