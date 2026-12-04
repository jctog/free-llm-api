// node --test catalog/test/build.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { compareVersions, nextVersion, renderCatalog, signBytes, verifyBytes } from '../scripts/build.mjs'

test('versions only move forward', () => {
  assert.equal(nextVersion(undefined, '2026.12.04'), '2026.12.04')
  assert.equal(nextVersion('2026.12.03', '2026.12.04'), '2026.12.04')
  assert.equal(nextVersion('2026.12.04', '2026.12.04'), '2026.12.04.2')
  assert.equal(nextVersion('2026.12.04.9', '2026.12.04'), '2026.12.04.10')
  // A clock behind the last build still produces a newer version.
  assert.equal(nextVersion('2026.12.05', '2026.12.04'), '2026.12.05.2')
  assert.ok(compareVersions('2026.12.04.10', '2026.12.04.9') > 0)
  assert.ok(compareVersions('2026.12.04', '2026.12.04.2') < 0)
})

test('render stamps tier/version and keeps the content', () => {
  const src = { version: 'old', tier: 'monthly', generatedAt: 'x', models: [{ a: 1 }], quirks: [] }
  const doc = JSON.parse(renderCatalog(src, { tier: 'live', version: '2026.12.04', generatedAt: 'now' }).toString())
  assert.deepEqual(Object.keys(doc).slice(0, 3), ['version', 'generatedAt', 'tier'])
  assert.equal(doc.tier, 'live')
  assert.equal(doc.version, '2026.12.04')
  assert.deepEqual(doc.models, [{ a: 1 }])
})

test('signatures cover the exact bytes', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const priv = privateKey.export({ type: 'pkcs8', format: 'pem' })
  const pub = publicKey.export({ type: 'spki', format: 'pem' })
  const bytes = Buffer.from('{"version":"2026.12.04"}\n')
  const sig = signBytes(bytes, priv)
  assert.ok(verifyBytes(bytes, sig, pub))
  assert.ok(!verifyBytes(Buffer.from('{"version":"2026.12.04"} \n'), sig, pub))
})
