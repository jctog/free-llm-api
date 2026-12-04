# Catalogue LibreRoute

Le catalogue est la liste des modèles gratuits que LibreRoute sait utiliser : identifiants,
limites (RPM/RPD/TPM/TPD), fenêtres de contexte, capacités et « quirks » (particularités
connues). Chaque installation le télécharge deux fois par jour, vérifie sa signature et met
sa base à jour.

Deux niveaux :

- **live** (Premium, payant) : la dernière version, dès sa publication ;
- **monthly** (gratuit) : un instantané republié une fois par mois.

Le logiciel reste entièrement gratuit (MIT). Ce qui est vendu, c'est la fraîcheur du
catalogue, c'est-à-dire votre travail de veille et de vérification.

## Règles

- **Le catalogue est construit par nos soins.** Ne jamais copier le flux de freellmapi.co :
  ses données ne sont pas sous licence MIT. Les migrations de ce dépôt (MIT) sont la base de
  départ légitime ; tout ajout vient de la documentation officielle des fournisseurs ou de
  tests réels.
- **Aucune limite inventée.** Chaque valeur est vérifiée à la source. Une limite fausse est un
  bogue livré à tous les clients.
- **La clé privée ne quitte jamais votre machine.** `catalog/keys/catalog-private.pem` signe
  le catalogue : quiconque la possède peut injecter des modèles chez tous vos utilisateurs.
  Sauvegardez-la hors du dépôt (gestionnaire de mots de passe, clé USB chiffrée). Si elle est
  perdue, il faut publier une nouvelle version de l'app avec une nouvelle clé publique.

## Contenu

| Chemin | Rôle |
| --- | --- |
| `data/catalog.json` | **La source éditable** du catalogue (à modifier). |
| `keys/catalog-public.pem` | Clé publique, épinglée dans `server/src/services/catalog-sync.ts`. |
| `keys/catalog-private.pem` | Clé privée de signature. **Jamais committée** (`.gitignore`). |
| `scripts/build.mjs` | Valide, date et signe → `dist/catalog.<tier>.json` + `.sig`. |
| `scripts/publish.mjs` | Envoie un build signé au serveur de catalogue. |
| `scripts/license.mjs` | Crée et gère les clés de licence Premium (`lr_…`). |
| `worker/` | Le serveur de catalogue et de licences (Cloudflare Worker). |
| `dist/` | Builds signés, régénérés à chaque fois (non committés). |

## Mise en route (une seule fois)

1. **Clé de signature** : déjà générée (`keys/`). Pour en refaire une : `npm run catalog:keygen`
   (refuse d'écraser l'existante), puis recopier la clé publique dans
   `PINNED_CATALOG_PUBKEY` (`server/src/services/catalog-sync.ts`) et dans
   `worker/wrangler.jsonc`.

2. **Déployer le serveur** (gratuit sur Cloudflare Workers) :

   ```bash
   cd catalog/worker
   npx wrangler login
   npx wrangler kv namespace create CATALOG     # recopier l'id dans wrangler.jsonc
   npx wrangler secret put ADMIN_TOKEN          # un long mot de passe aléatoire
   npx wrangler deploy                          # affiche l'URL, ex. https://libreroute-catalog.<vous>.workers.dev
   ```

3. **Brancher l'app sur ce serveur** : mettre l'URL dans `DEFAULT_BASE_URL`
   (`server/src/services/catalog-sync.ts`). Tant qu'elle est vide, l'app garde simplement le
   catalogue intégré et n'appelle rien. Une installation peut aussi la fixer avec la variable
   d'environnement `CATALOG_BASE_URL`.

4. **Identifiants admin pour les scripts** : créer `catalog/.env.local` (non committé) :

   ```
   LIBREROUTE_CATALOG_URL=https://libreroute-catalog.<vous>.workers.dev
   LIBREROUTE_ADMIN_TOKEN=<le même ADMIN_TOKEN>
   ```

## Publier une mise à jour

```bash
# 1. modifier catalog/data/catalog.json (ajouter un modèle, corriger une limite…)
npm run catalog:build      # valide + signe une nouvelle version live
npm run catalog:publish    # envoie au serveur (refusé si la signature ne correspond pas)
```

Une fois par mois, promouvoir la version live courante en instantané gratuit :

```bash
npm run catalog:snapshot
npm run catalog:publish -- --tier monthly
```

Repartir de la base du dépôt (migrations MIT) au lieu de la source actuelle :

```bash
npm run catalog:export     # régénère data/catalog.json depuis une base neuve
```

### Format d'un modèle de chat

```json
{
  "platform": "groq",
  "modelId": "meta-llama/llama-4-scout-17b-16e-instruct",
  "displayName": "Llama 4 Scout",
  "intelligenceRank": 12,
  "speedRank": 2,
  "sizeLabel": "Medium",
  "limits": {
    "rpm": 30,
    "rpd": 1000,
    "tpm": 30000,
    "tpd": 1000000
  },
  "monthlyTokenBudget": "~30M",
  "contextWindow": 131072,
  "enabled": true,
  "supportsVision": true,
  "supportsTools": true
}
```

(Entrée réelle de la base actuelle. Pour toute modification, reprendre les valeurs de la documentation du fournisseur.)

- `platform` doit être un fournisseur connu de l'app (sinon la validation refuse).
- `enabled: false` désactive le modèle chez tout le monde (modèle retiré en amont).
- Un modèle **retiré du fichier est supprimé** chez les utilisateurs à la synchro suivante.
- Les sections optionnelles (`embeddings`, `transcriptionModels`, `videoModels`,
  `searchEngines`, `decisionModels`) remplacent entièrement leur liste quand elles sont
  présentes : ne jamais publier une section vide, la retirer plutôt (la validation l'interdit).

## Vendre des licences

```bash
npm run catalog:license -- create --plan annual --email client@exemple.fr
npm run catalog:license -- create --plan lifetime --email client@exemple.fr
npm run catalog:license -- list
npm run catalog:license -- cancel lr_…     # reste valide jusqu'à la fin de la période payée
npm run catalog:license -- refund lr_…     # coupé immédiatement
npm run catalog:license -- extend lr_… --days 365
```

Le client colle sa clé dans **Premium** du tableau de bord ; l'app la vérifie auprès du
serveur et bascule sur le catalogue live dans la foulée.

Aujourd'hui les clés se créent à la main après chaque vente. Étape suivante possible :
brancher un webhook de paiement (Stripe, Lemon Squeezy, Paddle…) sur le Worker pour créer
et envoyer la clé automatiquement. Pour vendre en France/UE, un « merchant of record »
(Lemon Squeezy, Paddle) gère la TVA européenne à votre place.

## Tests

```bash
npm run test:catalog       # serveur (licences, signatures, 304, niveaux) + build/signature
```
