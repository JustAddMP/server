import assert from 'node:assert/strict'
import { createInterface } from 'node:readline'

assert.deepEqual(process.argv.slice(2), ['--port', '0', '--lan', '--pvp'])
const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]()
const send = fields => console.log(JSON.stringify({ v: 1, game: 'mafia-de', ...fields }))
const expect = async command => assert.equal((await lines.next()).value, command)
send({ port: 3456 })
for (const joinSeq of [20, 23]) {
  const player = { id: 1, name: 'A', health: 100, joinSeq }
  send({ event: 'playerConnect', player })
  await expect('message 1 ' + joinSeq + ' 486920f09f8e89')
  await expect('health 1 ' + joinSeq + ' 75')
  await expect('outfit 1 ' + joinSeq + ' tommy_suit')
  // Multiple pipe buffers in both directions, with an active command reader.
  for (let i = 1; i <= 1024; ++i) {
    send({ event: 'playerUpdate', player: { ...player, seq: i } })
  }
  for (let i = 1; i <= 1024; ++i) {
    await expect('health 1 ' + joinSeq + ' ' + (i % 100))
  }
  send({ event: 'playerDeath', player: { ...player, health: 0 } })
  await expect('respawn 1 ' + joinSeq)
  send({ event: 'playerDisconnect', player })
}
await expect('stop')
