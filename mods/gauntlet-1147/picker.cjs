// Dauntless Forever - Gauntlet mod for Dauntless 1.14.7
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// picker.cjs - the settings page (a small web page on this PC only) and the installer.
//   node picker.cjs [package folder]            opens the page
//   node picker.cjs --remove [package folder]   takes everything out again
'use strict';
const fs = require('fs'), path = require('path'), http = require('http'), crypto = require('crypto');
const { spawn } = require('child_process');
const FILES = path.join(__dirname, 'files');
const KEY_FILE = path.join(__dirname, '..', 'key.cjs'), KEY = require(KEY_FILE);
const MOD_FILES = ['gauntlet1147.js', 'catalog.json', 'tables.bin'];
const GAUNTLET = require(path.join(FILES, 'gauntlet1147.js'));
const MARK = 'GAUNTLET-MOD-1147';
const ANCHOR = /^([ \t]*)const dest = destinationFor\(b\);[^\r\n]*/gm;
const START_ANCHOR = /^let BASE_PORT = [^\r\n]*/gm;
const LOAD = "require(path.join(ROOT, 'data', 'gauntlet1147', 'gauntlet1147.js'))";
const HOOK = `try { ${LOAD}.join(b, ROOT, dest, p); } catch (e) { console.log('Gauntlet mod: ' + e.message); }   // ${MARK}`;
const START_HOOK = `try { ${LOAD}.start(ROOT); } catch (e) { console.log('Gauntlet mod: ' + e.message); }   // ${MARK}`;
const unhook = (t) => t.split(/(?<=\n)/).filter((l) => !l.includes(MARK)).join('');

