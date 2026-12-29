# Sunlight

A simple launcher for Dauntless 1.14.7 and 1.6.2. Play solo, host for friends, or join a friend.

**Credit: [Addison2k](https://github.com/addison2k/DauntlessForever).** Sunlight is a fork of Dauntless Forever. The game
servers, the set-up and the code that downloads and starts the game are Addison2k's work. Sunlight is a separate
project and is not endorsed by Dauntless Forever.

## Playing

1. Choose a name, choose 1.14.7 or 1.6.2 at the top, and press **Download**. The game comes straight from Epic's servers.
   If you already have it, choose **Use a game folder I already have**.
2. **Play solo** runs everything on your PC.
3. **Host for friends** does the same and gives you a join code. Windows asks for permission once, to open the game's
   ports. They close again when you stop.
4. **Join friend** takes that code. Your Slayer travels with you and comes home when you close the game.

In 1.14.7, finish character creation and the tutorial in solo before you join someone.

### Friends who are not in your house

Hosting works on your home network. For friends elsewhere, everyone installs [Tailscale](https://tailscale.com/download)
and the host shares their PC with them there. Then pick the Tailscale address before you press Host. Radmin VPN and
Hamachi do not work with 1.14.7: its backend only accepts private network addresses.

Sunlight does not use the Dauntless Forever relays, friends list or Infinite.

### Where things are

`%LOCALAPPDATA%\Sunlight` holds the settings, the logs and each version's save (`versions\<version>\data`). A Slayer from
Dauntless Forever stays in that launcher and is not changed. Do not run both launchers at the same time: they use the
same ports.

## Building

Needs Windows and Node.js 22.

```
npm ci
npm test
npm run dist
```

The installer and the zip land in `dist`. GitHub can build them too: Actions > Build Sunlight > Run workflow.

`npm start` runs it from source. `DL_MOCK=1` pretends the game is installed, so the window can be tried on any system.

The new code is in `src/sunlight` and `resources/sunlight`. The original launcher's window is still in `src/renderer` but
is not built. Its readme is in [docs](docs/dauntless-forever-readme.md).

## Licence

AGPL-3.0-only, like the original. See [NOTICE.txt](NOTICE.txt). If you share a changed version, share its source too and
keep the credits. Dauntless belongs to its owners; this is an unofficial fan project and contains no game files.
