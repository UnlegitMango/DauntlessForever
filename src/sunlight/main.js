// Sunlight - a launcher for Dauntless
// Copyright (C) 2026 the Sunlight authors. Licence: AGPL-3.0-only.
// Based on src/main/main.js of Dauntless Forever, Copyright (C) 2026 Addison2k,
// https://github.com/addison2k/DauntlessForever. Written December 2026.
// main.js - one window and one thing at a time: download, set up, play solo, host for friends, or join a friend.
// The work itself is done by Addison2k's code: downloader, versions, runner, repair and the packages in
// resources/versions. Nothing here talks to the Dauntless Forever online services.
'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, clipboard } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const P = require('../main/paths');
const settings = require('../main/settings');
const V = require('../main/versions');
const R = require('../main/runner');
const D = require('../main/downloader');
const RP = require('../main/repair');
const { NAME_RE } = require('../main/player');
const H = require('./hosting');

const LINKS = {
  original: 'https://github.com/addison2k/DauntlessForever',
  source: require('../../package.json').repository.url,
  tailscale: 'https://tailscale.com/download',
};
// Some graphics drivers leave smears in Electron windows; this one is simple enough to draw without the card.
app.disableHardwareAcceleration();

let win = null, versions = [], quitting = false;
let job = null;        // { kind, version, text, pct, detail, host, stopping }; null = nothing is going on
let notice = null;     // { bad, text }: how the last job ended
const byId = (id) => versions.find(v => v.id === id);
const current = () => byId(settings.load().lastVersion) || versions[versions.length - 1];

// ---------------------------------------------------------------- log and state
function log(...a) {
  try {
    const f = P.ensureDir(P.dataRoot()) && P.launcherLog();
    try { if (fs.statSync(f).size > 2e6) fs.renameSync(f, f + '.old'); } catch {}
    fs.appendFileSync(f, new Date().toISOString() + ' ' + a.join(' ') + '\n');
  } catch {}
}
const send = (channel, data) => { if (win && !win.isDestroyed()) win.webContents.send(channel, data); };
function line(text, bad) { log(bad ? '!' : ' ', text); send('log', { text: String(text), bad: !!bad }); }
function state() {
  const v = current(), s = V.status(v), saved = settings.load();
  const step = s.game !== 'ok' ? 'download' : s.setup !== 'ready' ? 'setup' : 'ready';
  return {
    app: app.getVersion(), name: saved.playerName || '', notice,
    versions: versions.map(x => ({ id: x.id, era: x.era })),
    version: { id: v.id, era: v.era, released: v.released, downloadGB: v.download.downloadGB, installedGB: v.download.installedGB,
      step, partial: s.game === 'partial', wrong: s.game === 'wrong', gameDir: s.gameDir },
    gamesRoot: gamesRoot(), addresses: P.MOCK ? MOCK_ADDRESSES : H.addresses(), hostAddress: saved.hostAddress || '',
    lastCode: (saved.lastCodes || {})[v.id] || '',
    job: job && { kind: job.kind, version: job.version, text: job.text, pct: job.pct, detail: job.detail, stopping: !!job.stopping, host: job.host || null },
  };
}
const push = () => send('state', state());
function show(patch) { if (job) { Object.assign(job, patch); push(); } }
const MOCK_ADDRESSES = [{ address: '192.168.1.50', tailscale: false, name: 'Wi-Fi' }, { address: '100.101.12.7', tailscale: true, name: 'Tailscale' }];

// Everything that takes a while goes through here, so there is only ever one.
async function run(kind, v, work) {
  if (job) throw new Error('Wait for the current job to finish first.');
  job = { kind, version: v.id, text: '', pct: null, detail: '' };
  notice = null; log('start', kind, v.id); push();
  try {
    const text = await work(job);
    notice = text ? { bad: false, text } : null;
  } catch (e) {
    notice = job.stopping ? null : { bad: true, text: friendly(e.message) };
    log('failed', kind, v.id, e.message);
  } finally { log('end', kind, v.id); job = null; push(); }
}
// The packages speak of their .bat files; here those are buttons.
const friendly = (t) => String(t).replace(/^STOPPED:\s*/, '')
  .replace(/(Double-click|Run|run) "1 - SETUP\.bat"( again)?( first)?/g, 'use Tools > Set up again')
  .replace(/^./, c => c.toUpperCase());

