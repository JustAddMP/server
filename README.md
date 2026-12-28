# JustAddMP Server

Experimental standalone authority service for game adapters. Each process owns one
game world. The C++ worker shares the player, health, movement and exclusive seat
rules in [Core](https://github.com/JustAddMP/core/tree/feat/multiplayer-first).

Build the worker on Windows with Visual Studio C++ Build Tools using
`git submodule update --init` followed by `build.cmd`. No game files are required.
The standalone adapter protocol is separate from the embedded co-op game protocol.
