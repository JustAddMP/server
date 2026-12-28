import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { accountFor } from '../src/accounts.mjs'

test('anonymous, native and local logins stay distinct', t => {
  const folder = mkdtempSync(join(tmpdir(), 'jamp-accounts-'))
  t.after(() => rmSync(folder, { recursive: true }))
  const path = process.env.JUSTADDMP_ACCOUNTS = join(folder, 'registry')
  const token = 'e'.repeat(64)
  writeFileSync(path, 'pilot ' + token + '\n')
  assert.equal(accountFor({game:'demo'}, token), 'pilot')
  assert.throws(() => accountFor({}, 'a'.repeat(64)))
  assert.equal(accountFor({name:'pilot'}), undefined)
  assert.equal(accountFor({event:'playerConnect',account:'pilot'}), 'pilot')
  writeFileSync(path, 'pilot ' + token + '\nuser ' + token)
  assert.throws(() => accountFor({}, token))
})
