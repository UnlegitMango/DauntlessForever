// Dauntless Forever - the Leaderboards tab of the mods for Dauntless 1.14.7
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// The runs are in a Google Sheet of the person who hands out the mods. A small script in that sheet (owner/leaderboard.gs)
// gives out the approved runs and takes new ones. Its address is in address.txt.
'use strict';
const fs = require('fs'), path = require('path');
const KEY = require('../key.cjs');
const cat = (d) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', d, 'files', 'catalog.json'), 'utf8'));
const HC = cat('heroic-escalation-1147'), TC = cat('trials-1147'), DATA = JSON.parse(fs.readFileSync(path.join(__dirname, 'boards.json'), 'utf8'));
const MAX_TIME = 7200, MAX_LEVEL = 800;
const ADDRESS = /^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]{20,200}\/exec$/;
const testing = process.env.DF_MODS_TEST_LEADERBOARD;   // only for the tests: a script on this PC instead of Google's

// ---------------------------------------------------------------- the lists: standard ones, and what a changed run may be
const beh = (k) => ({ id: k, name: TC.behemoths[k].name, sub: TC.behemoths[k].element, icon: TC.behemoths[k].icon });
const modName = (k) => (k === 'HM_ZERO_SELF_REVIVE' ? 'no self-revives' : (TC.modifiers[k] || {}).name || k);
const byName = (a, b) => a.name.localeCompare(b.name) || a.sub.localeCompare(b.sub);
const seasons = [1, 2, 3, 4, 5].map((n) => ({ id: String(n), name: 'Season ' + n, sub: '' })), heroics = HC.heroics.map((h) => ({ id: h.id, name: h.element, sub: h.bossName, icon: (HC.behemoths[h.boss] || TC.behemoths[h.boss] || {}).icon }));
const BOARDS = {
  trials: { standard: DATA.trials.map((t) => ({ ...beh(t.behemoth), sub: TC.behemoths[t.behemoth].element + ', ' + t.modifiers.map(modName).join(' + ') })).sort(byName), custom: Object.keys(TC.behemoths).map(beh).sort(byName) },
  heroic: { standard: heroics, custom: heroics },
  gauntlet: { standard: seasons, custom: [...seasons, { id: 'own', name: 'My own levels', sub: '' }] },
};

// ---------------------------------------------------------------- one run; everything that comes in or goes out passes here
const str = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ').trim().slice(0, n);
const video = (v) => { const m = /^(?:https?:\/\/)?(?:www\.|m\.)?(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|live\/|embed\/))([\w-]{11})(?![\w-])/.exec(str(v, 300)); return m ? m[1] : ''; };
function clean(r) {
  if (!r || typeof r !== 'object') throw new Error('Nothing was filled in.');
  const mode = str(r.mode, 20), custom = r.custom === true, B = Object.prototype.hasOwnProperty.call(BOARDS, mode) && BOARDS[mode][custom ? 'custom' : 'standard'];
  if (!B) throw new Error('Choose Trials, Heroic Escalation or Gauntlet.');
  const o = { mode, custom, board: str(r.board, 60) }; if (!B.some((x) => x.id === o.board)) throw new Error(mode === 'trials' ? 'Choose the behemoth.' : mode === 'heroic' ? 'Choose the escalation.' : 'Choose the season.');
  o.time = Math.round(Number(r.time) * 100) / 100; if (!(o.time > 0 && o.time <= MAX_TIME)) throw new Error('Type the time as minutes and seconds, such as 3:27 or 3:27.45.');
  o.level = 0; if (mode === 'gauntlet') { o.level = Number(r.level); if (!(Number.isInteger(o.level) && o.level > 0 && o.level <= MAX_LEVEL)) throw new Error('Type the level, 1 to ' + MAX_LEVEL + '.'); }
  o.players = (Array.isArray(r.players) ? r.players : []).slice(0, 4).map((p) => ({ name: str(p && p.name, 32), weapon: str(p && p.weapon, 30), omnicell: str(p && p.omnicell, 30) }));
  if (!o.players.length) throw new Error('Type the Slayer\'s name.');
  for (const p of o.players) {
    if (!p.name) throw new Error('Type the name of every Slayer.');
    if (!DATA.weapons.includes(p.weapon)) throw new Error('Choose the weapon of ' + p.name + '.');
    if (!DATA.omnicells.includes(p.omnicell)) throw new Error('Choose the omnicell of ' + p.name + '.');
  }
  o.changes = custom ? str(r.changes, 300) : ''; if (custom && !o.changes) throw new Error('Say what was changed.');
  o.video = video(r.video); if (str(r.video, 300) && !o.video) throw new Error('This is not a link to a YouTube video.');
  return o;
}

