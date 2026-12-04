/**
 * catalog-validate - check a catalog document BEFORE it is signed and served.
 *
 *   tsx src/scripts/catalog-validate.ts <catalog.json>
 *
 * Runs the exact shape check the router applies on download
 * (catalogShapeProblems), then the checks that a shape test cannot see but
 * that would silently drop or break rows on every install:
 *  - every platform is one this binary can route (otherwise the row is skipped);
 *  - no duplicate platform/model pairs inside a section;
 *  - the version is YYYY.MM.DD (optionally .N) and not below MIN_CATALOG_VERSION;
 *  - limits are non-negative numbers or null.
 * Exits 1 with a list of problems, 0 when the document is publishable.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { catalogShapeProblems, MIN_CATALOG_VERSION } from '../services/catalog-sync.js';
import { hasProvider } from '../providers/index.js';
import { MEDIA_PLATFORMS, TRANSCRIPTION_PLATFORMS, VIDEO_PLATFORMS } from '../services/media.js';
import { SEARCH_ENGINE_PLATFORMS } from '../services/search.js';
import { DECISION_PLATFORMS } from '../services/decision.js';
import { EMBEDDING_PLATFORMS } from '../services/embeddings.js';
import type { Platform } from '@freellmapi/shared/types.js';

type Doc = Record<string, unknown> & { version?: unknown; models?: unknown[] };

export function validateCatalog(doc: Doc): string[] {
  const problems = [...catalogShapeProblems(doc)];
  if (problems.length > 0) return problems; // structure first; the rest assumes it

  const version = String(doc.version);
  if (!/^\d{4}\.\d{2}\.\d{2}(\.\d+)?$/.test(version)) problems.push(`version "${version}" is not YYYY.MM.DD or YYYY.MM.DD.N`);
  else if (version < MIN_CATALOG_VERSION) problems.push(`version ${version} is below MIN_CATALOG_VERSION ${MIN_CATALOG_VERSION}: installs would ignore it`);

  const sections: { key: string; idField: string; known: (platform: string, row: Record<string, unknown>) => boolean }[] = [
    {
      key: 'models',
      idField: 'modelId',
      known: (p, row) => {
        const modality = typeof row.modality === 'string' ? row.modality : 'text';
        if (modality === 'image' || modality === 'audio') return MEDIA_PLATFORMS.has(p);
        return p !== 'custom' && hasProvider(p as Platform);
      },
    },
    { key: 'embeddings', idField: 'modelId', known: (p) => EMBEDDING_PLATFORMS.has(p) },
    { key: 'transcriptionModels', idField: 'modelId', known: (p) => TRANSCRIPTION_PLATFORMS.has(p) },
    { key: 'videoModels', idField: 'modelId', known: (p) => VIDEO_PLATFORMS.has(p) },
    { key: 'searchEngines', idField: 'engineId', known: (p) => SEARCH_ENGINE_PLATFORMS.has(p) },
    { key: 'decisionModels', idField: 'modelId', known: (p) => DECISION_PLATFORMS.has(p) },
  ];

  for (const { key, idField, known } of sections) {
    const rows = doc[key];
    if (!Array.isArray(rows)) continue;
    if (key !== 'models' && rows.length === 0) {
      problems.push(`${key} is an empty array: a present section is a full snapshot and would delete every ${key} row on installs. Remove the key instead.`);
    }
    const seen = new Set<string>();
    rows.forEach((raw, i) => {
      const row = raw as Record<string, unknown>;
      const platform = String(row.platform);
      const id = `${platform}:${String(row[idField])}`;
      if (!known(platform, row)) problems.push(`${key}[${i}] ${id}: platform "${platform}" is unknown to this app version (the row would be skipped)`);
      if (seen.has(id)) problems.push(`${key}[${i}] ${id}: duplicate entry`);
      seen.add(id);
      if (key === 'models' && row.limits && typeof row.limits === 'object') {
        for (const [name, v] of Object.entries(row.limits as Record<string, unknown>)) {
          if (v !== null && (typeof v !== 'number' || v < 0 || !Number.isFinite(v))) {
            problems.push(`${key}[${i}] ${id}: limits.${name} must be a non-negative number or null`);
          }
        }
      }
    });
  }
  return problems;
}

function main() {
  const file = process.argv[2];
  if (!file) {
    console.error('usage: tsx src/scripts/catalog-validate.ts <catalog.json>');
    process.exit(2);
  }
  let doc: Doc;
  try {
    doc = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8')) as Doc;
  } catch (err) {
    console.error(`Cannot read ${file}: ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  }
  const problems = validateCatalog(doc);
  if (problems.length > 0) {
    console.error(`✗ ${file}: ${problems.length} problem(s)`);
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log(`✓ ${file}: valid catalog ${String(doc.version)} (${(doc.models ?? []).length} models)`);
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) main();
