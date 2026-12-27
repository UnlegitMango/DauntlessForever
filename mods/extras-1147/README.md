# Mods tab (Dauntless 1.14.7)

UE4SS mods with a switch each. They are other people's work. TrialShield and InstaWipe are here as they came; only the
option shown on the page is changed in them. SmartFightOverlay was changed: whole seconds until a gauntlet, escalation or
Trial is over, then the exact time; the OBS page is always on and updated once a second.

| Mod | What it does | Licence |
|---|---|---|
| `SmartFightOverlay` | Damage meter, fight timer, part list, health bar | `dfparts.dll`: AGPL-3.0, its source is in the folder. The rest names none |
| `TrialShield` | Full shield at the start of a Trial | AGPL-3.0-only, source in `native` |
| `InstaWipe` | A key that takes your Slayer down (its script calls itself SelfHealthDepletion) | names none |

Turning a mod on: UE4SS is fetched if it is missing (by the launcher's own `tools/ue4ss.cjs`, from UE4SS's GitHub, with
its checksum checked), the mod's folder is copied to `Archon\Binaries\Win64\ue4ss\Mods`, it is ticked in `mods.txt`, and
Modded mode is turned on for the game and your own servers. Turning a mod off unticks it and leaves Modded mode on, because
other mods may need it. **Remove all** deletes the folders again, but never one you had put there yourself.

It counts from the next start of the game. Not yet tried in a running game from here.