// ---------------------------------------------------------------- the sheet
const own = (root) => path.join(root, 'data', 'mods-leaderboard.json');   // this player's name and last choices
const readOwn = (root) => { try { const o = JSON.parse(fs.readFileSync(own(root), 'utf8')); return o && typeof o === 'object' ? o : {}; } catch { return {}; } };
const writeOwn = (root, o) => fs.writeFileSync(own(root), JSON.stringify({ ...readOwn(root), ...o }, null, 1));
function address(root) {
  if (testing) return testing;
  let a = ''; try { a = fs.readFileSync(path.join(__dirname, 'address.txt'), 'utf8').trim(); } catch { }
  if (!a) a = String(readOwn(root).address || ''); return ADDRESS.test(a) ? a : '';
}
async function ask(url, body) {
  let t; try { const r = await fetch(url, { method: body ? 'POST' : 'GET', ...(body ? { body: JSON.stringify(body), headers: { 'Content-Type': 'text/plain;charset=utf-8' } } : {}), signal: AbortSignal.timeout(30000) }); t = await r.text(); }
  catch { throw new Error('The leaderboard could not be reached. Check your internet connection and try again.'); }
  let j; try { j = JSON.parse(t); } catch { throw new Error('The leaderboard did not answer as it should. Its script may not be open to "Anyone".'); }
  if (j.error) throw new Error(str(j.error, 200)); return j;
}
let kept = null;   // { url, at, runs }
async function runs(root, fresh) {
  const url = address(root); if (!url) return [];
  if (!kept || kept.url !== url || fresh || Date.now() - kept.at > 60000) {
    const j = await ask(url), l = []; for (const r of Array.isArray(j.runs) ? j.runs : []) try { l.push({ ...clean(r), date: /^\d{4}-\d\d-\d\d/.test(r.date) ? r.date.slice(0, 10) : '' }); } catch { }   // a row that was edited into something else is left out
    kept = { url, at: Date.now(), runs: l };
  }
  return kept.runs;
}
async function sendRun(root, raw) {
  const url = address(root); if (!url) throw new Error('The leaderboards are not connected yet.');
  const r = clean(raw), id = /^[\w-]{8,64}$/.test(raw.id) ? raw.id : ''; if (!id) throw new Error('Reload the page and try again.');
  const name = BOARDS[r.mode][r.custom ? 'custom' : 'standard'].find((b) => b.id === r.board);
  const a = await ask(url, { ...r, id, boardName: name.name, pc: KEY.pcCode() }); if (!a.ok) throw new Error('The leaderboard did not take the run. Try again.');
  const p = r.players[0]; writeOwn(root, { name: p.name, weapon: p.weapon, omnicell: p.omnicell });
}

// ---------------------------------------------------------------- the page
const json = (s, code, o) => { s.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); s.end(JSON.stringify(o)); };
function state(root) { const o = readOwn(root); return { boards: BOARDS, weapons: DATA.weapons, omnicells: DATA.omnicells, connected: !!address(root), me: { name: str(o.name, 32), weapon: str(o.weapon, 30), omnicell: str(o.omnicell, 30) } }; }
function app(root) {
  return (u, q, s) => {
    const file = q.method === 'GET' && { '/': ['page.html', 'text/html; charset=utf-8'], '/symbol.webp': ['symbol.webp', 'image/webp'] }[u.pathname];
    if (file) { s.writeHead(200, { 'Content-Type': file[1], 'Cache-Control': 'no-store' }); return s.end(fs.readFileSync(path.join(__dirname, file[0]))); }
    const post = q.method === 'POST', run = async (body) => {
      if (u.pathname === '/state') return state(root);
      if (u.pathname === '/runs') return { runs: await runs(root, u.searchParams.has('fresh')) };
      if (post && u.pathname === '/send') { await sendRun(root, JSON.parse(body)); return {}; }
      if (post && u.pathname === '/connect') { const a = str(JSON.parse(body).address, 400); if (!ADDRESS.test(a)) throw new Error('This is not the address of the script. It starts with https://script.google.com/macros/s/ and ends with /exec.'); await ask(a); writeOwn(root, { address: a }); return state(root); }
      throw new Error('not found');
    };
    let body = ''; q.setEncoding('utf8'); q.on('data', (d) => { body += d; if (body.length > 20000) q.destroy(); });
    q.on('end', () => run(body).then((o) => json(s, 200, o), (e) => json(s, 400, { error: e.message })));
  };
}
const remove = (root) => fs.rmSync(own(root), { force: true });
module.exports = { app, state, runs, sendRun, clean, video, remove, BOARDS, DATA };