// ---------------------------------------------------------------- files
function gamesRoot() {
  const s = settings.load();
  if (s.gamesRoot) return s.gamesRoot;
  return P.IS_WIN ? (P.dataRoot().match(/^[A-Za-z]:/) || ['C:'])[0] + '\\Games' : path.join(app.getPath('home'), 'Games');
}
function folderBytes(dir) {
  let n = 0, list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return 0; }
  for (const e of list) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) n += folderBytes(p); else try { n += fs.statSync(p).size; } catch {}
  }
  return n;
}
async function freeBytes(dir) {
  let d = dir; while (!fs.existsSync(d) && path.dirname(d) !== d) d = path.dirname(d);
  try { const s = await fs.promises.statfs(d); return s.bavail * s.bsize; } catch { return Infinity; }
}
// The server files (scripts, backend) in the launcher's data folder: copied the first time, renewed with a new Sunlight.
async function serverFiles(v) {
  if (P.MOCK) return;
  if (V.needsSync(v)) { show({ text: 'Copying the server files' }); await V.syncPackageAsync(v); }
  const r = V.verifyPackage(v);
  if (!r.ok) throw new Error('Some server files are missing or changed (' + r.bad.slice(0, 3).join(', ') + '). An antivirus usually removed them. Use Tools > Allow in Windows Defender, then Tools > Put back the server files.');
}

// ---------------------------------------------------------------- download and set-up
async function download(v) {
  const root = gamesRoot(), dir = path.join(root, v.download.folderName);
  if (!P.MOCK) {
    const need = v.download.installedGB * 2 * 1073741824 - folderBytes(dir), free = await freeBytes(root);
    if (free < need) throw new Error(`The download needs about ${Math.ceil(need / 1073741824)} GB more on that drive, and it has ${Math.floor(free / 1073741824)} GB free. Free some space or choose another folder.`);
  }
  show({ text: 'Downloading from Epic', pct: 0 });
  const r = await D.download(v, dir, (p) => {
    if (p.stage === 'assemble') show({ text: 'Putting the game files together', pct: p.stagePct, detail: `${p.stageDone}${p.stageTotal ? ' of ' + p.stageTotal : ''}` });
    else if (p.stage === 'cleanup') show({ text: 'Tidying up', pct: null, detail: '' });
    else show({ pct: p.pct, detail: [`${p.done} of ${p.total}`, p.speed, p.eta && p.eta + ' left'].filter(Boolean).join(', ') });
  }, line);
  if (job.stopping) throw new Error('Stopped.');
  if (r.code !== 0 || r.failed) throw new Error((r.error || r.errorLine || (r.failed ? r.failed + ' pieces could not be downloaded' : 'The download stopped')).replace(/^Error:\s*/i, '').replace(/\.$/, '') + '. Press Download again: it carries on where it stopped.');
  if (P.MOCK) return;
  const g = V.resolveGameDir(dir, v.exeRel);
  if (!g) throw new Error('The download finished, but the game is not in the folder. Press Download again.');
  settings.setVersionEntry(v.id, { gameDir: g });
}
async function setUp(v) {
  job.kind = 'setup';   // from here on it runs to the end: Stop would leave half an installer behind
  await serverFiles(v);
  show({ text: 'Setting up', pct: null, detail: 'Windows may ask for permission to install DirectX or Visual C++.' });
  const g = V.knownGameDir(v);
  if (!P.MOCK) V.seedConfig(v, g);
  const why = [];
  const code = await R.runHidden(v.id + ':setup', 'setup', path.join(v.dataDir, v.package.setup), ['-Auto'], (t, bad) => { if (/^STOPPED:/.test(t.trim())) why.push(t.trim()); line(t, bad); });
  if (code !== 0) throw new Error(why[0] || 'Set-up did not finish. The details below say why.');
}

