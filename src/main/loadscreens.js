// Dauntless Forever - launcher
// Copyright (C) 2026 Addison2k. https://github.com/addison2k/DauntlessForever
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
'use strict';
// Custom loading screens for Dauntless 1.14.7.
// The game's loading screen (UI/LoadingScreen/loading_screen) shows one of three textures: main, going to Ramsgate, and
// the tutorial's, which is left as it is. Each one the player replaces
// becomes its own small mod pak next to the game's paks; removing that pak brings the original back. The game's texture
// data is Oodle-compressed in this build, so nothing is read from it: loadscreens-data.json has the few hundred bytes
// around the pictures (no artwork), and the player's picture goes in between at the original size and format (BC7).
// Both are drawn at 16:9 (3000x1688, 2560x1440), also the 2048x1024 one: pictures are cropped to 16:9 and then
// squeezed to the texture's own size.
const fs = require('fs');
const path = require('path');
const MenuArt = require('./menuart');
const DATA = require('./loadscreens-data.json');

const VERSION = '1.14.7';
const SLOTS = ['main', 'city'];
const ASPECT = 16 / 9;
// The game mounts the paks with the highest name first, and the first one wins: more z's than every pak in the server
// files (16), ForeverArt1147 included, so the player's own picture shows.
const pakName = (slot) => `zzzzzzzzzzzzzzzzzz_DF_Loading_${slot}_P.pak`;
const known = (slot) => SLOTS.includes(slot);
const pakPath = (gameDir, slot) => path.join(gameDir, 'Archon', 'Content', 'Paks', pakName(slot));
const hasPak = (gameDir, slot) => !!gameDir && fs.existsSync(pakPath(gameDir, slot));
const size = (slot) => { const [width, height] = DATA[slot].mips[0]; return { width, height }; };

// BC7 of a big picture takes seconds: done in strips so the launcher's window keeps responding.
async function encode(rgba, w, h) {
  const parts = [], rows = 32;
  for (let y = 0; y < h; y += rows) {
    const n = Math.min(rows, h - y);
    parts.push(MenuArt.encodeBC7(rgba.subarray(y * w * 4, (y + n) * w * 4), w, n));
    await new Promise((r) => setImmediate(r));
  }
  return Buffer.concat(parts);
}
// rgba: pixels at size(slot). Returns the mod pak.
async function buildPak(slot, rgba) {
  const d = DATA[slot], around = d.around.map((s) => Buffer.from(s, 'base64')), parts = [around[0]];
  let img = { rgba, w: d.mips[0][0], h: d.mips[0][1] };
  if (rgba.length !== img.w * img.h * 4) throw new Error('wrong picture size');
  for (let i = 0; i < d.mips.length; i++) {
    if (i) img = MenuArt.halve(img.rgba, img.w, img.h);
    parts.push(await encode(img.rgba, img.w, img.h), around[i + 1]);
  }
  const base = path.posix.basename(d.path), dir = path.posix.dirname(d.path) + '/';
  // pak version 8, like the other paks this build loads
  return MenuArt.makePak([[base + '.uasset', Buffer.from(d.uasset, 'base64')], [base + '.uexp', Buffer.concat(parts)]], '../../../Archon/Content/' + dir, 8);
}
const inUse = (e) => ['EBUSY', 'EPERM', 'EACCES'].includes(e && e.code);
function install(gameDir, slot, pak) {
  const dst = pakPath(gameDir, slot), tmp = dst + '.tmp';
  try { fs.writeFileSync(tmp, pak); fs.renameSync(tmp, dst); }
  catch (e) { try { fs.unlinkSync(tmp); } catch {} throw e; }
}
function remove(gameDir, slot) { try { fs.unlinkSync(pakPath(gameDir, slot)); } catch (e) { if (e.code !== 'ENOENT') throw e; } }
const loadPicture = (nativeImage, file, slot) => MenuArt.loadPicture(nativeImage, file, { ...size(slot), aspect: ASPECT });

module.exports = { VERSION, SLOTS, known, pakPath, hasPak, size, buildPak, install, remove, inUse, loadPicture };
