<div align="center">

# LibreRoute

**One OpenAI-compatible endpoint for the free tiers of 69 LLM providers.**

Stack the free tiers you sign up for (Google, Groq, Cerebras, Mistral, OpenRouter, NVIDIA,
Cloudflare, Hugging Face and many more) behind a single local `/v1` API. A router picks the
best available model for each request, fails over to the next provider when one is
rate-limited, and tracks your usage so you stay under every free-tier cap.

**English** · [Français](README.fr.md)

</div>

---

## How it works for you

1. **Install LibreRoute** on your computer (desktop app, Docker or from source).
2. **Create your own free accounts** with the providers you want. The **Keys** page links
   straight to each provider's API-key page, so it takes a minute per provider.
3. **Point any OpenAI-compatible tool** at `http://localhost:3001/v1` with the single
   LibreRoute key from the dashboard. Coding agents (Claude Code, Codex, Cline, Aider,
   OpenCode, Cursor and more) configure themselves with one command.

Your provider keys stay on your machine, encrypted (AES-256-GCM). LibreRoute never resells
access: every request goes from your computer to providers, under your own accounts.

## Install

**Desktop app (Windows, macOS, Linux):** download the installer from
[Releases](https://github.com/jctog/free-llm-api/releases/latest). No Docker, no password.

**Docker (one line):**

```bash
curl -fsSL https://raw.githubusercontent.com/jctog/free-llm-api/main/docs/install.sh | bash
```

Then open http://localhost:3001. Prefer to read the script first? It is
[here](docs/install.sh).

**From source:** Node 20.18+ and npm 10+.

```bash
npm install
npm run db:migration:up
npm run dev        # API on :3001, dashboard on :5173
```

All install options: [docs/en/install/01-install.md](docs/en/install/01-install.md).

## Use it

```python
from openai import OpenAI

client = OpenAI(base_url="http://localhost:3001/v1", api_key="freellmapi-your-unified-key")
resp = client.chat.completions.create(
    model="auto",  # let the router pick; or "auto:fast", "auto:smart", a profile, a model id
    messages=[{"role": "user", "content": "Summarise the fall of Rome in one sentence."}],
)
print(resp.choices[0].message.content)
print("Served by:", resp.headers.get("x-routed-via"))
```

Set up a coding agent in one command:

```bash
npx libreroute setup-claude --url http://localhost:3001 --api-key <your-key>
```

(The unified key keeps its historical `freellmapi-` prefix; it is only an identifier.)

**Offline and free:** [examples/assistant-local](examples/assistant-local/README.md) is an
assistant that runs entirely on your PC with an open model (Ollama), searches your own
documents and deploys to a server with Docker. It can also go through LibreRoute.

## Features

- **Every OpenAI-style endpoint**: chat, responses (Codex), completions, embeddings, images,
  video, speech, transcription, models; streaming and non-streaming.
- **Anthropic Messages API** (`/v1/messages`) so Claude Code and the Anthropic SDKs work,
  plus native **Gemini** (`/v1beta`) and opt-in **Ollama** surfaces.
- **Smart routing and failover**: six strategies, live speed/reliability scores, automatic
  retry on 429/5xx with cooldowns and key rotation, named fallback chains (`auto:<profile>`).
- **Per-key quota tracking** (RPM/RPD/TPM/TPD) that learns each provider's real ceilings.
- **Fusion**: one prompt fanned out to several free models, then synthesized by a judge.
- **Tool calling and structured outputs** across providers.
- **Dashboard** in 60 languages: keys, fallback chain, playground, analytics, logs.
- **MCP server** at `/mcp`, OpenAPI docs at `/v1/docs`.
- **Signed model catalog** that keeps models and limits up to date (see below).

## The catalog: free and Premium

Free tiers change every week: new models, retired models, tighter quotas. LibreRoute keeps
up through a **signed catalog** that every install checks twice a day.

- **Free**: the catalog bundled with each release plus a monthly snapshot.
- **Premium**: the live catalog, updated as soon as a change is verified.

The software itself is and stays free (MIT). Premium only pays for the work of keeping the
catalog accurate. Activate a key on the **Premium** page of the dashboard.

The bundled catalog currently covers 108 models from 15 providers (Google, Groq, Cerebras,
Mistral, OpenRouter, NVIDIA, Cloudflare, Hugging Face, Cohere, Z.ai, Ollama, OpenCode, Kilo,
LLM7, Pollinations). The other providers can be used by adding their models from the
dashboard and are added to the catalog as they are verified.

How the catalog is built, signed and published: [catalog/README.md](catalog/README.md).

## Limits and your responsibilities

Stacking free tiers has real trade-offs: no frontier models, variable latency, no SLA, and
quality dips late in the day as the best models hit their daily caps. Use it for personal
projects, prototypes and experiments; switch to a paid API for production.

Each provider's terms apply to your use of your own account, also through LibreRoute.
Rules of thumb: one account per provider, do not share your endpoint with other people, do
not resell access. A provider-by-provider review is in
[docs/en/architecture/00-high-level-index.md](docs/en/architecture/00-high-level-index.md#terms-of-service-review).

## Credits and license

LibreRoute is a fork of [FreeLLMAPI](https://github.com/tashfeenahmed/freellmapi) by
Tashfeen Ahmed and its contributors, released under the MIT license. LibreRoute is an
independent project, not affiliated with or endorsed by the FreeLLMAPI authors. The model
catalog served to LibreRoute installs is built and maintained independently.

[MIT](./LICENSE). Contributions welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).
