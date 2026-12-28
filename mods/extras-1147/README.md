# Mods tab (Dauntless 1.14.7)

UE4SS mods with a switch each. They are other people's work. InstaWipe is here as it came; only the
option shown on the page is changed in it. TrialShield gives nothing at the moment a Trial is restarted, only on landing. SmartFightOverlay was changed: whole seconds until a gauntlet, escalation or
Trial is over, then the exact time; the OBS page is always on and updated once a second; its windows and edit mode stay on
the monitor the game is on.

| Mod | What it does | Licence |
|---|---|---|
| `SmartFightOverlay` | Damage meter, fight timer, part list, health bar | `dfparts.dll`: AGPL-3.0, its source is in the folder. The rest names none |
| `TrialShield` | Full shield at the start of a Trial | AGPL-3.0-only, source in `native` |
| `InstaWipe` | A key that takes your own Slayer down (its script calls itself SelfHealthDepletion). Changed: also works in a group, and a press in Ramsgate no longer counts in the next hunt | names none |
| `TrialRestartF6` | Trials and Gauntlet Reset, made by Fadopp: F6 starts a Trial you hunt alone again at once; F4 also skips the arrival scene. In a group, and in Gauntlets, it asks everyone and loads the hunt again | names none |
| `LegacyTempest` | A pak, not a UE4SS mod: Tempest's Storm Dash cooldown back to 4 seconds | names none, build script in the folder |

**Legacy Tempest** is only in the game's `Paks` folder while the launcher's 1.14.7 backend or the game runs. One line in
`backend\recorder-1147.js` puts it there when Play is pressed, and a small helper takes it out when both are closed, so
it is not there in Infinite (`tempest.cjs`, `files/LegacyTempest/tempest1147.js`). After a crash of the whole PC, opening
the mods page or playing solo once takes a leftover out.

A mod of your own that is a pak works the same way: `files/<id>/entry.cjs` with `pak: { name, sha }` (the file's name and
SHA-256), the pak beside it, and optionally `image` for a picture in `pics/`.

Turning a UE4SS mod on: UE4SS is fetched if it is missing (by the launcher's own `tools/ue4ss.cjs`, from UE4SS's GitHub, with
its checksum checked), the mod's folder is copied to `Archon\Binaries\Win64\ue4ss\Mods`, it is ticked in `mods.txt`, and
Modded mode is turned on for the game and your own servers. Turning a mod off unticks it and leaves Modded mode on, because
other mods may need it. **Remove all** deletes the folders again, but never one you had put there yourself.

**Trials and Gauntlet Reset** (made by Fadopp) was changed to fit the others: a shield left from the last attempt is taken away (Trial Shield gives its own
again), escalations are left alone, and its logs stay small. `group.lua` is new: in a group everyone who has the mod has to press F6 within 30 seconds (the others come along), then the hunt server
loads its map again (`RestartGame`) with everyone in it; a Gauntlet played alone does so at once. The press reaches the host's server through a call the game has for its own Retry, sent
with the value it already has, so that nothing else changes. The engine's own call that takes the players along is empty in this game, so the mod sends it. SmartFightOverlay starts its meter, clock and part
list again when a Trial is restarted. It needs two changed bytes in `UE4SS.dll` and `VTableLayout.ini` beside it, as its author's download has them (without the second, no mod can call a function of the game); only the
official 3.0.1 file is changed, and **Remove all** puts it back. Insta Wipe cannot use F4 or F6 while it is on. An untouched
copy of the mod that is already there is taken over.

**Edit overlay** opens the overlay's edit mode in the running game: the page leaves `data\edit-request.txt` in the overlay's
folder, and the overlay takes it away again.

**RAM saving mode** turns off the overlay, the launcher's Trials Quick Retry and, when no other mod needs it, Modded mode
(UE4SS and the launcher's Boss Health Bar). What was on is kept in `data\ram-saving.json` and comes back with the mode off.

It counts from the next start of the game. Not yet tried in a running game from here.

The choices of all tabs are kept in `dauntless-mods-1147`, next to the launcher's own settings (for example `%LOCALAPPDATA%\DauntlessOffline\dauntless-mods-1147`). They survive a new version of these mods, a repair of the server files and a new UE4SS. "Remove all" forgets them.
