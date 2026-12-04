#!/usr/bin/env node
// Upload a signed build to the catalog Worker.
//
//   node catalog/scripts/publish.mjs [--tier live|monthly]
//
// Sends catalog/dist/catalog.<tier>.json with its signature. The Worker checks
// the signature against its CATALOG_PUBKEY and refuses anything that does not
// verify, so a typo cannot ship a broken catalog to every install.
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { admin } from './admin-client.mjs'

const tierIdx = process.argv.indexOf('--tier')
const tier = tierIdx !== -1 ? process.argv[tierIdx + 1] : 'live'
const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')
const jsonPath = join(dist, `catalog.${tier}.json`)
const sigPath = join(dist, `catalog.${tier}.sig`)

try {
  if (!existsSync(jsonPath) || !existsSync(sigPath)) throw new Error(`No signed ${tier} build. Run: node catalog/scripts/build.mjs --tier ${tier}`)
  const result = await admin(`/admin/catalog/${tier}`, {
    method: 'PUT',
    body: readFileSync(jsonPath),
    headers: { 'x-catalog-signature': readFileSync(sigPath, 'utf8').trim() },
  })
  console.log(`Published ${result.tier} catalog ${result.version} (${result.models} models)`)
} catch (err) {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
}
