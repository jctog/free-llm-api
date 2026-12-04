#!/usr/bin/env node
// Manage Premium license keys on the catalog Worker.
//
//   node catalog/scripts/license.mjs create [--plan annual|lifetime] [--email x@y] [--note "..."]
//   node catalog/scripts/license.mjs list
//   node catalog/scripts/license.mjs show <key>
//   node catalog/scripts/license.mjs cancel <key>      # stays valid until expiresAt
//   node catalog/scripts/license.mjs refund <key>      # revoked now
//   node catalog/scripts/license.mjs reactivate <key>
//   node catalog/scripts/license.mjs extend <key> [--days 365]
//   node catalog/scripts/license.mjs delete <key>
import { admin } from './admin-client.mjs'

const [cmd, ...rest] = process.argv.slice(2)
const opt = (name) => {
  const i = rest.indexOf(`--${name}`)
  return i !== -1 ? rest[i + 1] : undefined
}
const key = rest.find((a) => a.startsWith('lr_'))
const needKey = () => {
  if (!key) throw new Error('Pass the license key (lr_...).')
  return key
}

try {
  switch (cmd) {
    case 'create': {
      const lic = await admin('/admin/licenses', { method: 'POST', body: { plan: opt('plan') ?? 'annual', email: opt('email'), note: opt('note') } })
      console.log(`Created ${lic.plan} license${lic.email ? ` for ${lic.email}` : ''}\n  key:      ${lic.key}\n  expires:  ${lic.expiresAt ?? 'never'}`)
      break
    }
    case 'list': {
      const { licenses } = await admin('/admin/licenses')
      if (!licenses.length) console.log('No licenses yet.')
      for (const l of licenses.sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
        console.log(`${l.key}  ${l.plan.padEnd(8)} ${l.status.padEnd(9)} expires ${l.expiresAt ?? 'never'}  ${l.email ?? ''}`)
      }
      break
    }
    case 'show':
      console.log(JSON.stringify(await admin(`/admin/licenses/${needKey()}`), null, 2))
      break
    case 'cancel':
    case 'refund':
    case 'reactivate': {
      const status = { cancel: 'canceled', refund: 'refunded', reactivate: 'active' }[cmd]
      const r = await admin(`/admin/licenses/${needKey()}`, { method: 'PATCH', body: { status } })
      console.log(`${r.key}: ${r.status} (valid now: ${r.verdict.valid})`)
      break
    }
    case 'extend': {
      const current = await admin(`/admin/licenses/${needKey()}`)
      const days = Number(opt('days') ?? 365)
      const from = Math.max(Date.now(), current.expiresAt ? Date.parse(current.expiresAt) : Date.now())
      const expiresAt = new Date(from + days * 86400000).toISOString()
      const r = await admin(`/admin/licenses/${key}`, { method: 'PATCH', body: { expiresAt, status: 'active' } })
      console.log(`${r.key}: now expires ${r.expiresAt}`)
      break
    }
    case 'delete':
      await admin(`/admin/licenses/${needKey()}`, { method: 'DELETE' })
      console.log(`Deleted ${key}`)
      break
    default:
      console.log('Usage: node catalog/scripts/license.mjs <create|list|show|cancel|refund|reactivate|extend|delete> [key] [options]')
      process.exit(cmd ? 1 : 0)
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
}
