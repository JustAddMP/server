# JustAddMP Server

Experimental standalone authority service for game adapters. Each process owns one
game world. The C++ worker shares the player, health, movement and exclusive seat
rules in [Core](https://github.com/JustAddMP/core).

Build the worker on Windows with Visual Studio C++ Build Tools using
`git submodule update --init` followed by `build.cmd`. No game files are required.
The standalone adapter protocol is separate from the embedded co-op game protocol.

## Run a local room

Use Node.js 22 or newer. Run `node --test` from the server checkout. Start one
process per game with `node server.mjs --game demo --port 0`. Read the assigned
port from the first JSON line. The service binds to 127.0.0.1 and supports four
players. Use the [SDK](https://github.com/JustAddMP/sdk) client with the same
game ID and port. With a sibling SDK checkout, try the welcome script.

```powershell
node server.mjs --game mafia-de --port 0 --plugin ../sdk/examples/welcome.mjs --sdk ../sdk/src/index.mjs
```

Plugins run as trusted code with the server process's permissions. Keep the
service local. It has no public network authentication or encryption.

## Run the native Mafia DE server

Use a matching `MafiaServer.exe` from the [Mafia DE project](https://github.com/JustAddMP/MafiaDE/tree/main/standalone). This mode starts
the UDP server directly and skips the local room worker. The executable
inherits the current working directory. Slot 0 is reserved for the authority,
leaving guest slots 1 through 3.

```powershell
node server.mjs --native .\MafiaServer.exe --game mafia-de --port 0 --plugin ../sdk/examples/welcome.mjs --sdk ../sdk/src/index.mjs
```

Omit both `--plugin` and `--sdk` to run without scripts. The host initializes
the plugin before launching the server. Port 0 requests an available UDP port.
Loopback is the default. Use `--lan` only on a trusted local network.
Player-versus-player damage is off by default. Add `--pvp` to enable it. Connect
with a matching native client. The SDK's TCP client targets local rooms only.
Type `stop` and press Enter to shut down. The wrapper also handles Ctrl+C.

The first stdout line reports the assigned port, for example
`{"v":1,"game":"mafia-de","port":3456}`. Subsequent JSON lines carry SDK events.
Keep reading stdout when piping it to another process. The bridge waits for
output capacity and completes each handler before dispatching the next event.
Keep handlers short and direct script diagnostics to stderr.

Each event includes `player.joinSeq`, the generation of that slot. The bridge
attaches the current generation to every command on the private child pipe so
the authority can reject stale commands after a reconnect. The following table
shows how SDK calls translate for guest 1 with generation 20.

| SDK call | Native input line |
| --- | --- |
| `player.sendMessage('Hi')` | `message 1 20 4869` |
| `player.setHealth(75)` | `health 1 20 75` |
| `player.respawn()` | `respawn 1 20` |
| `player.extension('setOutfit', 'tommy_suit')` | `outfit 1 20 tommy_suit` |

Messages use hexadecimal UTF-8 encoding with a 256-byte plaintext limit.
Health is an integer from 0 to 100. Outfit names use 1 to 64 ASCII letters,
digits, underscores or hyphens. The Mafia DE module checks the alias against
its character catalogue and handles clothing.
With a sibling SDK checkout, `node --test` exercises the bridge using a mock
child process, including slot reuse, bursts of player updates and shutdown.

## Wire examples

TCP uses UTF-8 JSON, one record per line. After the first line, wait for
`accepted` with your assigned ID and a full snapshot before sending input.

```jsonl
{"v":1,"command":"connect","game":"demo","name":"Pilot"}
{"v":1,"command":"move","seq":1,"position":[1,0,0]}
{"v":1,"command":"claim","entity":42,"seat":0}
{"v":1,"command":"release"}
{"v":1,"command":"snapshot"}
{"v":1,"command":"disconnect"}
```

The socket determines your identity. Clients cannot supply player IDs, apply
damage or call script extensions. Every accepted change broadcasts a snapshot.
Rejected input returns an error and correction to its sender. Disconnecting
releases seats. Positions start at the origin and use a 40 units/second budget
with two units of initial credit and a 12-unit cap. Limit requests to 120 per
second and lines to 4096 UTF-16 code units.

## Script and adapter development

`node server.mjs --stdio --game demo` enables trusted commands, including
connect with an explicit slot, damage, setHealth, respawn and sendMessage.
Each input produces zero or more records and a final `{"v":1,"done":true}`.
See the [SDK protocol](https://github.com/JustAddMP/sdk/blob/main/PROTOCOL.md).
Run `npm run integration` in the sibling SDK directory to test both protocols.

A new game can reuse the worker unchanged. Register optional extension handlers
explicitly in server.mjs. The mafia-de example records setOutfit as player
metadata. A game adapter must apply it to a character. The embedded Mafia DE
mod uses Core's native session and its own game rules. It cannot join this TCP
service. The standalone process has no retail physics, AI or mission runtime.
