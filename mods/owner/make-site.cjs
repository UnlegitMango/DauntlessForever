// Dauntless Forever - makes the website of the mods: the leaderboards, the download, and the newest version for MODS.bat
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
//   node owner/make-site.cjs <new folder> <the zip of the mods>
'use strict';
const fs = require('fs'), path = require('path');
const [out, zip] = process.argv.slice(2), M = path.join(__dirname, '..'), at = (...p) => path.join(M, ...p);
if (!out || !zip || fs.existsSync(out)) { console.error('Give a folder that does not exist yet, and the zip.'); process.exit(1); }
const list = JSON.parse(fs.readFileSync(at('files.json'), 'utf8')), L = require('../leaderboard-1147/picker.cjs'), sha = (b) => require('crypto').createHash('sha256').update(b).digest('hex');
// Without the address of the website in the mods, a copy could never update itself: then there is no download yet.
const known = !!require('../update.cjs').site();
fs.mkdirSync(path.join(out, 'mods'), { recursive: true }); fs.mkdirSync(path.join(out, 'icons'));
for (const [f, h] of Object.entries(list.files)) { const b = fs.readFileSync(at(f)); if (sha(b) !== h) throw new Error('files.json does not fit: ' + f); fs.writeFileSync(path.join(out, 'mods', h + '.bin'), b); }
fs.copyFileSync(at('files.json'), path.join(out, 'mods', 'files.json')); if (known) fs.copyFileSync(zip, path.join(out, 'Dauntless-Mods-1147.zip')); fs.copyFileSync(at('leaderboard-1147', 'symbol.webp'), path.join(out, 'symbol.webp'));
const icons = new Set(Object.values(L.LISTS.boards).flatMap((b) => [...b.standard, ...b.custom]).map((b) => b.icon).filter(Boolean)); for (const i of icons) fs.copyFileSync(at('heroic-escalation-1147', 'icons', i + '.webp'), path.join(out, 'icons', i + '.webp'));
let sheet = fs.readFileSync(at('leaderboard-1147', 'address.txt'), 'utf8').trim(); if (process.env.DF_MODS_TEST_LEADERBOARD) sheet = process.env.DF_MODS_TEST_LEADERBOARD; else if (sheet && !L.address.test(sheet)) throw new Error('address.txt is not right');
const js = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
const shim = `<script>${fs.readFileSync(at('leaderboard-1147', 'run.js'), 'utf8').replace(/<\//g, '<\\/')}</script>
<script>
{const LISTS=${js(L.LISTS)},SHEET=${js(sheet)};
window.SITE=async p=>{if(p==='/state')return{...LISTS,connected:!!SHEET,me:{}};
 let j;try{j=await(await fetch(SHEET)).json()}catch{throw Error('The leaderboard could not be reached. Try again in a moment.')}return{runs:RUN.list(LISTS,j)}}}
</script>
`;
let page = fs.readFileSync(at('leaderboard-1147', 'page.html'), 'utf8'); const put = (a, b) => { if (page.split(a).length !== 2) throw new Error('page.html changed: ' + a); page = page.replace(a, () => b); };
put('<title>Leaderboards</title>', '<title>Dauntless 1.14.7 mods: leaderboards</title><link rel="icon" href="symbol.webp"><meta name="description" content="Leaderboards for Trials, Heroic Escalation and Gauntlet in Dauntless 1.14.7, and the download of the mods.">');
put('<h1>Leaderboards</h1><p>The best runs of everybody who uses these mods. Dauntless 1.14.7.</p></div></div>', '<h1>Leaderboards</h1><p>Trials, Heroic Escalation and Gauntlet in Dauntless 1.14.7. New runs show by themselves.</p></div></div>');
put('<div id="list"></div><p id="msg" role="status" style="margin-top:14px"></p>', `<div id="list"></div><p id="msg" role="status" style="margin-top:14px"></p>
<h2>Get the mods</h2><p>Pick the behemoths, modifiers and amps of your Heroic Escalations, Trials and Gauntlets, and send your runs to the leaderboards. For the 1.14.7 version of Dauntless Forever on Windows, in your own hunts only.</p>
${known ? `<p><a href="Dauntless-Mods-1147.zip" download style="display:inline-block;padding:10px 18px;border-radius:6px;background:var(--accent);color:#06202e;font-weight:600;text-decoration:none">Download the mods</a></p>
<ol style="color:var(--dim);padding-left:22px"><li>Unzip the whole folder and start MODS.bat.</li><li>It shows your PC code. Send it to the person who gave you this website to get your key.</li><li>That is all. From then on it keeps itself up to date.</li></ol>` : '<p>The download opens soon.</p>'}`);
put('<script>\nconst $=', shim + '<script>\nconst $=');
fs.writeFileSync(path.join(out, 'index.html'), page);
fs.writeFileSync(path.join(out, '404.html'), '<!DOCTYPE html><title>Not found</title><p>Not found. <a href="/">Leaderboards</a></p>');
fs.writeFileSync(path.join(out, '_headers'), '/mods/*\n  Cache-Control: no-cache\n/Dauntless-Mods-1147.zip\n  Cache-Control: no-cache\n');
console.log(`website with version ${list.version}, ${fs.readdirSync(path.join(out, 'mods')).length} files, leaderboards ${sheet ? 'connected' : 'NOT connected'}, mods folder ${known ? 'knows' : 'does NOT know'} the website`);
