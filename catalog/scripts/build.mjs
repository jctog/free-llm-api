#!/usr/bin/env node
// Build and sign a publishable catalog from the editable source.
//
//   node catalog/scripts/build.mjs [--tier live|monthly] [--version YYYY.MM.DD[.N]]
//                                  [--source <file>] [--skip-validate]
//
// live (default): reads the editable source (catalog/data/catalog.json, edited
//   by hand or produced by `npm run catalog:export`) and gives it a new version.
// monthly: promotes the current dist/catalog.live.json unchanged (same version)
//   as the free snapshot. Run it once a month.
//
// Steps:
// 1. reads the source,
// 2. stamps tier, version and generatedAt,
// 3. validates it with the router's own checks (server/src/scripts/catalog-validate.ts),
// 4. signs the exact bytes with catalog/keys/catalog-private.pem (Ed25519),
// 5. writes catalog/dist/catalog.<tier>.json and catalog/dist/catalog.<tier>.sig.
//
// Versions only move forward: installs skip a catalog whose version they already
// applied, so a second build on the same day becomes YYYY.MM.DD.2, .3, ...
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const catalogDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = resolve(catalogDir, '..')

function arg(name) {
  const i = process.argv.indexOf(`--${name}`)
  return i !== -1 ? process.argv[i + 1] : undefined
}

export function dateVersion(d = new Date()) {
  return `${d.getUTCFullYear()}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${String(d.getUTCDate()).padStart(2, '0')}`
}

/** Compare catalog versions the way the router does (plain string order),
 *  but treat the optional .N suffix numerically so .10 sorts after .9. */
export function compareVersions(a, b) {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

/** Next version for today, strictly above `previous` when one exists. */
export function nextVersion(previous, today = dateVersion()) {
  if (!previous || compareVersions(today, previous) > 0) return today
  // Same day (or a clock behind the last build): add or bump the .N suffix.
  // The router only tests versions for equality and against
  // MIN_CATALOG_VERSION, so any suffix is safe.
  const [y, m, d, n] = previous.split('.')
  return `${y}.${m}.${d}.${Number(n ?? 1) + 1}`
}

export function signBytes(bytes, privatePem) {
  return sign(null, bytes, createPrivateKey(privatePem)).toString('base64')
}

export function verifyBytes(bytes, signatureB64, publicPem) {
  return verify(null, bytes, createPublicKey(publicPem), Buffer.from(signatureB64, 'base64'))
}

/** Serialize a catalog document for a tier. Pure: the caller signs the result. */
export function renderCatalog(source, { tier, version, generatedAt = new Date().toISOString() }) {
  const { version: _v, generatedAt: _g, tier: _t, ...rest } = source
  return Buffer.from(JSON.stringify({ version, generatedAt, tier, ...rest }, null, 2) + '\n', 'utf8')
}

function validate(file) {
  const tsxCli = join(repoRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs')
  const script = join(repoRoot, 'server', 'src', 'scripts', 'catalog-validate.ts')
  if (!existsSync(tsxCli)) throw new Error('tsx not found: run `npm install` at the repository root first.')
  const r = spawnSync(process.execPath, [tsxCli, script, file], { cwd: join(repoRoot, 'server'), stdio: 'inherit' })
  if (r.status !== 0) throw new Error('Catalog validation failed: nothing was signed.')
}

function main() {
  const tier = arg('tier') ?? 'live'
  if (tier !== 'live' && tier !== 'monthly') throw new Error('--tier must be "live" or "monthly"')
  const sourcePath = resolve(arg('source') ?? join(catalogDir, 'data', 'catalog.json'))
  const privPath = join(catalogDir, 'keys', 'catalog-private.pem')
  const pubPath = join(catalogDir, 'keys', 'catalog-public.pem')
  if (!existsSync(privPath)) throw new Error(`Missing ${privPath}. Run node catalog/scripts/keygen.mjs once.`)

  const distDir = join(catalogDir, 'dist')
  mkdirSync(distDir, { recursive: true })
  const outJson = join(distDir, `catalog.${tier}.json`)
  const outSig = join(distDir, `catalog.${tier}.sig`)

  // live: a new version from the editable source.
  // monthly: a snapshot that PROMOTES the current live build as-is (same
  // models, same version), which is how free installs trail Premium.
  const liveJson = join(distDir, 'catalog.live.json')
  let source
  let version
  if (tier === 'live') {
    const previous = existsSync(liveJson) ? JSON.parse(readFileSync(liveJson, 'utf8')).version : undefined
    version = arg('version') ?? nextVersion(previous)
    source = JSON.parse(readFileSync(sourcePath, 'utf8'))
  } else {
    const from = arg('source') ? sourcePath : liveJson
    if (!existsSync(from)) throw new Error(`Nothing to snapshot: build the live catalog first (${liveJson}).`)
    source = JSON.parse(readFileSync(from, 'utf8'))
    version = arg('version') ?? source.version
  }

  const bytes = renderCatalog(source, { tier, version })
  // Validate a staging copy: a refused build must leave the last good
  // json/sig pair untouched (a json without its matching sig cannot publish).
  const staging = join(distDir, `.catalog.${tier}.staging.json`)
  writeFileSync(staging, bytes)
  try {
    if (!process.argv.includes('--skip-validate')) validate(staging)
  } finally {
    rmSync(staging, { force: true })
  }

  const signature = signBytes(bytes, readFileSync(privPath))
  if (existsSync(pubPath) && !verifyBytes(bytes, signature, readFileSync(pubPath))) {
    throw new Error('Signature does not verify against catalog/keys/catalog-public.pem: wrong key pair?')
  }
  writeFileSync(outJson, bytes)
  writeFileSync(outSig, signature + '\n')
  console.log(`Signed ${tier} catalog ${version}\n  ${outJson}\n  ${outSig}`)
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) {
  try {
    main()
  } catch (err) {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
  }
}
