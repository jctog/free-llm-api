// node --test catalog/worker/test/worker.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { handle, licenseVerdict, newLicenseKey } from '../src/index.mjs'

/** Minimal in-memory stand-in for a Workers KV namespace. */
function memoryKv() {
  const store = new Map()
  return {
    store,
    async get(key, type) {
      if (!store.has(key)) return null
      const v = store.get(key)
      if (type === 'arrayBuffer') return v instanceof Uint8Array ? v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) : new TextEncoder().encode(v).buffer
      return v instanceof Uint8Array ? new TextDecoder().decode(v) : v
    },
    async put(key, value) {
      store.set(key, value instanceof Uint8Array ? new Uint8Array(value) : value)
    },
    async delete(key) {
      store.delete(key)
    },
    async list({ prefix = '' } = {}) {
      return { keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }
    },
  }
}

const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const PUB = publicKey.export({ type: 'spki', format: 'pem' })

function setup() {
  return { CATALOG: memoryKv(), CATALOG_PUBKEY: PUB, ADMIN_TOKEN: 'admin-secret', MANAGE_URL: 'https://example.test/manage' }
}

function req(path, { method = 'GET', token, body, headers = {} } = {}) {
  const h = { ...headers }
  if (token) h.authorization = `Bearer ${token}`
  let payload = body
  if (body && !(body instanceof Uint8Array) && typeof body !== 'string') {
    payload = JSON.stringify(body)
    h['content-type'] = 'application/json'
  }
  return new Request(`https://catalog.test${path}`, { method, headers: h, body: payload })
}

function signedCatalog(tier, version) {
  const bytes = new TextEncoder().encode(JSON.stringify({ version, generatedAt: 'x', tier, models: [], quirks: [] }))
  return { bytes, sig: sign(null, bytes, privateKey).toString('base64') }
}

async function publish(env, tier, version) {
  const { bytes, sig } = signedCatalog(tier, version)
  return handle(req(`/admin/catalog/${tier}`, { method: 'PUT', token: 'admin-secret', body: bytes, headers: { 'x-catalog-signature': sig } }), env)
}

test('admin routes require the admin token', async () => {
  const env = setup()
  assert.equal((await handle(req('/admin/licenses'), env)).status, 401)
  assert.equal((await handle(req('/admin/licenses', { token: 'wrong' }), env)).status, 401)
  assert.equal((await handle(req('/admin/licenses', { token: 'admin-secret' }), env)).status, 200)
})

test('publishing refuses a bad signature and a tier mismatch', async () => {
  const env = setup()
  const { bytes } = signedCatalog('live', '2026.12.04')
  const forged = Buffer.alloc(64).toString('base64')
  const r1 = await handle(req('/admin/catalog/live', { method: 'PUT', token: 'admin-secret', body: bytes, headers: { 'x-catalog-signature': forged } }), env)
  assert.equal(r1.status, 400)
  const r2 = await publish(env, 'monthly', '2026.12.04')
  assert.equal(r2.status, 200)
  const { bytes: b3, sig: s3 } = signedCatalog('monthly', '2026.12.05')
  const r3 = await handle(req('/admin/catalog/live', { method: 'PUT', token: 'admin-secret', body: b3, headers: { 'x-catalog-signature': s3 } }), env)
  assert.equal(r3.status, 400)
})

test('free installs get monthly, licensed installs get live, exact signed bytes', async () => {
  const env = setup()
  await publish(env, 'monthly', '2026.11.01')
  await publish(env, 'live', '2026.12.04')
  const created = await (await handle(req('/admin/licenses', { method: 'POST', token: 'admin-secret', body: { plan: 'annual', email: 'a@b.c' } }), env)).json()
  assert.match(created.key, /^lr_[0-9A-Z]{26}$/)

  const free = await handle(req('/v1/latest'), env)
  assert.equal(free.headers.get('x-catalog-tier'), 'monthly')
  const live = await handle(req('/v1/latest', { token: created.key }), env)
  assert.equal(live.headers.get('x-catalog-tier'), 'live')
  const bytes = Buffer.from(await live.arrayBuffer())
  const { verify, createPublicKey } = await import('node:crypto')
  assert.ok(verify(null, bytes, createPublicKey(PUB), Buffer.from(live.headers.get('x-catalog-signature'), 'base64')))
  assert.equal(JSON.parse(bytes.toString()).version, '2026.12.04')

  // An unknown or malformed key silently falls back to the free snapshot.
  const bogus = await handle(req('/v1/latest', { token: 'lr_00000000000000000000000000' }), env)
  assert.equal(bogus.headers.get('x-catalog-tier'), 'monthly')
})

