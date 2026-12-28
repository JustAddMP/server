// The account registry contains login secrets. Keep it outside the checkout.
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { appendFileSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

function registry(path) {
  const records = new Map()
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue
    const [id, token, ...extra] = line.split(' ')
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(id) || !/^[a-f0-9]{64}$/.test(token) ||
        extra.length || records.has(id) || [...records.values()].includes(token)) {
      throw new Error('Invalid account registry')
    }
    records.set(id, token)
  }
  return records
}

export function accountFor(event, token) {
  // Only a trusted native process sets this field after a successful challenge.
  if (event.event === 'playerConnect' && event.account !== undefined) {
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(event.account)) throw new Error('Invalid account')
    return event.account
  }
  if (token === undefined) return undefined
  if (typeof token === 'string' && /^[a-f0-9]{64}$/.test(token) && process.env.JUSTADDMP_ACCOUNTS) {
    for (const [account, secret] of registry(process.env.JUSTADDMP_ACCOUNTS)) {
      if (timingSafeEqual(Buffer.from(secret), Buffer.from(token))) return account
    }
  }
  throw new Error('Invalid login')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, id] = process.argv.slice(2)
  if (!file || !id || !/^[A-Za-z0-9_-]{1,32}$/.test(id)) throw new Error('Usage: node src/accounts.mjs FILE ACCOUNT')
  appendFileSync(file, '', { mode: 0o600 })
  if (registry(file).has(id)) throw new Error('Account already exists')
  const token = randomBytes(32).toString('hex')
  appendFileSync(file, id + ' ' + token + '\n')
  console.log('Keep this login private: ' + id + ' ' + token)
}
