// Dauntless Forever - the Mods tab: UE4SS mods for Dauntless 1.14.7 that can be switched on and off
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// The mods in files/ are other people's work; see README.md. Everything that has to do with UE4SS itself is left to the
// launcher's own tools/ue4ss.cjs: getting it, Modded mode, and which mods are ticked.
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { execFile } = require('child_process');
const KEY = require('../key.cjs'), VAULT = require('../vault.cjs'), PAKMOD = require('./tempest.cjs'), KEEPOPEN = require('./keepopen1147.js');
const FILES = path.join(__dirname, 'files'), MARKER = 'dauntless-mods.txt';
const KEYS = ['F1', 'F2', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11'];   // F3 resets the damage meter
// group: the folder on the page (GROUPS in page.html). option: one line in one of the mod's files, changed in place
// image: a picture on its card, pics/<image>.webp
// picks: a choice of several things, each a line "name = on" in one of the mod's files, with a picture in pics/<name>.webp
const MODS = [
  { id: 'SmartFightOverlay', group: 'screen', name: 'Smart Fight Overlay', about: 'Damage meter, fight timer, part health list and behemoth health bar on your screen.',
    edit: true, keys: 'Edit overlay (or Ctrl+Shift+E in the game) moves and sizes the windows. It always stays on the monitor the game is on. Ctrl+Shift+O opens its settings, F3 resets the meter. Play in borderless or windowed mode. For a stream, add obs-meter.html from its folder in OBS as a Browser Source (Local file).',
    note: 'The launcher has a Boss Health Bar of its own, which shows as well. Turn that one off on the launcher\'s Mods page if you do not want two.' },
  { id: 'TrialShield', group: 'start', needs: 'trialshield.dll', name: 'Trial Shield', about: 'You start a Trial with your shield already full, for the shield gear you wear: Skarn lantern, Frostwülf weapon and Conservation cell. The shield of Bastion builds up in the fight, as usual.',
    option: { label: 'Shield at the start', file: 'settings.txt', line: /^(start_shield[ \t]*=[ \t]*)(\d+)/m, values: ['1350', '1475', '1600', '1700'], standard: '1700' } },
  { id: 'InstaWipe', group: 'wipe', name: 'Insta Wipe', about: 'Press a key and your own Slayer goes down at once.',
    keys: 'In a group, everyone who has this mod can take themselves down. The host needs it too.',
    option: { label: 'Key', file: 'Scripts/main.lua', line: /^([ \t]*KEY[ \t]*=[ \t]*Key\.)(\w+)/m, values: KEYS, standard: 'F5' } },
  { id: 'TrialRestartF6', group: 'start', name: 'Trials and Gauntlet Reset', about: 'Made by Fadopp. Press F6 in a Trial to start it again at once, without loading. F4 does the same and skips the arrival scene. In a group, and in Gauntlets, F6 loads the hunt again for everyone.',
    keys: 'In a group, everyone who has this mod is asked first and presses F6 within 30 seconds to accept. Players without it come along without being asked. The host needs it. You keep the same behemoth, modifiers and health multiplier. If you change something on the Trials tab, start the Trial again from Ramsgate instead.',
    note: 'Insta Wipe cannot use F4 or F6 while this is on: it goes back to F5.', dll: true,
    was: { 'Scripts/main.lua': '94878b3b30c376731c9432469beb23f1f6f0e3cc7382318dde43c7fff9441e00', 'Scripts/logic.lua': 'f9c3bbe62ec4f817a88e6dd0a17a2701f34cc17abc722eec0b5d33ea5d5c818f' } },
];
const OWN = [];
// looks: for a mod that is a pak, a choice of one of several versions, each with a picture in pics/<id>.webp
// and a small one in pics/<id>_face.webp (tempest.cjs)
// Mods that are not part of the package: files/<name>/entry.cjs, an entry like the ones above.
for (const e of fs.readdirSync(FILES, { withFileTypes: true })) if (e.isDirectory() && fs.existsSync(path.join(FILES, e.name, 'entry.cjs'))) { const m = require(path.join(FILES, e.name, 'entry.cjs')); (m.pak ? OWN : MODS).push(m); }
// Not UE4SS mods but paks: tempest.cjs switches them. Entries with pak: { name, sha } come after Legacy Tempest.
const PAK = { id: 'LegacyTempest', group: 'damage', name: 'Legacy Tempest', about: 'Tempest\'s Storm Dash is ready again after 4 seconds, as before version 1.14.6, instead of 6.',
  keys: 'For your own world: solo, and hunts you host. When you join someone else, the host needs it on, and your game may still show 6. It turns itself off when you close the game, so it is never on in Infinite, and comes back the next time you press Play.' };
const PAKS = [PAK, ...OWN].map((m) => ({ m, sw: PAKMOD.make(m === PAK ? { title: m.name, files: path.join(FILES, m.id), dir: 'tempest1147', mark: 'LEGACY-TEMPEST-1147' } : { title: m.name, files: path.join(FILES, m.id), dir: m.id.toLowerCase() + '1147', mark: 'PAK-MOD-1147-' + m.id, pak: m.pak, looks: m.looks }) }));
const lookOf = (m, v) => m.looks ? (m.looks.items.some((x) => x.id === v) ? v : m.looks.standard) : '';
const WIPE = 'InstaWipe', RESTART = 'TrialRestartF6', TAKEN = ['F4', 'F6'];   // Trials and Gauntlet Reset's keys
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const here = (f) => fs.existsSync(f);
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const same = (f, h) => { try { return sha(fs.readFileSync(f)) === h; } catch { return false; } };
// Whose copy is it? Ours has the marker. An untouched copy of a mod as its author gave it out (was: its files) is taken
// over, because ours is the same mod, changed to fit the others.
const ours = (folder, m) => { const d = path.join(folder, m.id); return here(path.join(d, MARKER)) || !!m.was && Object.entries(m.was).every(([f, h]) => same(path.join(d, f), h)); };
// Trials and Gauntlet Reset calls functions of the game. UE4SS 3.0.1 looks for one of its own functions at the wrong place in this game, so
// that those calls do nothing; two bytes put that right. Two more keep its debug window (Ctrl+O) from noting down every new
// object of the game: it does that on several threads at once without a lock, also when the window was never opened, and
// the game then crashes now and then while loading. Its search looks the objects up itself instead, as it does with
// bUseUObjectArrayCache = false. The four long ones are IsValid(), which every mod asks before it touches an object: it read
// the object first and only then looked whether it still exists, which crashes the game when that memory is already gone.
// Now it looks first; the same instructions, in the other order. Only the official file is changed, and it is put back on Remove all.
const DLL = {
  edits: [[0x4c1df9, 'a357', '4358'], [0x2f76f2, '74', 'eb'], [0x2f7dc3, '74', 'eb'],
    [0x389806, '48895c2430488b1dc685b50048897c2438488b3be8010613008bd0488bcbff5770488bd0488bcbff5708488b7c2438488b5c243084c07511488b4e70e81968010084c07404',
      'e85568010084c07440488b4e7048895c2430488b1db985b50048897c2438488b3be8f40513008bd0488bcbff5770488bd0488bcbff5708488b7c2438488b5c243084c07504'],
    [0x389893, '48895c2430488b1d3985b50048897c2438488b3be8740513008bd0488bcbff5770488bd0488bcbff5708488b7c2438488b5c243084c07511488b4e70e88c67010084c07404',
      'e8c867010084c07440488b4e7048895c2430488b1d2c85b50048897c2438488b3be8670513008bd0488bcbff5770488bd0488bcbff5708488b7c2438488b5c243084c07504'],
    [0x3b1756, '48895c2430488b1d7606b30048897c2438488b3be8b18610008bd0488bcbff5770488bd0488bcbff5708488b7c2438488b5c243084c07511488b4e70e8c9e8feff84c07404',
      'e805e9feff84c07440488b4e7048895c2430488b1d6906b30048897c2438488b3be8a48610008bd0488bcbff5770488bd0488bcbff5708488b7c2438488b5c243084c07504'],
    [0x3b17e3, '48895c2430488b1de905b30048897c2438488b3be8248610008bd0488bcbff5770488bd0488bcbff5708488b7c2438488b5c243084c07511488b4e70e83ce8feff84c07404',
      'e878e8feff84c07440488b4e7048895c2430488b1ddc05b30048897c2438488b3be8178610008bd0488bcbff5770488bd0488bcbff5708488b7c2438488b5c243084c07504']],
  official: '8ac18fbffc1ef96b0662d4a2d537b3f224c26d65caaba7989a9404c566102b26', fixed: 'ea8f77e3559eb6b0efdd7086e08f3cf5360c053720425953a0584e27b8b053b0',
  // with fewer of the edits: up to version 20 (also what the author of Reset gives out), and version 21
  before: ['322936e8b9443909e1d0a49be87535d0eece77a14a466e73cf84503313c65380', 'f1c34740991f07f9aec691f97fa130f20760e98703d95f88f827e872950356e9'],
};
// The changed dll asks for that function by the name GetFunctionC, which only VTableLayout.ini (from the mod's author) knows.
// Without this file no mod can call a function of the game, Insta Wipe included.
const DLL_NOTE = 'dauntless-mods-dll.txt', LAYOUT = 'VTableLayout.ini';
function setLayout(dir) {
  const f = path.join(dir, LAYOUT); if (/^GetFunctionC[ \t]*\r?$/m.test(read(f))) return;
  if (here(f)) throw new Error('Trials and Gauntlet Reset needs its own ' + LAYOUT + ', and there is another one next to UE4SS.dll. Nothing was changed.');
  try { fs.copyFileSync(path.join(FILES, LAYOUT), f); } catch (e) { throw new Error(LAYOUT + ' could not be written (' + e.code + '). Close the game, then try again.'); }
}
function setDll(folder, fix) {
  const dir = path.join(folder, '..'), f = path.join(dir, 'UE4SS.dll'), note = path.join(dir, DLL_NOTE); if (!fix && !here(note)) return;
  if (!fix && !here(f)) return fs.rmSync(note, { force: true });
  const b = fs.readFileSync(f), h = sha(b);
  if (!DLL.before.includes(h) && h !== (fix ? DLL.official : DLL.fixed)) {
    if (!fix) return fs.rmSync(note, { force: true });
    if (h === DLL.fixed) return setLayout(dir);
    throw new Error('Trials and Gauntlet Reset needs UE4SS 3.0.1, and you have another version of it (UE4SS.dll). Nothing was changed.');
  }
  for (const [at, was, now] of DLL.edits) b.set(Buffer.from(fix ? now : was, 'hex'), at);
  if (sha(b) !== (fix ? DLL.fixed : DLL.official)) throw new Error('UE4SS.dll could not be prepared for Trials and Gauntlet Reset.');
  if (fix) setLayout(dir);
  const t = f + '.new';
  try { fs.writeFileSync(t, b); fs.renameSync(t, f); } catch (e) { fs.rmSync(t, { force: true }); throw new Error('UE4SS.dll is in use (' + e.code + '). Close the game, then try again.'); }
  if (fix) fs.writeFileSync(note, 'UE4SS.dll was changed in a few places, for Trials and Gauntlet Reset and against two crashes of the game. Remove all on the Mods tab puts the official file back.\r\n'); else { fs.rmSync(note, { force: true }); const l = path.join(dir, LAYOUT); if (read(l) === read(path.join(FILES, LAYOUT))) fs.rmSync(l, { force: true }); }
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

// ---------------------------------------------------------------- what is on
// The choices are kept in mods.json (vault.cjs), and written there before anything else is done. seen = what was in the
// game folder after that. Where the game folder says something else now, somebody changed it there (the launcher's Mods
// page, by hand): that counts. Where it says nothing any more, it was lost, and update() puts it back.
const SAVED = 'mods.json', isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
function saved(root) { try { const o = JSON.parse(VAULT.get(root, SAVED)); return isObj(o) && isObj(o.choices) ? { choices: o.choices, seen: isObj(o.seen) ? o.seen : {}, problems: Array.isArray(o.problems) ? o.problems : [] } : null; } catch { return null; } }
const save = (root, o) => VAULT.put(root, SAVED, JSON.stringify(o, null, 1));
const picksOf = (m, p) => m.picks && Object.fromEntries(m.picks.items.map((x) => [x.id, !(p && p[x.id] === false)]));
const lineOf = (id) => new RegExp('^\\s*' + id + '\\s*:\\s*([01])\\s*$', 'm');
// What the game folder says about a mod; undefined = nothing.
function found(s, list, m) {
  const d = path.join(s.folder, m.id); if (!here(d)) return {};
  const o = m.option, v = o && o.line.exec(read(path.join(d, o.file))), l = lineOf(m.id).exec(list), flag = here(path.join(d, 'enabled.txt'));
  return { on: l || flag ? flag || l[1] === '1' : undefined, value: v && o.values.includes(v[2]) ? v[2] : undefined };
}
const now = (is, seen, kept) => kept === undefined ? is : is !== undefined && seen !== undefined && is !== seen ? is : kept;
async function state(root) {
  const s = await ue4ss(root, 'status'), k = saved(root), list = read(path.join(s.folder, 'mods.txt')), choices = {};
  for (const m of MODS) {
    const is = found(s, list, m), was = (k && k.choices[m.id]) || {}, seen = (k && k.seen[m.id]) || {}, v = m.option && now(is.value, seen.value, was.value);
    choices[m.id] = { on: (now(is.on, seen.on, was.on) || (is.on && !!k && !!k.seen[m.id] && seen.on === undefined)) === true,   // the last part: put there by hand since then
      value: m.option ? (m.option.values.includes(v) ? v : m.option.standard) : '' };
    if (m.picks) choices[m.id].picks = picksOf(m, was.picks);
  }
  for (const { m, sw } of PAKS) { const t = k && k.choices[m.id]; choices[m.id] = { on: t ? t.on === true : sw.on(root), value: lookOf(m, t && t.value) }; }
  const ram = ramState(root, s, choices), up = running(root), any = MODS.some((m) => choices[m.id].on);
  return { choices, ram, folder: s.folder, problems: k ? k.problems : [], status: { ue4ss: s.installed, running: up, restart: up && choices[RESTART].on && !KEEPOPEN.loaded(root, pidOf(root)), off: any && s.installed && !(s.on && s.servers), paks: PAKS.map(({ m, sw }) => ({ id: m.id, name: m.name, ...sw.status(root, up) })),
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
function put(folder, m, value, picks) {
  const to = path.join(folder, m.id), own = here(to) && !ours(folder, m), o = m.option, pk = m.picks;
  const choose = (b) => Buffer.from(b.toString('latin1').replace(/^([ \t]*(\w+)[ \t]*=[ \t]*)(on|off)/gm, (l, a, id) => id in picks ? a + (picks[id] ? 'on' : 'off') : l), 'latin1');
  const set = (b) => Buffer.from(b.toString('latin1').replace(o.line, (_, a) => a + value), 'latin1');
  if (own) { const f = path.join(to, o ? o.file : ''); if (o && here(f)) writeIf(f, set(fs.readFileSync(f))); return; }
  if (m.was && !here(path.join(to, MARKER))) fs.rmSync(path.join(to, 'enabled.txt'), { force: true });   // it would keep the mod on whatever the switch says
  if (m.needs && !here(path.join(FILES, m.id, m.needs))) throw new Error(m.needs + ' is missing. An antivirus program may have taken it out: unzip the mods again and allow the file.');
  writeIf(path.join(to, MARKER), Buffer.from('Put here by the Mods tab of the Dauntless mods, which also takes this folder out again.\r\n'));
  for (const r of walk(path.join(FILES, m.id))) { if (r.startsWith('pics/')) continue; const b = fs.readFileSync(path.join(FILES, m.id, r)); writeIf(path.join(to, r), o && r === o.file ? set(b) : pk && r === pk.file ? choose(b) : b); }
}
// Puts the wanted mods into the game folder and ticks them. One that fails does not stop the others: the answer is the
// list of what went wrong. mode = also turn Modded mode on.
async function place(root, folder, want, mode) {
  const problems = [], bad = new Set(), on = want.filter((w) => w.on), fail = (w, e) => { bad.add(w.m.id); problems.push(w.m.name + ': ' + e.message); };
  if (on.length && !here(path.join(folder, '..', 'UE4SS.dll'))) try { await ue4ss(root, 'install'); } catch (e) { return ['UE4SS: ' + e.message]; }
  let dll = null; if (on.length) try { setDll(folder, true); } catch (e) { dll = e; }   // only Reset cannot do without it
  if (dll && DLL.before.some((h) => same(path.join(folder, '..', 'UE4SS.dll'), h))) { problems.push('The fix for the game crashes: ' + dll.message); dll = null; }
  if (dll && !/^Trials and Gauntlet Reset needs/.test(dll.message) && !on.some((w) => w.m.id === RESTART)) problems.push(dll.message);
  for (const w of on) try {
    if (w.m.id === RESTART && dll) throw dll;
    put(folder, w.m, w.value, w.picks);
  } catch (e) { fail(w, e); }
  for (const w of want) if (here(path.join(folder, w.m.id)) && !(w.on && bad.has(w.m.id))) try { await ue4ss(root, 'mod', w.m.id, w.on ? 'on' : 'off'); } catch (e) { fail(w, e); }
  try { KEEPOPEN.set(root, on.some((w) => w.m.id === RESTART)); } catch (e) { problems.push('Trials and Gauntlet Reset: ' + e.message); }
  if (mode && on.some((w) => !bad.has(w.m.id))) try { await ue4ss(root, 'set', 'on'); await ue4ss(root, 'set', 'servers-on'); } catch (e) { problems.push('Modded mode: ' + e.message); }   // only switched off again in RAM saving mode, when nothing needs it
  return problems;
}
function keep(root, folder, want, paks, problems) {
  const k = saved(root) || { choices: {} }, list = read(path.join(folder, 'mods.txt')), seen = {};
  for (const w of want) { k.choices[w.m.id] = { on: w.on, value: w.value, ...(w.picks && { picks: w.picks }) }; if (problems) seen[w.m.id] = found({ folder }, list, w.m); }
  for (const [id, c] of Object.entries(paks)) k.choices[id] = { on: c.on, ...(c.value && { value: c.value }) };
  save(root, { choices: k.choices, seen: problems ? seen : {}, problems: problems || [] });
}
async function apply(root, raw) {
  KEY.need(root); const before = await state(root), was = ramOf(root), ram = raw && typeof raw.ram === 'boolean' ? raw.ram : !!was, paks = Object.fromEntries(PAKS.map(({ m }) => { const c = (raw && raw[m.id]) || before.choices[m.id]; return [m.id, { on: c.on === true, value: lookOf(m, c.value) }]; }));
  const want = MODS.map((m) => { const c = (raw && raw[m.id]) || {}, o = m.option; return { m, on: m.id === OVERLAY && ram ? false : m.id === OVERLAY && was && !ram ? !!was.overlay : c.on === true, value: o && o.values.includes(c.value) ? c.value : o ? o.standard : '', picks: picksOf(m, c.picks) }; });
  const wipe = want.find((w) => w.m.id === WIPE); if (want.some((w) => w.on && w.m.id === RESTART) && TAKEN.includes(wipe.value)) wipe.value = wipe.m.option.standard;
  keep(root, before.folder, want, paks);       // first of all: whatever happens below, the choices are not lost
  if (ram && !was) ramOn(root, before.choices[OVERLAY].on); if (!ram && was) ramOff(root);
  const problems = []; for (const { m, sw } of PAKS) try { sw.set(root, paks[m.id].on, before.status.running, paks[m.id].value); } catch (e) { problems.push(m.name + ': ' + e.message); }
  problems.push(...await place(root, before.folder, want, true));
  if (!want.some((w) => w.on) && ram && !(await state(root)).ram.items.at(-1).need.length) await ue4ss(root, 'set', 'off');
  keep(root, before.folder, want, paks, problems);
  return state(root);
}
// When the page opens: newer files for the mods this page put in, and what was lost comes back. Modded mode turned off in the
// launcher stays off (the page says so), unless the launcher's note of it is gone as well.
async function update(root) {
  for (const { m, sw } of PAKS) try {
    const t = KEY.unlocked(root) && saved(root) && saved(root).choices[m.id], v = lookOf(m, t && t.value); if (t && t.on && !sw.on(root)) sw.set(root, true, running(root), v); else sw.update(root, running(root), v);
  } catch (e) { console.log(m.name + ': ' + e.message); }
  const s = await state(root), all = MODS.map((m) => ({ m, ...s.choices[m.id] })), any = all.some((w) => w.on);
  if (!KEY.unlocked(root)) return;
  for (const w of all) if (!w.on && here(path.join(s.folder, w.m.id)) && ours(s.folder, w.m)) try { put(s.folder, w.m, w.value, w.picks); } catch (e) { console.log(w.m.name + ': ' + e.message); }
  const problems = any ? await place(root, s.folder, all, !/^[ \t]*mods=/im.test(read(modeFile(root)))) : [];
  if (!all.some((w) => w.on && w.m.id === RESTART) && same(path.join(s.folder, '..', 'UE4SS.dll'), DLL.fixed)) try { setDll(s.folder, true); } catch (e) { problems.push(e.message); }
  const paks = Object.fromEntries(PAKS.map(({ m }) => [m.id, s.choices[m.id]]));
  if (any || saved(root) || Object.values(paks).some((c) => c.on)) keep(root, s.folder, all, paks, problems);
  if (problems.length) console.log('Mods tab: ' + problems.join(' | '));
}
// Takes out what this page put in. Copies of the player's own are only switched off.
function remove(root) {
  VAULT.drop(root, SAVED); ramOff(root); KEEPOPEN.set(root, false); for (const { sw } of PAKS) sw.remove(root, running(root));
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
  add('mods.json, in ' + VAULT.dirOf(root) + ':\n' + (VAULT.get(root, SAVED) || 'not there'));
  add('server files: ' + root + '\ndata\\mods.txt:\n' + read(path.join(root, 'data', 'mods.txt')));
  if (s) {
    add('Mods\\mods.txt:\n' + read(path.join(s.folder, 'mods.txt')));
    for (const m of MODS) { const d = path.join(s.folder, m.id); add(m.id + ': ' + (here(d) ? [...walk(d)].slice(0, 60).map((r) => r + ' ' + fs.statSync(path.join(d, r)).size).join(', ') : 'not there')); }
    const l = read(path.join(s.folder, '..', 'UE4SS.log')).split(/\r?\n/).filter((x) => /SmartFight|TrialShield|SelfHealthDepletion|InstaWipe|Wipe(?:Everyone|Teammates)|AlwaysCrit|OmnicellCrit|FullStart|TrialRestart|error/i.test(x)); add('\n== UE4SS.log, ' + l.length + ' matching lines'); l.slice(-150).forEach((x) => add(x.slice(0, 400)));
    for (const n of ['dfparts.log', 'meter-debug.txt', 'bossparts.txt']) { const x = read(path.join(s.folder, OVERLAY, 'data', n)); if (x) add('\n== Overlay, ' + n + '\n' + x.slice(-15000)); }
    const t = path.join(s.folder, 'TrialShield'); if (here(t)) for (const n of fs.readdirSync(t).filter((x) => /^trialshield-.*\.txt$/.test(x))) add('\n== Trial Shield, ' + n + '\n' + read(path.join(t, n)).slice(-4000));
    const d = path.join(s.folder, RESTART); if (here(d)) for (const n of fs.readdirSync(d).filter((x) => x.endsWith('.log'))) add('\n== Trials and Gauntlet Reset, ' + n + '\n' + read(path.join(d, n)).slice(-20000));
    add('UE4SS.dll: ' + (same(path.join(s.folder, '..', 'UE4SS.dll'), DLL.fixed) ? 'ready, with both crash fixes' : DLL.before.some((h) => same(path.join(s.folder, '..', 'UE4SS.dll'), h)) ? 'ready for Trials and Gauntlet Reset, crash fixes missing' : same(path.join(s.folder, '..', 'UE4SS.dll'), DLL.official) ? 'official' : 'another version') + ', ' + LAYOUT + ': ' + (/^GetFunctionC[ \t]*\r?$/m.test(read(path.join(s.folder, '..', LAYOUT))) ? 'ready' : 'missing or another one'));
  }
  add('Trials and Gauntlet Reset, backend: ' + (read(path.join(root, 'logs', 'recorder.out.log')).split(/\r?\n/).filter((x) => x.includes('Trials and Gauntlet Reset:')).slice(-5).join(' | ') || 'says nothing'));
  for (const { m } of PAKS) add(m.name + ', backend: ' + (read(path.join(root, 'logs', 'recorder.out.log')).split(/\r?\n/).filter((x) => x.includes(m.name + ':')).slice(-5).join(' | ') || 'says nothing'));
  const t = out.join('\n').replace(/([A-Z]:[\\/]Users[\\/])[^\\/"\r\n]+/gi, '$1XXXX');
  const f = path.join(dir, 'MODS REPORT.txt'); fs.writeFileSync(f, t); return f;
}
const send = (s, code, o) => { s.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); s.end(JSON.stringify(o)); };
const shown = [...MODS, ...PAKS.map((p) => p.m)].map((m) => ({ id: m.id, pak: m === PAK || !!m.pak, image: m.image, group: m.group, name: m.name, about: m.about, keys: m.keys, note: m.note, edit: m.edit, picks: m.picks && { label: m.picks.label, items: m.picks.items.map((x) => ({ id: x.id, name: x.name })) }, looks: m.looks && { label: m.looks.label, items: m.looks.items.map((x) => ({ id: x.id, name: x.name })) }, option: m.option && { label: m.option.label, values: m.option.values } }));
// One thing at a time, also between opening the page and the first change on it.
const queue = new Map();
function line(root, fn) { const p = (queue.get(root) || Promise.resolve()).then(fn); queue.set(root, p.catch(() => { })); return p; }
function app(root, { dir = __dirname } = {}) {
  return (u, q, s) => {
    if (q.method === 'GET' && u.pathname === '/') { s.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return s.end(fs.readFileSync(path.join(__dirname, 'page.html'))); }
    if (q.method === 'GET' && u.pathname === '/symbol.webp') return fs.readFile(path.join(__dirname, 'symbol.webp'), (e, d) => { if (e) return send(s, 404, { error: 'not found' }); s.writeHead(200, { 'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=86400' }); s.end(d); });
    const pic = q.method === 'GET' && /^\/pic\/(\w+)\/(\w+)\.webp$/.exec(u.pathname), pm = pic && [...MODS, ...OWN].find((m) => m.id === pic[1] && (m.image === pic[2] || m.picks && m.picks.items.some((x) => x.id === pic[2]) || m.looks && m.looks.items.some((x) => [x.id, x.id + '_face'].includes(pic[2]))));
    if (pm) return fs.readFile(path.join(FILES, pm.id, 'pics', pic[2] + '.webp'), (e, d) => { if (e) return send(s, 404, { error: 'not found' }); s.writeHead(200, { 'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=86400' }); s.end(d); });
    const post = q.method === 'POST', run = async (body) => {
      if (u.pathname === '/state') return state(root);
      if (post && u.pathname === '/apply') return apply(root, JSON.parse(body));
      if (post && u.pathname === '/edit') return edit(root);
      if (post && u.pathname === '/keep') { PAKMOD.keep(root); return state(root); }
      if (post && u.pathname === '/remove') { remove(root); return state(root); }
      if (post && u.pathname === '/report') return { file: await report(root, dir) };
      throw new Error('not found');
    };
    let body = ''; q.setEncoding('utf8'); q.on('data', (d) => { body += d; if (body.length > 20000) q.destroy(); });
    q.on('end', () => { line(root, () => run(body)).then((o) => send(s, 200, { mods: shown, ...o, folder: undefined }), (e) => send(s, 400, { error: e.message })); });
  };
}
module.exports = { app, state, apply, update: (root) => line(root, () => update(root)), remove, report, edit, MODS, MARKER };
