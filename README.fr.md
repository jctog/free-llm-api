<div align="center">

# LibreRoute

**Un seul point d'accès compatible OpenAI pour les offres gratuites de 69 fournisseurs de LLM.**

Additionnez les offres gratuites auxquelles vous vous inscrivez (Google, Groq, Cerebras,
Mistral, OpenRouter, NVIDIA, Cloudflare, Hugging Face et bien d'autres) derrière une API
`/v1` locale. Un routeur choisit le meilleur modèle disponible pour chaque requête, passe au
fournisseur suivant quand un quota est atteint, et suit votre consommation pour rester sous
chaque limite gratuite.

[English](README.md) · **Français**

</div>

---

## Comment ça marche pour vous

1. **Installez LibreRoute** sur votre ordinateur (app de bureau, Docker ou depuis les sources).
2. **Créez vos propres comptes gratuits** chez les fournisseurs de votre choix. La page
   **Keys** renvoie directement vers la page de création de clé API de chacun : une minute par
   fournisseur.
3. **Branchez n'importe quel outil compatible OpenAI** sur `http://localhost:3001/v1` avec
   l'unique clé LibreRoute affichée dans le tableau de bord. Les agents de code (Claude Code,
   Codex, Cline, Aider, OpenCode, Cursor…) se configurent en une commande.

Vos clés restent sur votre machine, chiffrées (AES-256-GCM). LibreRoute ne revend aucun accès :
chaque requête part de votre ordinateur vers les fournisseurs, avec vos propres comptes.

## Installer

**App de bureau (Windows, macOS, Linux) :** téléchargez l'installeur dans les
[Releases](https://github.com/jctog/free-llm-api/releases/latest). Ni Docker, ni mot de passe.

**Docker (une ligne) :**

```bash
curl -fsSL https://raw.githubusercontent.com/jctog/free-llm-api/main/docs/install.sh | bash
```

Ouvrez ensuite http://localhost:3001. Le script est lisible [ici](docs/install.sh).

**Depuis les sources :** Node 20.18+ et npm 10+.

```bash
npm install
npm run db:migration:up
npm run dev        # API sur :3001, tableau de bord sur :5173
```

## L'utiliser

```python
from openai import OpenAI

client = OpenAI(base_url="http://localhost:3001/v1", api_key="freellmapi-votre-cle-unifiee")
resp = client.chat.completions.create(
    model="auto",  # le routeur choisit ; ou "auto:fast", "auto:smart", un profil, un modèle
    messages=[{"role": "user", "content": "Résume la chute de Rome en une phrase."}],
)
print(resp.choices[0].message.content)
```

Configurer un agent de code :

```bash
npx libreroute setup-claude --url http://localhost:3001 --api-key <votre-cle>
```

(La clé unifiée garde son préfixe historique `freellmapi-` : ce n'est qu'un identifiant.)

**Hors ligne et gratuit :** [examples/assistant-local](examples/assistant-local/README.md) est un
assistant qui tourne entièrement sur votre PC avec un modèle ouvert (Ollama), cherche dans vos
documents et se déploie sur un serveur avec Docker. Il peut aussi passer par LibreRoute.

## Le catalogue : gratuit et Premium

Les offres gratuites changent chaque semaine : nouveaux modèles, modèles retirés, quotas
resserrés. LibreRoute suit ces changements grâce à un **catalogue signé** que chaque
installation consulte deux fois par jour.

- **Gratuit** : le catalogue intégré à chaque version, plus un instantané mensuel.
- **Premium** : le catalogue en direct, mis à jour dès qu'un changement est vérifié.

Le logiciel est et reste gratuit (MIT). Premium finance uniquement le travail de veille et de
vérification du catalogue. La clé s'active dans la page **Premium** du tableau de bord.

Le catalogue intégré couvre aujourd'hui 108 modèles de 15 fournisseurs. Les autres
fournisseurs s'utilisent en ajoutant leurs modèles depuis le tableau de bord, et rejoignent le
catalogue au fil des vérifications. Fonctionnement détaillé : [catalog/README.md](catalog/README.md).

## Limites et responsabilités

Additionner des offres gratuites a des contreparties : pas de modèles de pointe, latence
variable, aucune garantie de service, qualité en baisse en fin de journée quand les meilleurs
modèles atteignent leur quota. C'est fait pour les projets personnels, prototypes et essais ;
passez à une API payante pour la production.

Les conditions de chaque fournisseur s'appliquent à l'usage de votre compte, y compris via
LibreRoute : un compte par fournisseur, ne partagez pas votre point d'accès avec d'autres
personnes, ne revendez pas l'accès.

## Crédits et licence

LibreRoute est un fork de [FreeLLMAPI](https://github.com/tashfeenahmed/freellmapi) de
Tashfeen Ahmed et ses contributeurs, publié sous licence MIT. LibreRoute est un projet
indépendant, sans lien avec les auteurs de FreeLLMAPI ni approuvé par eux. Le catalogue de
modèles servi aux installations LibreRoute est construit et maintenu de façon indépendante.

[MIT](./LICENSE).
