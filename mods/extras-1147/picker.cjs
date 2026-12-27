// Dauntless Forever - the Mods tab: UE4SS mods for Dauntless 1.14.7 that can be switched on and off
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// The mods in files/ are other people's work; see README.md. Everything that has to do with UE4SS itself is left to the
// launcher's own tools/ue4ss.cjs: getting it, Modded mode, and which mods are ticked.
'use strict';
const fs = require('fs'), path = require('path');
const { execFile } = require('child_process');
const KEY = require('../key.cjs');
const FILES = path.join(__dirname, 'files'), MARKER = 'dauntless-mods.txt';
const KEYS = ['F1', 'F2', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11'];   // F3 resets the damage meter
// option: one line in one of the mod's files, changed in place
const MODS = [
  { id: 'SmartFightOverlay', name: 'Smart Fight Overlay', about: 'Damage meter, fight timer, part health list and behemoth health bar on your screen.',
    keys: 'Ctrl+Shift+E moves and sizes the windows, Ctrl+Shift+O opens its settings, F3 resets the meter. Play in borderless or windowed mode. For a stream, add obs-meter.html from its folder in OBS as a Browser Source (Local file).',
    note: 'The launcher has a Boss Health Bar of its own, which shows as well. Turn that one off on the launcher\'s Mods page if you do not want two.' },
  { id: 'TrialShield', name: 'Trial Shield', about: 'You start a Trial with your shield already full, for the shield gear you wear: Skarn lantern, Frostwülf weapon, Conservation cell and Bastion.',
    option: { label: 'Shield at the start', file: 'settings.txt', line: /^(start_shield[ \t]*=[ \t]*)(\d+)/m, values: ['1350', '1475', '1600', '1700'], standard: '1700' } },
  { id: 'InstaWipe', name: 'Insta Wipe', about: 'Press a key and your Slayer goes down at once. Only when you hunt alone.',
    option: { label: 'Key', file: 'Scripts/main.lua', line: /^([ \t]*KEY[ \t]*=[ \t]*Key\.)(\w+)/m, values: KEYS, standard: 'F5' } },
];
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const here = (f) => fs.existsSync(f);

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
  return { choices, folder: s.folder, status: { ue4ss: s.installed, running: running(root),
    own: MODS.filter((m) => here(path.join(s.folder, m.id)) && !here(path.join(s.folder, m.id, MARKER))).map((m) => m.name),
    others: s.mods.filter((x) => !x.builtin && x.on && !x.df && !MODS.some((m) => m.id === x.name)).map((x) => x.name) } };
}
function* walk(dir, rel = '') { for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) { const r = rel ? rel + '/' + e.name : e.name; if (e.isDirectory()) yield* walk(dir, r); else yield r; } }
function writeIf(f, data) {
  let old; try { old = fs.readFileSync(f); } catch { } if (old && old.equals(data)) return;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  try { fs.writeFileSync(f, data); } catch (e) { throw new Error('"' + path.basename(f) + '" is in use or cannot be written (' + e.code + '). Close the game, then try again.'); }
}
// A copy the player installed on their own (no marker in it) stays as it is; only its option is set.
function put(folder, m, value) {
  const to = path.join(folder, m.id), own = here(to) && !here(path.join(to, MARKER)), o = m.option;
  const set = (b) => Buffer.from(b.toString('latin1').replace(o.line, (_, a) => a + value), 'latin1');
  if (own) { const f = path.join(to, o ? o.file : ''); if (o && here(f)) writeIf(f, set(fs.readFileSync(f))); return; }
  writeIf(path.join(to, MARKER), Buffer.from('Put here by the Mods tab of the Dauntless mods, which also takes this folder out again.\r\n'));
  for (const r of walk(path.join(FILES, m.id))) { const b = fs.readFileSync(path.join(FILES, m.id, r)); writeIf(path.join(to, r), o && r === o.file ? set(b) : b); }
}
async function apply(root, raw) {
  KEY.need(root); const before = await state(root), want = MODS.map((m) => { const c = (raw && raw[m.id]) || {}, o = m.option; return { m, on: c.on === true, value: o && o.values.includes(c.value) ? c.value : o ? o.standard : '' }; });
  if (want.some((w) => w.on)) {
    if (!before.status.ue4ss) await ue4ss(root, 'install');
    for (const w of want) if (w.on) put(before.folder, w.m, w.value);
  }
  for (const w of want) if (here(path.join(before.folder, w.m.id))) await ue4ss(root, 'mod', w.m.id, w.on ? 'on' : 'off');
  if (want.some((w) => w.on)) { await ue4ss(root, 'set', 'on'); await ue4ss(root, 'set', 'servers-on'); }   // Modded mode is never switched off here: other mods may need it
  return state(root);
}
// After an update of these mods: newer files for the ones this page put in.
async function update(root) {
  const s = await state(root); for (const m of MODS) if (here(path.join(s.folder, m.id, MARKER))) put(s.folder, m, s.choices[m.id].value);
}
// Takes out what this page put in. Copies of the player's own are only switched off.
function remove(root) {
  let g = ''; try { g = JSON.parse(read(path.join(root, 'config.json')).replace(/^\uFEFF/, '')).GameDir; } catch { }
  const folder = g && path.join(g, 'Archon', 'Binaries', 'Win64', 'ue4ss', 'Mods'); if (!folder || !here(folder)) return;
  const list = path.join(folder, 'mods.txt'); let t = read(list); const was = t;
  for (const m of MODS) {
    const d = path.join(folder, m.id), line = new RegExp('^[ \\t]*' + m.id + '[ \\t]*:[ \\t]*[01][ \\t]*(\\r?\\n|$)', 'm');
    if (!here(d)) continue;
    if (here(path.join(d, MARKER))) {
      try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 2 }); } catch { throw new Error('The game is still running and holds a file of ' + m.name + '. Close the game, then remove the mods again.'); }
      t = t.replace(line, '');
    } else { t = t.replace(line, (x) => x.replace(/:([ \t]*)1/, ':$10')); const f = path.join(d, 'enabled.txt'); if (here(f)) fs.renameSync(f, f + '.off'); }
  }
  if (t !== was) fs.writeFileSync(list, t);
}
async function report(root, dir) {
  const out = ['Mods tab report ' + new Date().toISOString()], add = (t) => out.push(t);
  let s; try { s = await state(root); add(JSON.stringify({ choices: s.choices, status: s.status })); } catch (e) { add('state: ' + e.message); }
  add('data\\mods.txt:\n' + read(path.join(root, 'data', 'mods.txt')));
  if (s) {
    add('Mods\\mods.txt:\n' + read(path.join(s.folder, 'mods.txt')));
    for (const m of MODS) { const d = path.join(s.folder, m.id); add(m.id + ': ' + (here(d) ? [...walk(d)].slice(0, 60).map((r) => r + ' ' + fs.statSync(path.join(d, r)).size).join(', ') : 'not there')); }
    const l = read(path.join(s.folder, '..', 'UE4SS.log')).split(/\r?\n/).filter((x) => /SmartFight|TrialShield|SelfHealthDepletion|InstaWipe|error/i.test(x)); add('\n== UE4SS.log, ' + l.length + ' matching lines'); l.slice(-150).forEach((x) => add(x.slice(0, 400)));
  }
  const t = out.join('\n').replace(/([A-Z]:[\\/]Users[\\/])[^\\/"\r\n]+/gi, '$1XXXX');
  const f = path.join(dir, 'MODS REPORT.txt'); fs.writeFileSync(f, t); return f;
}
const send = (s, code, o) => { s.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); s.end(JSON.stringify(o)); };
const shown = MODS.map((m) => ({ id: m.id, name: m.name, about: m.about, keys: m.keys, note: m.note, option: m.option && { label: m.option.label, values: m.option.values } }));
function app(root, { dir = __dirname } = {}) {
  let busy = Promise.resolve();   // one change at a time
  return (u, q, s) => {
    if (q.method === 'GET' && u.pathname === '/') { s.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return s.end(fs.readFileSync(path.join(__dirname, 'page.html'))); }
    if (q.method === 'GET' && u.pathname === '/symbol.webp') return fs.readFile(path.join(__dirname, 'symbol.webp'), (e, d) => { if (e) return send(s, 404, { error: 'not found' }); s.writeHead(200, { 'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=86400' }); s.end(d); });
    const post = q.method === 'POST', run = async (body) => {
      if (u.pathname === '/state') return state(root);
      if (post && u.pathname === '/apply') return apply(root, JSON.parse(body));
      if (post && u.pathname === '/remove') { remove(root); return state(root); }
      if (post && u.pathname === '/report') return { file: await report(root, dir) };
      throw new Error('not found');
    };
    let body = ''; q.setEncoding('utf8'); q.on('data', (d) => { body += d; if (body.length > 20000) q.destroy(); });
    q.on('end', () => { busy = busy.then(() => run(body)).then((o) => send(s, 200, { mods: shown, ...o, folder: undefined }), (e) => send(s, 400, { error: e.message })); });
  };
}
module.exports = { app, state, apply, update, remove, report, MODS, MARKER };
