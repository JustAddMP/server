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
port from the first JSON line. The service binds to 127.0.0.1 and supports 16
players. Use the [SDK](https://github.com/JustAddMP/sdk) client with the same
game ID and port. With a sibling SDK checkout, try the welcome script.

```powershell
node server.mjs --game mafia-de --port 0 --plugin ../sdk/examples/welcome.mjs --sdk ../sdk/src/index.mjs
```

Plugins run as trusted code with the server process's permissions. Keep the
TCP service local. The optional account token travels in plaintext over loopback.

## Host a persistent gamemode

Use Node.js 22.13 or later and check out the [SDK](https://github.com/JustAddMP/sdk)
alongside this repository. The following PowerShell session creates an account
named `operator` and starts the roleplay resource. Run the account creation
command only once. It prints a private token. Keep the registry and the token
outside the checkout and limit access to the server operator.

```powershell
$env:JUSTADDMP_ACCOUNTS = Join-Path $HOME justaddmp.accounts
node src/accounts.mjs $env:JUSTADDMP_ACCOUNTS operator
node server.mjs --game mafia-de --port 0 --resource ../sdk/examples/roleplay.mjs --sdk ../sdk/src/index.mjs --database "$HOME/justaddmp.sqlite" --admin operator --watch
```

Add `--native .\MafiaServer.exe` to start a matching native UDP server instead.
The native server reads the same registry. Connect with the registered account
name and use its token as the session password. For TCP, set `token` on the
SDK client's `connect` options. A display name alone cannot grant access.
Unverified guests get temporary profiles that disappear on disconnect.
Without `--database`, all data is in memory and disappears at shutdown.

Repeat `--admin` for additional verified operators and `--resource` to combine
scripts. For narrower access, use `--allow ACCOUNT=PERMISSION` once per grant.
For example, this configuration allows a verified helper to check player
health, role and balance with `/inspect ID` and heal with `/heal ID`.

```powershell
node server.mjs --game mafia-de --port 0 --resource ../sdk/examples/roleplay.mjs --resource ../sdk/examples/freeroam.mjs --sdk ../sdk/src/index.mjs --allow helper=players.inspect --allow helper=players.heal --watch
```

These grants follow the account across connections. A guest using the same
display name receives no grant. The reserved `admin` permission requires
`--admin`. Only operators can use `/role`, `/grant` and `/revoke ID ITEM COUNT`.
Use `/whoami` to check your slot and account mode. A freeroam moderator with
`world.notice` can use `/notice TEXT` or `/notice --clear`. Roleplay players
can trade with `/give ID bandage COUNT` within the same account mode.

For plain event handlers, use `--plugin path/to/plugin.mjs` separately.
Both plugin and resource modes support `--watch` on the native and TCP hosts.
Edit a JavaScript entry point or recompile a TypeScript entry point to update
handlers between events. Failed setup keeps the previous handlers active.
Imports below the entry point remain in Node's module cache. Scripts run as
trusted code. Register cleanup with `server.onDispose(fn)` and type `stop`
on stdin for a clean shutdown. The wrapper routes console logs to stderr.
Reserve stdout for server records.

Try `/help`, `/balance`, `/buy bandage` and `/inventory`. An operator can assign
a medic with `/role 1 medic` or grant a weapon with `/grant 1 p_mast_a_v1`.
Player 1 can then use `/equip p_mast_a_v1`. Roleplay checks inventory before
requesting a weapon. The game adapter decides how to apply the request.
The script bridge allows eight commands in a burst and refills four per
second per connection. The native server may apply stricter limits.

## Run the native Mafia DE server

Use a matching `MafiaServer.exe` from the [Mafia DE project](https://github.com/JustAddMP/MafiaDE/tree/main/standalone). This mode starts
the UDP server directly and skips the local room worker. The executable
inherits the current working directory. Slot 0 is reserved for the authority,
leaving guest slots 1 through 7 with the matching eight-slot build.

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
| `player.extension('equipWeapon', 'p_mast_a_v1')` | `weapon 1 20 p_mast_a_v1` |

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
{"v":1,"command":"command","text":"/balance"}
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