const recorderOf = (root) => path.join(root, 'backend', 'recorder-1147.js');
const modDir = (root) => path.join(root, 'data', 'gauntlet1147');
const isPackage = (d) => { try { return fs.statSync(recorderOf(d)).isFile(); } catch { return false; } };
function findPackage(arg) {
  if (arg) { const d = path.resolve(arg); if (isPackage(d)) return d; throw new Error('No Dauntless 1.14.7 server files in ' + d); }
  const bases = [process.env.DL_DATA_DIR];
  if (process.env.LOCALAPPDATA) bases.push(path.join(process.env.LOCALAPPDATA, 'DauntlessOffline'), path.join(process.env.LOCALAPPDATA, 'DauntlessForever'));
  for (const b of bases) if (b && isPackage(path.join(b, 'versions', '1.14.7'))) return path.join(b, 'versions', '1.14.7');
  throw new Error('Dauntless 1.14.7 was not found. Start the launcher once and install 1.14.7, or drag its server files folder onto the .bat file.');
}
function writeSafe(f, data) { fs.writeFileSync(f + '.tmp', data); fs.renameSync(f + '.tmp', f); }
const same = (a, b) => { try { return fs.readFileSync(a).equals(fs.readFileSync(b)); } catch { return false; } };
function hooked(root) { return fs.readFileSync(recorderOf(root), 'utf8').includes(MARK); }
// Puts the mod's files and its two backend lines in place. Returns true when the running backend must be restarted.
function install(root) {
  KEY.need(root); const f = recorderOf(root), t = fs.readFileSync(f, 'utf8'); let changed = false;
  const plain = unhook(t), nl = plain.includes('\r\n') ? '\r\n' : '\n';
  if ((plain.match(ANCHOR) || []).length !== 1 || (plain.match(START_ANCHOR) || []).length !== 1) throw new Error('This version of the server files is not known to the mod (backend\\recorder-1147.js looks different). Nothing was changed.');
  const want = plain.replace(ANCHOR, (line, pad) => line + nl + pad + HOOK).replace(START_ANCHOR, (line) => line + nl + START_HOOK);
  // Another mod's lines may stand between ours and their place: the order does not matter, so it is left alone.
  const there = t.split(/\r?\n/).filter((l) => l.includes(MARK)).map((l) => l.trim());
  if (there.length !== 2 || there[0] !== START_HOOK || there[1] !== HOOK) { writeSafe(f, want); changed = true; }
  fs.mkdirSync(modDir(root), { recursive: true });
  for (const n of [...MOD_FILES, 'key.cjs']) { const s = n === 'key.cjs' ? KEY_FILE : path.join(FILES, n), d = path.join(modDir(root), n); if (!same(s, d)) { writeSafe(d, fs.readFileSync(s)); changed = true; } }
  return changed;
}
function remove(root) {
  const f = recorderOf(root), t = fs.readFileSync(f, 'utf8');
  if (t.includes(MARK)) writeSafe(f, unhook(t));
  let busy = 0; try { busy = GAUNTLET.sweep(root); } catch { }
  fs.rmSync(modDir(root), { recursive: true, force: true });
  if (busy) throw new Error('The game is still running and holds one mod file. Close the game, then remove the mod again.');
}
const configOf = (root) => path.join(modDir(root), 'config.json');
function readConfig(root) { try { return GAUNTLET.clean(JSON.parse(fs.readFileSync(configOf(root), 'utf8'))); } catch { return GAUNTLET.defaults(); } }
const pidOf = (root) => { try { return parseInt(fs.readFileSync(path.join(root, 'data', 'recorder.pid'), 'utf8').replace(/^\uFEFF/, ''), 10) || 0; } catch { return 0; } };
function backendRunning(root) { const pid = pidOf(root); if (!(pid > 0)) return false; try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }
// "Keep my server files" (launcher Settings, for modders): without it the launcher puts its own recorder back.
function keepsFiles(root) { try { return !!JSON.parse(fs.readFileSync(launcherFile(root), 'utf8').replace(/^\uFEFF/, '')).keepServerFiles; } catch { return null; } }
const launcherFile = (root) => path.join(root, '..', '..', 'launcher.json');
function keepFiles(root) {   // the same switch as in the launcher's Settings; the launcher reads this file every time it needs it
  const f = launcherFile(root), s = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); s.keepServerFiles = true; writeSafe(f, JSON.stringify(s, null, 2));
}
function lastHunts(root) { try { const l = JSON.parse(fs.readFileSync(path.join(modDir(root), 'last-hunts.json'), 'utf8')); return Array.isArray(l) ? l : []; } catch { return []; } }
// One text file with everything needed to see why the mod had no effect. No names, no accounts: the Windows user name is cut out.
function report(root, dir = __dirname) {
  const out = [], add = (t) => out.push(t), st = status(root), stat = (f) => { try { const s = fs.statSync(f); return `${s.size} bytes, ${s.mtime.toISOString()}`; } catch { return 'missing'; } };
  add('Gauntlet report ' + new Date().toISOString()); add(JSON.stringify({ ...st, root: undefined, hunts: undefined, key: KEY.unlocked(root) }));
  let v = ''; try { v = fs.readFileSync(path.join(root, '.package-version'), 'utf8').trim(); } catch { } add('server files: ' + v + '; recorder ' + stat(recorderOf(root)));
  for (const n of [...MOD_FILES, 'config.json']) add(`${n}: ${stat(path.join(modDir(root), n))}`);
  let kp = '', kv = ''; try { const d = path.join(root, 'data', 'keepopen1147'); kp = fs.readFileSync(path.join(d, 'running.txt'), 'utf8'); kv = require('crypto').createHash('sha256').update(fs.readFileSync(path.join(d, 'keepopen1147.js'))).digest('hex').slice(0, 12); } catch { }
  add('servers stay open after a restart: ' + (!fs.existsSync(path.join(root, 'data', 'keepopen1147')) ? 'not installed' : kp === pidOf(root) + ' ' + kv ? 'yes' : 'installed, but the backend was started before that'));
  add('config: ' + JSON.stringify(readConfig(root))); add('last hunts: ' + JSON.stringify(lastHunts(root), null, 1));
  try { const d = GAUNTLET.paksDir(root); add('paks in the game folder: ' + fs.readdirSync(d).filter((n) => /\.(pak|tmp)$|^~/i.test(n) && !/^Archon_/.test(n)).map((n) => n + ' ' + stat(path.join(d, n))).join('; ')); } catch (e) { add('Paks folder: ' + e.message); }
  const pick = (f, re, max) => { const l = GAUNTLET.readLog(f, 3e7).split(/\r?\n/).filter((x) => re.test(x)); add(`\n== ${path.basename(path.dirname(f))}/${path.basename(f)} (${stat(f)}), ${l.length} matching lines`); (max < 0 ? l.slice(max) : l.slice(0, max)).forEach((x) => add(x.slice(0, 400))); };
  const logs = path.join(root, 'logs'), dirs = [logs]; try { dirs.push(...fs.readdirSync(logs).filter((n) => /^server_run_/.test(n)).sort().slice(-4).map((n) => path.join(logs, n))); } catch { }
  pick(path.join(logs, 'recorder.out.log'), /Gauntlet mod:|Gauntlet Reset:|candidate\/(join|leave)|DELETE +\/candidate|HUNT SERVER|handler error/i, -200);
  pick(path.join(logs, 'party.log'), /./, -60);   // who was in a party and who followed the leader; accounts only, no names
  // Every matchmaking request with its answer; the game asks every few seconds, so repeats are left out.
  try {
    const f = path.join(logs, 'requests.jsonl'), size = fs.statSync(f).size, h = fs.openSync(f, 'r'), b = Buffer.alloc(Math.min(size, 6e7)); fs.readSync(h, b, 0, b.length, size - b.length); fs.closeSync(h);
    const l = []; let old = '';
    for (const x of b.toString('utf8').split('\n')) {
      if (!/"path":"\/candidate/.test(x) || /candidate\/(regions|player)/.test(x)) continue; let e; try { e = JSON.parse(x); } catch { continue; }
      const s = `${e.m} ${e.path} ${e.status} [${e.note || ''}]`, k = s.replace(/waiting \d+s/, 'waiting'); if (k !== old) l.push(e.t + ' ' + s); old = k;
    }
    add('\n== matchmaking requests'); l.slice(-120).forEach((x) => add(x.slice(0, 300)));
  } catch (e) { add('matchmaking requests: ' + e.message); }
  pick(path.join(logs, 'client_engine.log'), /matchmak|StatusCheckTask|candidate|Travel|NetworkFailure|ConnectionLost|Connection (Timed|Closed)|PendingNet|Browse:|LogParty|PartyClient|1147_.*pak/i, -150);   // this PC's own game
  pick(path.join(logs, 'recorder.err.log'), /./, 30);
  // The newest hunt servers (each has its own numbered log, some of them from weeks ago): what matters from its log, then its last lines as they are (a crash shows there).
  const noise = /Font|LogSlate|Catalog|LogPhoenix|Inventory|HuntPass|voip_|CDO Constructor|MLSDK|DeviceProfile|ChromaSDK|InteractionAbility|PlayerJourney|has not had the objective class/;
  try {   // Trials and Gauntlet Reset's own notes on the hunt servers
    const d = path.join(GAUNTLET.paksDir(root), '..', '..', 'Binaries', 'Win64', 'ue4ss', 'Mods', 'TrialRestartF6');
    for (const n of fs.readdirSync(d).filter((x) => /^(server_878[1-9]|client)\.log$|^players_\d+\.txt$/.test(x))) { add('\n== Reset, ' + n + ' (' + stat(path.join(d, n)) + ')'); if (n.endsWith('.log')) GAUNTLET.readLog(path.join(d, n), 3e7).split(/\r?\n/).filter((x) => /group|received|pressed|frame|loaded/.test(x)).slice(-60).forEach((x) => add(x.slice(0, 300))); }
  } catch { }
  const tail = (f, n) => { const l = GAUNTLET.readLog(f, 3e7).split(/\r?\n/).filter(Boolean); add(`-- last lines of ${path.basename(f)} (${stat(f)}, ${l.length} lines)`); l.slice(-n).forEach((x) => add(x.slice(0, 400))); };
  for (const d of dirs) {
    let l = []; try { l = fs.readdirSync(d); } catch { }
    const when = (x) => { try { return fs.statSync(path.join(d, x)).mtimeMs; } catch { return 0; } };
    for (const n of l.filter((x) => /^place\d+_engine\.log$/.test(x)).sort((a, b) => when(b) - when(a)).slice(0, 6)) {
      const f = path.join(d, n), k = n.replace('_engine.log', '');
      pick(f, { test: (x) => !noise.test(x) && /^(?!.*Archon_\w+-WindowsClient).*(Mounting pak file|Gauntlet(Off)?1147|gauntlet|MonsterClass|HuntSystem|Behemoth|Login request|Join request|Join succeeded|NotifyAccepting|Connection (Timed|Closed)|UNetConnection::Close|PreLogin|Fatal|Critical|Assert|Ensure|\[(Error|Warning)\]|: (Error|Warning):)/i.test(x) }, 60);
      tail(f, 40);
      for (const o of [k + '_loader.log', k + '_engine_err.log']) if (l.includes(o)) tail(path.join(d, o), 40);
    }
  }
  for (const n of ['server_hunt_failed.json', 'wanted.json', 'server_hunt.json']) try { add(n + ': ' + fs.readFileSync(path.join(root, 'data', n), 'utf8').slice(0, 1500)); } catch { }
  let ll = []; try { ll = fs.readdirSync(path.join(root, '..', '..')).filter((n) => /\.log$/.test(n)); } catch { }
  for (const n of ll) pick(path.join(root, '..', '..', n), /1\.14\.7.*(server files|package)|\bkeep server files|package.*checked/i, 40);
  let t = out.join('\r\n'); for (const n of [process.env.USERNAME, process.env.COMPUTERNAME]) if (n && n.length > 1) t = t.split(n).join('XXXX');
  const who = []; t = t.replace(/\b[A-Z0-9]{26}\b/g, (x) => { if (!who.includes(x)) who.push(x); return 'ACCOUNT' + (who.indexOf(x) + 1); }).replace(/([?&]Name=)[^?&\s]*/gi, '$1XXXX');
  t = t.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]*/g, 'TOKEN').replace(/([\\/]Users[\\/])[^\\/]+/gi, '$1XXXX');
  const f = path.join(dir, 'GAUNTLET REPORT.txt'); fs.writeFileSync(f, t); return f;
}
let oldBackend = 0;   // the backend that was running when the mod's files changed: it still has the old ones
const filesChanged = (root) => { if (backendRunning(root)) oldBackend = pidOf(root); };
function status(root) {
  const running = backendRunning(root), needRestart = running && pidOf(root) === oldBackend;
  const hook = hooked(root), config = fs.existsSync(configOf(root));
  return { root, installed: hook && config, undone: config && !hook, running, needRestart, keeps: keepsFiles(root), hunts: lastHunts(root) };
}
function apply(root, raw) {
  KEY.need(root); const cfg = GAUNTLET.clean(raw);
  for (let i = 1; i <= cfg.levels.length * 2; i++) GAUNTLET.build(cfg, i);
  for (let i = 1; i <= cfg.cycles.length + 1; i++) GAUNTLET.build(cfg, i * cfg.levels.length + 1);   // everything must build before anything is written
  for (const s of Object.keys(cfg.edits)) for (const n of Object.keys(cfg.edits[s])) GAUNTLET.build(cfg, Number(n), Number(s));
  GAUNTLET.buildAll(cfg);
  const probe = path.join(GAUNTLET.paksDir(root), 'gauntlet1147-test.tmp');
  try { fs.writeFileSync(probe, ''); fs.rmSync(probe); } catch (e) { throw new Error(`The mod cannot write into the game's Paks folder (${e.code}). Nothing was changed.`); }
  const changed = install(root); if (changed) filesChanged(root);
  writeSafe(configOf(root), JSON.stringify(cfg, null, 1));
  return cfg;
}

