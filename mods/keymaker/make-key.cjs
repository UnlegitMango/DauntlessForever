// Dauntless Forever - makes the keys for the mods for Dauntless 1.14.7 (see ../key.cjs)
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
//   node make-key.cjs   asks for PC codes; needs private-key.pem beside it, which must never be shared or published
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { spawnSync } = require('child_process');
const LIST = path.join(__dirname, 'keys.txt');
function clean(t) { const c = String(t).toUpperCase().replace(/[^A-Z0-9]/g, ''); return /^[A-HJ-NP-Z2-9]{16}$/.test(c) ? c.replace(/(.{4})(?!$)/g, '$1-') : ''; }
function make(pc, pem = fs.readFileSync(path.join(__dirname, 'private-key.pem'))) {
  return 'DM-' + crypto.sign('sha256', Buffer.from('Dauntless-Mods-1147|' + pc), { key: pem, dsaEncoding: 'ieee-p1363' }).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}
if (require.main === module) {
  if (!fs.existsSync(path.join(__dirname, 'private-key.pem'))) { console.log('private-key.pem is missing. Unzip the whole Key Maker folder first.'); process.exit(1); }
  console.log('Key Maker for the Dauntless 1.14.7 mods\n\nYour friend opens MODS.bat and sends you the PC code shown there.\n');
  const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout }), lines = []; let wait = null;
  rl.on('line', (l) => { if (wait) { const w = wait; wait = null; w(l); } else lines.push(l); }); rl.on('close', () => process.exit(0));
  const ask = (t) => { process.stdout.write(t); return lines.length ? Promise.resolve(lines.shift()) : new Promise((r) => { wait = r; }); };
  (async () => {
    for (;;) {
      const pc = clean(await ask('PC code: ')); if (!pc) { console.log('That is not a PC code. It looks like ABCD-EFGH-JKLM-NPQR.\n'); continue; }
      const who = (await ask('Who is it for (only for your own list): ')).trim(), key = make(pc);
      fs.appendFileSync(LIST, `${new Date().toISOString().slice(0, 10)}  ${pc}  ${who}\r\n    ${key}\r\n`);
      const copied = process.platform === 'win32' && spawnSync('clip', { input: key, windowsHide: true }).status === 0;
      console.log(`\nKey (works only on that PC${copied ? ', already copied' : ''}):\n\n${key}\n\nAlso saved in keys.txt.\n`);
    }
  })();
}
module.exports = { make, clean };
