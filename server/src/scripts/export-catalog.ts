/**
 * export-catalog - build a COMPLETE catalog document from a router database.
 *
 * The output is the editable source of the LibreRoute catalog
 * (catalog/data/catalog.json). It carries every section the router's
 * catalog-sync applies - chat, image/audio, video, transcription, embeddings,
 * web search and decision models, plus quirks - because catalog-sync prunes
 * image/audio rows that a catalog does not list: a chat-only export would
 * delete every user's image and speech models on the next sync.
 *
 * By default the database is a FRESH one built from the bundled migrations
 * (the MIT-licensed baseline that ships with the app), in a temporary file, so
 * nothing from a real install (keys, user-added or custom models) can leak
 * into the published catalog. Pass --db to export from an existing database;
 * user-owned rows (source='user', custom endpoints, key-bound rows) are still
 * excluded.
 *
 * Usage:
 *   tsx src/scripts/export-catalog.ts [--db <path>] [--out <path>]
 *                                     [--version <YYYY.MM.DD>] [--stdout]
 *
 * The result is unsigned and tier-less on purpose ("tier": "live" is only a
 * placeholder): catalog/scripts/build.mjs stamps the tier and version and
 * signs the exact bytes that get served.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { initDb, getDb } from '../db/index.js';
import { listQuirkDefinitions } from '../services/quirks.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../..'); // server/src/scripts -> repo root

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
}
function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

export function dateVersion(d = new Date()): string {
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}.${mm}.${dd}`;
}

function parseMeta(raw: string | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function hasColumn(table: string, column: string): boolean {
  const cols = getDb().prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return cols.some((c) => c.name === column);
}

interface ChatRow {
  platform: string;
  model_id: string;
  display_name: string;
  intelligence_rank: number;
  speed_rank: number;
  size_label: string;
  rpm_limit: number | null;
  rpd_limit: number | null;
  tpm_limit: number | null;
  tpd_limit: number | null;
  monthly_token_budget: string | null;
  context_window: number | null;
  enabled: number;
  supports_vision: number;
  supports_tools: number;
}

interface MediaRow {
  platform: string;
  model_id: string;
  display_name: string;
  modality: string;
  priority: number;
  enabled: number;
  quota_label: string;
  meta_json: string | null;
}

interface EmbeddingRow {
  family: string;
  platform: string;
  model_id: string;
  display_name: string;
  dimensions: number;
  max_input_tokens: number | null;
  priority: number;
  enabled: number;
  quota_label: string;
}

export function buildCatalogDocument(version: string) {
  const db = getDb();

  // Only rows the catalog owns: never custom endpoints, key-bound rows or
  // anything the user created themselves.
  const chatOwned = [
    "platform != 'custom'",
    hasColumn('models', 'key_id') ? 'key_id IS NULL' : null,
    hasColumn('models', 'source') ? "source = 'catalog'" : null,
  ].filter(Boolean).join(' AND ');
  const sideOwned = (table: string) => [
    "platform != 'custom'",
    hasColumn(table, 'key_id') ? 'key_id IS NULL' : null,
  ].filter(Boolean).join(' AND ');

  const chat = db
    .prepare(
      `SELECT platform, model_id, display_name, intelligence_rank, speed_rank, size_label,
              rpm_limit, rpd_limit, tpm_limit, tpd_limit, monthly_token_budget, context_window,
              enabled, supports_vision, supports_tools
         FROM models
        WHERE ${chatOwned}
        ORDER BY intelligence_rank ASC, platform ASC, model_id ASC`,
    )
    .all() as ChatRow[];

  const media = db
    .prepare(
      `SELECT platform, model_id, display_name, modality, priority, enabled, quota_label,
              ${hasColumn('media_models', 'meta_json') ? 'meta_json' : 'NULL AS meta_json'}
         FROM media_models
        WHERE ${sideOwned('media_models')}
        ORDER BY modality ASC, priority ASC, platform ASC, model_id ASC`,
    )
    .all() as MediaRow[];

  const embeddingRows = db
    .prepare(
      `SELECT family, platform, model_id, display_name, dimensions, max_input_tokens,
              priority, enabled, quota_label
         FROM embedding_models
        WHERE ${sideOwned('embedding_models')}
        ORDER BY priority ASC, platform ASC, model_id ASC`,
    )
    .all() as EmbeddingRow[];

  const models: Record<string, unknown>[] = chat.map((m) => ({
    platform: m.platform,
    modelId: m.model_id,
    displayName: m.display_name,
    intelligenceRank: m.intelligence_rank,
    speedRank: m.speed_rank,
    sizeLabel: m.size_label,
    limits: { rpm: m.rpm_limit, rpd: m.rpd_limit, tpm: m.tpm_limit, tpd: m.tpd_limit },
    monthlyTokenBudget: m.monthly_token_budget,
    contextWindow: m.context_window,
    enabled: m.enabled === 1,
    supportsVision: m.supports_vision === 1,
    supportsTools: m.supports_tools === 1,
  }));

  const videoModels: Record<string, unknown>[] = [];
  const transcriptionModels: Record<string, unknown>[] = [];
  const searchEngines: Record<string, unknown>[] = [];
  const decisionModels: Record<string, unknown>[] = [];

  for (const r of media) {
    const meta = parseMeta(r.meta_json);
    const enabled = r.enabled === 1;
    switch (r.modality) {
      case 'image':
      case 'audio': {
        // Generative media rides in models[] with a modality; catalog-sync
        // maps intelligenceRank -> priority and mediaNote -> quota_label.
        models.push({
          platform: r.platform,
          modelId: r.model_id,
          displayName: r.display_name,
          modality: r.modality,
          intelligenceRank: r.priority,
          speedRank: 0,
          sizeLabel: '',
          limits: { rpm: null, rpd: null, tpm: null, tpd: null },
          monthlyTokenBudget: null,
          contextWindow: null,
          enabled,
          supportsVision: false,
          supportsTools: false,
          mediaNote: r.quota_label,
          ...(typeof meta.requestStyle === 'string' ? { requestStyle: meta.requestStyle } : {}),
        });
        break;
      }
      case 'video':
        videoModels.push({
          platform: r.platform,
          modelId: r.model_id,
          displayName: r.display_name,
          priority: r.priority,
          enabled,
          quotaLabel: r.quota_label,
          ...(typeof meta.providerModelId === 'string' ? { providerModelId: meta.providerModelId } : {}),
        });
        break;
      case 'transcription':
        transcriptionModels.push({
          platform: r.platform,
          modelId: r.model_id,
          displayName: r.display_name,
          priority: r.priority,
          enabled,
          quotaLabel: r.quota_label,
          ...(Array.isArray(meta.subtitleFormats) ? { subtitleFormats: meta.subtitleFormats } : {}),
          ...(typeof meta.maxBytes === 'number' ? { maxBytes: meta.maxBytes } : {}),
          ...(typeof meta.requestStyle === 'string' ? { requestStyle: meta.requestStyle } : {}),
        });
        break;
      case 'search':
        searchEngines.push({
          platform: r.platform,
          engineId: r.model_id,
          displayName: r.display_name,
          priority: r.priority,
          enabled,
          quotaLabel: r.quota_label,
          ...(typeof meta.creditsPerQuery === 'number' || meta.creditsPerQuery === null
            ? { creditsPerQuery: meta.creditsPerQuery as number | null }
            : {}),
          ...(meta.features && typeof meta.features === 'object' ? { features: meta.features } : {}),
          ...(typeof meta.premiumSince === 'string' ? { premiumSince: meta.premiumSince } : {}),
        });
        break;
      case 'decision':
        decisionModels.push({
          platform: r.platform,
          modelId: r.model_id,
          displayName: r.display_name,
          priority: r.priority,
          enabled,
          quotaLabel: r.quota_label,
          ...(typeof meta.contextWindow === 'number' ? { contextWindow: meta.contextWindow } : {}),
          ...(typeof meta.premiumSince === 'string' ? { premiumSince: meta.premiumSince } : {}),
        });
        break;
      default:
        console.error(`[export-catalog] skipping media row with unknown modality "${r.modality}": ${r.platform}/${r.model_id}`);
    }
  }

  const embeddings = embeddingRows.map((e) => ({
    family: e.family,
    platform: e.platform,
    modelId: e.model_id,
    displayName: e.display_name,
    dimensions: e.dimensions,
    maxInputTokens: e.max_input_tokens,
    priority: e.priority,
    enabled: e.enabled === 1,
    quotaLabel: e.quota_label,
  }));

  const quirks = listQuirkDefinitions(db).map((q) => ({
    slug: q.slug,
    title: q.title,
    body: q.body,
    severity: q.severity,
    targets: q.targets.map((t) => ({ platform: t.platform ?? null, modelGlob: t.modelGlob ?? null })),
  }));

  return {
    version,
    generatedAt: new Date().toISOString(),
    tier: 'live' as const,
    models,
    // Optional sections are emitted only when non-empty. catalog-sync treats a
    // PRESENT section as a full snapshot and prunes rows it does not list, so
    // an empty array would wipe rows that installs got some other way.
    ...(embeddings.length ? { embeddings } : {}),
    ...(transcriptionModels.length ? { transcriptionModels } : {}),
    ...(videoModels.length ? { videoModels } : {}),
    ...(searchEngines.length ? { searchEngines } : {}),
    ...(decisionModels.length ? { decisionModels } : {}),
    quirks,
  };
}

function main() {
  const version = arg('version') ?? dateVersion();
  if (flag('stdout')) console.log = console.error; // stdout carries only the JSON

  let dbPath = arg('db');
  let tmpDir: string | null = null;
  if (!dbPath) {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'libreroute-catalog-'));
    dbPath = path.join(tmpDir, 'baseline.db');
    // A fresh DB needs migrations; initDb only runs them outside development.
    if (process.env.NODE_ENV === 'development') process.env.NODE_ENV = 'production';
  }

  try {
    initDb(dbPath);
    const catalog = buildCatalogDocument(version);
    const json = JSON.stringify(catalog, null, 2) + '\n';

    if (flag('stdout')) {
      process.stdout.write(json);
      return;
    }
    const outPath = path.resolve(arg('out') ?? path.join(REPO_ROOT, 'catalog', 'data', 'catalog.json'));
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, json);
    const count = (k: string) => {
      const v = (catalog as Record<string, unknown>)[k];
      return Array.isArray(v) ? v.length : 0;
    };
    console.log(
      `Wrote catalog ${version} -> ${outPath}\n` +
        `  models (chat + image/audio): ${count('models')}, embeddings: ${count('embeddings')}, ` +
        `transcription: ${count('transcriptionModels')}, video: ${count('videoModels')}, ` +
        `search: ${count('searchEngines')}, decision: ${count('decisionModels')}, quirks: ${count('quirks')}`,
    );
  } finally {
    if (tmpDir) {
      try {
        getDb().close?.();
      } catch { /* already closed */ }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) main();
