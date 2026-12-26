// Dauntless Forever - the Heroic Escalation, Trials and Gauntlet mods and more for Dauntless 1.14.7 on one page
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// Started by all.cjs.
'use strict';
const fs = require('fs'), path = require('path');
const { spawn } = require('child_process');
const KEY = require('./key.cjs'), UPDATE = require('./update.cjs');
const MODS = [['heroic', 'Heroic Escalation', 'heroic-escalation-1147'], ['trials', 'Trials', 'trials-1147'], ['gauntlet', 'Gauntlet', 'gauntlet-1147'], ['leaderboard', 'Leaderboards', 'leaderboard-1147'], ['extras', 'Mods', 'extras-1147']]
  .map(([id, name, dir]) => ({ id, name, mod: require(path.join(__dirname, dir, 'picker.cjs')) }));
const HOOKED = MODS.filter((m) => m.mod.install);   // Heroic Escalation, Trials, Gauntlet: these have lines in the backend. The other tabs have none.
// The page around the three mods: the tabs, and each mod's own page in a frame of its own. All of them stay open, so a
// click on a tab only shows another one: nothing is loaded again and everything on it stays as it is.
const SHELL = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Dauntless mods</title>
<style>
html,body{height:100%;margin:0}body{display:flex;flex-direction:column;background:#0e141b;color:#e6edf3;font:16px/1.45 "Segoe UI",system-ui,sans-serif}
nav{background:#121a22;border-bottom:1px solid #2a3846}nav>div{max-width:1060px;margin:0 auto;padding:0 20px;display:flex;gap:6px}
a{display:flex;align-items:center;gap:9px;padding:9px 18px;color:#93a4b4;text-decoration:none;font-weight:600;border-bottom:3px solid transparent;margin-bottom:-1px}
a:hover,[aria-current]{color:#e6edf3}[aria-current]{border-color:#6cc7f0}a:focus-visible{outline:2px solid #6cc7f0;outline-offset:-3px;border-radius:6px}
img{width:32px;height:32px;opacity:.75}a:hover img,[aria-current] img{opacity:1}a.unsaved:after{content:"not saved";font-size:12px;line-height:1;padding:4px 7px;border-radius:9px;background:#e7c46a;color:#1a1408}
#frames{flex:1;position:relative;min-height:0}iframe{position:absolute;inset:0;width:100%;height:100%;border:0;visibility:hidden}iframe.on{visibility:visible}
#up{background:#1d3a4a;border-bottom:1px solid #2a3846}#up>div{max-width:1060px;margin:0 auto;padding:9px 20px;display:flex;gap:10px;align-items:center;font-size:14px}#up span{flex:1}button{font:inherit;color:#e6edf3;background:#17202a;border:1px solid #3a4c5d;border-radius:6px;padding:6px 12px;cursor:pointer;white-space:nowrap}#now{background:#6cc7f0;border-color:#6cc7f0;color:#06202e;font-weight:600}button:focus-visible{outline:2px solid #6cc7f0;outline-offset:2px}
@media(max-width:900px){nav>div{padding:0 6px;gap:0}a{padding:9px 10px}}
@media(max-width:560px){nav>div{overflow-x:auto}a{flex-direction:column}a{flex:1;justify-content:center;padding:8px 5px;font-size:12px;line-height:1.15;gap:3px;text-align:center}a.unsaved:after{content:"";width:8px;height:8px;padding:0}img{width:24px;height:24px}}
</style></head><body><nav id="mods" aria-label="Mods"><div>${MODS.map((m) => `<a href="#${m.id}"><img data-src="/${m.id}/symbol.webp" alt="">${m.name}</a>`).join('')}</div></nav><div id="up" role="status" hidden><div><span id="news"></span><button type="button" id="later">Later</button><button type="button" id="now">Update now</button></div></div><div id="frames"></div>
<script>
const key=location.search,tabs=[...document.querySelectorAll('#mods a')],frames=new Map();
for(const a of tabs){const id=a.hash.slice(1),i=a.firstChild,f=document.createElement('iframe');i.src=i.dataset.src+key;f.title=a.textContent;f.src='/'+id+'/'+key;frames.set(id,f);
 f.onload=()=>{const m=f.contentDocument.getElementById('msg');if(!m)return;const look=()=>{const t=m.textContent,u=t.startsWith('Not saved');a.classList.toggle('unsaved',u);a.classList.toggle('busy',t.startsWith('Saving'));a.title=u?t:''};new MutationObserver(look).observe(m,{childList:true,characterData:true,subtree:true});look()};
 document.getElementById('frames').append(f)}
function show(first){const id=frames.has(location.hash.slice(1))?location.hash.slice(1):tabs[0].hash.slice(1);
 for(const a of tabs)if(a.hash==='#'+id){a.setAttribute('aria-current','page');document.title=a.textContent+' - Dauntless mods'}else a.removeAttribute('aria-current');
 for(const[k,f]of frames)f.classList.toggle('on',k===id);if(first!==true)frames.get(id).contentWindow.refresh?.()}
for(const a of tabs)a.onclick=e=>{e.preventDefault();history.replaceState(null,'',a.hash);show()};
onhashchange=show;show(true);
// MODS.bat always starts with the newest version. If a newer one comes out while the page is open, it is offered here.
const $=i=>document.getElementById(i),up=(o)=>fetch('/update'+key,o).then(async r=>{const j=await r.json();if(!r.ok)throw new Error(j.error);return j});
let no=0;const look=()=>up().then(r=>{if(!r.available||no===r.news)return;$('later').onclick=()=>{no=r.news;$('up').hidden=true};$('news').textContent='An update is available'+(r.news?': '+r.news:'.');$('up').hidden=false}).catch(()=>{});look();setInterval(look,600000);
$('now').onclick=async()=>{const n=$('news');if(document.querySelector('.busy')){n.textContent='Still saving. Press Update now again in a moment.';return}$('now').disabled=true;$('later').hidden=true;n.textContent='Updating...';
 try{const v=(await up({method:'POST'})).version;if(!v)return location.reload();for(let i=0;i<60;i++){await new Promise(r=>setTimeout(r,500));try{if((await up()).version===v){onbeforeunload=null;return location.reload()}}catch{}}n.textContent='Updated. Close the black window and start MODS.bat again.'}
 catch(e){n.textContent='The update did not work: '+e.message;$('now').disabled=false;$('later').hidden=false}};
onbeforeunload=e=>{if(document.querySelector('.unsaved,.busy'))e.preventDefault()};
</script></body></html>`;
// What the page shows until this PC has a key.
const LOCK = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Dauntless mods</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0e141b;color:#e6edf3;font:16px/1.5 "Segoe UI",system-ui,sans-serif}
main{box-sizing:border-box;width:min(560px,100%);padding:28px;background:#121a22;border:1px solid #2a3846;border-radius:12px}h1{font-size:24px;margin:0 0 6px}p{margin:0 0 18px;color:#b4c1cd}
label,b{display:block;margin:0 0 6px;font-weight:600}.row{display:flex;gap:8px;margin-bottom:20px}#code{flex:1;font:600 20px/1.2 Consolas,monospace;padding:10px 12px;background:#0b1016;border:1px solid #2a3846;border-radius:8px;user-select:all;overflow-wrap:anywhere}
textarea{box-sizing:border-box;width:100%;height:92px;resize:vertical;margin-bottom:12px;padding:10px 12px;font:15px/1.4 Consolas,monospace;color:inherit;background:#0b1016;border:1px solid #2a3846;border-radius:8px}
button{font:inherit;font-weight:600;padding:9px 18px;color:#e6edf3;background:#1d2935;border:1px solid #2a3846;border-radius:8px;cursor:pointer}#go{background:#6cc7f0;color:#0b1016;border:0}:focus-visible{outline:2px solid #6cc7f0;outline-offset:2px}#msg{min-height:1.5em;margin:12px 0 0;color:#ffb4a6}
</style></head><body><main><h1>These mods need a key</h1><p>Send your PC code to the person who gave you the mods. They make you a key that only works on this PC.</p>
<b>Your PC code</b><div class="row"><div id="code"></div><button type="button" id="copy">Copy</button></div>
<form><label for="k">Your key</label><textarea id="k" spellcheck="false" autocomplete="off" placeholder="DM-..."></textarea><button id="go">Unlock</button><p id="msg" role="alert"></p></form></main>
<script>
const $=i=>document.getElementById(i),api=(p,b)=>fetch(p+location.search,b===undefined?{}:{method:'POST',body:JSON.stringify(b)}).then(async r=>{const j=await r.json();if(!r.ok)throw new Error(j.error);return j}),bad=e=>$('msg').textContent=e.message;
api('/pc').then(r=>$('code').textContent=r.pc,bad);
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText($('code').textContent);$('copy').textContent='Copied'}catch{getSelection().selectAllChildren($('code'))}};
document.forms[0].onsubmit=async e=>{e.preventDefault();$('msg').textContent='';try{await api('/unlock',{key:$('k').value});location.reload()}catch(x){bad(x)}};
</script></body></html>`;
// The first change on one of the three puts the files of all three in place, so the game has to be started again only once. A mod without
// saved choices of its own changes nothing in the game.
function installAll(root) {
  let changed = false; for (const m of HOOKED) if (m.mod.install(root)) changed = true;
  if (changed) for (const m of HOOKED) m.mod.filesChanged(root);
}
// When the page opens: the files of mods that are in use are brought up to date, and put back if the launcher took them
// out, so that nothing has to be saved again after an update. If that fails the page says what is wrong.
function refreshFiles(root) {
  if (!KEY.unlocked(root)) return;
  try { if (HOOKED.some((m) => { const s = m.mod.status(root); return s.installed || s.undone; })) installAll(root); } catch (e) { console.log(e.message); }
  MODS.find((m) => m.id === 'extras').mod.update(root).catch((e) => console.log('Mods tab: ' + e.message));
}
function serve(root) {
  refreshFiles(root);
  const apps = new Map(MODS.map((m) => [m.id, m.mod.app(root, { dir: __dirname, before: () => installAll(root) })]));
  const srv = MODS[0].mod.listen('The mods', root, (u, q, s) => {
    const m = /^\/(\w+)(\/.*)$/.exec(u.pathname), app = m && apps.get(m[1]), icon = m && /^\/icons\/([a-z-]+\.webp)$/.exec(m[2]);
    const json = (c, o) => { s.writeHead(c, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); s.end(JSON.stringify(o)); };
    if (u.pathname === '/pc') { try { return json(200, { pc: KEY.pcCode() }); } catch (e) { return json(500, { error: e.message }); } }
    if (q.method === 'POST' && u.pathname === '/unlock') {
      let b = ''; q.setEncoding('utf8'); q.on('data', (d) => { b += d; if (b.length > 5000) q.destroy(); });
      return q.on('end', () => { try { KEY.unlock(root, JSON.parse(b).key); refreshFiles(root); json(200, {}); } catch (e) { json(400, { error: e.message }); } });
    }
    const open = KEY.unlocked(root); if (app && !open) return json(403, { error: 'These mods need a key for this PC.' });
    if (u.pathname === '/update') {
      if (!open) return json(403, { error: 'These mods need a key for this PC.' });
      if (q.method !== 'POST') return UPDATE.check().then((r) => json(200, r));
      return UPDATE.apply().then((n) => { const version = n ? n.version : 0; if (n) s.on('finish', () => restart(srv, u, root)); json(200, { version }); }).catch((e) => json(500, { error: e.message }));
    }
    if (!app) { s.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return s.end(open ? SHELL : LOCK); }
    if (q.method === 'GET' && icon) return apps.get('heroic')(new URL('/icons/' + icon[1], u), q, s);   // the pictures are the same for all
    app(new URL(m[2] + u.search, u), q, s);
  });
  return srv;
}
// After an update: the new version takes over at the same address, in the same window.
function restart(srv, u, root) {
  const port = srv.address().port; srv.close(); if (srv.closeAllConnections) setTimeout(() => srv.closeAllConnections(), 200);
  const c = spawn(process.execPath, [path.join(__dirname, 'all.cjs'), root], { stdio: 'inherit', env: { ...process.env, DF_MODS_ADDRESS: port + ' ' + u.searchParams.get('key') } });
  c.on('exit', (code) => process.exit(code || 0)); c.on('error', (e) => { console.error(e.message); process.exit(1); });
}
function removeAll(root) {
  const bad = []; for (const m of MODS) try { m.mod.remove(root); } catch (e) { bad.push(e.message); }
  if (bad.length) throw new Error(bad[0]);
}
const rootOf = (args) => MODS[0].mod.findPackage(args.find((a) => !a.startsWith('--')));
const command = (args) => serve(rootOf(args));
function removeCommand(args) { const root = rootOf(args); removeAll(root); console.log('All mods were removed from ' + root); }
module.exports = { command, removeCommand, serve, installAll, removeAll };
