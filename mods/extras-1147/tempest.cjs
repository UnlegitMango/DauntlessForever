// Dauntless Forever - the switch of the Mods tab for mods that are a pak: Legacy Tempest, and entries with a pak of their own
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// On = its files are in a folder of data (tempest1147) and one line in the launcher's 1.14.7 backend loads them. See tempest1147.js.
'use strict';
const fs = require('fs'), path = require('path');
const HEROIC = require('../heroic-escalation-1147/picker.cjs');
const { helper } = require('./files/LegacyTempest/tempest1147.js');
const HELPER = path.join(__dirname, 'files', 'LegacyTempest', 'tempest1147.js'), JS = 'tempest1147.js', ANCHOR = /^let BASE_PORT = /gm;
const recorder = (root) => path.join(root, 'backend', 'recorder-1147.js');
const write = (f, d) => { fs.writeFileSync(f + '.tmp', d); fs.renameSync(f + '.tmp', f); };
// m: { title, files (its folder), dir (its folder in data), mark, pak: { name, sha } (left out: Legacy Tempest's own), looks }
// looks: { standard, items: [{ id, sha, parts }] } = one pak in several versions, of which one is in the game. A version is
// its parts (files in the mod's folder) one after the other, so what they have in common is there once.
// pak.others: more versions that may be replaced and taken out.
function make(m) {
  const items = m.looks ? m.looks.items : [], all = items.length ? [...items.map((x) => x.sha), ...(m.pak.others || [])] : (m.pak && m.pak.others) || [];
  const item = (id) => items.find((x) => x.id === id) || items.find((x) => x.id === m.looks.standard);
  const pakFor = (id) => { if (!m.pak) return null; const sha = items.length ? item(id).sha : m.pak.sha; return { name: m.pak.name, sha, others: all.filter((x) => x !== sha) }; };
  const HOOK = `try { require(path.join(ROOT, 'data', '${m.dir}', '${JS}')).start(ROOT); } catch (e) { console.log('${m.title}: ' + e.message); }   // ${m.mark}`;
  const T = helper(pakFor()), dirOf = (root) => path.join(root, 'data', m.dir), on = (root) => fs.existsSync(path.join(dirOf(root), JS));
  const bytes = (id) => items.length ? Buffer.concat(item(id).parts.map((n) => fs.readFileSync(path.join(m.files, n)))) : fs.readFileSync(path.join(m.files, T.NAME));
  const COPY = { [T.NAME]: bytes, 'key.cjs': () => fs.readFileSync(path.join(__dirname, '..', 'key.cjs')), ...(m.pak && { 'pak.json': (id) => Buffer.from(JSON.stringify({ title: m.title, ...pakFor(id) })) }), [JS]: () => fs.readFileSync(HELPER) };
  const unhook = (t) => t.split(/(?<=\n)/).filter((l) => !l.includes(m.mark)).join('');
  function hook(root, want) {
    const f = recorder(root), t = fs.readFileSync(f, 'utf8'), lines = t.split(/\r?\n/).filter((l) => l.includes(m.mark));
    if (want ? lines.length === 1 && lines[0].trim() === HOOK : !lines.length) return;
    const plain = unhook(t); if (!want) return write(f, plain);
    if ((plain.match(ANCHOR) || []).length !== 1) throw new Error('This version of the server files is not known to ' + m.title + ' (backend\\recorder-1147.js looks different). Nothing was changed.');
    write(f, plain.replace(ANCHOR, (l) => HOOK + (plain.includes('\r\n') ? '\r\n' : '\n') + l));
  }
  // An older version of the same mod, left behind when the game crashed: it is the very file this mod's folder in data still holds.
  function clearOld(root) {
    const p = T.pakOf(root), mine = path.join(dirOf(root), T.NAME);
    try { if (T.look(p) === 'other' && fs.readFileSync(p).equals(fs.readFileSync(mine))) fs.rmSync(p); } catch { }
  }
  function install(root, id) {
    clearOld(root);
    if (T.look(T.pakOf(root)) === 'other') throw new Error('There is another ' + T.NAME + ' in the game\'s Paks folder. Take it out first, then turn ' + m.title + ' on.');
    hook(root, true); fs.mkdirSync(dirOf(root), { recursive: true });
    for (const [n, get] of Object.entries(COPY)) { const d = path.join(dirOf(root), n), b = get(id); let old; try { old = fs.readFileSync(d); } catch { } if (!old || !old.equals(b)) write(d, b); }
  }
  // While the backend runs, its helper takes the pak out as soon as the game is closed.
  function remove(root, running) {
    if (fs.existsSync(recorder(root))) hook(root, false);
    const was = on(root); fs.rmSync(dirOf(root), { recursive: true, force: true });
    if (was && !running) { let gone = true; try { gone = T.sweep(root); } catch { } if (!gone) throw new Error('The game is still running and holds ' + m.title + '. Close the game, then remove the mods again.'); }
  }
  function set(root, want, running, id) { if (want) install(root, id); else if (on(root)) remove(root, running); }
  // When the page opens: back in place if the launcher put its own backend there, and nothing left behind after a crash.
  function update(root, running, id) { if (!on(root)) return; install(root, id); if (!running) try { T.sweep(root); } catch { } }
  function status(root, running) {
    let l = 'none'; try { l = T.look(T.pakOf(root)); } catch { }
    return { byHand: !on(root) && !running && ['ours', 'before'].includes(l), keeps: HEROIC.status(root).keeps };
  }
  return { on, set, update, remove, status, dirOf };
}
module.exports = { make, keep: HEROIC.keepFiles };
