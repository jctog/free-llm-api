// Lit tes documents (.txt et .md), les découpe en extraits et les vectorise.
// À relancer chaque fois que tu ajoutes ou changes un document.
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, extname, relative } from "node:path";
import { config } from "./config.mjs";
import { vectoriser } from "./modele.mjs";

const TAILLE = 800; // caractères par extrait
const CHEVAUCHEMENT = 150;

function decouper(texte) {
  const propre = texte.replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim();
  const extraits = [];
  for (let i = 0; i < propre.length; i += TAILLE - CHEVAUCHEMENT) {
    const bout = propre.slice(i, i + TAILLE).trim();
    if (bout) extraits.push(bout);
    if (i + TAILLE >= propre.length) break;
  }
  return extraits;
}

async function listerFichiers(dossier) {
  const entrees = await readdir(dossier, { withFileTypes: true });
  const fichiers = [];
  for (const e of entrees) {
    const chemin = join(dossier, e.name);
    if (e.isDirectory()) fichiers.push(...(await listerFichiers(chemin)));
    else if ([".txt", ".md"].includes(extname(e.name).toLowerCase())) fichiers.push(chemin);
  }
  return fichiers;
}

const fichiers = await listerFichiers(config.dossierDocuments);
if (fichiers.length === 0) {
  console.log(`Aucun fichier .txt ou .md dans "${config.dossierDocuments}".`);
  process.exit(0);
}

const index = [];
for (const fichier of fichiers) {
  const extraits = decouper(await readFile(fichier, "utf8"));
  // Par paquets de 16 pour ne pas surcharger un petit PC.
  for (let i = 0; i < extraits.length; i += 16) {
    const paquet = extraits.slice(i, i + 16);
    const vecteurs = await vectoriser(paquet);
    paquet.forEach((texte, j) => index.push({ source: relative(config.dossierDocuments, fichier), texte, vecteur: vecteurs[j] }));
  }
  console.log(`✓ ${relative(config.dossierDocuments, fichier)} : ${extraits.length} extrait(s)`);
}

await writeFile(config.fichierIndex, JSON.stringify({ modeleEmbed: config.modeleEmbed, extraits: index }));
console.log(`Index enregistré dans ${config.fichierIndex} (${index.length} extraits).`);
