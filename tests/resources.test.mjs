import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { createConnection } from 'node:net'
import { mkdtempSync, existsSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { commandBudget } from '../src/budget.mjs'

const cwd = new URL('../', import.meta.url)
const sdk = '../sdk/src/index.mjs'
const game = 'mafia-de'
const options = { timeout: 20000, skip: !existsSync(new URL(sdk, cwd)) && 'Requires sibling SDK checkout' }
function launch(t, args, env = process.env) {
  const proc = spawn(process.execPath, ['server.mjs', '--game', game, '--port', '0',
    '--resource', '../sdk/examples/roleplay.mjs', '--sdk', sdk, '--admin', 'operator', ...args],
    { cwd, env, timeout: 15000, stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true })
  const exit = once(proc, 'close')
  t.after(async () => {
    proc.kill()
    await exit
  })
  const lines = createInterface({ input: proc.stdout })[Symbol.asyncIterator]()
  const read = async () => JSON.parse((await lines.next()).value)
  return { proc, exit, read }
}

test('command bursts are bounded independently per guest', () => {
  let time = 0
  const a = commandBudget(() => time)
  const b = commandBudget(() => time)
  assert.equal(Array.from({ length: 2000 }, a).filter(Boolean).length, 8)
  assert.equal(b(), true)
  time = 249
  assert.equal(a(), false)
  time = 250
  assert.equal(a(), true)
  assert.equal(a(), false)
})

test('native account authorizes scripted commands without reaching stdout', options, async t => {
  const { proc, exit, read } = launch(t, ['--native', 'fixtures/resource-native.mjs'])
  assert.equal((await read()).port, 5432)
  for (const count of [3, 3, 1]) {
    for (const event of ['playerConnect', ...Array(count).fill('playerCommand'), 'playerDisconnect']) {
      const row = await read()
      assert.equal(row.event, event)
      assert.equal(row.account, undefined)
    }
  }
  proc.stdin.end('stop\n')
  assert.deepEqual(await exit, [0, null])
})

test('TCP accounts stay private and command authority follows verified tokens', options, async t => {
  const { connect } = await import('../../sdk/src/client.mjs')
  const folder = mkdtempSync(join(tmpdir(), 'jamp-token-'))
  const path = join(folder, 'accounts')
  const token = 'a0'.repeat(32)
  writeFileSync(path, 'operator ' + token + '\n')
  const { read } = launch(t, ['--database', join(folder, 'game.sqlite')], { ...process.env, JUSTADDMP_ACCOUNTS: path })
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 3 }))
  const { port } = await read()
  const config = { game, port, name: 'operator' }
  await assert.rejects(connect({ ...config, token: 'b'.repeat(64) }), /Rejected/)
  const raw = createConnection({ host: '127.0.0.1', port })
  t.after(() => raw.destroy())
  const lines = createInterface({ input: raw })[Symbol.asyncIterator]()
  const next = async () => JSON.parse((await lines.next()).value)
  raw.write(JSON.stringify({ v: 1, ...config, command: 'connect', account: 'operator', event: 'playerConnect' }) + '\n')
  assert.equal((await next()).id, 0)
  await next()
  assert.equal((await next()).snapshot, true)
  raw.write(JSON.stringify({ v: 1, command: 'command', text: '/grant 0 hat' }) + '\n')
  assert.equal((await next()).message, 'Permission denied')
  await next()
  const trusted = await connect({ ...config, token })
  async function ask(client, text) {
    if (!client.state) await new Promise(resolve => {
      const off = client.on('snapshot', () => { off(); resolve() })
    })
    return new Promise(resolve => {
      const off = client.on('message', value => { off(); resolve(value) })
      client.command(text)
    })
  }
  const visible = await next()
  assert.equal(visible.players.length, 2)
  assert.ok(!JSON.stringify(visible).includes(token))
  assert.ok(visible.players.every(p => !Object.hasOwn(p, 'account')))
  assert.equal(await ask(trusted, '/grant 0 hat'), 'Item granted')
  assert.equal(await ask(trusted, '/buy bandage'), 'Bought one bandage')
  await trusted.disconnect()
  const login = await connect({ ...config, name: 'changed', token })
  await next()
  await next()
  assert.equal(await ask(login, '/balance'), 'Balance: 90')
  const clients = []
  for (let i = 2; i < 16; ++i) clients.push(await connect(config))
  assert.equal(clients.at(-1).id, 15)
  await Promise.all([login, ...clients].map(c => c.disconnect()))
})
