// Dauntless Forever - updates of the mods for Dauntless 1.14.7
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// The website (its address is in site.txt) has mods/files.json, the list of every file of the newest version with its
// SHA-256, and each file under that name. Only files that differ are downloaded, and nothing is replaced before all of them
// have arrived and match the list. MODS.bat is not in the list: Windows reads it while it runs.
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const LIST = path.join(__dirname, 'files.json'), SAFE = /^(?!.*\.\.)[A-Za-z0-9_][\w. -]*(\/[A-Za-z0-9_][\w. -]*)*$/;
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const read = (f) => { try { return fs.readFileSync(f); } catch { return null; } };
function site() {
  if (process.env.DF_MODS_TEST_SITE) return process.env.DF_MODS_TEST_SITE;   // only for the tests: a website on this PC
  const m = /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/[\w.-]+)*\/?$/i.exec(String(read(path.join(__dirname, 'site.txt')) || '').trim()); return m ? m[0].replace(/\/$/, '') : '';
}
function parse(t) {
  const j = JSON.parse(t); if (!Number.isInteger(j.version) || !j.files || typeof j.files !== 'object') throw new Error('bad list');
  for (const [n, h] of Object.entries(j.files)) if (!SAFE.test(n) || !/^[0-9a-f]{64}$/.test(h)) throw new Error('bad list');
  return j;
}
const mine = () => { try { return parse(fs.readFileSync(LIST, 'utf8')); } catch { return { version: 0, files: {} }; } };
async function get(name, ms) {
  const r = await fetch(site() + '/mods/' + name, { signal: AbortSignal.timeout(ms), cache: 'no-store' }); if (!r.ok) throw new Error('answer ' + r.status); return Buffer.from(await r.arrayBuffer());
}
async function newest(ms) { const text = await get('files.json', ms); return { ...parse(text.toString('utf8')), text }; }
// For the page while it is open. Without internet there simply is no update.
async function check() {
  const version = mine().version; if (!site()) return { version, available: false };
  try { const n = await newest(10000); return { version, available: n.version > version, news: String(n.news || '').slice(0, 300) }; } catch { return { version, available: false }; }
}
// Brings this folder up to date. Gives { version, news }, or null when there was nothing to do.
async function apply(ms = 10000) {
  if (!site()) return null;
  let n; try { n = await newest(ms); } catch { throw new Error('The website could not be reached.'); }
  const old = mine(); if (n.version <= old.version) return null;
  const todo = Object.keys(n.files).filter((f) => { const b = read(path.join(__dirname, f)); return !b || sha(b) !== n.files[f]; }), got = new Map(), wait = [...todo];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let f; (f = wait.shift());) {
      let b; try { b = await get(n.files[f] + '.bin', 60000); } catch { throw new Error('The update could not be downloaded completely. Nothing was changed.'); }
      if (sha(b) !== n.files[f]) throw new Error('A file of the update arrived damaged. Nothing was changed.');
      got.set(f, b);
    }
  }));
  const temp = [], tidy = () => { for (const t of temp) fs.rmSync(t + '.new', { force: true }); };
  try { for (const [f, b] of got) { const to = path.join(__dirname, f); fs.mkdirSync(path.dirname(to), { recursive: true }); temp.push(to); fs.writeFileSync(to + '.new', b); } }
  catch (e) { tidy(); throw new Error('The update could not be written into the mods folder (' + e.code + '). Nothing was changed.'); }
  try { for (const t of temp) fs.renameSync(t + '.new', t); } catch (e) { tidy(); throw new Error('The update stopped, because a file in the mods folder is in use (' + e.code + '). Start MODS.bat again to finish it.'); }
  for (const f of Object.keys(old.files)) if (!n.files[f]) try { fs.rmSync(path.join(__dirname, f), { force: true }); } catch { }
  fs.writeFileSync(LIST, n.text);   // last: until then the update counts as not done and is tried again
  return { version: n.version, news: String(n.news || '').slice(0, 300) };
}
module.exports = { check, apply, parse, site };
