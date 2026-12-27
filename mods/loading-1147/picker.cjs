// Dauntless Forever - the Loading Screens tab: your own pictures on the loading screens of Dauntless 1.14.7
// Copyright (C) 2026 Addison2k and contributors (loading screen maker). Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// The page turns a picture into the game's texture format; here it goes into one mod file in the game's Paks folder.
// files/textures.json holds the headers of the game's two textures, no artwork.
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const KEY = require('../key.cjs');
const { makePak, paksDir } = require('../heroic-escalation-1147/files/heroic1147.js');
const FILES = path.join(__dirname, 'files'), NAME = 'zzzzzzzzzzzzzzzzzzz_CustomLoadingScreens_P.pak', MOUNT = '../../../Archon/Content/';
const SLOTS = [['main', 'Main', 'Most loading screens, and the login screen.'], ['city', 'Going to Ramsgate', 'Only on the way to Ramsgate.']];
// one texture: around[0], mip 0, around[1], mip 1, ... ; the picture itself is only in the mips
const TEX = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(path.join(FILES, 'textures.json'), 'utf8'))).map(([k, t]) => {
  const around = t.around.map((s) => Buffer.from(s, 'base64')), sizes = t.mips.map(([w, h]) => Math.ceil(w / 4) * Math.ceil(h / 4) * 16);
  return [k, { path: t.path, mips: t.mips, uasset: Buffer.from(t.uasset, 'base64'), around, sizes, size: sizes.reduce((a, b) => a + b, 0) }];
}));
const LIMIT = 40e6;

function toFile(t, mips) { const out = [t.around[0]]; let o = 0; t.sizes.forEach((n, i) => { out.push(mips.subarray(o, o += n), t.around[i + 1]); }); return Buffer.concat(out); }
function toMips(t, uexp) {   // null = not one of these textures
  const out = []; let o = 0; if (uexp.length !== t.size + t.around.reduce((a, b) => a + b.length, 0)) return null;
  for (let i = 0; i < t.around.length; i++) { const a = t.around[i]; if (!uexp.subarray(o, o + a.length).equals(a)) return null; o += a.length; if (i < t.sizes.length) out.push(uexp.subarray(o, o += t.sizes[i])); }
  return Buffer.concat(out);
}
const build = (own) => makePak(Object.keys(TEX).filter((k) => own[k]).flatMap((k) => [[TEX[k].path + '.uasset', TEX[k].uasset], [TEX[k].path + '.uexp', toFile(TEX[k], own[k])]]));
// Reads a mod file made by this tab or by the loading screen maker page. Anything else is refused.
function open(pak) {
  const no = () => new Error('That is not a loading screens file made with this maker.'), own = {};
  try {
    const f = pak.length - 221; if (pak.readUInt32LE(f + 17) !== 0x5A6F12E1 || pak.readUInt32LE(f + 21) !== 8) throw no();
    const at = Number(pak.readBigUInt64LE(f + 25)), idx = pak.subarray(at, at + Number(pak.readBigUInt64LE(f + 33))); let p = 0;
    const str = () => { const n = idx.readInt32LE(p); if (n < 1 || n > 1000) throw no(); p += 4 + n; return idx.toString('latin1', p - n, p - 1); };
    if (str() !== MOUNT) throw no(); const n = idx.readInt32LE(p); p += 4; if (n < 0 || n > 20) throw no();
    for (let i = 0; i < n; i++) {
      const name = str(), off = Number(idx.readBigUInt64LE(p)), size = Number(idx.readBigUInt64LE(p + 8)); p += 53;
      const k = Object.keys(TEX).find((x) => name === TEX[x].path + '.uexp'), m = k && toMips(TEX[k], pak.subarray(off + 53, off + 53 + size)); if (m) own[k] = m;
    }
  } catch { throw no(); }
  if (!Object.keys(own).length) throw no(); return own;
}

