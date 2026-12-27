# SmartFightOverlay

A damage meter, fight timer, part health list and Behemoth health bar for Dauntless 1.14.7, as a UE4SS mod with a small overlay window.

## What it shows

- **Damage meter.** Damage and DPS for each player, with optional Stagger, Part, Wound and Crit % columns.
  - In the hunting grounds the meter counts one Behemoth at a time. It starts when the game puts you in combat with a Behemoth and resets for the next one.
  - Trials, gauntlets and escalations count the whole run.
- **Fight / hunt timer**, in whole seconds. When a gauntlet, gauntlet with Vitality, escalation or trial is over, it shows the final time with milliseconds. The gauntlet's kill list does the same.
- **Part health list.** Health of each part of the Behemoth you fight. Parts can be hidden; this is saved for each Behemoth and applies in every game mode. With two Behemoths at once (escalations, hunting grounds), the second one gets its own list, on the left of the screen a little below the middle. In edit mode it can be moved like the other windows (saved per game mode); it uses the part list's size.
- **Behemoth health bar.** The bar colour can be changed, and the health left can be shown in %.

## Files

Put these in `Archon\Binaries\Win64\ue4ss\Mods\SmartFightOverlay\`:

| File | What it is |
|---|---|
| `scripts\main.lua` | The UE4SS Lua mod. |
| `meter-overlay.ps1` | The overlay windows (PowerShell / WPF). |
| `obs-meter.html` | Optional: shows the overlay on stream as an OBS Browser Source (see below). |
| `dfparts.dll` | Reads the Behemoth's part health. dfparts.dll is built from Addison2k's loader source with `-DDF_PARTS_ONLY`. |
| `Loader1147-PartsFile-source.zip` | The full source of `dfparts.dll` and how to build it (AGPL-3.0). |
| `LICENSE-AGPL-3.0.txt` | The licence of `dfparts.dll`. |

Then add the line `SmartFightOverlay : 1` to `ue4ss\Mods\mods.txt`.

The mod does not need or include `dxgi.dll` or any other file.

## How it runs

- In the game you play, `main.lua` loads `dfparts.dll` from the mod folder, and `dfparts.dll` starts the overlay:

  ```
  powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -WindowStyle Hidden -File meter-overlay.ps1
  ```

  The overlay closes by itself when the game closes. `-ExecutionPolicy Bypass` applies to this one script only and changes no system setting.
- The local server copies of the game (the ones Dauntless 1.14.7 starts for each map) also run `main.lua`. They hold the true Behemoth health and damage numbers, so the meter reads them from there. They don't load `dfparts.dll` and don't start an overlay.
- All of the mod's Lua runs on the game thread: in its hooks and, four times a second, from the Slayers' tick, which also writes the meter file. UE4SS 3.0.1 crashes ("lock not owned") when one mod's Lua runs on two threads at once, so nothing heavy runs in a background loop. F3 only sets a flag; the reset happens on the next tick.
- The mod makes no network connections. It reads and writes only the files listed below, all inside its own folder.

## Files it writes

Everything goes in `SmartFightOverlay\data\`. The folder is created on first start and can be deleted at any time.

| File | Contents |
|---|---|
| `meter-<id>.json` | The current meter, one file per running game copy. Old files are deleted automatically. |
| `copies.txt` | The game copies that are running, used to clean up old meter files. |
| `bossparts.txt` | Part health, from `dfparts.dll`. |
| `breaks.txt`, `gauntlet-time.txt`, `gauntlet-info.txt`, `me.txt` | Passed between the game copies. |
| `overlay-settings.txt` | Your settings: window positions and sizes, columns, hidden parts, bar colour. |
| `edit-request.txt` | Only for a moment: the settings page asks for edit mode. |
| `meter-debug.txt`, `dfparts.log` | Short logs, for bug reports. |

Optional files you can add to the mod folder:

- `places.txt`: map names, one per line (`code = Name`).
- `behemoths.txt`: Behemoth names, one per line (`code = Name`).

## Showing it on stream (OBS)

There is nothing to switch on in the overlay.

1. In OBS, add a **Browser Source**. Tick **Local file** and click **Browse**, then pick `obs-meter.html` in the `SmartFightOverlay` mod folder.
2. Set the source's **Width** and **Height** to your screen size (for example 1920 and 1080), then fit it over your canvas (right-click the source, Transform, Fit to screen).

The meter, part list and health bar then appear on stream where they are on your screen, also with Game Capture. They show and hide as on screen and are left out while edit mode is on. To use only one of them, crop the source (Alt + drag its edges).

Everything on stream is updated once a second. While a window shows, the overlay writes `data\obs.json` (the windows as pictures, and where they are) once a second; with nothing on the screen it writes nothing. Files `obs-*.png` left by v2.8 / v2.9 can be deleted.

## Controls

The windows never take a click: clicks always go through to the game, even where a window covers a game button (Retry, menus). To move, size or set them up, turn on edit mode.

| Input | Does |
|---|---|
| Ctrl+Shift+E, or **Edit overlay** on the mods' settings page | Edit mode on / off: the game's monitor dims, the game lets go of the mouse and all three windows show. Esc or Done also ends it. |
| Drag a window (edit mode) | Move it |
| Mouse wheel over a window (edit mode) | Make it bigger or smaller |
| Right-click the damage meter (edit mode) | Settings: which windows and columns show in each game mode |
| Right-click the part list (edit mode) | Hide or show parts of this Behemoth |
| Right-click the health bar (edit mode) | Bar colour, health left in % |
| Mode tiles (edit mode, in Ramsgate) | Click Hunts / Escalations / Gauntlets / Trials to place that mode's layout |
| Ctrl+Shift+O | Open or close the settings (turns on edit mode) |
| Ctrl+Shift+P | Choose parts with the keyboard. Then Ctrl+Shift+Up/Down and Enter, or Ctrl+Shift+1…9/0. |
| Ctrl+Shift+Q | Close the overlay |
| F3 (in game) | Reset the meter |

Positions and sizes are saved separately for hunts, escalations, gauntlets and trials (gauntlets with Vitality use the gauntlet layout): move a window while you are in that mode. Until you do, each mode starts with a preset layout (bottom right), scaled to your screen size.

With more than one monitor, the windows, edit mode and the settings are always on the monitor Dauntless is on. Move the game to another monitor and they follow within a second or so.

Any screen size works. A window saved at a spot that is off your screen (for example settings copied from a bigger monitor) is moved onto it.

By default all Skarns hide their armour plates, Quillshots their quills and Kharabaks their tail gem. You can show any of these again from the part list menu.
