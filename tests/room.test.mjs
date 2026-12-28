import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createRoom } from '../src/room.mjs'
import { extend } from '../games/mafia-de.mjs'

function start(t, game = 'demo', adapter) {
  const room = createRoom(game, adapter)
  t.after(room.close)
  return (command, id = 0, fields = {}) => room.apply({ v: 1, command, id, ...fields })
}

test('death, seat transfer and slot reuse', async t => {
  const run = start(t)
  for (const id of [0, 1]) await run('connect', id, { name: 'P' + id })
  const seat = { entity: 42, seat: 0 }
  await run('claim', 0, seat)
  await assert.rejects(run('claim', 1, seat))
  assert.equal((await run('damage', 0, { amount: 120 })).event, 'playerDeath')
  await assert.rejects(run('claim', 0, seat))
  await run('claim', 1, seat)
  await run('respawn')
  await run('disconnect', 1)
  await run('claim', 0, seat)
  const { player } = await run('connect', 1, { name: 'New' })
  assert.equal(player.entity, 0)
  assert.equal(player.health, 100)
})

test('only accepted motion advances the sequence or snapshot', async t => {
  const run = start(t)
  await run('connect', 0, { name: 'A' })
  const move = (seq, x) => run('move', 0, { seq, position: [x, 0, 0] })
  await move(0xffffffff, 1)
  await move(0, 1.5)
  const before = await run('snapshot')
  for (const args of [[0, 1], [1, 500], [2, Infinity], [3, '0\ndamage 0 99']]) {
    await assert.rejects(move(...args))
  }
  assert.deepEqual(await run('snapshot'), before)
  await move(1, 2)
})

test('game metadata is isolated and cleared on disconnect', async t => {
  const first = start(t, 'mafia-de', extend)
  const second = start(t)
  for (const run of [first, second]) await run('connect', 0, { name: 'A' })
  const outfit = { action: 'setOutfit', args: ['Suit'], game: 'mafia-de' }
  await first('extension', 0, outfit)
  await assert.rejects(second('extension', 0, outfit))
  await assert.rejects(second('extension', 0, { ...outfit, game: 'demo' }))
  assert.equal((await first('snapshot')).players[0].outfit, 'Suit')
  assert.equal((await second('snapshot')).players[0].outfit, undefined)
  await first('disconnect')
  assert.equal((await first('connect', 0, { name: 'B' })).player.outfit, undefined)
})

test('stdio recovers after malformed and out-of-scope commands', () => {
  const input = ['{', '{"v":1,"command":"snapshot","game":"other"}',
    '{"v":1,"command":"snapshot"}'].join('\n')
  const run = spawnSync(process.execPath, ['server.mjs', '--stdio', '--game', 'demo'], { input, encoding: 'utf8' })
  assert.equal(run.status, 0, run.stderr)
  const records = run.stdout.trim().split('\n').map(s => JSON.parse(s))
  assert.equal(records.filter(r => r.done).length, 3)
  assert.equal(records.filter(r => r.error).length, 2)
  assert.deepEqual(records[4].players, [])
})
