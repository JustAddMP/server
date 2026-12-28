import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { encode } from '../src/native.mjs'

const cwd = new URL('../', import.meta.url)
const sdk = '../sdk/src/index.mjs'
const args = ['server.mjs', '--native', 'fixtures/native.mjs', '--game', 'mafia-de']

test('reject invalid or disconnected targets and unsafe command arguments', () => {
  const sessions = new Map([[1, 18]])
  const send = fields => encode({ v: 1, command: 'respawn', id: 1, ...fields }, sessions)
  assert.equal(send({}), 'respawn 1 18')
  for (const input of [
    { id: 0 }, { id: 2 }, { id: 4 }, { id: '1' }, { v: 2 }, { command: 'stop' },
    { command: 'sendMessage', message: 'hi\nstop' },
    { command: 'sendMessage', message: 'x'.repeat(257) },
    { command: 'setHealth', health: 101 },
    { command: 'extension', game: 'mafia-de', action: 'setOutfit', args: ['x\nstop'] },
    { command: 'extension', game: 'other', action: 'setOutfit', args: ['coat'] }
  ]) assert.throws(() => send(input))
})

test('native mode requires the matching game and a UDP port', () => {
  for (const argv of [
    [...args, '--stdio'],
    [...args, '--port', '0', '--watch'],
    [...args, '--port', '0', '--plugin', 'fixtures/plugin.mjs', '--allow', 'user=players.inspect'],
    [...args, '--port', '0', '--resource', 'entry.mjs', '--allow', 'owner=admin'],
    [...args, '--port', '0', '--resource', 'entry.mjs', '--allow', 'missing-permission'],
    [...args, '--port', '0', '--resource', 'entry.mjs', '--allow', '=players.heal'],
    [...args.slice(0, -1), 'demo', '--port', '0'],
    ['server.mjs', '--game', 'demo', '--lan', '--port', '0']
  ]) {
    const result = spawnSync(process.execPath, argv, { cwd, windowsHide: true, timeout: 5000 })
    assert.equal(result.status, 1)
    assert.match(result.stderr.toString(), /Invalid or rejected command/)
  }
})

test('native SDK commands follow each guest generation and stop cleanly', {
  skip: !existsSync(new URL(sdk, cwd)) && 'requires sibling SDK checkout',
  timeout: 15000
}, async t => {
  const proc = spawn(process.execPath, [...args, '--port', '0', '--lan', '--pvp',
    '--sdk', sdk, '--plugin', 'fixtures/plugin.mjs'], {
    cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'], timeout: 10000
  })
  t.after(() => proc.kill())
  const exit = once(proc, 'close')
  const lines = createInterface({ input: proc.stdout })[Symbol.asyncIterator]()
  const read = async () => JSON.parse((await lines.next()).value)
  assert.deepEqual(await read(), { v: 1, game: 'mafia-de', port: 3456 })
  for (const generation of [20, 23]) {
    for (const event of ['playerConnect', 'playerDeath', 'playerDisconnect']) {
      const row = await read()
      assert.equal(row.event, event)
      assert.equal(row.player.joinSeq, generation)
      if (event === 'playerConnect') {
        for (let seq = 1; seq <= 1024; ++seq) {
          const update = await read()
          assert.equal(update.event, 'playerUpdate')
          assert.equal(update.player.seq, seq)
        }
      }
    }
  }
  proc.stdin.end('stop\n')
  assert.deepEqual(await exit, [0, null])
})
