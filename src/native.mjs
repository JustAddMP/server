import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { check, int, text } from './room.mjs'
import { extend } from '../games/mafia-de.mjs'
import { accountFor } from './accounts.mjs'
import { commandBudget } from './budget.mjs'

function track(event, sessions) {
  const p = event.player
  const id = int(p.id, 7, 1)
  const generation = int(p.joinSeq, 0xffffffff, 1)
  if (event.event === 'playerConnect' || p.name !== undefined) text(p.name, 64)
  if (event.event === 'playerConnect' || p.health !== undefined) int(p.health, 100)
  if (event.event === 'playerConnect') {
    check(!sessions.has(id))
    sessions.set(id, generation)
  } else {
    check(['playerDeath', 'playerDisconnect', 'playerUpdate', 'playerCommand'].includes(event.event))
    if (event.event === 'playerCommand') text(event.text, 256)
    check(sessions.get(id) === generation)
    if (event.event === 'playerDisconnect') sessions.delete(id)
  }
}

// Dispatch is serial. A slow script retains the generation that was current
// when the event arrived, even if the native slot has since been reassigned.
export function encode(command, sessions) {
  const id = int(command.id, 7, 1)
  const generation = int(sessions.get(id), 0xffffffff, 1)
  check(command.v === 1 && (command.game === undefined || command.game === 'mafia-de'))
  const target = id + ' ' + generation
  switch (command.command) {
    case 'sendMessage':
      return 'message ' + target + ' ' + Buffer.from(text(command.message, 256)).toString('hex')
    case 'setHealth': return 'health ' + target + ' ' + int(command.health, 100)
    case 'respawn': return 'respawn ' + target
    case 'extension':
      check(command.game === 'mafia-de')
      if (command.action === 'equipWeapon') return 'weapon ' + target + ' ' + extend(command, {}).weapon
      return 'outfit ' + target + ' ' + extend(command, {}).outfit
    default: throw new Error('Unsupported native command')
  }
}

export async function runNative({ native, game, port, lan, pvp, host, frames, output }) {
  const args = ['--port', String(port)]
  if (lan) args.push('--lan')
  if (pvp) args.push('--pvp')
  const path = resolve(native)
  const script = path.endsWith('.mjs')
  const child = spawn(script ? process.execPath : path, script ? [path, ...args] : args,
    { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] })
  await once(child, 'spawn')
  const exit = once(child, 'close')
  const sessions = new Map()
  const budgets = new Map()
  let ready = false
  let deadline
  const stop = () => {
    if (deadline) return
    deadline = setTimeout(() => child.kill(), 3000)
    child.stdin.end('stop\n')
  }
  child.stdin.on('error', stop)
  const consoleInput = createInterface({ input: process.stdin, terminal: false })
  consoleInput.on('line', input => {
    if (input.trim() === 'stop') stop()
    else console.error('Expected stop')
  })
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  try {
    for await (const line of frames(child.stdout)) {
      const raw = JSON.parse(line)
      const account = accountFor(raw)
      const { account: hiddenAccount, token: hiddenToken, ...record } = raw
      check(record.v === 1 && record.game === game)
      if (!ready) {
        int(record.port, 65535, 1)
        check(port === 0 || record.port === port)
        ready = true
        await output(record)
        continue
      }
      track(record, sessions)
      const id = record.player.id
      if (record.event === 'playerConnect') budgets.set(id, commandBudget())
      if (record.event === 'playerDisconnect') budgets.delete(id)
      if (record.event === 'playerCommand' && !budgets.get(id)()) continue
      await output(record)
      if (!host || deadline) continue
      let batch
      try {
        const commands = await host.dispatch(record, account)
        check(Array.isArray(commands) && commands.length <= 64)
        batch = commands.map(command => encode(command, sessions))
      } catch (error) {
        console.error('Plugin error', error.message)
        continue
      }
      if (!deadline && batch.length && !child.stdin.write(batch.join('\n') + '\n')) {
        await once(child.stdin, 'drain')
      }
    }
    const [code] = await exit
    check(ready && code === 0)
  } finally {
    consoleInput.close()
    process.stdin.pause()
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
    if (child.exitCode === null && child.signalCode === null) child.kill()
    clearTimeout(deadline)
  }
}
