// Réglages. Tout se change avec des variables d'environnement.
// Par défaut : Ollama directement sur ce PC, sans internet.
// Avec LibreRoute : API_URL=http://localhost:3001/v1 et API_KEY=freellmapi-...
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Les chemins relatifs partent du dossier de l'assistant, d'où que tu le lances.
const ici = dirname(fileURLToPath(import.meta.url));
const chemin = (p) => resolve(ici, p);

export const config = {
  apiUrl: (process.env.API_URL || "http://127.0.0.1:11434/v1").replace(/\/+$/, ""),
  apiKey: process.env.API_KEY || "",
  modele: process.env.MODELE || "qwen3.5:4b",
  modeleEmbed: process.env.MODELE_EMBED || "qwen3-embedding:0.6b",
  // "none" coupe la longue réflexion des modèles Qwen (plus rapide sur un PC sans GPU).
  // Mets REFLEXION= (vide) pour laisser le modèle décider.
  reflexion: process.env.REFLEXION ?? "none",
  dossierPublic: chemin("public"),
  port: Number(process.env.PORT || 3000),
  dossierDocuments: chemin(process.env.DOSSIER_DOCUMENTS || "documents"),
  fichierIndex: chemin(process.env.FICHIER_INDEX || "index.json"),
  motDePasse: process.env.MOT_DE_PASSE || "",
  nbExtraits: Number(process.env.NB_EXTRAITS || 4),
  consigne:
    process.env.CONSIGNE ||
    "Tu es un assistant utile qui répond en français, simplement. " +
      "Appuie-toi d'abord sur les extraits fournis. " +
      "Si la réponse n'y est pas, dis-le honnêtement.",
};
