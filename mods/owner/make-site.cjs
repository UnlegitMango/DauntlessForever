// Dauntless Forever - makes the website of the mods: the download, and the newest version for MODS.bat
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
const PARTS = [['heroic-escalation-1147', 'Heroic Escalation', 'Choose which of the six heroics you get, the behemoths and modifiers of each round, and your amps.'], ['trials-1147', 'Trials', 'Fight any of 87 behemoths in Dauntless Trials, with the power and the modifiers you pick.'], ['gauntlet-1147', 'Gauntlet', 'Play any level of the five seasons, change its health, damage and time, or build your own levels.'], ['extras-1147', 'Mods', 'Damage meter and fight timer, a full shield at the start of a Trial, and a key to go down at once.']];
for (const [d] of PARTS) fs.copyFileSync(at(d, 'symbol.webp'), path.join(out, d + '.webp')); fs.copyFileSync(at('heroic-escalation-1147', 'background.webp'), path.join(out, 'background.webp'));
fs.writeFileSync(path.join(out, 'index.html'), `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mods for Dauntless 1.14.7</title><link rel="icon" href="heroic-escalation-1147.webp">
<meta name="description" content="Heroic Escalation, Trials and Gauntlet the way you want them, in Dauntless 1.14.7.">
<style>
*{box-sizing:border-box}html{background:#0e141b}body{margin:0;color:#e6edf3;font:16px/1.5 "Segoe UI",system-ui,sans-serif}body::before{content:"";position:fixed;inset:0;z-index:-1;background:linear-gradient(#0e141b40,#0e141bd9),url(background.webp) center/cover no-repeat}
main{max-width:920px;margin:48px auto;padding:36px;background:#0e141be0;border-radius:14px}h1{font-size:36px;line-height:1.2;margin:0 0 8px}h2{font-size:20px;margin:36px 0 10px}p{margin:0;color:#b4c1cd}ol{margin:0;padding-left:22px;color:#b4c1cd}li{margin:4px 0}
.get{display:inline-block;margin-top:22px;padding:12px 24px;border-radius:8px;background:#6cc7f0;color:#06202e;font-size:18px;font-weight:600;text-decoration:none}.get:hover{background:#8dd5f5}.get:focus-visible{outline:3px solid #fff;outline-offset:2px}.soon{margin-top:22px;color:#e7c46a}
ul{list-style:none;margin:36px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:22px 28px}ul li{display:flex;gap:14px;margin:0}ul img{flex:none}b{display:block;font-size:17px}ul p{font-size:15px}
@media(max-width:960px){main{margin:0;border-radius:0;min-height:100vh;padding:28px 20px}h1{font-size:28px}ul{grid-template-columns:1fr}}
</style></head><body><main><h1>Mods for Dauntless 1.14.7</h1><p>Heroic Escalation, Trials and Gauntlet the way you want them. For Dauntless Forever on Windows, in your own hunts only.</p>
${known ? '<a class="get" href="Dauntless-Mods-1147.zip" download>Download the mods</a>' : '<p class="soon">The download opens soon.</p>'}
<ul>${PARTS.map(([d, n, t]) => `<li><img src="${d}.webp" alt="" width="56" height="56"><div><b>${n}</b><p>${t}</p></div></li>`).join('')}</ul>
<h2>Set up</h2><ol><li>Unzip the whole folder and start MODS.bat. A page opens in your browser.</li><li>It shows your PC code. Send it to the person who gave you this website, and enter the key you get back.</li><li>Choose what you want and press Play in the launcher.</li></ol>
<p style="margin-top:14px">You only do this once. MODS.bat gets the newest version by itself each time you start it.</p></main></body></html>
`);
fs.writeFileSync(path.join(out, '404.html'), '<!DOCTYPE html><title>Not found</title><p>Not found. <a href="/">Mods for Dauntless 1.14.7</a></p>');
fs.writeFileSync(path.join(out, '_headers'), '/mods/*\n  Cache-Control: no-cache\n/Dauntless-Mods-1147.zip\n  Cache-Control: no-cache\n');
console.log(`website with version ${list.version}, ${fs.readdirSync(path.join(out, 'mods')).length} files, ${known ? 'with' : 'WITHOUT'} the download`);
