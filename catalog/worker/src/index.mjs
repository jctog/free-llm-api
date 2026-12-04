// LibreRoute catalog & license service - a Cloudflare Worker.
//
// Public API (what every LibreRoute install calls, see
// server/src/services/catalog-sync.ts and server/src/routes/premium.ts):
//   GET  /v1/latest[?since=<version>]   signed catalog. A valid license key
//        (Authorization: Bearer lr_...) gets the live tier, everyone else the
//        monthly snapshot. 304 when `since` already is the served version.
//        The signature is in the x-catalog-signature header (Ed25519, base64,
//        over the exact body bytes).
//   POST /v1/license/activate {key}     -> { valid, plan, status, expiresAt, reason? }
//   GET  /v1/license/check   (Bearer)   -> same; 401 for an unknown key
//   POST /v1/portal {key}               -> { url } (MANAGE_URL), where buyers manage billing
//   GET  /v1/health
//
// Admin API (Authorization: Bearer <ADMIN_TOKEN>), used by catalog/scripts:
//   PUT    /admin/catalog/<tier>        body = signed catalog bytes, header x-catalog-signature.
//                                       Refused unless the signature verifies with CATALOG_PUBKEY.
//   POST   /admin/licenses {plan, email?, expiresAt?, note?} -> license (with its key)
//   GET    /admin/licenses              -> all licenses
//   GET    /admin/licenses/<key>
//   PATCH  /admin/licenses/<key> {status?, expiresAt?, plan?, note?}
//   DELETE /admin/licenses/<key>
//
// Bindings (wrangler.jsonc): CATALOG (KV namespace), CATALOG_PUBKEY (var, PEM),
// MANAGE_URL (var, optional), ADMIN_TOKEN (secret: `wrangler secret put ADMIN_TOKEN`).
//
// The signing key never reaches the Worker: catalogs are signed offline by
// catalog/scripts/build.mjs, so a compromised Worker cannot forge a catalog.

const TIERS = new Set(['live', 'monthly'])
const PLANS = new Set(['annual', 'lifetime'])
const STATUSES = new Set(['active', 'canceled', 'refunded'])
const YEAR_MS = 365 * 24 * 60 * 60 * 1000

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  })
}

function bearer(request) {
  const h = request.headers.get('authorization') ?? ''
  const m = /^Bearer\s+(.+)$/i.exec(h)
  return m ? m[1].trim() : null
}

/** Constant-time string compare (admin token). */
function safeEqual(a, b) {
  const ea = new TextEncoder().encode(a)
  const eb = new TextEncoder().encode(b)
  let diff = ea.length ^ eb.length
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0)
  return diff === 0
}

function pemToBytes(pem) {
  const b64 = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
}

async function verifySignature(bytes, signatureB64, publicPem) {
  try {
    const key = await crypto.subtle.importKey('spki', pemToBytes(publicPem), { name: 'Ed25519' }, false, ['verify'])
    const sig = Uint8Array.from(atob(signatureB64), (c) => c.charCodeAt(0))
    return await crypto.subtle.verify({ name: 'Ed25519' }, key, sig, bytes)
  } catch {
    return false
  }
}

/** 128 bits of randomness, Crockford base32: lr_ + 26 chars. */
export function newLicenseKey() {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
  const bytes = crypto.getRandomValues(new Uint8Array(26))
  let out = ''
  for (const b of bytes) out += alphabet[b % 32]
  return `lr_${out}`
}

/** A license as the router expects it (LicenseActivation / LicenseStatus). */
export function licenseVerdict(license, now = Date.now()) {
  if (!license) return { valid: false, plan: null, status: null, expiresAt: null, reason: 'unknown_key' }
  const base = { plan: license.plan, status: license.status, expiresAt: license.expiresAt ?? null }
  if (license.status === 'refunded') return { ...base, valid: false, reason: 'refunded' }
  if (license.status === 'canceled' && (!license.expiresAt || Date.parse(license.expiresAt) <= now)) {
    return { ...base, valid: false, reason: 'canceled' }
  }
  if (license.expiresAt && Date.parse(license.expiresAt) <= now) return { ...base, valid: false, reason: 'expired' }
  // A canceled annual plan stays valid until its paid period ends.
  return { ...base, valid: true, ...(license.status === 'canceled' ? { cancelAtPeriodEnd: true } : {}) }
}