const send = (s, code, o) => { s.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); s.end(JSON.stringify(o)); };
// Answers the page's requests. dir: where reports go; before: runs ahead of a save.
function app(root, { dir = __dirname, before = () => { } } = {}) {
  const page = fs.readFileSync(path.join(__dirname, 'page.html'), 'utf8');
  const { catalog, MAX, LIMIT, LOOP, CYCLE, HP, OWN, ARENAS } = GAUNTLET;
  return (u, q, s) => {
    const json = (code, o) => send(s, code, o);
    if (q.method === 'GET' && u.pathname === '/') { s.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return s.end(page); }
    const icon = /^\/(icons\/[a-z-]+\.webp|background\.webp|symbol\.webp)$/.exec(u.pathname);
    if (q.method === 'GET' && icon) return fs.readFile(path.join(__dirname, icon[1]), (e, d) => { if (e) return json(404, { error: 'not found' }); s.writeHead(200, { 'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=86400' }); s.end(d); });
    const run = (body) => {
      try {
        if (u.pathname === '/state') return json(200, { catalog, MAX, LIMIT, LOOP, CYCLE, HP, OWN, ARENAS, config: readConfig(root), defaults: GAUNTLET.defaults(), status: status(root) });
        if (q.method === 'POST' && u.pathname === '/apply') { const c = JSON.parse(body); before(); const config = apply(root, c); return json(200, { config, status: status(root) }); }
        if (q.method === 'POST' && u.pathname === '/remove') { remove(root); return json(200, { status: status(root) }); }
        if (q.method === 'POST' && u.pathname === '/keep') { keepFiles(root); return json(200, { status: status(root) }); }
        if (q.method === 'POST' && u.pathname === '/report') return json(200, { file: report(root, dir) });
        json(404, { error: 'not found' });
      } catch (e) { json(400, { error: e.message }); }
    };
    let body = ''; q.setEncoding('utf8'); q.on('data', (d) => { body += d; if (body.length > 2000000) q.destroy(); }); q.on('end', () => run(body));
  };
}
// A page on this PC only, and only with the key in its address.
function listen(title, root, answer) {
  const key = crypto.randomBytes(16).toString('hex');
  const srv = http.createServer((q, s) => {
    const u = new URL(q.url, 'http://127.0.0.1');
    if (q.headers.host !== `127.0.0.1:${srv.address().port}` || u.searchParams.get('key') !== key) return send(s, 403, { error: 'Open this page from the .bat file.' });
    answer(u, q, s);
  });
  srv.listen(0, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${srv.address().port}/?key=${key}`;
    console.log(title + ' for Dauntless 1.14.7\n\nServer files: ' + root + '\nThe settings page: ' + url + '\n\nKeep this window open while you use the page. Close it when you are done; the mod stays in place.');
    if (process.platform === 'win32') spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { stdio: 'ignore', detached: true }).unref();
  });
  return srv;
}
const serve = (root) => listen('Gauntlet mod', root, app(root));
if (require.main === module) {
  const args = process.argv.slice(2), rm = args.includes('--remove');
  try { const root = findPackage(args.find((a) => !a.startsWith('--'))); if (rm) { remove(root); console.log('The Gauntlet mod was removed from ' + root); } else serve(root); }
  catch (e) { console.error(e.message); process.exitCode = 1; }
}
module.exports = { app, listen, filesChanged, keepFiles, report, install, remove, apply, status, readConfig, findPackage, serve, MARK };
