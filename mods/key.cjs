// Dauntless Forever - the key check of the mods for Dauntless 1.14.7
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// Every PC has a PC code. A key is a signature over that code, made with a private key that only the person who hands out
// the keys has (keymaker/make-key.cjs), so a key works on one PC and nothing has to be asked online.
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { execFileSync } = require('child_process');
const PUBLIC = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEml8mt/KbG29zP4ykvMUU3wo/lOrOcHotudPuBCth2VwndrRP/+F5U5v/X9lyc8ow2bS2ZqD+LA8Kjo76U0YoKw==';
const NAME = 'Dauntless-Mods-1147|';
let code = '';
// Windows gives each installation an id of its own. Only a shortened hash of it is ever shown.
function machine() {
  if (process.platform !== 'win32') return fs.readFileSync('/etc/machine-id', 'utf8').trim();
  const reg = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe');
  const t = execFileSync(reg, ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid', '/reg:64'], { encoding: 'utf8', windowsHide: true, timeout: 10000 });
  const m = /MachineGuid\s+REG_SZ\s+(\S+)/i.exec(t); if (!m) throw new Error('no MachineGuid'); return m[1];
}
function pcCode() {
  if (code) return code;
  let id; try { id = machine(); } catch (e) { throw new Error('This PC\'s code could not be read (' + (e.code || e.message) + ').'); }
  const h = crypto.createHash('sha256').update(NAME + id.toLowerCase()).digest(), abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return code = Array.from({ length: 16 }, (_, i) => abc[h[i] & 31]).join('').replace(/(.{4})(?!$)/g, '$1-');
}
// A key for this PC (spaces and line breaks from a chat do not matter)?
function valid(key, pc = pcCode()) {
  const m = /^DM-([\w-]{86})$/.exec(String(key).replace(/\s+/g, '')); if (!m) return false;
  try { return crypto.verify('sha256', Buffer.from(NAME + pc), { key: crypto.createPublicKey({ key: Buffer.from(PUBLIC, 'base64'), format: 'der', type: 'spki' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(m[1], 'base64')); } catch { return false; }
}
const keyFile = (root) => path.join(root, 'data', 'mods-key.txt');
function unlocked(root) { try { return valid(fs.readFileSync(keyFile(root), 'utf8')); } catch { return false; } }
function unlock(root, key) {
  if (!valid(key)) throw new Error(/^\s*DM-/.test(String(key)) ? 'This key does not work on this PC. Each key is made for one PC: check that it was made for the code above and copied completely.' : 'This is not a key. A key starts with DM-.');
  fs.writeFileSync(keyFile(root), String(key).replace(/\s+/g, '') + '\n');
}
function need(root) { if (!unlocked(root)) throw new Error('These mods need a key for this PC. Open MODS.bat and enter it there.'); }
module.exports = { pcCode, valid, unlocked, unlock, need, keyFile };