async function getLicense(env, key) {
  if (!key || !/^lr_[0-9A-Z]{26}$/.test(key)) return null
  const raw = await env.CATALOG.get(`license:${key}`)
  return raw ? JSON.parse(raw) : null
}

async function serveCatalog(request, env) {
  const url = new URL(request.url)
  const license = await getLicense(env, bearer(request))
  const tier = licenseVerdict(license).valid ? 'live' : 'monthly'

  let version = await env.CATALOG.get(`catalog:${tier}:version`)
  let served = tier
  if (!version && tier === 'live') {
    // No live build uploaded yet: fall back to the snapshot rather than fail.
    version = await env.CATALOG.get('catalog:monthly:version')
    served = 'monthly'
  }
  if (!version) return json({ error: 'no catalog published yet' }, 404)

  const since = url.searchParams.get('since')
  if (since && since === version) return new Response(null, { status: 304 })

  const [body, signature] = await Promise.all([
    env.CATALOG.get(`catalog:${served}:body`, 'arrayBuffer'),
    env.CATALOG.get(`catalog:${served}:sig`),
  ])
  if (!body || !signature) return json({ error: 'catalog incomplete' }, 503)
  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'x-catalog-signature': signature,
      'x-catalog-version': version,
      'x-catalog-tier': served,
      'cache-control': 'no-store',
    },
  })
}

async function readJson(request) {
  try {
    return await request.json()
  } catch {
    return null
  }
}

