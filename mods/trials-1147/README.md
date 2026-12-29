# Trials mod (Dauntless 1.14.7)

- **Pick the behemoth** of the Dauntless Trial: any of 87, not only the 22 of the Trials rotation.
- **Behemoth power:** 650 for every behemoth, unless you type another number.
- Normal Trials are left as the game has them.
- **Pick the modifiers:** a behemoth of the Trials rotation brings the modifiers of its own Trial, any other one gets this
  week's. Or choose up to four yourself, with or without self-revives.
- **Times with milliseconds** (off until you tick it): the timer shows 03:27.45 instead of 03:27 during a Trial and the
  exact time, 03:27.456, after the kill. The "time elapsed" overview and the Trial results after it show the exact time
  too. A personal best from an earlier Trial keeps whole seconds, the game does not say more. Counts from the next game
  start. Not yet seen in a running game. This is the TrialTimer1147 mod, built in; its own installer is not needed. If you did install that one, take it
  out with its own `UNINSTALL.bat`, or the timer keeps showing hundredths whatever you choose here.

Confirmed in a running game: the mod works and loads the picked behemoth. Known: with Agarus, the behemoth picture in the
top right stayed empty (cause not found yet; the game's own data for it looks complete).

## Use

1. Keep this whole folder together and double-click `TRIALS.bat`. A page opens in your browser.
2. If the page says "Keep my server files" is off, press **Turn it on**. While it is off, the launcher takes the mod out
   again every time it starts.
3. Choose. It saves by itself. The first time, close the game and press Play again.
4. Start this week's Trial on Dauntless.

Later changes count from the next Trial, without a restart. **Remove mod** on the page, or `UNINSTALL.bat` (close the game
first), takes everything out again. Do that before running the launcher's set-up or repair for 1.14.7.

**Last Trial** on the page says whether the hunt server loaded your choices. **Make a report** writes `TRIALS REPORT.txt`
into this folder (your Windows user name is cut out).

## Good to know

- The game gives a behemoth the Trial's power only if the name in its table matches the behemoth. 17 of the picks (nearly
  all Heroic versions) report another name and used to fight with a power of their own (often 140 to 420). Fixed; the
  power itself has not been measured in a running game yet.
- The modifier list at the top during the fight follows what the hunt server really uses, also after a change in Ramsgate:
  the mod leaves empty files with the modifiers' names in `Paks\TrialsMod1147`, and the changed list looks for them (see
  `source/trial-modifiers-1147.cjs`; not yet confirmed in a running game). The Trials screen in Ramsgate still shows what
  was saved when you pressed Play. People who join you see this week's.
- It works for Trials your own PC hosts, for everyone in them. Infinite and other people's hosts are not affected.
- A behemoth picked here wins over the launcher's "Trial boss" Game Rule.
- Behemoths outside the "Trials" tab were never made for this arena. Escalation bosses are the most likely to misbehave.
- Some modifiers need a certain kind of behemoth and do nothing with others. "Extra behemoths" are unfinished in the game.
- During a Trial there is a `zzzzzzzzzzzzzzzz_Trials1147_..._P.pak` in the game's `Archon\Content\Paks`. It goes away two
  minutes after the hunt or when the game closes. If one is ever left, the next Play or `UNINSTALL.bat` takes it out.

## How it works

`picker.cjs` copies `files/` to `data\trials1147` in the 1.14.7 server files and adds two lines to
`backend\recorder-1147.js`. When a Trial starts, `trials1147.js` changes the behemoth (`MonsterClass`) in the hunt server's
address and writes a small pak with that Trial's behemoth and modifiers to the game's `Archon\Content\Paks`. No file of the
game is changed. A pak with the same choices is also there when the game starts, for its own screens. The Heroic Escalation mod works the same way with files of its own; both can be installed.

`files/tables.bin` holds the two unmodified 1.14.7 tables the paks are made from (`arena_hard_matchmaker_hunts_new`,
`arena_elite_matchmaker_hunts_new`). `files/catalog.json` holds names and texts read from the game; `icons/` holds the
behemoth pictures of the settings page. `files/timer.bin` holds three
of the game's widgets (the timer, the overview and the rows of the Trial results), as they are and with milliseconds, made with `source/trial-timer-1147.cjs`. All of these belong to the game's owners. The code is AGPL-3.0-only, like the rest
of Dauntless Forever.
