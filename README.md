# JustAddMP Server

Experimental standalone authority service for game adapters. Each process owns one
game world. The C++ worker shares the player, health, movement and exclusive seat
rules in [Core](https://github.com/JustAddMP/core/tree/feat/multiplayer-first).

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
