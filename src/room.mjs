import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'

export function check(ok) {
  if (!ok) throw new Error('Invalid or rejected command')
}
export function int(n, max, min = 0) {
  check(Number.isSafeInteger(n) && n >= min && n <= max)
  return n
}
export function text(s, max) {
  check(typeof s === 'string' && s.trim() && s.isWellFormed() &&
    !/[\u0000-\u001f\u007f]/u.test(s) && Buffer.byteLength(s) <= max)
  return s
}

function fields(r) {
  switch (r.command) {
    case 'connect': text(r.name, 64); return []
    case 'disconnect': case 'release': case 'respawn': return []
    case 'damage': return [Math.min(100, int(r.amount, 0xffffffff, 1))]
    case 'setHealth': return [int(r.health, 100)]
    case 'claim': return [int(r.entity, Number.MAX_SAFE_INTEGER, 1), int(r.seat, 7)]
    case 'move':
      check(Array.isArray(r.position) && r.position.length === 3 && r.position.every(Number.isFinite))
      return [int(r.seq, 0xffffffff), ...r.position]
    default: throw new Error('Unknown command')
  }
}

export function createRoom(game, adapter) {
  const worker = spawn(fileURLToPath(new URL('../out/world.exe', import.meta.url)), ['40'],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] })
  const lines = createInterface({ input: worker.stdout })[Symbol.asyncIterator]()
  let closing = false
  worker.on('error', () => {
    throw new Error('Cannot start out/world.exe. Build the worker with build.cmd first.')
  })
  worker.on('exit', () => {
    if (!closing) throw new Error('Authority worker stopped unexpectedly')
  })
  worker.stdin.write('snapshot\n')
  const ready = lines.next().then(({ done, value }) => {
    check(!done && JSON.parse(value).ok)
  })
  let revision = 0
  let players = []
  const snapshot = () => ({ v: 1, snapshot: true, game, revision, players })
  const find = id => players.find(p => p.id === id)

  // The caller serializes requests, including plugin responses and socket teardown.
  async function apply(r) {
    await ready
    check(r?.v === 1 && (r.game === undefined || r.game === game))
    if (r.command === 'snapshot') return snapshot()
    const id = int(r.id, 15)
    const before = find(id)
    if (r.command === 'sendMessage') {
      check(before)
      return { v: 1, message: text(r.message, 256), id }
    }
    if (r.command === 'extension') {
      check(before && adapter && r.game === game)
      const next = adapter(r, before)
      if (!next) return
      players = players.map(p => p.id === id ? next : p)
    } else {
      const args = fields(r)
      worker.stdin.write([r.command, id, ...args].join(' ') + '\n')
      const result = await lines.next()
      if (result.done) throw new Error('Worker stopped')
      const state = JSON.parse(result.value)
      check(state.ok)
      players = state.players.map(p => ({ ...(find(p.id) ?? { name: r.name }), ...p }))
    }
    const after = find(id)
    if (JSON.stringify(before) === JSON.stringify(after)) return
    ++revision
    const event = !after ? 'playerDisconnect' : !before ? 'playerConnect' :
      before.health && !after.health ? 'playerDeath' : 'playerUpdate'
    return { v: 1, event, game, player: after ?? before }
  }
  return { ready, apply, snapshot, find, close() {
    closing = true
    worker.stdin.end()
  } }
}
