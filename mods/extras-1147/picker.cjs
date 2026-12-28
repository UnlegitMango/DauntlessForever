// Dauntless Forever - the Mods tab: UE4SS mods for Dauntless 1.14.7 that can be switched on and off
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// The mods in files/ are other people's work; see README.md. Everything that has to do with UE4SS itself is left to the
// launcher's own tools/ue4ss.cjs: getting it, Modded mode, and which mods are ticked.
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { execFile } = require('child_process');
const KEY = require('../key.cjs'), TEMPEST = require('./tempest.cjs');
const FILES = path.join(__dirname, 'files'), MARKER = 'dauntless-mods.txt';
const KEYS = ['F1', 'F2', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11'];   // F3 resets the damage meter
// group: the folder on the page (GROUPS in page.html). option: one line in one of the mod's files, changed in place
const MODS = [
  { id: 'SmartFightOverlay', group: 'screen', name: 'Smart Fight Overlay', about: 'Damage meter, fight timer, part health list and behemoth health bar on your screen.',
    edit: true, keys: 'Edit overlay (or Ctrl+Shift+E in the game) moves and sizes the windows. It always stays on the monitor the game is on. Ctrl+Shift+O opens its settings, F3 resets the meter. Play in borderless or windowed mode. For a stream, add obs-meter.html from its folder in OBS as a Browser Source (Local file).',
    note: 'The launcher has a Boss Health Bar of its own, which shows as well. Turn that one off on the launcher\'s Mods page if you do not want two.' },
  { id: 'TrialShield', group: 'start', name: 'Trial Shield', about: 'You start a Trial with your shield already full, for the shield gear you wear: Skarn lantern, Frostwülf weapon, Conservation cell and Bastion.',
    option: { label: 'Shield at the start', file: 'settings.txt', line: /^(start_shield[ \t]*=[ \t]*)(\d+)/m, values: ['1350', '1475', '1600', '1700'], standard: '1700' } },
  { id: 'InstaWipe', group: 'wipe', name: 'Insta Wipe', about: 'Press a key and your own Slayer goes down at once.',
    keys: 'In a group, everyone who has this mod can take themselves down. The host needs it too.',
    option: { label: 'Key', file: 'Scripts/main.lua', line: /^([ \t]*KEY[ \t]*=[ \t]*Key\.)(\w+)/m, values: KEYS, standard: 'F5' } },
  { id: 'TrialRestartF6', group: 'start', name: 'Fadopp Trials Reset', about: 'Made by Fadopp. Press F6 in a Trial to start it again at once, without loading. F4 does the same and skips the arrival scene. In a group, and in Gauntlets, F6 loads the hunt again for everyone.',
    keys: 'In a group, everyone who has this mod is asked first and presses F6 within 30 seconds to accept. Players without it come along without being asked. The host needs it. You keep the same behemoth, modifiers and health multiplier. If you change something on the Trials tab, start the Trial again from Ramsgate instead.',
    note: 'Insta Wipe cannot use F4 or F6 while this is on: it goes back to F5.', dll: true,
    was: { 'Scripts/main.lua': '94878b3b30c376731c9432469beb23f1f6f0e3cc7382318dde43c7fff9441e00', 'Scripts/logic.lua': 'f9c3bbe62ec4f817a88e6dd0a17a2701f34cc17abc722eec0b5d33ea5d5c818f' } },
];
// Mods that are not part of the package: files/<name>/entry.cjs, an entry like the ones above.
for (const e of fs.readdirSync(FILES, { withFileTypes: true })) if (e.isDirectory() && fs.existsSync(path.join(FILES, e.name, 'entry.cjs'))) MODS.push(require(path.join(FILES, e.name, 'entry.cjs')));
// Not a UE4SS mod but a pak: tempest.cjs switches it.
const PAK = { id: 'LegacyTempest', group: 'damage', name: 'Legacy Tempest', about: 'Tempest\'s Storm Dash is ready again after 4 seconds, as before version 1.14.6, instead of 6.',
  keys: 'For your own world: solo, and hunts you host. When you join someone else, the host needs it on, and your game may still show 6. It turns itself off when you close the game, so it is never on in Infinite, and comes back the next time you press Play.' };
const WIPE = 'InstaWipe', RESTART = 'TrialRestartF6', TAKEN = ['F4', 'F6'];   // Fadopp Trials Reset's keys
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const here = (f) => fs.existsSync(f);
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const same = (f, h) => { try { return sha(fs.readFileSync(f)) === h; } catch { return false; } };
// Whose copy is it? Ours has the marker. An untouched copy of a mod as its author gave it out (was: its files) is taken
// over, because ours is the same mod, changed to fit the others.
const ours = (folder, m) => { const d = path.join(folder, m.id); return here(path.join(d, MARKER)) || !!m.was && Object.entries(m.was).every(([f, h]) => same(path.join(d, f), h)); };
// Fadopp Trials Reset calls functions of the game. UE4SS 3.0.1 looks for one of its own functions at the wrong place in this game, so
// that those calls do nothing; two bytes put that right. Only the official file is changed, and it is put back on Remove all.
const DLL = { at: 0x4c1df9, was: [0xa3, 0x57], now: [0x43, 0x58], official: '8ac18fbffc1ef96b0662d4a2d537b3f224c26d65caaba7989a9404c566102b26', fixed: '322936e8b9443909e1d0a49be87535d0eece77a14a466e73cf84503313c65380' };
// The changed dll asks for that function by the name GetFunctionC, which only VTableLayout.ini (from the mod's author) knows.
// Without this file no mod can call a function of the game, Insta Wipe included.
const DLL_NOTE = 'dauntless-mods-dll.txt', LAYOUT = 'VTableLayout.ini';
function setLayout(dir) {
  const f = path.join(dir, LAYOUT); if (/^GetFunctionC[ \t]*\r?$/m.test(read(f))) return;
  if (here(f)) throw new Error('Fadopp Trials Reset needs its own ' + LAYOUT + ', and there is another one next to UE4SS.dll. Nothing was changed.');
  try { fs.copyFileSync(path.join(FILES, LAYOUT), f); } catch (e) { throw new Error(LAYOUT + ' could not be written (' + e.code + '). Close the game, then try again.'); }
}
// Insta Wipe needs the same for groups, but works alone without it: another version of UE4SS is no reason to refuse it.
function tryDll(folder) { try { setDll(folder, true); } catch (e) { if (!/^Fadopp Trials Reset needs/.test(e.message)) throw e; } }
function setDll(folder, fix) {
  const dir = path.join(folder, '..'), f = path.join(dir, 'UE4SS.dll'), note = path.join(dir, DLL_NOTE); if (!fix && !here(note)) return;
  if (!fix && !here(f)) return fs.rmSync(note, { force: true });
  const b = fs.readFileSync(f), h = sha(b);
  if (h !== (fix ? DLL.official : DLL.fixed)) {
    if (!fix) return fs.rmSync(note, { force: true });
    if (h === DLL.fixed) return setLayout(dir);
    throw new Error('Fadopp Trials Reset needs UE4SS 3.0.1, and you have another version of it (UE4SS.dll). Nothing was changed.');
  }
  b.set(fix ? DLL.now : DLL.was, DLL.at); if (sha(b) !== (fix ? DLL.fixed : DLL.official)) throw new Error('UE4SS.dll could not be prepared for Fadopp Trials Reset.');
  if (fix) setLayout(dir);
  const t = f + '.new';
  try { fs.writeFileSync(t, b); fs.renameSync(t, f); } catch (e) { fs.rmSync(t, { force: true }); throw new Error('UE4SS.dll is in use (' + e.code + '). Close the game, then try again.'); }
  if (fix) fs.writeFileSync(note, 'UE4SS.dll was changed by two bytes for Fadopp Trials Reset. Remove all on the Mods tab puts the official file back.\r\n'); else { fs.rmSync(note, { force: true }); const l = path.join(dir, LAYOUT); if (read(l) === read(path.join(FILES, LAYOUT))) fs.rmSync(l, { force: true }); }
}

// ---------------------------------------------------------------- the launcher's own tool
function ue4ss(root, ...args) {
  return new Promise((done, fail) => {
    const tool = path.join(root, 'tools', 'ue4ss.cjs'); if (!here(tool)) return fail(new Error('This version of the server files has no UE4SS support (tools\\ue4ss.cjs is missing).'));
    execFile(process.execPath, [tool, ...args], { cwd: root, windowsHide: true, timeout: 300000, maxBuffer: 1e7, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }, (e, out) => {
      let r; try { r = JSON.parse(out); } catch { return fail(new Error('The launcher\'s UE4SS tool did not answer' + (e ? ': ' + e.message.split('\n')[0] : '.'))); }
      r.ok ? done(r) : fail(new Error(r.error || 'The launcher\'s UE4SS tool failed.'));
    });
  });
}
const pidOf = (root) => { try { return parseInt(fs.readFileSync(path.join(root, 'data', 'recorder.pid'), 'utf8').replace(/^\uFEFF/, ''), 10) || 0; } catch { return 0; } };
function running(root) { const p = pidOf(root); if (!(p > 0)) return false; try { process.kill(p, 0); return true; } catch (e) { return e.code === 'EPERM'; } }

// ---------------------------------------------------------------- what is on: read from UE4SS's own files, so it is always true
async function state(root) {
  const s = await ue4ss(root, 'status'), use = s.installed && s.on && s.servers, choices = {};
  for (const m of MODS) {
    const d = path.join(s.folder, m.id), o = m.option, v = o && o.line.exec(read(path.join(d, o.file)));
    choices[m.id] = { on: !!(use && s.mods.some((x) => x.name === m.id && x.on)), value: o ? (v && o.values.includes(v[2]) ? v[2] : o.standard) : '' };
  }
  const ram = ramState(root, s, choices), up = running(root); choices[PAK.id] = { on: TEMPEST.on(root), value: '' };
  return { choices, ram, folder: s.folder, status: { ue4ss: s.installed, running: up, tempest: TEMPEST.status(root, up),
    own: MODS.filter((m) => here(path.join(s.folder, m.id)) && !ours(s.folder, m)).map((m) => m.name),
    others: s.mods.filter((x) => !x.builtin && x.on && !x.df && !MODS.some((m) => m.id === x.name)).map((x) => x.name) } };
}
// ---------------------------------------------------------------- RAM saving mode
// Turns off what takes memory of its own: the overlay (a program of its own), the launcher's Trials Quick Retry (a spare
// game server) and, when no other mod needs it, Modded mode (UE4SS in the game and in every server copy). What was on
// before is written down in data\ram-saving.json, which is also what says that the mode is on.
const OVERLAY = 'SmartFightOverlay', RETRY = 'Trials Quick Retry';
const ramFile = (root) => path.join(root, 'data', 'ram-saving.json'), modeFile = (root) => path.join(root, 'data', 'mods.txt'), warmFile = (root) => path.join(root, 'data', 'warm.txt');
const ramOf = (root) => { try { const r = JSON.parse(read(ramFile(root))); return r && typeof r === 'object' ? r : null; } catch { return null; } };
const modeOf = (root, k) => new RegExp('^[ \\t]*' + k + '=on[ \\t]*\\r?$', 'im').test(read(modeFile(root)));
function setMode(root, k, on) {   // one line of the launcher's data\mods.txt
  const t = read(modeFile(root)), re = new RegExp('^[ \\t]*' + k + '=\\w+', 'im'), l = k + '=' + (on ? 'on' : 'off');
  const n = re.test(t) ? t.replace(re, l) : t + (t && !t.endsWith('\n') ? '\r\n' : '') + l + '\r\n'; if (n !== t) fs.writeFileSync(modeFile(root), n);
}
const warmOn = (root) => /^\s*(all|trials)\s*$/i.test(read(warmFile(root)));
const retryOn = (root) => (warmOn(root) || modeOf(root, 'trialsretry')) && !/^\s*off\s*$/i.test(read(warmFile(root)));
function ramOn(root, overlay) {
  const was = { overlay, retry: modeOf(root, 'trialsretry'), warm: warmOn(root) ? read(warmFile(root)) : '', mods: modeOf(root, 'mods'), servers: modeOf(root, 'servers') };
  fs.mkdirSync(path.join(root, 'data'), { recursive: true }); fs.writeFileSync(ramFile(root), JSON.stringify(was));
  if (was.retry) setMode(root, 'trialsretry', false); if (was.warm) fs.writeFileSync(warmFile(root), 'off');
}
function ramOff(root) {
  const was = ramOf(root); if (!was) return;
  if (was.retry) setMode(root, 'trialsretry', true); if (was.warm) fs.writeFileSync(warmFile(root), String(was.warm));
  if (was.mods) setMode(root, 'mods', true); if (was.servers) setMode(root, 'servers', true);
  fs.rmSync(ramFile(root), { force: true });
}
// Mods made of paks (LogicMods) are run by UE4SS as well.
function logicMods(root) { try { return fs.readdirSync(path.join(JSON.parse(read(path.join(root, 'config.json')).replace(/^\uFEFF/, '')).GameDir, 'Archon', 'Content', 'Paks', 'LogicMods')).some((n) => /\.pak$/i.test(n)); } catch { return false; } }
// What the page lists. off = it takes no memory right now; back = it comes back with the mode off.
function ramState(root, s, choices) {
  const was = ramOf(root), has = (n) => s.mods.some((x) => x.name === n);
  const need = [...MODS.filter((m) => m.id !== OVERLAY && choices[m.id].on).map((m) => m.name), ...s.mods.filter((x) => !x.builtin && x.on && !x.df && !MODS.some((m) => m.id === x.name)).map((x) => x.name), ...(logicMods(root) ? ['your LogicMods'] : [])];
  return { on: !!was, items: [
    { name: 'Smart Fight Overlay', lose: 'No damage meter, fight timer, part list or health bar from it, and nothing from it in OBS.', saves: 'It is a program of its own beside the game.', off: !choices[OVERLAY].on, back: !!(was && was.overlay) },
    ...(has(RETRY) ? [{ name: RETRY, lose: 'Retrying a Trial loads normally again.', saves: 'It keeps a spare Trial server ready, about 1 GB.', off: !retryOn(root), back: !!(was && (was.retry || was.warm)) }] : []),
    { name: 'Modded mode (UE4SS)', lose: 'The launcher\'s Boss Health Bar goes with it.', saves: 'It is loaded into the game and into both hidden servers.', off: !(s.installed && s.on), back: !!(was && was.mods), need },
  ] };
}
function* walk(dir, rel = '') { for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) { const r = rel ? rel + '/' + e.name : e.name; if (e.isDirectory()) yield* walk(dir, r); else yield r; } }
function writeIf(f, data) {
  let old; try { old = fs.readFileSync(f); } catch { } if (old && old.equals(data)) return;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  try { fs.writeFileSync(f, data); } catch (e) { throw new Error('"' + path.basename(f) + '" is in use or cannot be written (' + e.code + '). Close the game, then try again.'); }
}
// A copy the player installed on their own (no marker in it) stays as it is; only its option is set.
function put(folder, m, value) {
  const to = path.join(folder, m.id), own = here(to) && !ours(folder, m), o = m.option;
  const set = (b) => Buffer.from(b.toString('latin1').replace(o.line, (_, a) => a + value), 'latin1');
  if (own) { const f = path.join(to, o ? o.file : ''); if (o && here(f)) writeIf(f, set(fs.readFileSync(f))); return; }
  if (m.was && !here(path.join(to, MARKER))) fs.rmSync(path.join(to, 'enabled.txt'), { force: true });   // it would keep the mod on whatever the switch says
  writeIf(path.join(to, MARKER), Buffer.from('Put here by the Mods tab of the Dauntless mods, which also takes this folder out again.\r\n'));
  for (const r of walk(path.join(FILES, m.id))) { const b = fs.readFileSync(path.join(FILES, m.id, r)); writeIf(path.join(to, r), o && r === o.file ? set(b) : b); }
}
async function apply(root, raw) {
  KEY.need(root); const before = await state(root), was = ramOf(root), ram = raw && typeof raw.ram === 'boolean' ? raw.ram : !!was;
  if (raw && raw[RESTART] && raw[RESTART].on === true) {   // first, so that nothing else has changed if this cannot be done
    if (!before.status.ue4ss) await ue4ss(root, 'install');
    setDll(before.folder, true);
  } else if (raw && raw[WIPE] && raw[WIPE].on === true) { if (!before.status.ue4ss) await ue4ss(root, 'install'); tryDll(before.folder); }
  if (ram && !was) ramOn(root, before.choices[OVERLAY].on); if (!ram && was) ramOff(root);
  if (raw && raw[PAK.id]) TEMPEST.set(root, raw[PAK.id].on === true, before.status.running);
  const want = MODS.map((m) => { const c = (raw && raw[m.id]) || {}, o = m.option; return { m, on: m.id === OVERLAY && ram ? false : m.id === OVERLAY && was && !ram ? !!was.overlay : c.on === true, value: o && o.values.includes(c.value) ? c.value : o ? o.standard : '' }; });
  const wipe = want.find((w) => w.m.id === 'InstaWipe'); if (want.some((w) => w.on && w.m.id === RESTART) && TAKEN.includes(wipe.value)) wipe.value = wipe.m.option.standard;
  if (want.some((w) => w.on)) {
    if (!here(path.join(before.folder, '..', 'UE4SS.dll'))) await ue4ss(root, 'install');
    for (const w of want) if (w.on) put(before.folder, w.m, w.value);
  }
  for (const w of want) if (here(path.join(before.folder, w.m.id))) await ue4ss(root, 'mod', w.m.id, w.on ? 'on' : 'off');
  if (want.some((w) => w.on)) { await ue4ss(root, 'set', 'on'); await ue4ss(root, 'set', 'servers-on'); }   // Modded mode is only switched off in RAM saving mode, when nothing needs it
  else if (ram && !(await state(root)).ram.items.at(-1).need.length) await ue4ss(root, 'set', 'off');
  return state(root);
}
// After an update of these mods: newer files for the ones this page put in.
async function update(root) {
  TEMPEST.update(root, running(root)); const s = await state(root); for (const m of MODS) if (here(path.join(s.folder, m.id)) && ours(s.folder, m)) put(s.folder, m, s.choices[m.id].value);
  if (s.choices[RESTART].on || same(path.join(s.folder, '..', 'UE4SS.dll'), DLL.fixed)) setDll(s.folder, true); else if (s.choices[WIPE].on) tryDll(s.folder);   // the launcher may have fetched UE4SS again
}
// Takes out what this page put in. Copies of the player's own are only switched off.
function remove(root) {
  ramOff(root); TEMPEST.remove(root, running(root));
  let g = ''; try { g = JSON.parse(read(path.join(root, 'config.json')).replace(/^\uFEFF/, '')).GameDir; } catch { }
  const folder = g && path.join(g, 'Archon', 'Binaries', 'Win64', 'ue4ss', 'Mods'); if (!folder || !here(folder)) return;
  const list = path.join(folder, 'mods.txt'); let t = read(list); const was = t;
  for (const m of MODS) {
    const d = path.join(folder, m.id), line = new RegExp('^[ \\t]*' + m.id + '[ \\t]*:[ \\t]*[01][ \\t]*(\\r?\\n|$)', 'm');
    if (!here(d)) continue;
    if (ours(folder, m)) {
      try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 2 }); } catch { throw new Error('The game is still running and holds a file of ' + m.name + '. Close the game, then remove the mods again.'); }
      t = t.replace(line, '');
    } else { t = t.replace(line, (x) => x.replace(/:([ \t]*)1/, ':$10')); const f = path.join(d, 'enabled.txt'); if (here(f)) fs.renameSync(f, f + '.off'); }
  }
  if (t !== was) fs.writeFileSync(list, t);
  setDll(folder, false);
}
// The page's Edit overlay button: a small file asks the running overlay for its edit mode; the overlay takes it away.
async function edit(root) {
  const s = await state(root), dir = path.join(s.folder, OVERLAY, 'data'), f = path.join(dir, 'edit-request.txt');
  if (!s.choices[OVERLAY].on) throw new Error('Turn on Smart Fight Overlay first.');
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, String(Date.now()));
  for (let i = 0; i < 30; i++) { await new Promise((r) => setTimeout(r, 100)); if (!here(f)) return state(root); }
  fs.rmSync(f, { force: true }); throw new Error('The overlay is not running. Start the game, then press Edit overlay again. If the game was already open when you updated the mods, restart it once.');
}
async function report(root, dir) {
  const out = ['Mods tab report ' + new Date().toISOString()], add = (t) => out.push(t);
  let s; try { s = await state(root); add(JSON.stringify({ choices: s.choices, status: s.status, ram: s.ram })); } catch (e) { add('state: ' + e.message); }
  add('data\\mods.txt:\n' + read(path.join(root, 'data', 'mods.txt')));
  if (s) {
    add('Mods\\mods.txt:\n' + read(path.join(s.folder, 'mods.txt')));
    for (const m of MODS) { const d = path.join(s.folder, m.id); add(m.id + ': ' + (here(d) ? [...walk(d)].slice(0, 60).map((r) => r + ' ' + fs.statSync(path.join(d, r)).size).join(', ') : 'not there')); }
    const l = read(path.join(s.folder, '..', 'UE4SS.log')).split(/\r?\n/).filter((x) => /SmartFight|TrialShield|SelfHealthDepletion|InstaWipe|Wipe(?:Everyone|Teammates)|AlwaysCrit|OmnicellCrit|FullStart|TrialRestart|error/i.test(x)); add('\n== UE4SS.log, ' + l.length + ' matching lines'); l.slice(-150).forEach((x) => add(x.slice(0, 400)));
    for (const n of ['dfparts.log', 'meter-debug.txt', 'bossparts.txt']) { const x = read(path.join(s.folder, OVERLAY, 'data', n)); if (x) add('\n== Overlay, ' + n + '\n' + x.slice(-15000)); }
    const t = path.join(s.folder, 'TrialShield'); if (here(t)) for (const n of fs.readdirSync(t).filter((x) => /^trialshield-.*\.txt$/.test(x))) add('\n== Trial Shield, ' + n + '\n' + read(path.join(t, n)).slice(-4000));
    const d = path.join(s.folder, RESTART); if (here(d)) for (const n of fs.readdirSync(d).filter((x) => x.endsWith('.log'))) add('\n== Fadopp Trials Reset, ' + n + '\n' + read(path.join(d, n)).slice(-20000));
    add('UE4SS.dll: ' + (same(path.join(s.folder, '..', 'UE4SS.dll'), DLL.fixed) ? 'ready for Fadopp Trials Reset' : same(path.join(s.folder, '..', 'UE4SS.dll'), DLL.official) ? 'official' : 'another version') + ', ' + LAYOUT + ': ' + (/^GetFunctionC[ \t]*\r?$/m.test(read(path.join(s.folder, '..', LAYOUT))) ? 'ready' : 'missing or another one'));
  }
  add('Legacy Tempest, backend: ' + (read(path.join(root, 'logs', 'recorder.out.log')).split(/\r?\n/).filter((x) => /Legacy Tempest/.test(x)).slice(-5).join(' | ') || 'says nothing'));
  const t = out.join('\n').replace(/([A-Z]:[\\/]Users[\\/])[^\\/"\r\n]+/gi, '$1XXXX');
  const f = path.join(dir, 'MODS REPORT.txt'); fs.writeFileSync(f, t); return f;
}
const send = (s, code, o) => { s.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); s.end(JSON.stringify(o)); };
const shown = [...MODS, PAK].map((m) => ({ id: m.id, group: m.group, name: m.name, about: m.about, keys: m.keys, note: m.note, edit: m.edit, option: m.option && { label: m.option.label, values: m.option.values } }));
function app(root, { dir = __dirname } = {}) {
  let busy = Promise.resolve();   // one change at a time
  return (u, q, s) => {
    if (q.method === 'GET' && u.pathname === '/') { s.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return s.end(fs.readFileSync(path.join(__dirname, 'page.html'))); }
    if (q.method === 'GET' && u.pathname === '/symbol.webp') return fs.readFile(path.join(__dirname, 'symbol.webp'), (e, d) => { if (e) return send(s, 404, { error: 'not found' }); s.writeHead(200, { 'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=86400' }); s.end(d); });
    const post = q.method === 'POST', run = async (body) => {
      if (u.pathname === '/state') return state(root);
      if (post && u.pathname === '/apply') return apply(root, JSON.parse(body));
      if (post && u.pathname === '/edit') return edit(root);
      if (post && u.pathname === '/keep') { TEMPEST.keep(root); return state(root); }
      if (post && u.pathname === '/remove') { remove(root); return state(root); }
      if (post && u.pathname === '/report') return { file: await report(root, dir) };
      throw new Error('not found');
    };
    let body = ''; q.setEncoding('utf8'); q.on('data', (d) => { body += d; if (body.length > 20000) q.destroy(); });
    q.on('end', () => { busy = busy.then(() => run(body)).then((o) => send(s, 200, { mods: shown, ...o, folder: undefined }), (e) => send(s, 400, { error: e.message })); });
  };
}
module.exports = { app, state, apply, update, remove, report, edit, MODS, MARKER };
