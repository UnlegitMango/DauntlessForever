/**
 * Leaderboards of the Dauntless 1.14.7 website. Paste this into Extensions > Apps Script of an empty Google Sheet and deploy
 * it as a web app (see SETUP.md). New runs come in as "new"; only the ones you set to "approved" are shown.
 * @OnlyCurrentDoc
 */
var HEAD = ['Status', 'Sent', 'Mode', 'Board', 'Board ID', 'Level', 'Time',
  'Slayer 1', 'Weapon 1', 'Omnicell 1', 'Slayer 2', 'Weapon 2', 'Omnicell 2', 'Slayer 3', 'Weapon 3', 'Omnicell 3', 'Slayer 4', 'Weapon 4', 'Omnicell 4',
  'YouTube', 'Sent from PC', 'ID'];
var MODES = { trials: 'Trials', heroic: 'Heroic Escalation', gauntlet: 'Gauntlet' };
var MAX_WAITING = 300;

function sheet_() {
  var book = SpreadsheetApp.getActiveSpreadsheet(), s = book.getSheetByName('Runs');
  if (!s) {
    s = book.insertSheet('Runs');
    s.getRange(1, 1, s.getMaxRows(), HEAD.length).setNumberFormat('@');   // plain text: a time stays as it was typed
    s.getRange(1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight('bold');
    s.setFrozenRows(1);
    s.getRange(2, 1, s.getMaxRows() - 1, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['new', 'approved', 'rejected'], true).build());
  }
  return s;
}
function rows_(s) { var n = s.getLastRow(); return n < 2 ? [] : s.getRange(2, 1, n - 1, HEAD.length).getDisplayValues(); }
function answer_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function text_(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, n); }
// 207.45 <-> 3:27.45, and -12.3 <-> -0:12.3: times in the Trials can be below zero
function clock_(t) { if (t < 0) return '-' + clock_(-t); var c = Math.round(t * 1000), m = Math.floor(c / 60000), s = Math.floor(c % 60000 / 1000), h = c % 1000; return m + ':' + (s < 10 ? '0' : '') + s + (h ? '.' + ('00' + h).slice(-3) : ''); }
function seconds_(t) { t = String(t).trim().replace(/^'/, ''); if (/^[-\u2212]/.test(t)) return -seconds_(t.slice(1)); var m = /^(\d{1,3}):(\d{1,2})(?:[.,](\d{1,3}))?$/.exec(t); return m ? Number(m[1]) * 60 + Number(m[2]) + (m[3] ? Number((m[3] + '00').slice(0, 3)) / 1000 : 0) : 0; }

function doGet() {
  var out = [], rows = rows_(sheet_());
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i]; if (r[0].trim().toLowerCase() !== 'approved') continue;
    var mode = ''; for (var k in MODES) if (MODES[k] === r[2]) mode = k;
    var players = []; for (var p = 7; p < 19; p += 3) if (r[p]) players.push({ name: r[p], weapon: r[p + 1], omnicell: r[p + 2] });
    out.push({ mode: mode, board: r[4], level: Number(r[5]) || 0, time: seconds_(r[6]), players: players, video: r[19], date: r[1] });
  }
  return answer_({ runs: out });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var b = JSON.parse(e.postData.contents), time = Number(b.time), id = text_(b.id, 64), players = Array.isArray(b.players) ? b.players.slice(0, 4) : [];
    if (!MODES.hasOwnProperty(b.mode) || !/^[\w-]{8,64}$/.test(id) || !/^\w{1,60}$/.test(b.board) || !(time > (b.mode === 'trials' ? -7200 : 0) && time <= 7200 && time !== 0) || !players.length || !text_(players[0].name, 32)) return answer_({ error: 'The run is not complete.' });
    for (var k = 0; k < players.length; k++) if (!players[k] || !text_(players[k].name, 32) || !text_(players[k].weapon, 30) || !text_(players[k].omnicell, 30)) return answer_({ error: 'Every Slayer needs a name, a weapon and an omnicell.' });
    if (!/^[\w-]{11}$/.test(b.video)) return answer_({ error: 'Add the YouTube link of the run.' });
    var video = 'https://www.youtube.com/watch?v=' + b.video;
    var row = ['new', new Date().toISOString().slice(0, 16).replace('T', ' '), MODES[b.mode], text_(b.boardName, 60), b.board, b.mode === 'gauntlet' ? String(Math.floor(Number(b.level) || 0)) : '', clock_(time)];
    for (var i = 0; i < 4; i++) { var p = players[i] || {}; row.push(text_(p.name, 32), text_(p.weapon, 30), text_(p.omnicell, 30)); }
    row.push(video, text_(b.pc, 30), id);
    // Text from a player is never a formula. The time (column 7) is made here, and its minus stays as it is.
    row = row.map(function (v, c) { return c !== 6 && /^[=+\-@']/.test(v) ? "'" + v : v; });
    lock.waitLock(20000);
    var s = sheet_(), rows = rows_(s), waiting = 0;
    for (var j = 0; j < rows.length; j++) { if (rows[j][21] === id) return answer_({ ok: true }); if (rows[j][0].trim().toLowerCase() === 'new') waiting++; }
    if (waiting >= MAX_WAITING) return answer_({ error: 'Too many runs are waiting to be checked. Try again later.' });
    var n = s.getLastRow() + 1; if (n > s.getMaxRows()) s.insertRowsAfter(s.getMaxRows(), 100);
    s.getRange(n, 1, 1, HEAD.length).setNumberFormat('@').setValues([row]);
    return answer_({ ok: true });
  } catch (x) {
    return answer_({ error: 'The leaderboard could not save the run. Try again.' });
  } finally { try { lock.releaseLock(); } catch (x) { } }
}
