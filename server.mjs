import { Console } from 'node:console'
import { createInterface } from 'node:readline'
import { createServer } from 'node:net'
import { parseArgs } from 'node:util'
import { pathToFileURL } from 'node:url'
import { once } from 'node:events'
import { createRoom, check, text } from './src/room.mjs'
import { accountFor } from './src/accounts.mjs'
import { commandBudget } from './src/budget.mjs'
import { runNative } from './src/native.mjs'

const { values: { game, stdio, port, plugin, sdk, native, lan, pvp, resource, database, admin, allow, watch } } = parseArgs({ options: {
  resource: { type: 'string', multiple: true }, admin: { type: 'string', multiple: true },
  allow: { type: 'string', multiple: true }, database: { type: 'string' }, watch: { type: 'boolean' },
  native: { type: 'string' }, lan: { type: 'boolean' }, pvp: { type: 'boolean' },
  game: { type: 'string' }, stdio: { type: 'boolean' }, port: { type: 'string' },
  plugin: { type: 'string' }, sdk: { type: 'string' }
} })
check(typeof game === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(game))
check(stdio ? port === undefined && !plugin : /^\d{1,5}$/.test(port) && Number(port) <= 65535)
check(native === undefined ? !lan && !pvp : native.trim() && !stdio && game === 'mafia-de')
check(resource ? plugin === undefined && !stdio : !admin && !allow && database === undefined)
check(!watch || resource || plugin)
check(plugin === undefined || plugin.trim())
const grants = (allow ?? []).map(value => {
  const [account, permission, ...rest] = value.split('=')
  check(!rest.length && /^[A-Za-z0-9_-]{1,32}$/.test(account) && permission && permission !== 'admin')
  return { account, permission }
})
// Script logs, including module initialization and reloads, must not corrupt
// machine-readable server records on stdout.
if (plugin || resource) globalThis.console = new Console(process.stderr, process.stderr)
const api = (plugin || resource) && await import(sdk ? pathToFileURL(sdk) : '@justaddmp/sdk')
const host = resource
  ? await api.createPlatform({ game, resources: resource, database, admins: admin, grants, watch })
  : plugin && await api.createPluginHost({ game, plugin, watch })

async function* frames(stream) {
  let tail = ''
  stream.setEncoding('utf8')
  for await (const chunk of stream) {
    const parts = (tail + chunk).split('\n')
    tail = parts.pop()
    for (const line of parts) {
      check(line.length <= 4096)
      if (line.trim()) yield line
    }
    check(tail.length <= 4096)
  }
  if (tail.trim()) yield tail
}

const line = record => JSON.stringify(record) + '\n'
async function output(record) {
  if (!process.stdout.write(line(record))) await once(process.stdout, 'drain')
}
const room = native ? null : createRoom(game, game === 'mafia-de' ? (await import('./games/mafia-de.mjs')).extend : null)
await room?.ready
if (native) {
  try { await runNative({ native, game, port: Number(port), lan, pvp, host, frames, output }) }
  finally { await host?.close?.() }
} else if (stdio) {
  try {
    for await (const raw of frames(process.stdin)) {
      try {
        const record = await room.apply(JSON.parse(raw))
        if (record) await output(record)
      } catch {
        await output({ v: 1, error: 'Rejected command' })
      }
      await output({ v: 1, done: true })
    }
  } finally { room.close() }
} else {
  const clients = new Map()
  let pending = Promise.resolve()
  function serialize(fn) {
    const next = pending.then(fn)
    pending = next.catch(() => {})
    return next
  }
  function send(socket, record) {
    if (!socket?.writable) return
    if (socket.writableLength > 65536) socket.destroy()
    else socket.write(line(record))
  }
  async function publish(event, account) {
    if (host && event) {
      const queue = [event]
      for (let i = 0; i < queue.length; ++i) {
        try {
          for (const command of await host.dispatch(queue[i], i === 0 ? account : undefined)) {
            check(queue.length < 64)
            const result = await room.apply(command)
            if (result?.event) queue.push(result)
            if (result?.message) send(clients.get(result.id), result)
          }
        } catch (error) { console.error('Plugin error', error.message) }
      }
    }
    for (const socket of clients.values()) send(socket, room.snapshot())
  }
  const connections = new Set()
  let stopping = false
  const server = createServer(async socket => {
    if (stopping) return socket.destroy()
    connections.add(socket)
    const allowCommand = commandBudget()
    socket.setNoDelay(true)
    socket.setTimeout(10000, () => socket.destroy())
    socket.on('error', () => socket.destroy())
    let id
    async function leave() {
      if (id === undefined) return
      const slot = id
      clients.delete(slot)
      id = undefined
      await publish(await room.apply({ v: 1, command: 'disconnect', id: slot }))
    }
    let tokens = 120, last = performance.now()
    try {
      for await (const raw of frames(socket)) {
        const now = performance.now()
        tokens = Math.min(120, tokens + (now - last) * 0.12) - 1
        last = now
        if (tokens < 0) break
        const stop = await serialize(async () => {
          try {
            const r = JSON.parse(raw)
            check(r?.v === 1 && r.id === undefined && (r.game === undefined || r.game === game))
            if (id === undefined) {
              check(r.command === 'connect' && r.game === game)
              const slot = Array.from({ length: 16 }, (_, i) => i).find(i => !clients.has(i))
              check(slot !== undefined)
              const account = accountFor({ game }, r.token)
              const event = await room.apply({ v: 1, command: 'connect', name: r.name, id: slot })
              id = slot
              clients.set(id, socket)
              socket.setTimeout(0)
              send(socket, { v: 1, accepted: true, id, game })
              await publish(event, account)
            } else if (r.command === 'disconnect') {
              await leave()
              return true
            } else if (r.command === 'snapshot') send(socket, room.snapshot())
            else if (r.command === 'command') {
              check(host && allowCommand())
              await publish({ v: 1, game, event: 'playerCommand', player: { id }, text: text(r.text, 256) })
            } else {
              check(['move', 'claim', 'release'].includes(r.command))
              await publish(await room.apply({ ...r, id }))
            }
          } catch {
            send(socket, { v: 1, error: 'Rejected command' })
            if (id === undefined) return true
            send(socket, room.snapshot())
          }
        })
        if (stop) { socket.end(); break }
      }
    } catch { socket.destroy() }
    finally {
      try { await serialize(leave) }
      finally {
        connections.delete(socket)
        if (stopping && !connections.size) await finish()
      }
    }
  })
  const input = createInterface({ input: process.stdin, terminal: false })
  async function finish() {
    try { await host?.close?.() }
    finally { room.close() }
  }
  async function stop() {
    if (stopping) return
    stopping = true
    input.close()
    process.stdin.pause()
    server.close()
    if (!connections.size) await finish()
    else for (const socket of connections) socket.destroy()
  }
  input.on('line', line => {
    if (line.trim() === 'stop') void stop()
    else console.error('Expected stop')
  })
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  server.maxConnections = 16
  server.listen(Number(port), '127.0.0.1', () => output({ v: 1, game, port: server.address().port }))
}
