import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'
const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]()
const emit = fields => console.log(JSON.stringify({ v: 1, game: 'mafia-de', ...fields }))
const player = { id: 7, name: 'Guest', health: 100, joinSeq: 1234 }
const command = text => emit({ event: 'playerCommand', player, text })
const expect = async line => assert.equal((await lines.next()).value, line)
const message = text => expect('message 7 1234 ' + Buffer.from(text).toString('hex'))
emit({ port: 5432 })
emit({ event: 'playerConnect', player, account: 'operator' })
await message('Welcome to the city. Try /help')
command('/grant 7 p_mast_a_v1')
await message('Item granted')
command('/equip p_mast_a_v1')
await expect('weapon 7 1234 p_mast_a_v1')
emit({ event: 'playerDisconnect', player })
await expect('stop')
