// Sunlight - a launcher for Dauntless
// Copyright (C) 2026 the Sunlight authors. Licence: AGPL-3.0-only.
// Uses the download, set-up and play code of Dauntless Forever, Copyright (C) 2026 Addison2k.
// boot.js - the first file that runs. Sunlight keeps its saves and settings in its own folder, so it has to say where
// that is before any of the shared code (src/main/paths.js) is loaded.
'use strict';
const path = require('path');
const { app } = require('electron');

if (!process.env.DL_DATA_DIR) {
  const base = (process.platform === 'win32' && process.env.LOCALAPPDATA) || app.getPath('appData');
  process.env.DL_DATA_DIR = path.join(base, 'Sunlight');
}
app.setPath('userData', path.join(process.env.DL_DATA_DIR, 'window'));

if (!app.requestSingleInstanceLock()) app.exit(0);
else require('./main.js');
