// Dauntless Forever - the Heroic Escalation, Trials and Gauntlet mods for Dauntless 1.14.7 on one page
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
//   node all.cjs [package folder]            opens the page
//   node all.cjs --remove [package folder]   takes all three mods out again
'use strict';
const fs = require('fs'), path = require('path');
const MODS = [['heroic', 'Heroic Escalation', 'heroic-escalation-1147'], ['trials', 'Trials', 'trials-1147'], ['gauntlet', 'Gauntlet', 'gauntlet-1147']]
  .map(([id, name, dir]) => ({ id, name, mod: require(path.join(__dirname, dir, 'picker.cjs')) }));
// The page around the three mods: the tabs, and each mod's own page in a frame of its own. All three stay open, so a
// click on a tab only shows another one: nothing is loaded again and choices that are not saved yet stay as they are.
const SHELL = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Dauntless mods</title>
<style>
html,body{height:100%;margin:0}body{display:flex;flex-direction:column;background:#0e141b;color:#e6edf3;font:16px/1.45 "Segoe UI",system-ui,sans-serif}
nav{background:#121a22;border-bottom:1px solid #2a3846}nav>div{max-width:1060px;margin:0 auto;padding:0 20px;display:flex;gap:6px}
a{display:flex;align-items:center;gap:9px;padding:9px 18px;color:#93a4b4;text-decoration:none;font-weight:600;border-bottom:3px solid transparent;margin-bottom:-1px}
a:hover,[aria-current]{color:#e6edf3}[aria-current]{border-color:#6cc7f0}a:focus-visible{outline:2px solid #6cc7f0;outline-offset:-3px;border-radius:6px}
img{width:32px;height:32px;opacity:.75}a:hover img,[aria-current] img{opacity:1}a.unsaved:after{content:"";width:8px;height:8px;border-radius:50%;background:#e7c46a}
#frames{flex:1;position:relative;min-height:0}iframe{position:absolute;inset:0;width:100%;height:100%;border:0;visibility:hidden}iframe.on{visibility:visible}
@media(max-width:560px){nav>div{padding:0 6px;gap:0}a{flex:1;justify-content:center;padding:8px 5px;font-size:13px;line-height:1.2;gap:5px}img{width:24px;height:24px}}
</style></head><body><nav id="mods" aria-label="Mods"><div>${MODS.map((m) => `<a href="#${m.id}"><img data-src="/${m.id}/symbol.webp" alt="">${m.name}</a>`).join('')}</div></nav><div id="frames"></div>
<script>
const key=location.search,tabs=[...document.querySelectorAll('#mods a')],frames=new Map();
for(const a of tabs){const id=a.hash.slice(1),i=a.firstChild,f=document.createElement('iframe');i.src=i.dataset.src+key;f.title=a.textContent;f.src='/'+id+'/'+key;frames.set(id,f);
 f.onload=()=>{const m=f.contentDocument.getElementById('msg');if(!m)return;const look=()=>{const u=m.textContent.includes('Not saved yet');a.classList.toggle('unsaved',u);a.title=u?'Not saved yet':''};new MutationObserver(look).observe(m,{childList:true,characterData:true,subtree:true});look()};
 document.getElementById('frames').append(f)}
function show(first){const id=frames.has(location.hash.slice(1))?location.hash.slice(1):tabs[0].hash.slice(1);
 for(const a of tabs)if(a.hash==='#'+id){a.setAttribute('aria-current','page');document.title=a.textContent+' - Dauntless mods'}else a.removeAttribute('aria-current');
 for(const[k,f]of frames)f.classList.toggle('on',k===id);if(first!==true)frames.get(id).contentWindow.refresh?.()}
for(const a of tabs)a.onclick=e=>{e.preventDefault();history.replaceState(null,'',a.hash);show()};
onhashchange=show;show(true);
onbeforeunload=e=>{if(document.querySelector('.unsaved'))e.preventDefault()};
</script></body></html>`;
// The first save puts the files of all three in place, so the game has to be started again only once. A mod without
// saved choices of its own changes nothing in the game.
function installAll(root) {
  let changed = false; for (const m of MODS) if (m.mod.install(root)) changed = true;
  if (changed) for (const m of MODS) m.mod.filesChanged(root);
}
function serve(root) {
  const apps = new Map(MODS.map((m) => [m.id, m.mod.app(root, { dir: __dirname, before: () => installAll(root) })]));
  return MODS[0].mod.listen('The mods', root, (u, q, s) => {
    const m = /^\/(\w+)(\/.*)$/.exec(u.pathname), app = m && apps.get(m[1]), icon = m && /^\/icons\/([a-z-]+\.webp)$/.exec(m[2]);
    if (!app) { s.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return s.end(SHELL); }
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
