#!/usr/bin/env node
// Generate the Ed25519 key pair that signs the LibreRoute catalog.
//
//   node catalog/scripts/keygen.mjs [--force]
//
// Writes catalog/keys/catalog-private.pem (NEVER commit or share it: anyone
// holding it can push models into every LibreRoute install) and
// catalog/keys/catalog-public.pem, and prints the public key to paste into
// server/src/services/catalog-sync.ts (PINNED_CATALOG_PUBKEY).
import { generateKeyPairSync } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const keysDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'keys')
const privPath = join(keysDir, 'catalog-private.pem')
const pubPath = join(keysDir, 'catalog-public.pem')

if (existsSync(privPath) && !process.argv.includes('--force')) {
  console.error(`Refusing to overwrite ${privPath}.\nA new key locks out every install that pins the old one. Pass --force only if you mean it.`)
  process.exit(1)
}

const { publicKey, privateKey } = generateKeyPairSync('ed25519')
mkdirSync(keysDir, { recursive: true })
writeFileSync(privPath, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 })
const pubPem = publicKey.export({ type: 'spki', format: 'pem' })
writeFileSync(pubPath, pubPem)
console.log(`Private key: ${privPath}  (back it up somewhere safe, never commit it)`)
console.log(`Public key:  ${pubPath}\n\nPaste this into PINNED_CATALOG_PUBKEY:\n\n${pubPem}`)
