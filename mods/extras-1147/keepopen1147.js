// Dauntless Forever - keeps a hunt server open while somebody is still in it
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// Part of Trials and Gauntlet Reset. When a hunt ends, the players' games tell the launcher's backend that they go back to
// Ramsgate. A restart at that moment keeps them on the hunt, but the backend does not hear of it: it takes the place off its
// list, and tools\server-1147.ps1 closes the server 90 seconds later, in the middle of the fight. This puts such a place back
// on the list. Two things say that somebody is there, one is enough: the hunt server's own log (logs\server_<port>.log), which
// says how many are connected at least every 10 seconds, and the mod's half in that server (main.lua), which touches
// players_<port>.txt.
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const SOMEONE = '@unidentified-live-hunt';   // the backend's own word (multiplayer1147.js) for "players are there, not known who"
const LEFT = 5000, QUIET = 8000;             // still there this long after leaving = never left; nobody seen for this long = gone
const SILENT = 40000;                        // a server log that says nothing for this long counts for nothing (loading the map holds it up)
const COUNT = /client connections: \d+ -> (\d+)|alive: tick \d+, (\d+) client connection|served of (\d+) connection/g;
const NOTE = 'running.txt';                  // the process of the backend that has this loaded, and which version of it
const version = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 12);
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
// The number of players a hunt server says are connected. The time of a file that is still being written is not reliable on
// Windows, so what counts is when it was seen to grow.
function counter(root, silent) {
  const logs = new Map();
  return (port) => {
    let fd; const l = logs.get(port) || { size: 0, at: 0, n: 0 }, now = Date.now();
    try {
      fd = fs.openSync(path.join(root, 'logs', 'server_' + port + '.log'), 'r'); const size = fs.fstatSync(fd).size;
      if (size < l.size) l.size = l.n = 0;
      if (size !== l.size) {
        const from = Math.max(0, l.size - 300, size - 300000), b = Buffer.alloc(size - from); fs.readSync(fd, b, 0, b.length, from);
        for (const m of b.toString('latin1').matchAll(COUNT)) l.n = Number(m[1] || m[2] || m[3]);
        l.size = size; l.at = now;
      }
    } catch { l.size = l.n = 0; } finally { if (fd !== undefined) fs.closeSync(fd); }
    logs.set(port, l); return l.n > 0 && now - l.at < silent ? l.n : 0;
  };
}
// api(): the backend's { places, addPlace, dropPlace }
function start(root, api, { every = 1000, left = LEFT, quiet = QUIET, silent = SILENT } = {}) {
  try { fs.writeFileSync(path.join(__dirname, NOTE), process.pid + ' ' + version(__filename)); } catch { }
  const known = new Map(), kept = new Set(), data = (n) => path.join(root, 'data', n), count = counter(root, silent), say = (t) => console.log('Trials and Gauntlet Reset: ' + t);
  let mod = ''; try { mod = path.join(read(path.join(root, 'config.json')).GameDir, 'Archon', 'Binaries', 'Win64', 'ue4ss', 'Mods', 'TrialRestartF6'); } catch { }
  const seen = (port) => { try { return fs.statSync(path.join(mod, 'players_' + port + '.txt')).mtimeMs; } catch { return 0; } };
  function step() {
    const { places, addPlace, dropPlace } = api(), now = Date.now(), up = new Map();
    try { const l = read(data('server_hunt.json')); for (const x of Array.isArray(l.list) ? l.list : [l]) if (x && x.id && x.port) up.set(x.id, x.port); } catch { }
    for (const pl of places.values()) if (pl.url) known.set(pl.id, { url: pl.url, base: pl.base, label: pl.label, reuse: pl.reuse, forever: pl.forever, gone: 0 });
    for (const [id, k] of known) {
      const port = up.get(id), n = port ? count(port) : 0, sign = port ? seen(port) : 0, last = n ? now : sign, there = last > 0 && now - last < quiet, pl = places.get(id);
      const why = `the server says ${n} connected, the mod's sign is ${sign ? Math.round((now - sign) / 1000) + ' s old' : 'not there'}`;
      if (pl) {
        if (!kept.has(id) || there) continue;
        kept.delete(id); pl.owners.delete(SOMEONE); if (!pl.owners.size) dropPlace(pl); say('nobody is left in ' + k.label + ' (' + why + ')');
      } else {
        kept.delete(id); if (!k.gone) { k.gone = now; k.said = false; }
        if (there && last - k.gone > left) {
          addPlace({ id, url: k.url, base: k.base, label: k.label, forever: k.forever, at: now, owners: new Set([SOMEONE]) }, k.reuse); kept.add(id);
          say('players are still in ' + k.label + ', its server stays open (' + why + ')');
        } else if (up.has(id) && !k.said && now - k.gone > 20000) { k.said = true; say('everybody left ' + k.label + ', its server may close (' + why + ')'); }
        else if (!up.has(id) && now - k.gone > 300000) known.delete(id);
      }
    }
  }
  let said = ''; const t = setInterval(() => { try { step(); } catch (e) { if (said !== e.message) say(said = e.message); } }, every); if (t.unref) t.unref();
  return t;
}

// ---- the line in the launcher's 1.14.7 backend that loads it
const MARK = 'KEEP-OPEN-1147', DIR = 'keepopen1147', JS = 'keepopen1147.js', ANCHOR = /^let BASE_PORT = /gm;
const HOOK = `try { require(path.join(ROOT, 'data', '${DIR}', '${JS}')).start(ROOT, () => ({ places, addPlace, dropPlace })); } catch (e) { console.log('Trials and Gauntlet Reset: ' + e.message); }   // ${MARK}`;
function set(root, want) {
  const f = path.join(root, 'backend', 'recorder-1147.js'), d = path.join(root, 'data', DIR);
  if (want) { const to = path.join(d, JS), b = fs.readFileSync(__filename); let old; try { old = fs.readFileSync(to); } catch { } if (!old || !old.equals(b)) { fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(to, b); } }
  if (fs.existsSync(f)) {
    const t = fs.readFileSync(f, 'utf8'), plain = t.split(/(?<=\n)/).filter((l) => !l.includes(MARK)).join('');
    if (want && ((plain.match(ANCHOR) || []).length !== 1 || !/^const places = /m.test(plain) || !/^function addPlace\(/m.test(plain) || !/^function dropPlace\(/m.test(plain))) throw new Error('This version of the server files is not known (backend\\recorder-1147.js looks different), so a restart right when a hunt ends can lose the server after 90 seconds.');
    const n = want ? plain.replace(ANCHOR, (l) => HOOK + (plain.includes('\r\n') ? '\r\n' : '\n') + l) : plain;
    if (n !== t) { fs.writeFileSync(f + '.tmp', n); fs.renameSync(f + '.tmp', f); }
  }
  if (!want) fs.rmSync(d, { recursive: true, force: true });
}
// pid: the backend that is running now. false = it was started before this was put in, and still works without it
function loaded(root, pid) { try { return fs.readFileSync(path.join(root, 'data', DIR, NOTE), 'utf8') === pid + ' ' + version(path.join(root, 'data', DIR, JS)); } catch { return false; } }
module.exports = { start, set, loaded, SOMEONE };
