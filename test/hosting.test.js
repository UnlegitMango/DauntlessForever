// Sunlight - a launcher for Dauntless. Copyright (C) 2026 the Sunlight authors. Licence: AGPL-3.0-only.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const H = require('../src/sunlight/hosting');
const root = path.join(__dirname, '..');
const pkg = (id, f) => fs.readFileSync(path.join(root, 'resources', 'versions', id, 'package', f), 'utf8');

test('only addresses the game accepts are offered, home network first', () => {
  const ip = (address, internal) => ({ family: 'IPv4', address, internal: !!internal });
  const got = H.addresses({ Tailscale: [ip('100.101.12.7')], 'Radmin VPN': [ip('26.1.2.3')], lo: [ip('127.0.0.1', true)],
    'vEthernet (WSL)': [ip('172.20.0.1')], 'Wi-Fi': [{ family: 'IPv6', address: 'fe80::1' }, ip('192.168.1.50')], Off: [ip('169.254.3.3')] });
  assert.deepStrictEqual(got.map(a => a.address), ['192.168.1.50', '100.101.12.7']);
});

test('join codes are checked for the version they belong to', () => {
  assert.strictEqual(H.checkCode('1.14.7', ' 192.168.1.50\n').code, '192.168.1.50');
  assert.strictEqual(H.checkCode('1.6.2', '100.101.12.7|UUK_aB3').code, '100.101.12.7|UUK_aB3');
  assert.match(H.checkCode('1.6.2', '192.168.1.50').error, /1\.14\.7/);
  assert.match(H.checkCode('1.14.7', '192.168.1.50|UUK_a').error, /1\.6\.2/);
  for (const bad of ['', 'hello', '999.1.1.1', '192.168.1.50; calc', '-Code']) assert.ok(H.checkCode('1.14.7', bad).error, bad);
});

test('hosting sets the same values and opens the same ports as the original LAN host scripts', () => {
  const fw = fs.readFileSync(path.join(root, 'resources', 'sunlight', 'firewall.ps1'), 'utf8');
  for (const [id, script, ports] of [['1.14.7', 'tools/lan-host-1147.ps1', ['63000-63027', '5222', '8780-8787']], ['1.6.2', 'tools/lan-host.ps1', ['8770-8777']]]) {
    const original = pkg(id, script);
    for (const k of Object.keys(H.hostEnv(id, '192.168.1.50'))) assert.ok(original.includes('$env:' + k), id + ' ' + k);
    for (const p of ports) { assert.ok(original.includes(`'${p}'`), p); assert.ok(fw.includes(`'${p}'`), p); }
  }
});

test('the start scripts still print the lines the launcher follows', () => {
  for (const id of ['1.14.7', '1.6.2']) for (const s of ["'1/3 ", "'2/3 ", "'3/3 Starting the game", "'Shutting down", 'Something went wrong above']) assert.ok(pkg(id, 'tools/start.ps1').includes(s), id + ' ' + s);
});

// The firewall helper for real, with stand-ins for the firewall commands so nothing on the PC changes.
const shell = ['powershell.exe', 'pwsh', process.env.PWSH].filter(Boolean).find(s => { try { return spawnSync(s, ['-NoProfile', '-Command', 'exit 0']).status === 0; } catch { return false; } });
const wait = async (what, fn) => { for (let i = 0; i < 150; i++) { if (fn()) return; await new Promise(r => setTimeout(r, 200)); } throw new Error('waited too long for ' + what); };
for (const ending of ['stop file', 'launcher gone']) {
  test('firewall helper opens the ports and closes them again: ' + ending, { skip: !shell && 'no PowerShell here', timeout: 90000 }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sunlight fw ')), calls = path.join(dir, 'calls.txt'), session = '0123456789abcdef';
    const fake = path.join(dir, 'fake.ps1');
    fs.writeFileSync(fake, `
function note($t) { Add-Content -LiteralPath '${calls}' -Value $t }
function Get-NetFirewallRule { param($Direction, $Action, $Enabled, $ErrorAction) [pscustomobject]@{ Name = 'block-node' } }
function Get-NetFirewallApplicationFilter { param([Parameter(ValueFromPipeline)]$r) process { [pscustomobject]@{ Program = 'C:\\x\\node.exe' } } }
function Disable-NetFirewallRule { param($Name) note "pause $Name" }
function Enable-NetFirewallRule { param($Name) note "resume $Name" }
function New-NetFirewallRule { param($DisplayName, $Direction, $Protocol, $LocalPort, $RemoteAddress, $Profile, $Action) note "open $Protocol $($LocalPort -join ',') from $($RemoteAddress -join ',')" }
function Remove-NetFirewallRule { param($DisplayName) note "close" }
& '${path.join(root, 'resources', 'sunlight', 'firewall.ps1')}' -Version 1.14.7 -Session ${session} -LauncherPid $env:TEST_PID -StateDir '${dir}'
`);
    const launcher = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 80000)']);
    const helper = spawn(shell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', fake], { env: { ...process.env, TEST_PID: String(launcher.pid) } });
    let done = false; helper.on('exit', () => { done = true; });
    try {
      await wait('the ports to open', () => fs.existsSync(path.join(dir, session + '.ready')) || done);
      const opened = fs.readFileSync(calls, 'utf8');
      assert.match(opened, /pause block-node/);
      assert.match(opened, /open TCP 63000-63027,5222 from LocalSubnet,100\.64\.0\.0\/10/);
      assert.match(opened, /open UDP 8780-8787/);
      fs.writeFileSync(calls, '');
      if (ending === 'stop file') fs.writeFileSync(path.join(dir, session + '.stop'), 'stop'); else launcher.kill();
      await wait('the helper to end', () => done);
      assert.match(fs.readFileSync(calls, 'utf8'), /close[\s\S]*resume block-node/);
      assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['calls.txt', 'fake.ps1']);
    } finally { launcher.kill(); helper.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
  });
}
