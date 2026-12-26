// Dauntless Forever - starts the mods for Dauntless 1.14.7
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
//   node all.cjs [package folder]            gets the newest version from the website, then opens the page
//   node all.cjs --remove [package folder]   takes all mods out again
// This file and update.cjs stay as small as they can: they have to work even if a version of the rest does not.
'use strict';
const mods = () => require('./mods.cjs');
async function main(args) {
  if (args.includes('--remove')) return mods().removeCommand(args);
  try { const n = await require('./update.cjs').apply(8000); if (n) console.log('The mods were updated' + (n.news ? ': ' + n.news : '.') + '\n'); }
  catch (e) { console.log(e.message + ' The version on this PC is used.\n'); }
  mods().command(args);
}
if (require.main === module) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exitCode = 1; });
module.exports = { get serve() { return mods().serve; }, get installAll() { return mods().installAll; }, get removeAll() { return mods().removeAll; } };
