// Dauntless Forever - makes the website of the mods: the leaderboards, the download, and the newest version for MODS.bat
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
//   node owner/make-site.cjs <new folder> <the zip of the mods>
'use strict';
const fs = require('fs'), path = require('path');
const [out, zip] = process.argv.slice(2), at = (...p) => path.join(__dirname, '..', ...p);
if (!out || !zip || fs.existsSync(out)) { console.error('Give a folder that does not exist yet, and the zip.'); process.exit(1); }
const list = JSON.parse(fs.readFileSync(at('files.json'), 'utf8')), sha = (b) => require('crypto').createHash('sha256').update(b).digest('hex');
// Without the address of the website in the mods, a copy could never update itself: then there is no download yet.
const known = !!require('../update.cjs').site();
fs.mkdirSync(path.join(out, 'mods'), { recursive: true });
for (const [f, h] of Object.entries(list.files)) { const b = fs.readFileSync(at(f)); if (sha(b) !== h) throw new Error('files.json does not fit: ' + f); fs.writeFileSync(path.join(out, 'mods', h + '.bin'), b); }
fs.copyFileSync(at('files.json'), path.join(out, 'mods', 'files.json')); if (known) fs.copyFileSync(zip, path.join(out, 'Dauntless-Mods-1147.zip'));
const PARTS = [['heroic', 'Heroic Escalation', 'Choose which of the six heroics you get, the behemoths and modifiers of each round, and your amps.'], ['trials', 'Trials', 'Fight any of 87 behemoths in Dauntless Trials, with the power and the modifiers you pick.'], ['gauntlet', 'Gauntlet', 'Play any level of the five seasons, change its health, damage and time, or build your own levels.'], ['mods', 'Mods', 'Damage meter and fight timer, a full shield at the start of a Trial, and a key to go down at once.']];
const L = require('../leaderboard-1147/picker.cjs'), lb = (f) => at('leaderboard-1147', f);
fs.copyFileSync(at('extras-1147', 'symbol.webp'), path.join(out, 'mods.webp')); for (const [n, f] of Object.entries(L.PICTURES)) fs.copyFileSync(lb(f), path.join(out, n));
fs.mkdirSync(path.join(out, 'icons')); for (const i of new Set(Object.values(L.LISTS.boards).flat().map((b) => b.icon).filter(Boolean))) fs.copyFileSync(at('heroic-escalation-1147', 'icons', i + '.webp'), path.join(out, 'icons', i + '.webp'));
let sheet = fs.readFileSync(lb('address.txt'), 'utf8').trim(); if (process.env.DF_MODS_TEST_LEADERBOARD) sheet = process.env.DF_MODS_TEST_LEADERBOARD; else if (sheet && !L.address.test(sheet)) throw new Error('address.txt is not right');
const js = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
const shim = `<script>${fs.readFileSync(lb('run.js'), 'utf8').replace(/<\//g, '<\\/')}</script>
<script>
{const LISTS=${js(L.LISTS)},SHEET=${js(sheet)};
window.SITE=async p=>{if(p==='/state')return{...LISTS,connected:!!SHEET,me:{}};
 let j;try{j=await(await fetch(SHEET)).json()}catch{throw Error('The leaderboard could not be reached. Try again in a moment.')}return{runs:RUN.list(LISTS,j)}}}
</script>
`;
let page = fs.readFileSync(lb('page.html'), 'utf8'); const put = (a, b) => { if (page.split(a).length !== 2) throw new Error('page.html changed: ' + a); page = page.replace(a, () => b); };
put('<title>Leaderboards</title>', '<title>Dauntless 1.14.7 leaderboards and mods</title><link rel="icon" href="symbol.webp"><meta name="description" content="Leaderboards for Trials, Heroic Escalation and Gauntlet in Dauntless 1.14.7, and the mods to play them the way you want.">');
put('</style>', `.get{display:inline-block;margin-top:16px;padding:10px 20px;border-radius:8px;background:var(--c);color:#17130a;font-weight:700;text-decoration:none;text-shadow:none}.panel{margin-top:44px;padding:26px 28px;background:#141a22f2;border:1px solid var(--line);border-radius:12px}.panel>p,.panel ol{color:var(--dim)}.panel ul{list-style:none;margin:22px 0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:18px 26px}.panel ul li{display:flex;gap:14px;align-items:start}.panel ul img{flex:none}.panel ul b{font-size:17px}.panel ul p{color:var(--dim)}.panel ol{padding-left:20px;margin:18px 0 0}
</style>`);
put('in Dauntless 1.14.7.</p></div><img id="luck"', 'in Dauntless 1.14.7.</p><a class="get" href="#mods">Get the mods</a></div><img id="luck"');
put('<div id="list"></div>\n</main>', `<div id="list"></div>
<section class="panel" id="mods"><h2>Get the mods</h2><p>For Dauntless Forever 1.14.7 on Windows, in your own hunts only.</p>${known ? '<a class="get" href="Dauntless-Mods-1147.zip" download>Download the mods</a>' : '<p style="margin-top:12px;color:var(--c)">The download opens soon.</p>'}
<ul>${PARTS.map(([d, n, t]) => `<li><img src="${d}.webp" alt="" width="56" height="56"><div><b>${n}</b><p>${t}</p></div></li>`).join('')}</ul>
<h2 style="font-size:19px">Set up</h2><ol style="margin-top:8px"><li>Unzip the whole folder and start MODS.bat. A page opens in your browser.</li><li>It shows your PC code. Send it to the person who gave you this website, and enter the key you get back.</li><li>Choose what you want and press Play in the launcher. Your runs for the leaderboards are sent from there too.</li></ol><p style="margin-top:12px">You only do this once. MODS.bat gets the newest version by itself each time you start it.</p></section>
</main>`);
put('<script>\nconst $=', shim + '<script>\nconst $=');
fs.writeFileSync(path.join(out, 'index.html'), page);
fs.writeFileSync(path.join(out, '404.html'), '<!DOCTYPE html><title>Not found</title><p>Not found. <a href="/">Mods for Dauntless 1.14.7</a></p>');
fs.writeFileSync(path.join(out, '_headers'), '/mods/*\n  Cache-Control: no-cache\n/Dauntless-Mods-1147.zip\n  Cache-Control: no-cache\n');
console.log(`website with version ${list.version}, ${fs.readdirSync(path.join(out, 'mods')).length} files, ${known ? 'with' : 'WITHOUT'} the download, leaderboards ${sheet ? 'connected' : 'NOT connected'}`);
