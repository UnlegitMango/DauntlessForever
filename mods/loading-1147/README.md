# Loading Screens (Dauntless 1.14.7)

Your own pictures on two screens: the main one (also on the login screen) and the one on the way to Ramsgate. A screen
without a picture keeps the original.

Choose a picture or drop one on a screen; it is cropped to 16:9, saved by itself and shows from the next start of the game.
While the game runs its file cannot be replaced: the picture is kept and goes in once the game is closed, while the page is
open or the next time it is opened. **Save as a file to share** gives a mod file others can open on this tab, or put into
`Archon\Content\Paks` without these mods.

This is the Dauntless loading screen maker, Copyright (C) 2026 Addison2k and contributors, AGPL-3.0-only, built in as a tab.
The page turns the picture into the game's texture format (`files/bc7.js`), so no picture leaves the PC. `picker.cjs` writes
`zzzzzzzzzzzzzzzzzzz_CustomLoadingScreens_P.pak`, the same file name the maker uses, so a file made with it is taken over.
What is chosen is kept in `data\loading1147` of the server files. `files/textures.json` holds the headers of the two
textures, no artwork. Not yet tried in a running game from here.
