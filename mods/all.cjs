// Dauntless Forever - the Heroic Escalation, Trials and Gauntlet mods for Dauntless 1.14.7 on one page
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
//   node all.cjs [package folder]            opens the page
//   node all.cjs --remove [package folder]   takes all three mods out again
'use strict';
const fs = require('fs'), path = require('path');
const MODS = [['heroic', 'Heroic Escalation', 'heroic-escalation-1147'], ['trials', 'Trials', 'trials-1147'], ['gauntlet', 'Gauntlet', 'gauntlet-1147']]
  .map(([id, name, dir]) => ({ id, name, mod: require(path.join(__dirname, dir, 'picker.cjs')) }));
const tabs = (here) => '<style>#mods{display:flex;gap:6px;flex-wrap:wrap;border-bottom:1px solid var(--line);margin:0 0 24px}#mods a{display:flex;align-items:center;gap:9px;padding:8px 18px;color:var(--dim);text-decoration:none;font-size:16px;font-weight:600;border-bottom:3px solid transparent;margin-bottom:-1px}#mods img{width:32px;height:32px;opacity:.75}#mods a:hover img,#mods [aria-current] img{opacity:1}@media(max-width:560px){#mods a{padding:8px 9px;font-size:14px;gap:6px}#mods img{width:24px;height:24px}}#mods a:hover{color:var(--text)}#mods a[aria-current]{color:var(--text);border-color:var(--accent)}</style><nav id="mods" aria-label="Mods">'
  + MODS.map((m) => `<a href="/${m.id}/"${m === here ? ' aria-current="page"' : ''}><img data-src="/${m.id}/symbol.webp" alt="">${m.name}</a>`).join('')
  + '</nav><script>for(const a of document.querySelectorAll("#mods a")){a.href+=location.search;const i=a.firstChild;i.src=i.dataset.src+location.search;a.onclick=()=>!document.getElementById("msg").textContent.includes("Not saved yet")||confirm("Your changes here are not saved. Leave anyway?")}</script>';
// The first save puts the files of all three in place, so the game has to be started again only once. A mod without
// saved choices of its own changes nothing in the game.
function installAll(root) {
  let changed = false; for (const m of MODS) if (m.mod.install(root)) changed = true;
  if (changed) for (const m of MODS) m.mod.filesChanged(root);
}
function serve(root) {
  const apps = new Map(MODS.map((m) => [m.id, m.mod.app(root, { nav: tabs(m), dir: __dirname, before: () => installAll(root) })]));
  return MODS[0].mod.listen('The mods', root, (u, q, s) => {
    const m = /^\/(\w+)(\/.*)$/.exec(u.pathname), app = m && apps.get(m[1]), icon = m && /^\/icons\/([a-z-]+\.webp)$/.exec(m[2]);
    if (!app) { s.writeHead(302, { Location: `/${MODS[0].id}/` + u.search }); return s.end(); }
    if (q.method === 'GET' && icon) return apps.get('heroic')(new URL('/icons/' + icon[1], u), q, s);   // the pictures are the same for all
    app(new URL(m[2] + u.search, u), q, s);
  });
}
function removeAll(root) {
  const bad = []; for (const m of MODS) try { m.mod.remove(root); } catch (e) { bad.push(e.message); }
  if (bad.length) throw new Error(bad[0]);
}
if (require.main === module) {
  const args = process.argv.slice(2), rm = args.includes('--remove');
  try { const root = MODS[0].mod.findPackage(args.find((a) => !a.startsWith('--'))); if (rm) { removeAll(root); console.log('All three mods were removed from ' + root); } else serve(root); }
  catch (e) { console.error(e.message); process.exitCode = 1; }
}
module.exports = { serve, installAll, removeAll };