test('since= returns 304 when nothing changed', async () => {
  const env = setup()
  await publish(env, 'monthly', '2026.11.01')
  assert.equal((await handle(req('/v1/latest?since=2026.11.01'), env)).status, 304)
  assert.equal((await handle(req('/v1/latest?since=2026.10.01'), env)).status, 200)
})

test('live falls back to monthly before any live build exists; 404 when nothing is published', async () => {
  const env = setup()
  assert.equal((await handle(req('/v1/latest'), env)).status, 404)
  await publish(env, 'monthly', '2026.11.01')
  const created = await (await handle(req('/admin/licenses', { method: 'POST', token: 'admin-secret', body: { plan: 'lifetime' } }), env)).json()
  const r = await handle(req('/v1/latest', { token: created.key }), env)
  assert.equal(r.status, 200)
  assert.equal(r.headers.get('x-catalog-tier'), 'monthly')
})

test('license activate / check / portal follow the router contract', async () => {
  const env = setup()
  const created = await (await handle(req('/admin/licenses', { method: 'POST', token: 'admin-secret', body: { plan: 'lifetime' } }), env)).json()
  assert.equal(created.expiresAt, null)

  const act = await (await handle(req('/v1/license/activate', { method: 'POST', body: { key: created.key } }), env)).json()
  assert.deepEqual(act, { valid: true, plan: 'lifetime', status: 'active', expiresAt: null })

  const unknown = await (await handle(req('/v1/license/activate', { method: 'POST', body: { key: 'nope' } }), env)).json()
  assert.equal(unknown.valid, false)
  assert.equal(unknown.reason, 'unknown_key')

  assert.equal((await handle(req('/v1/license/check', { token: created.key }), env)).status, 200)
  assert.equal((await handle(req('/v1/license/check', { token: 'lr_00000000000000000000000000' }), env)).status, 401)

  const portal = await (await handle(req('/v1/portal', { method: 'POST', body: { key: created.key } }), env)).json()
  assert.equal(portal.url, 'https://example.test/manage')
})

test('refund and expiry revoke access; cancel keeps the paid period', async () => {
  const env = setup()
  const created = await (await handle(req('/admin/licenses', { method: 'POST', token: 'admin-secret', body: { plan: 'annual' } }), env)).json()
  const patch = (body) => handle(req(`/admin/licenses/${created.key}`, { method: 'PATCH', token: 'admin-secret', body }), env).then((r) => r.json())

  let r = await patch({ status: 'canceled' })
  assert.equal(r.verdict.valid, true)
  assert.equal(r.verdict.cancelAtPeriodEnd, true)

  r = await patch({ status: 'refunded' })
  assert.equal(r.verdict.valid, false)
  assert.equal(r.verdict.reason, 'refunded')

  r = await patch({ status: 'active', expiresAt: '2020-01-01T00:00:00Z' })
  assert.equal(r.verdict.reason, 'expired')

  assert.equal((await handle(req(`/admin/licenses/${created.key}`, { method: 'DELETE', token: 'admin-secret' }), env)).status, 200)
  assert.equal((await handle(req(`/admin/licenses/${created.key}`, { token: 'admin-secret' }), env)).status, 404)
})

test('license keys are well formed and distinct', () => {
  const keys = new Set(Array.from({ length: 500 }, newLicenseKey))
  assert.equal(keys.size, 500)
  for (const k of keys) assert.match(k, /^lr_[0-9A-Z]{26}$/)
  assert.equal(licenseVerdict(null).reason, 'unknown_key')
})
