# CLAUDE.md

Guide de travail pour Claude (et tout agent de code) sur ce dépôt.
Lire aussi `CONTRIBUTING.md` et `catalog/README.md` : leurs règles s'appliquent.

## Le projet en une phrase

**LibreRoute** : passerelle locale qui agrège les offres gratuites de dizaines de fournisseurs
LLM derrière une API unique compatible OpenAI / Anthropic / Gemini / Ollama, avec routeur,
bascule automatique, suivi des quotas par clé, tableau de bord React, app de bureau Electron
et CLI de configuration (`npx libreroute`).

Fork (`origin` = jctog/free-llm-api) de FreeLLMAPI, projet MIT de Tashfeen Ahmed. Modèle
économique : le logiciel est gratuit, chaque utilisateur crée ses propres comptes et clés
chez les fournisseurs ; ce qui est vendu, c'est l'accès au **catalogue live** (licences `lr_…`).

## Règles non négociables

- **Licence** : conserver `LICENSE` (copyright Tashfeen Ahmed) intact, et la mention MIT dans
  toute distribution (installeurs, image Docker, app). Garder le paragraphe « Credits and
  license » des README. On peut ajouter notre propre copyright, jamais retirer l'original.
- **Catalogue** : construit par nos soins (migrations MIT du dépôt + documentation officielle
  des fournisseurs + tests réels). Ne jamais copier le flux de freellmapi.co.
- **Clé de signature** : `catalog/keys/catalog-private.pem` ne doit jamais être lue dans une
  réponse, committée, ni envoyée où que ce soit.
- **Pas de revente d'accès** : le logiciel ne doit jamais embarquer nos propres clés de
  fournisseurs, ni proposer un service hébergé qui partage des clés entre utilisateurs.
- **Pas de service payant ou exigeant une carte bancaire** dans le catalogue (règle de CONTRIBUTING).
- **Aucun fait inventé** : limites de débit, identifiants de modèles, URL d'API et de pages de
  clés doivent être vérifiés auprès du fournisseur (doc officielle), jamais tirés de mémoire.
  Une limite fausse dans le catalogue est un bogue livré à tous les utilisateurs.
- **Secrets** : ne jamais lire, afficher ni committer `.env`, `.encryption-key`, `*.db`,
  `server/data/`, `/data/`. Les clés sont chiffrées AES-256-GCM (`server/src/lib/crypto.ts`) :
  ne jamais les journaliser en clair (voir `lib/log-redaction.ts`, `lib/error-redaction.ts`).
- **Rien de destructif sans demander** : pas de `rm -rf`, `git rm`, `git reset --hard`,
  `git push --force`, ni `db:migration:fresh` sur une vraie base.

## Commandes

Node `>=20.18 <25` (voir `.nvmrc`), npm workspaces : `shared`, `server`, `client`, `cli`.
`desktop/` est hors workspaces (`npm --prefix desktop ...`).

```bash
npm install
npm run dev                   # serveur :3001 + tableau de bord :5173 (HMR)
npm run db:migration:up       # appliquer les migrations en local
npm test                      # tout : bootstrap, hooks, server, cli, client (+ check i18n)
npm run lint                  # server + cli (le lint client n'est pas encore dans la CI)
npm run build                 # server, cli, client
npm run test:migrations       # aller-retour des migrations (la CI le lance)

npm test -w server            # un seul workspace
npx vitest run <chemin>       # un seul fichier de test (depuis le workspace)
npm run check:i18n -w client  # parité des 60 langues
npm run desktop:dev           # app Electron
npm run test:catalog          # serveur de catalogue + build/signature
npm run catalog:build         # valider + signer le catalogue (voir catalog/README.md)
```

Avant de déclarer un travail fini : `npm test`, `npm run lint`, `npm run build` doivent passer.
La CI tourne sur Node 20, 22 et 24.

## Où se trouve quoi

- `server/src/app.ts`, `index.ts` : application Express et démarrage.
- `server/src/routes/` : une route par surface (`anthropic.ts` = `/v1/messages`,
  `responses.ts`, `gemini.ts`, `ollama.ts`, `mcp.ts`, `keys.ts`, `fallback.ts`, `premium.ts`…).
- `server/src/services/router.ts` : choix du modèle ; `ratelimit.ts` : compteurs RPM/RPD/TPM/TPD ;
  `scoring.ts`, `routing-decision.ts`, `health.ts`, `catalog-sync.ts` (catalogue signé distant).
- `server/src/providers/` : un adaptateur par fournisseur (classe de base `base.ts`,
  générique `openai-compat.ts`, registre `index.ts`).
