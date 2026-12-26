# Gauntlet mod (Dauntless 1.14.7)

- **Pick any level of any season:** 700 (season 1), 800 (2 and 3) or 688 (4 and 5). Change its HP, damage, threat, time,
  modifiers, arenas and behemoths. Only that level changes, and **Back to the original** undoes it.
- **Always start this level:** the level you picked starts, whichever one you click in the game. Or open all levels.
- **My own:** a sixth season of up to 50 levels of yours. "Copy to My own" on any level puts it there. After your last level
  the list starts again, in cycles with their own HP multiplier, damage, threat, time and modifiers (under "More settings").
- **HP multiplier for every level** (under "More settings"): one number on top of everything.

Tested so far: the files, the backend and the settings page. Not yet confirmed in a running game: everything the game does
with them.

## Use

1. Keep this whole folder together and double-click `GAUNTLET.bat`. A page opens in your browser.
2. If the page says "Keep my server files" is off, press **Turn it on**. While it is off, the launcher takes the mod out
   again every time it starts.
3. Pick a season and a level, change it. It saves by itself. The first time, close the game and press Play again.
4. Start a Gauntlet level from the hunt screen.

**Remove mod** on the page, or `UNINSTALL.bat` (close the game first), takes everything out again. Do that before running
the launcher's set-up or repair for 1.14.7.

**Did it work?** at the bottom of the page says whether the hunt server loaded your level. **Make a report** writes
`GAUNTLET REPORT.txt` into this folder (your Windows user name is cut out).

## What counts when

| Change | The fight | The Gauntlet map and level details |
| --- | --- | --- |
| Another season | next Gauntlet | after the next loading screen |
| Your own levels and cycles | next Gauntlet | after the next game start |
| A changed level of season 1 to 5 | next Gauntlet | still shows the original |
| HP multiplier for every level | next Gauntlet | not shown |

If the map still shows the season from before, the level you pick is played in the new season, at most as far as you have
opened it there.

## Good to know

- It works for Gauntlets your own PC hosts, for everyone in them. Infinite and other people's hosts are not affected.
  People who join you do not see your own levels on their map.
- Your own season is "Season 6" in the game. All levels in your list are open from the start.
- "All levels open" is only a door: a level counts as completed when you win it. Removing the mod keeps the
  progress of season 5; the launcher does not use that of the others.
- The HP multipliers change a behemoth's core health. A level's own health, its cycle's and the one for every behemoth are
  multiplied with each other. "Stonehide" doubles the health once more, by itself.
- Cycles taken from a season bring their health and damage, not their small changes to parts, stagger and elements.
- Two rounds in a row never use the same arena, because the game's own levels never do: the first round can be anywhere,
  each later one in the two arenas the round before did not use. Changing a round moves the next one if they clash.
- The game's own levels have five rounds and behemoth levels 10 to 24. Other numbers, escalation bosses, and behemoths
  outside the "Gauntlet" tab are untested. Some modifiers need a certain kind of behemoth and do nothing with others.
- During a Gauntlet there is a `zzzzzzzzzzzzzzzz_Gauntlet1147_..._P.pak` in the game's `Archon\Content\Paks`. It goes away
  two minutes after the hunt or when the game closes. If one is ever left, the next Play or `UNINSTALL.bat` takes it out.

## How it works

`picker.cjs` copies `files/` to `data\gauntlet1147` in the 1.14.7 server files and adds two lines to
`backend\recorder-1147.js`. `gauntlet1147.js` then answers the game's Gauntlet questions (season, progress) for the chosen
season. Your own levels are a sixth season in tables of their own; the five of the game stay as they are. When the game
starts it gets a small pak with all your levels, and when one of them is played, the hunt server gets one with exactly that
level in the game's `Archon\Content\Paks`. No file of the game is changed. The Heroic Escalation and Trials mods work the
same way with files of their own; all three can be installed.

A changed level of the game's own seasons, or one with the HP multiplier for every level, is played the same way: the hunt
server gets that one level.

The game only scales behemoths from the second time through a season. So that your first level can have its own scaling, the
hunt server's pak also holds the Gauntlet game mode with two numbers changed; for the game's own seasons it is the original.

`files/tables.bin` holds the 1.14.7 tables the paks are made from: the list of seasons with a sixth one added, season 5's
levels and tuning and the behemoth tuning presets under new names, and the unmodified Gauntlet game mode.
`files/catalog.json` holds names, texts and the five seasons' levels read from the game; `icons/` holds the behemoth
pictures of the settings page. All of these belong to the game's owners. The code is AGPL-3.0-only, like the rest of
Dauntless Forever.