// ---------------------------------------------------------------- what is chosen: data\loading1147, one file per screen
const dataOf = (root) => path.join(root, 'data', 'loading1147'), fileOf = (root, k) => path.join(dataOf(root), k + '.bc7');
const get = (f) => { try { return fs.readFileSync(f); } catch { return null; } };
function chosen(root) { const own = {}; for (const k in TEX) { const b = get(fileOf(root, k)); if (b && b.length === TEX[k].size) own[k] = b; } return own; }
function keep(root, k, mips) { const f = fileOf(root, k); if (!mips) return fs.rmSync(f, { force: true }); fs.mkdirSync(dataOf(root), { recursive: true }); fs.writeFileSync(f + '.tmp', mips); fs.renameSync(f + '.tmp', f); }
const stamp = (f) => { try { const s = fs.statSync(f); return s.size + ' ' + Math.round(s.mtimeMs); } catch { return ''; } };
const noteOf = (root) => path.join(dataOf(root), 'placed.txt');
// Puts the chosen pictures into the game. A running game keeps the file open: then it stays as it is until later.
function place(root) {
  const f = path.join(paksDir(root), NAME), own = chosen(root), any = Object.keys(own).length > 0;
  try {
    if (any) { const p = build(own), old = get(f); if (!old || !old.equals(p)) { fs.writeFileSync(f + '.tmp', p); fs.renameSync(f + '.tmp', f); } } else fs.rmSync(f, { force: true });
  } catch (e) { try { fs.rmSync(f + '.tmp', { force: true }); } catch { } if (!['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw new Error('The game\'s Paks folder cannot be written: ' + e.code); return false; }
  if (fs.existsSync(dataOf(root))) fs.writeFileSync(noteOf(root), stamp(f)); return true;
}
// Is the game's file the chosen one? A newer file someone put there by hand is taken over, so the page shows what the game shows.
function look(root) {
  const f = path.join(paksDir(root), NAME), now = stamp(f), was = String(get(noteOf(root)) || ''); let foreign = false;
  if (!now && was && !waiting.has(root)) { for (const k in TEX) keep(root, k, null); fs.writeFileSync(noteOf(root), ''); }   // deleted by hand: the game shows its own again
  if (now && now !== was) {
    const pak = get(f), own = chosen(root);
    if (pak && !(Object.keys(own).length && build(own).equals(pak)) && !waiting.has(root)) try { const got = open(pak); for (const k in TEX) keep(root, k, got[k]); } catch { foreign = true; }
    if (!foreign && !waiting.has(root) && pak) { fs.mkdirSync(dataOf(root), { recursive: true }); fs.writeFileSync(noteOf(root), now); }
  }
  return foreign;
}
// Changes that wait for the game to close. Tried again every few seconds while the page is open, and when it is opened.
const waiting = new Set(), WAIT = 'waiting.txt';
function put(root) {
  const f = path.join(dataOf(root), WAIT);
  if (place(root)) { waiting.delete(root); fs.rmSync(f, { force: true }); }
  else { waiting.add(root); fs.mkdirSync(dataOf(root), { recursive: true }); fs.writeFileSync(f, '1'); }
}
function state(root) {
  const foreign = look(root), own = chosen(root);
  return { slots: SLOTS.map(([id, name, about]) => ({ id, name, about, mips: TEX[id].mips, set: own[id] ? crypto.createHash('sha1').update(own[id]).digest('hex').slice(0, 12) : '' })), waiting: waiting.has(root), foreign, file: NAME };
}
function remove(root) {
  let f; try { f = path.join(paksDir(root), NAME); } catch { return; }
  look(root); const own = Object.keys(chosen(root)).length || waiting.has(root);
  if (own && fs.existsSync(f)) try { fs.rmSync(f, { force: true }); } catch { throw new Error('The game is still running and holds the loading screens. Close the game, then remove them again.'); }
  waiting.delete(root); fs.rmSync(dataOf(root), { recursive: true, force: true });
}
const send = (s, code, o) => { s.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); s.end(JSON.stringify(o)); };
function app(root) {
  if (fs.existsSync(path.join(dataOf(root), WAIT))) waiting.add(root);
  const again = () => { if (waiting.has(root)) try { put(root); } catch (e) { console.log('Loading Screens: ' + e.message); } };
  if (KEY.unlocked(root)) again(); setInterval(again, 4000).unref();
  const raw = (s, d, type, name) => { s.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', ...(name ? { 'Content-Disposition': `attachment; filename="${name}"` } : {}) }); s.end(d); };
  return (u, q, s) => {
    const p = u.pathname, slot = (re) => { const m = re.exec(p); return m && Object.hasOwn(TEX, m[1]) ? m[1] : ''; };
    if (q.method === 'GET') try {
      if (p === '/') return raw(s, fs.readFileSync(path.join(__dirname, 'page.html')), 'text/html; charset=utf-8');
      if (p === '/bc7.js') return raw(s, fs.readFileSync(path.join(FILES, 'bc7.js')), 'text/javascript; charset=utf-8');
      if (p === '/symbol.webp') return raw(s, fs.readFileSync(path.join(__dirname, 'symbol.webp')), 'image/webp');
      if (p === '/state') return send(s, 200, state(root));
      const k = slot(/^\/picture\/(\w+)$/), own = chosen(root); if (k && own[k]) return raw(s, own[k].subarray(0, TEX[k].sizes[0]), 'application/octet-stream');
      if (p === '/file' && Object.keys(own).length) return raw(s, build(own), 'application/octet-stream', NAME);
      return send(s, 404, { error: 'not found' });
    } catch (e) { return send(s, 400, { error: e.message }); }
    const parts = []; let n = 0; q.on('data', (d) => { n += d.length; if (n > LIMIT) return q.destroy(); parts.push(d); });
    q.on('end', () => {
      try {
        KEY.need(root); const body = Buffer.concat(parts), k = slot(/^\/set\/(\w+)$/), c = slot(/^\/clear\/(\w+)$/);
        if (k) { if (body.length !== TEX[k].size) throw new Error('The picture arrived incomplete. Try again.'); paksDir(root); keep(root, k, body); put(root); }
        else if (c) { keep(root, c, null); put(root); }
        else if (p === '/open') { const got = open(body); paksDir(root); for (const x in TEX) keep(root, x, got[x]); put(root); }
        else if (p === '/again') put(root);
        else if (p === '/remove') remove(root);
        else return send(s, 404, { error: 'not found' });
        send(s, 200, state(root));
      } catch (e) { send(s, 400, { error: e.message }); }
    });
  };
}
module.exports = { app, remove, state, open, build, chosen, toMips, TEX, NAME };
