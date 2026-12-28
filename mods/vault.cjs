// Dauntless Forever - where the settings of these mods are kept for good
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// In dauntless-mods-1147 next to the launcher's own settings: outside this folder (a new version is unzipped somewhere else)
// and outside the server files (the launcher can replace those).
'use strict';
const fs = require('fs'), path = require('path');
const dirOf = (root) => path.basename(path.dirname(root)) === 'versions' ? path.resolve(root, '..', '..', 'dauntless-mods-1147') : path.join(root, 'data', 'dauntless-mods-1147');
const get = (root, name) => { try { return fs.readFileSync(path.join(dirOf(root), name)); } catch { return null; } };
function put(root, name, data) {
  const f = path.join(dirOf(root), name), b = Buffer.from(data), old = get(root, name); if (old && old.equals(b)) return;
  fs.mkdirSync(dirOf(root), { recursive: true }); fs.writeFileSync(f + '.tmp', b); fs.renameSync(f + '.tmp', f);
}
const drop = (root, name) => { fs.rmSync(path.join(dirOf(root), name), { force: true }); try { fs.rmdirSync(dirOf(root)); } catch { } };
// Copies of the other tabs' settings and of the key, which live in the server files.
const COPIES = { 'key.txt': 'mods-key.txt', 'heroic.json': 'heroic1147/config.json', 'trials.json': 'trials1147/config.json', 'gauntlet.json': 'gauntlet1147/config.json' };
function copy(root, removed = false) {     // after a change. Only removing a mod removes its copy; the key always stays
  for (const [n, f] of Object.entries(COPIES)) try { put(root, n, fs.readFileSync(path.join(root, 'data', f))); } catch (e) { if (e.code !== 'ENOENT') console.log('Settings copy: ' + e.message); else if (removed && n !== 'key.txt') drop(root, n); }
}
function restore(root) {  // when the page opens: what is gone from the server files comes back. Then what is there is copied.
  for (const [n, f] of Object.entries(COPIES)) {
    const to = path.join(root, 'data', f), b = get(root, n); if (!b || fs.existsSync(to)) continue;
    try { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, b); console.log('Settings put back: ' + f); } catch (e) { console.log(e.message); }
  }
  copy(root);
}
module.exports = { dirOf, get, put, drop, copy, restore };