- `server/src/lib/` : utilitaires transverses (crypto, redaction, tool-call-rescue, url-guard…).
- `server/src/db/migrations/` : schéma **et** lignes du catalogue de modèles intégré.
- `shared/types.ts` : types partagés serveur/client (dont le type `Platform`).
- `client/src/pages/` : pages du tableau de bord ; `client/src/components/keys/` : gestion des clés.
- `client/src/components/keys/shared.tsx` : liste `PLATFORMS` (libellé + URL de la page où
  l'utilisateur crée sa clé). Ces URL alimentent le lien « Get API key » du formulaire d'ajout,
  le menu de chaque fournisseur et les puces de la checklist (`provider-checklist-section.tsx`).
- `client/src/i18n/locales/` : 60 langues, `en.json` est la référence.
- `cli/` : `npx freellmapi setup-*` (config des agents de code), `cli/tools.json`.
- `desktop/` : Electron (tray, popover, mises à jour, packaging).
- `docs/en/` : documentation de référence (API, architecture, revue des CGU fournisseurs).

## Conventions

- **Migrations** : un fichier par migration via `npm run db:migration:create --name=...`.
  Ne jamais modifier une migration déjà appliquée ; corriger par une nouvelle migration.
- **i18n** : toute nouvelle chaîne naît dans `en.json`, puis toutes les langues suivent.
  Jamais de texte en dur dans les composants. Lancer `check:i18n`.
- **Tests** : chaque changement vient avec un test qui exerce vraiment le code (pas un mock de
  la mauvaise forme). Tests serveur : `server/src/__tests__/`. Tests client à côté du composant.
- **Diffs ciblés** : une modification par PR/commit, pas de reformatage de fichiers voisins.
- Windows : le dépôt utilise `.gitattributes` pour les fins de ligne ; ne pas convertir en masse.

## Ajouter un fournisseur (checklist)

1. Vérifier ses CGU (offre gratuite sans carte, usage via proxy personnel autorisé) et
   l'ajouter au tableau de `docs/en/architecture/00-high-level-index.md#terms-of-service-review`.
2. Ajouter la valeur au type `Platform` dans `shared/types.ts`.
3. Adaptateur dans `server/src/providers/` (souvent `openai-compat.ts` suffit) et
   enregistrement dans `providers/index.ts`.
4. Modèles et limites dans `catalog/data/catalog.json` (diffusés par le catalogue), et par une
   nouvelle migration s'ils doivent faire partie du catalogue intégré à l'app. Valeurs
   vérifiées dans la doc officielle.
5. Entrée dans `PLATFORMS` (`client/src/components/keys/shared.tsx`) avec l'URL **exacte** de
   la page de création de clé.
6. Tests, `docs/providers/<nom>.md`, puis `npm test && npm run lint && npm run build`.

## Catalogue (voir `catalog/README.md`)

- Source éditable : `catalog/data/catalog.json`. Build signé : `npm run catalog:build`,
  instantané gratuit : `npm run catalog:snapshot`, envoi : `npm run catalog:publish`.
- Validation = les contrôles mêmes du routeur (`server/src/scripts/catalog-validate.ts`).
- Côté app : `server/src/services/catalog-sync.ts` (`DEFAULT_BASE_URL`, `PINNED_CATALOG_PUBKEY`).
  URL vide = synchro désactivée, l'app garde le catalogue de ses migrations.
- Serveur : `catalog/worker/` (Cloudflare Worker : catalogue + licences). Tests :
  `npm run test:catalog`.
- Un modèle retiré de `catalog.json` est **supprimé** chez les utilisateurs ; une section
  optionnelle présente remplace toute sa liste (jamais de section vide).

## Nom et identifiants

- Nom visible : **LibreRoute** partout (UI, 60 langues, app de bureau, CLI `libreroute`,
  README, docs). Image Docker : `ghcr.io/jctog/libreroute`. Mises à jour (app de bureau,
  bouton « mettre à jour », Docker) : dépôt `jctog/free-llm-api`.
- **Identifiants techniques volontairement conservés** (les changer casse des installations
  ou demande une migration) : préfixe de clé `freellmapi-…`, paquets internes
  `@freellmapi/*`, variables `FREEAPI_*` / `FREELLMAPI_*`, nom de fichier `freeapi.db`,
  id de fournisseur `freellmapi` dans les configs générées par le CLI, outil MCP
  `ask_freellmapi`. Ne pas les renommer sans plan de migration.
- Restent à faire : icônes de l'app de bureau (`desktop/assets/`, générées par
  `desktop/scripts/gen-icons.mjs`), captures d'écran `repo-assets/`, traductions russe et
  chinoise des README.
