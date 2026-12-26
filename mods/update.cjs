// Dauntless Forever - updates of the mods for Dauntless 1.14.7
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// files.json lists every file of a version with its SHA-256. A newer list on GitHub means there is an update; only the files
// that differ are downloaded, and nothing is replaced before all of them have arrived and match the list. MODS.bat is not in
// the list: Windows reads it while it runs.
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const RAW = 'https://raw.githubusercontent.com/flynnkuhlmann-cmyk/DauntlessForever/refs/heads/';
// The first place that has a list counts.
const PLACES = process.env.DF_MODS_TEST_UPDATE ? [process.env.DF_MODS_TEST_UPDATE] : [RAW + 'mods-live/mods/', RAW + 'claude/adoring-cerf-nn9aji/mods/'];
const LIST = path.join(__dirname, 'files.json'), SAFE = /^(?!.*\.\.)[A-Za-z0-9_][\w. -]*(\/[A-Za-z0-9_][\w. -]*)*$/;
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const read = (f) => { try { return fs.readFileSync(f); } catch { return null; } };
function parse(t) {
  const j = JSON.parse(t); if (!Number.isInteger(j.version) || !j.files || typeof j.files !== 'object') throw new Error('bad list');
  for (const [n, h] of Object.entries(j.files)) if (!SAFE.test(n) || !/^[0-9a-f]{64}$/.test(h)) throw new Error('bad list');
  return j;
}
const mine = () => { try { return parse(fs.readFileSync(LIST, 'utf8')); } catch { return { version: 0, files: {} }; } };
async function get(url, ms = 60000) {
  const r = await fetch(url, { signal: AbortSignal.timeout(ms), cache: 'no-store' });
  if (!r.ok) throw Object.assign(new Error('GitHub answered ' + r.status + '.'), { status: r.status }); return Buffer.from(await r.arrayBuffer());
}
async function newest() {
  for (const p of PLACES) { let b; try { b = await get(p + 'files.json', 10000); } catch (e) { if (e.status === 404) continue; throw e; } return { place: p, text: b, ...parse(b.toString('utf8')) }; }
  throw new Error('no list');
}
// Without internet there simply is no update.
async function check() {
  const version = mine().version; try { const n = await newest(); return { version, available: n.version > version, news: String(n.news || '').slice(0, 300) }; } catch { return { version, available: false }; }
}
async function apply() {
  let n; try { n = await newest(); } catch { throw new Error('GitHub could not be reached. Check your internet connection and try again.'); }
  const old = mine(); if (n.version <= old.version) return old.version;
  const todo = Object.keys(n.files).filter((f) => { const b = read(path.join(__dirname, f)); return !b || sha(b) !== n.files[f]; }), got = new Map(), wait = [...todo];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let f; (f = wait.shift());) {
      let b; try { b = await get(n.place + f.split('/').map(encodeURIComponent).join('/')); } catch { throw new Error('A file could not be downloaded. Nothing was changed. Try again.'); }
      if (sha(b) !== n.files[f]) throw new Error('GitHub is still getting the update ready. Nothing was changed. Try again in a few minutes.');
      got.set(f, b);
    }
  }));
  const temp = []; try {
    for (const [f, b] of got) { const to = path.join(__dirname, f); fs.mkdirSync(path.dirname(to), { recursive: true }); temp.push(to); fs.writeFileSync(to + '.new', b); }
  } catch (e) { for (const t of temp) fs.rmSync(t + '.new', { force: true }); throw new Error('The files could not be written into the mods folder (' + e.code + '). Nothing was changed.'); }
  try { for (const t of temp) fs.renameSync(t + '.new', t); } catch (e) { for (const t of temp) fs.rmSync(t + '.new', { force: true }); throw new Error('A file in the mods folder is in use (' + e.code + '). Close other programs that use it and try again.'); }
  for (const f of Object.keys(old.files)) if (!n.files[f]) try { fs.rmSync(path.join(__dirname, f), { force: true }); } catch { }
  fs.writeFileSync(LIST, n.text);   // last: until then the update counts as not done and can be tried again
  return n.version;
}
module.exports = { check, apply, parse };