// ---------------------------------------------------------------- playing
async function ready(v) {
  const s = V.status(v);
  if (!P.MOCK && (s.game !== 'ok' || s.setup !== 'ready')) throw new Error('The game is not set up yet.');
  await serverFiles(v);
}
// solo and hosting are the same: the backend and the game servers on this PC, then the game. onStep(1..3) follows them.
async function playHere(v, env, onStep) {
  let why = '', trouble = false;
  const code = await R.runHidden(v.id, 'play', path.join(v.dataDir, v.package.play), [], (t, bad) => {
    const l = t.trim(), m = /^([123])\/3 /.exec(l);
    if (/^STOPPED:/.test(l)) why = l;
    if (/Something went wrong above/.test(l)) trouble = true;
    line(t, bad);
    if (m) onStep(+m[1]);
    else if (/^Shutting down/.test(l)) show({ text: 'Saving and closing', detail: '' });
  }, { env });
  if (job.stopping) return;
  if (code !== 0) throw new Error(why || 'The game did not start. The details below say why.');
  if (trouble) throw new Error('The game closed with a problem. The details below say more.');
}
const STEPS = ['', 'Starting the backend', 'Starting Ramsgate', 'Playing'];
const solo = (v) => run('solo', v, async () => {
  await ready(v);
  await playHere(v, {}, (n) => show({ text: STEPS[n], detail: n === 2 ? 'This takes a minute or two.' : '' }));
});

const friendsFile = () => path.join(P.dataRoot(), 'friends-162.json');
function friendKeys() { try { return JSON.parse(fs.readFileSync(friendsFile(), 'utf8')); } catch { return {}; } }
function codesFor(v, address) {
  if (v.id !== '1.6.2') return [{ name: '', code: address }];
  return Object.entries(friendKeys()).map(([name, key]) => ({ name, code: `${address}|${key}` }));
}
async function addFriend(name) {
  name = String(name || '').trim();
  if (!NAME_RE.test(name)) throw new Error('A friend\'s name is 3 to 16 letters, numbers or _.');
  if (!job || job.kind !== 'host' || job.version !== '1.6.2' || !job.host || !job.host.backend) throw new Error('Start hosting 1.6.2 first.');
  const keys = friendKeys();
  if (Object.keys(keys).some(k => k.toLowerCase() === name.toLowerCase())) throw new Error(`${name} already has a code.`);
  const v = byId('1.6.2');
  keys[name] = P.MOCK ? 'UUK_mock' + name : await H.makeAccount(V.online(v), name);
  fs.writeFileSync(friendsFile(), JSON.stringify(keys, null, 2));
  if (job && job.host) { job.host.codes = codesFor(v, job.host.address); push(); }
}
const host = (v, address) => run('host', v, async (me) => {
  const list = P.MOCK ? MOCK_ADDRESSES : H.addresses();
  if (!list.some(a => a.address === address)) throw new Error('That address is not on this PC any more. Pick another one and press Host again.');
  settings.update(s => { s.hostAddress = address; });
  await ready(v);
  if (!P.MOCK && await H.answers(V.online(v))) throw new Error(`Dauntless ${v.id} is already running on this PC. Close it (or use Tools > Close anything left running), then host again.`);
  show({ text: 'Opening the game\'s ports', detail: 'Windows asks for permission. Choose Yes.' });
  const close = P.MOCK ? () => {} : await H.openPorts(v.id, path.join(P.bundledRoot(), 'sunlight', 'firewall.ps1'), path.join(P.dataRoot(), 'hosting'), () => me.stopping);
  try {
    if (me.stopping) return;
    me.host = { address, backend: false, open: false, codes: codesFor(v, address) };
    await playHere(v, H.hostEnv(v.id, address), (n) => {
      if (n >= 2) me.host.backend = true;
      if (n === 3) me.host.open = true;
      show({ text: n === 3 ? 'Hosting' : STEPS[n], detail: n === 2 ? 'This takes a minute or two.' : '' });
    });
  } finally { close(); }
});
const join = (v, text) => {
  const { code, error } = H.checkCode(v.id, text);
  if (error) throw new Error(error);
  return run('join', v, async () => {
    await ready(v);
    settings.update(s => { s.lastCodes = { ...(s.lastCodes || {}), [v.id]: code }; });
    show({ text: 'In your friend\'s game', detail: 'A second window shows the connection. Close the game to leave: your Slayer comes home with you.' });
    const r = await R.runVisible(v.id + ':join', 'join', V.online(v).joinPath, ['-Code', code], 'Sunlight - in a friend\'s game (keep open)', { closeWhenDone: true });
    if (r !== 0) throw new Error('The connection to your friend ended with a problem. If you never got in, check that they are still hosting and that you are both on the same network or Tailscale.');
  });
};
async function closeEverything(v) {
  R.killTree(v.id);
  if (!P.MOCK && fs.existsSync(path.join(v.dataDir, v.package.play))) await R.runStop(v, line);
}
async function stop() {
  if (!job || job.stopping) return;
  const v = byId(job.version), kind = job.kind;
  if (kind === 'join') throw new Error('Close the game to leave. That way your Slayer comes home.');
  if (kind === 'setup' || kind === 'tool') throw new Error('This cannot be stopped halfway. It will be done in a moment.');
  show({ stopping: true, text: 'Stopping', detail: '' });
  if (kind === 'download') D.cancel(v.id);
  else if (kind === 'check') RP.cancel(v.id);
  else await closeEverything(v);
}

