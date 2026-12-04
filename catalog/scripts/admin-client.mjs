// Shared helper for the admin scripts: talks to the deployed catalog Worker.
// Reads LIBREROUTE_CATALOG_URL and LIBREROUTE_ADMIN_TOKEN from the environment
// (or catalog/.env.local, never committed).
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const envFile = join(dirname(fileURLToPath(import.meta.url)), '..', '.env.local')
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line)
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '')
  }
}

export function config() {
  const url = (process.env.LIBREROUTE_CATALOG_URL ?? '').replace(/\/$/, '')
  const token = process.env.LIBREROUTE_ADMIN_TOKEN ?? ''
  if (!url || !token) {
    throw new Error('Set LIBREROUTE_CATALOG_URL and LIBREROUTE_ADMIN_TOKEN (environment or catalog/.env.local).')
  }
  return { url, token }
}

export async function admin(path, { method = 'GET', body, headers = {} } = {}) {
  const { url, token } = config()
  const init = { method, headers: { authorization: `Bearer ${token}`, ...headers } }
  if (body !== undefined) {
    if (body instanceof Uint8Array || Buffer.isBuffer(body)) init.body = body
    else {
      init.body = JSON.stringify(body)
      init.headers['content-type'] = 'application/json'
    }
  }
  const res = await fetch(`${url}${path}`, init)
  const text = await res.text()
  let data
  try {
    data = JSON.parse(text)
  } catch {
    data = { raw: text }
  }
  if (!res.ok) throw new Error(`${method} ${path} -> HTTP ${res.status}: ${data.error ?? text}`)
  return data
}
