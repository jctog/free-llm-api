# Assistant local : hors ligne et gratuit

Un modèle ouvert (Qwen3.5 4B) tourne sur ton PC avec [Ollama](https://ollama.com).
L'assistant cherche d'abord dans tes documents, puis répond dans une page web.
Une fois les modèles téléchargés, tout marche sans internet et sans rien payer.

Aucune dépendance npm : seulement Node.js 20.18 ou plus.

## 1. Sur ton PC (Windows, macOS, Linux)

1. Installe Ollama : https://ollama.com/download
2. Avec internet, une seule fois, télécharge les deux modèles :
   ```bash
   ollama pull qwen3.5:4b
   ollama pull qwen3-embedding:0.6b
   ```
   PC avec 8 Go de RAM : prends plutôt `qwen3.5:2b` et lance avec `MODELE=qwen3.5:2b`
   (Windows PowerShell : `$env:MODELE="qwen3.5:2b"`).
3. Mets tes fichiers `.txt` ou `.md` dans `documents/` (sous-dossiers acceptés), puis :
   ```bash
   cd examples/assistant-local
   npm run indexer
   npm start
   ```
4. Ouvre http://localhost:3000.

Relance `npm run indexer` chaque fois que tu ajoutes ou modifies un document.

## 2. Avec LibreRoute

L'assistant parle à n'importe quelle API compatible OpenAI. Pour passer par LibreRoute
(routage, bascule, suivi des quotas) :

1. Dans le tableau de bord, page **Clés**, ajoute un modèle personnalisé compatible OpenAI
   avec l'URL de base `http://localhost:11434/v1` : un modèle de type *Chat*
   (`qwen3.5:4b`) et un de type *Embedding* (`qwen3-embedding:0.6b`).
   LibreRoute utilise alors ton Ollama local, même sans internet.
2. Lance l'assistant avec ta clé unifiée :
   ```bash
   API_URL=http://localhost:3001/v1 API_KEY=freellmapi-... MODELE=auto npm start
   ```
   Sous Windows PowerShell :
   ```powershell
   $env:API_URL="http://localhost:3001/v1"; $env:API_KEY="freellmapi-..."; $env:MODELE="auto"; npm start
   ```
   Garde pour `MODELE_EMBED` le nom du modèle d'embedding ajouté à l'étape 1.

Avec internet, `MODELE=auto` laisse aussi LibreRoute choisir parmi tes fournisseurs gratuits.

## 3. Sur un serveur

Sur un serveur Linux avec Docker (8 Go de RAM au minimum pour le modèle 4B) :

```bash
cd examples/assistant-local
MOT_DE_PASSE=choisis-un-mot-de-passe docker compose up -d
docker compose exec ollama ollama pull qwen3.5:4b
docker compose exec ollama ollama pull qwen3-embedding:0.6b
docker compose exec assistant node indexer.mjs
```

Mets toujours un `MOT_DE_PASSE` sur un serveur public : le navigateur le demandera.

## Réglages

| Variable | Par défaut | Rôle |
|---|---|---|
| `API_URL` | `http://127.0.0.1:11434/v1` | API compatible OpenAI (Ollama ou LibreRoute) |
| `API_KEY` | vide | Clé (LibreRoute ; inutile pour Ollama) |
| `MODELE` | `qwen3.5:4b` | Modèle qui répond |
| `MODELE_EMBED` | `qwen3-embedding:0.6b` | Modèle pour la recherche dans les documents |
| `REFLEXION` | `none` | Coupe la longue réflexion de Qwen (plus rapide). Vide = laisser le modèle |
| `CONSIGNE` | assistant en français | Le rôle de l'assistant |
| `NB_EXTRAITS` | `4` | Nombre d'extraits de documents envoyés au modèle |
| `PORT` | `3000` | Port de la page web |
| `MOT_DE_PASSE` | vide | Protège la page (conseillé sur un serveur) |
| `DOSSIER_DOCUMENTS`, `FICHIER_INDEX` | `documents`, `index.json` | Emplacements |

## Tester

```bash
npm test
```

Le test lance une fausse API et vérifie l'indexation, la recherche, la réponse en flux et
le mot de passe, sans télécharger de modèle.

## Pour aller plus loin : affiner le modèle

Pour lui apprendre un style, un domaine ou une langue (le fon, par exemple), on peut affiner
Qwen3.5 avec LoRA sur Google Colab gratuit ([Unsloth](https://unsloth.ai/docs/get-started/install/google-colab)),
puis importer le résultat dans Ollama. L'entraînement demande internet ; le modèle affiné
tourne ensuite hors ligne avec cet assistant.