// ---------------------------------------------------------------- tools
function adminPowerShell(script) {
  // the script travels as base64 text, so no path in it can be read as a command by the first PowerShell
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  const outer = `try { $p = Start-Process powershell.exe -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile -EncodedCommand ${encoded}'; exit $p.ExitCode } catch { exit 5 }`;
  return new Promise((resolve) => {
    const c = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', outer], { windowsHide: true, stdio: 'ignore' });
    c.on('exit', resolve); c.on('error', () => resolve(1));
  });
}
const TOOLS = {
  check: (v) => run('check', v, async () => {
    const g = V.knownGameDir(v);
    if (!g) throw new Error('There is no game to check yet. Download it first.');
    show({ text: 'Checking the game files' });
    const r = await RP.checkAndRepair(v, g, (p) => show({ text: p.phase === 'repair' ? 'Repairing the game files' : 'Checking the game files', pct: p.pct, detail: p.text }), line);
    if (!r.ok) throw new Error(r.error);
    return r.repaired ? `Repaired ${r.repaired} game files.` : `All ${r.checked} game files are fine.`;
  }),
  setup: (v) => run('setup', v, async () => { await setUp(v); return 'Set-up is done.'; }),
  files: (v) => run('tool', v, async () => {
    show({ text: 'Putting back the server files' });
    V.applyPackage(v, path.join(v.bundledDir, v.package.dir), V.bundledPackageVersion(v));
    return 'The server files are back in place.';
  }),
  defender: async (v) => {
    const dirs = [P.dataRoot(), V.knownGameDir(v)].filter(Boolean);
    const r = await dialog.showMessageBox(win, { type: 'question', buttons: ['Allow these folders', 'Cancel'], defaultId: 0, cancelId: 1,
      message: 'Stop Windows Defender from scanning these folders?',
      detail: dirs.join('\n') + '\n\nThe game server is a changed copy of Dauntless, and antivirus programs sometimes delete parts of it. Windows will ask for permission. With another antivirus, add the same folders in its own settings.' });
    if (r.response !== 0) return;
    await run('tool', v, async () => {
      show({ text: 'Changing Windows Defender' });
      const code = await adminPowerShell("$ErrorActionPreference = 'Stop'; " + dirs.map(d => `Add-MpPreference -ExclusionPath '${d.replace(/'/g, "''")}'`).join('; '));
      if (code !== 0) throw new Error('Windows Defender was not changed. If you use another antivirus, add these folders there: ' + dirs.join(' and '));
      return 'Windows Defender leaves the game alone now.';
    });
  },
  cleanup: (v) => run('tool', v, async () => { show({ text: 'Closing leftovers' }); await closeEverything(v); return 'Nothing is left running.'; }),
  uninstall: async (v) => {
    const r = await dialog.showMessageBox(win, { type: 'question', buttons: ['Take the files out', 'Cancel'], defaultId: 1, cancelId: 1,
      message: `Take Sunlight's files out of the ${v.id} game folder?`, detail: 'Your Slayer and the game stay on this PC. To play again, press Set up.' });
    if (r.response !== 0) return;
    await run('tool', v, async () => {
      show({ text: 'Taking the files out', detail: 'Follow the window that opened.' });
      const code = await R.runVisible(v.id + ':setup', 'setup', path.join(v.dataDir, v.package.setup), v.package.uninstallArgs, 'Sunlight - take the files out');
      if (code !== 0) throw new Error('That did not finish. The window that opened says why.');
      return 'The game folder is back as it was.';
    });
  },
  saves: (v) => { shell.openPath(fs.existsSync(v.dataDir) ? v.dataDir : P.ensureDir(P.dataRoot())); },
  game: (v) => { const g = V.knownGameDir(v); if (!g) throw new Error('There is no game folder yet.'); shell.openPath(g); },
};

