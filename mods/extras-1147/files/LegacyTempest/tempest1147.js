// Dauntless Forever - puts a pak (Legacy Tempest, or the one named in pak.json beside this file) into the game for solo and
// hosted play only
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// The launcher's 1.14.7 backend loads this file when Play is pressed, before the game starts. A small helper takes the pak
// out again once the backend and the game are closed. Infinite has a backend of its own, so the pak is never there.
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { spawn } = require('child_process');
let own = {}; try { own = JSON.parse(fs.readFileSync(path.join(__dirname, 'pak.json'), 'utf8')); } catch { }
const HERE = __dirname, TITLE = own.title || 'Legacy Tempest', SESSION = path.join(HERE, 'session.txt');
const forever = () => process.env.DF_VER === 'forever' || /[\\/]versions[\\/]forever[\\/]/i.test(HERE);
function helper(pak) {   // where a pak goes, whose file is there, and taking it out
  const NAME = pak ? pak.name : 'zzzzzzzzzzzzzzzz_LegacyTempest1147_P.pak', SHA = pak ? pak.sha : 'f33e60a35d056875d76b9bf720ad3a9b317c0d274f35751af0838031b6259fde';
  function pakOf(root) {
    let g = ''; try { g = JSON.parse(fs.readFileSync(path.join(root, 'config.json'), 'utf8').replace(/^\uFEFF/, '')).GameDir; } catch { }
    const d = g && path.join(g, 'Archon', 'Content', 'Paks'); if (!d || !fs.existsSync(d)) throw new Error('the game folder was not found (GameDir in config.json)');
    return path.join(d, NAME);
  }
  // 'none', 'ours' (this very pak, also when the player put it there), 'before' (another look of the same mod, listed in
  // pak.json), 'other' (another file under that name: never touched)
  const BEFORE = (pak && pak.others) || [];
  function look(f) {
    let b; try { b = fs.readFileSync(f); } catch (e) { return e.code === 'ENOENT' ? 'none' : 'other'; }
    const h = crypto.createHash('sha256').update(b).digest('hex'); return h === SHA ? 'ours' : BEFORE.includes(h) ? 'before' : 'other';
  }
  // Takes the pak out. false = the game still has it open.
  function sweep(root) { const f = pakOf(root); if (!['ours', 'before'].includes(look(f))) return true; try { fs.rmSync(f, { force: true }); return true; } catch { return false; } }
  return { NAME, pakOf, look, sweep };
}
const { NAME, pakOf, look, sweep } = helper(own.name && own);
function place(root) {
  const f = pakOf(root), l = look(f); if (l === 'ours') return; if (l === 'other') throw new Error('there is another ' + NAME + ' in the Paks folder');
  try { fs.copyFileSync(path.join(HERE, NAME), f + '.tmp'); fs.renameSync(f + '.tmp', f); } catch (e) { fs.rmSync(f + '.tmp', { force: true }); throw new Error('the game\'s Paks folder cannot be written: ' + e.code); }
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
function tidy(root, pid, every = 1000) {
  const go = () => {
    let s = ''; try { s = fs.readFileSync(SESSION, 'utf8'); } catch { }
    if (s && s !== String(pid)) return;                    // Play was pressed again: that session has a helper of its own
    if (!alive(pid)) try { if (sweep(root)) return; } catch { return; }
    setTimeout(go, every);
  };
  go();
}
function start(root) {
  if (forever()) return;
  if (!require('./key.cjs').unlocked(root)) { sweep(root); return console.log(TITLE + ': no key for this PC, so it does nothing'); }
  fs.writeFileSync(SESSION, String(process.pid)); place(root);
  // through a second process, so that closing the game's processes does not take the helper along
  spawn(process.execPath, [__filename, '--tidy-start', root, String(process.pid)], { detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }).on('error', () => { }).unref();
  console.log(TITLE + ': on for this session');
}
if (require.main === module) {
  const [mode, root, pid] = process.argv.slice(2);
  if (mode === '--tidy-start') spawn(process.execPath, [__filename, '--tidy', root, pid], { detached: true, stdio: 'ignore', windowsHide: true, env: process.env }).unref();
  else if (mode === '--tidy') tidy(root, Number(pid));
}
module.exports = { start, sweep, look, pakOf, tidy, NAME, helper };