async function handleAdmin(request, env, path) {
  if (!env.ADMIN_TOKEN) return json({ error: 'ADMIN_TOKEN is not set on the Worker' }, 503)
  const token = bearer(request)
  if (!token || !safeEqual(token, env.ADMIN_TOKEN)) return json({ error: 'unauthorized' }, 401)

  const catalogMatch = /^\/admin\/catalog\/([a-z]+)$/.exec(path)
  if (catalogMatch && request.method === 'PUT') {
    const tier = catalogMatch[1]
    if (!TIERS.has(tier)) return json({ error: 'tier must be live or monthly' }, 400)
    if (!env.CATALOG_PUBKEY) return json({ error: 'CATALOG_PUBKEY is not set on the Worker' }, 503)
    const signature = (request.headers.get('x-catalog-signature') ?? '').trim()
    const bytes = new Uint8Array(await request.arrayBuffer())
    if (!signature || !(await verifySignature(bytes, signature, env.CATALOG_PUBKEY))) {
      return json({ error: 'signature does not verify: refusing to publish' }, 400)
    }
    let doc
    try {
      doc = JSON.parse(new TextDecoder().decode(bytes))
    } catch {
      return json({ error: 'body is not JSON' }, 400)
    }
    if (doc.tier !== tier) return json({ error: `body tier "${doc.tier}" does not match URL tier "${tier}"` }, 400)
    if (typeof doc.version !== 'string') return json({ error: 'body has no version' }, 400)
    await env.CATALOG.put(`catalog:${tier}:body`, bytes)
    await env.CATALOG.put(`catalog:${tier}:sig`, signature)
    // Version last: readers only switch once body and signature are in place.
    await env.CATALOG.put(`catalog:${tier}:version`, doc.version)
    return json({ ok: true, tier, version: doc.version, models: Array.isArray(doc.models) ? doc.models.length : 0 })
  }

  if (path === '/admin/licenses' && request.method === 'POST') {
    const body = (await readJson(request)) ?? {}
    const plan = body.plan ?? 'annual'
    if (!PLANS.has(plan)) return json({ error: 'plan must be annual or lifetime' }, 400)
    const now = new Date()
    const expiresAt = plan === 'lifetime' ? null : (body.expiresAt ?? new Date(now.getTime() + YEAR_MS).toISOString())
    if (expiresAt !== null && Number.isNaN(Date.parse(expiresAt))) return json({ error: 'expiresAt is not a date' }, 400)
    const license = {
      key: newLicenseKey(),
      plan,
      status: 'active',
      expiresAt,
      email: typeof body.email === 'string' ? body.email : null,
      note: typeof body.note === 'string' ? body.note : null,
      createdAt: now.toISOString(),
    }
    await env.CATALOG.put(`license:${license.key}`, JSON.stringify(license))
    return json(license, 201)
  }

  if (path === '/admin/licenses' && request.method === 'GET') {
    const licenses = []
    let cursor
    do {
      const page = await env.CATALOG.list({ prefix: 'license:', cursor })
      for (const k of page.keys) {
        const raw = await env.CATALOG.get(k.name)
        if (raw) licenses.push(JSON.parse(raw))
      }
      cursor = page.list_complete ? undefined : page.cursor
    } while (cursor)
    return json({ licenses })
  }

  const licMatch = /^\/admin\/licenses\/(lr_[0-9A-Z]{26})$/.exec(path)
  if (licMatch) {
    const key = licMatch[1]
    const license = await getLicense(env, key)
    if (!license) return json({ error: 'unknown license' }, 404)
    if (request.method === 'GET') return json({ ...license, verdict: licenseVerdict(license) })
    if (request.method === 'DELETE') {
      await env.CATALOG.delete(`license:${key}`)
      return json({ ok: true })
    }
    if (request.method === 'PATCH') {
      const body = (await readJson(request)) ?? {}
      if (body.status !== undefined && !STATUSES.has(body.status)) return json({ error: 'status must be active, canceled or refunded' }, 400)
      if (body.plan !== undefined && !PLANS.has(body.plan)) return json({ error: 'plan must be annual or lifetime' }, 400)
      if (body.expiresAt !== undefined && body.expiresAt !== null && Number.isNaN(Date.parse(body.expiresAt))) {
        return json({ error: 'expiresAt is not a date' }, 400)
      }
      const updated = { ...license }
      for (const field of ['status', 'plan', 'expiresAt', 'note', 'email']) {
        if (body[field] !== undefined) updated[field] = body[field]
      }
      await env.CATALOG.put(`license:${key}`, JSON.stringify(updated))
      return json({ ...updated, verdict: licenseVerdict(updated) })
    }
  }
  return json({ error: 'not found' }, 404)
}

export async function handle(request, env) {
  const url = new URL(request.url)
  const path = url.pathname.replace(/\/+$/, '') || '/'

  if (path.startsWith('/admin/')) return handleAdmin(request, env, path)

  if (path === '/v1/health') return json({ ok: true })
  if (path === '/v1/latest' && request.method === 'GET') return serveCatalog(request, env)

  if (path === '/v1/license/activate' && request.method === 'POST') {
    const body = (await readJson(request)) ?? {}
    const key = typeof body.key === 'string' ? body.key.trim() : ''
    return json(licenseVerdict(await getLicense(env, key)))
  }
  if (path === '/v1/license/check' && request.method === 'GET') {
    const license = await getLicense(env, bearer(request))
    return json(licenseVerdict(license), license ? 200 : 401)
  }
  if (path === '/v1/portal' && request.method === 'POST') {
    const body = (await readJson(request)) ?? {}
    const license = await getLicense(env, typeof body.key === 'string' ? body.key.trim() : '')
    if (!license) return json({ error: 'unknown license key' }, 404)
    if (!env.MANAGE_URL) return json({ error: 'Billing management is not available yet. Contact support.' }, 501)
    return json({ url: env.MANAGE_URL })
  }
  return json({ error: 'not found' }, 404)
}

export default {
  fetch(request, env) {
    return handle(request, env).catch((err) => json({ error: 'internal error', detail: String(err?.message ?? err) }, 500))
  },
}