// ---------------------------------------------------------------- what the window can ask for
const ACTIONS = {
  state,
  name(name) {
    name = String(name || '').trim();
    if (!NAME_RE.test(name)) throw new Error('Use 3 to 16 letters, numbers or _, without spaces.');
    settings.update(s => { s.playerName = name; });
  },
  version(id) { if (byId(id)) { settings.update(s => { s.lastVersion = id; }); if (!job) notice = null; } },
  download: () => { const v = current(); return run('download', v, async () => { await download(v); await setUp(v); return 'Ready to play.'; }); },
  setup: () => TOOLS.setup(current()),
  async pickGame() {
    const v = current();
    const r = await dialog.showOpenDialog(win, { title: `Choose the Dauntless ${v.id} folder (the one with Archon inside)`, properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return;
    const g = V.resolveGameDir(r.filePaths[0], v.exeRel);
    if (!g) throw new Error('There is no Dauntless in that folder. Choose the one with Archon inside.');
    if (V.sha256(path.join(g, v.exeRel)) !== v.exeSha256.toUpperCase()) throw new Error(`That is a different version of Dauntless, not ${v.id}.`);
    settings.setVersionEntry(v.id, { gameDir: g });
    await TOOLS.setup(v);
  },
  async pickRoot() {
    const r = await dialog.showOpenDialog(win, { title: 'Choose where the game goes', properties: ['openDirectory', 'createDirectory'] });
    if (!r.canceled && r.filePaths[0]) settings.update(s => { s.gamesRoot = r.filePaths[0]; });
  },
  solo: () => solo(current()),
  host: (address) => host(current(), String(address || '')),
  join: (code) => join(current(), code),
  addFriend, stop,
  copy: (text) => { clipboard.writeText(String(text).slice(0, 300)); },
  tool: (name) => { if (!Object.hasOwn(TOOLS, name)) throw new Error('Unknown tool.'); return TOOLS[name](current()); },
  link: (name) => { if (Object.hasOwn(LINKS, name)) shell.openExternal(LINKS[name]); },
};
ipcMain.handle('do', async (_e, action, ...args) => {
  try {
    if (!Object.hasOwn(ACTIONS, action)) throw new Error('Unknown action.');
    const value = await ACTIONS[action](...args);
    if (action !== 'state') push();
    return { ok: true, value };
  } catch (e) { return { ok: false, error: friendly(e.message) }; }
});

// ---------------------------------------------------------------- the window
// Closing while the game runs would leave its servers behind, so it asks, stops them, and then closes.
async function onClose(e) {
  if (quitting || !job || job.kind === 'join') return;
  e.preventDefault();
  if (job.stopping) return;
  if (job.kind === 'setup' || job.kind === 'tool') { dialog.showMessageBox(win, { message: 'Set-up is still working. Close Sunlight when it is done.' }); return; }
  const playing = job.kind === 'solo' || job.kind === 'host';
  const r = await dialog.showMessageBox(win, { type: 'question', buttons: ['Stop and close', 'Keep open'], defaultId: 1, cancelId: 1,
    message: job.kind === 'host' ? 'Stop hosting and close?' : playing ? 'Stop the game and close?' : 'Stop the download and close?',
    detail: job.kind === 'host' ? 'Your friends will be disconnected.' : playing ? 'The game and its servers close too.' : 'It carries on where it stopped next time.' });
  if (r.response !== 0) return;
  try { await stop(); } catch (err) { log('close', err.message); }
  for (let i = 0; i < 40 && job; i++) await new Promise(res => setTimeout(res, 250));
  quitting = true; win.close();
}
app.whenReady().then(() => {
  versions = V.loadRegistry().filter(v => v.package);
  log('Sunlight', app.getVersion(), P.dataRoot());
  if (!settings.load().lastVersion) settings.update(s => { s.lastVersion = '1.14.7'; });
  for (const v of versions) R.clearScriptTemp(v.dataDir);
  win = new BrowserWindow({
    width: 1120, height: 740, minWidth: 900, minHeight: 640, title: 'Sunlight', backgroundColor: '#cfe6ee', autoHideMenuBar: true,
    icon: path.join(P.bundledRoot(), app.isPackaged ? 'icon.png' : '../build/sunlight.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('close', onClose);
  win.on('focus', push);   // a cable plugged in, Tailscale switched on, a folder moved
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
}).catch((e) => {   // without this a broken install would open nothing at all
  log('did not start', e.stack || e.message);
  dialog.showErrorBox('Sunlight could not start', e.message + '\n\nUnzip or install Sunlight again. An antivirus may have removed some of its files.');
  app.exit(1);
});
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());
