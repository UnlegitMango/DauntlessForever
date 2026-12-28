#!/usr/bin/env python3
"""Builds zzzzzzzzzzzzzzzz_LegacyTempest1147_P.pak for Dauntless 1.14.7 (build 647472).

  python3 build_legacy_tempest.py <folder with the original 1.14.7 files> <output pak>

The folder holds the four original files, extracted from Archon_0-WindowsClient.pak, under Archon/Content/...
Changes: Tempest MaxAbilityCharge 6.0 -> 4.0 (the real cooldown) and TEMPEST_COOLDOWN 6 -> 4 (the number in the description).
Pak format: version 3, uncompressed, the same as the package's HammerReload1147 pak.
"""
import hashlib, struct, sys
from pathlib import Path

ROLE = 'Archon/Content/_shared/blueprints/buffs/playerroles/windfury/windfury_player_role_bp'
TEXT = 'Archon/Content/_shared/blueprints/buffs/playerroles/player_role_token_table'
# sha256 of the original 1.14.7 .uexp, where the value sits, the old bytes, the new bytes
EDITS = {
    ROLE: ('27b9c852eba0b93fbaf0be5344f116307f41c4b224b144fbe757cf7de3a2b919', 5995, struct.pack('<f', 6.0), struct.pack('<f', 4.0)),
    TEXT: ('29c2177da353936ae78df86350061fe805e5ec307e727789d12e2a143ff9325e', 1248, struct.pack('<i', 6), struct.pack('<i', 4)),
}

def fstring(s):
    b = s.encode('ascii') + b'\0'
    return struct.pack('<i', len(b)) + b

def record(offset, data):
    return struct.pack('<QQQI', offset, len(data), len(data), 0) + hashlib.sha1(data).digest() + struct.pack('<BI', 0, 0)

def main(src, out):
    files = {}
    for asset, (want, at, old, new) in EDITS.items():
        files[asset + '.uasset'] = (src / (asset + '.uasset')).read_bytes()
        b = (src / (asset + '.uexp')).read_bytes()
        if hashlib.sha256(b).hexdigest() != want or b[at:at + 4] != old:
            sys.exit(asset + '.uexp is not the original 1.14.7 file')
        files[asset + '.uexp'] = b[:at] + new + b[at + 4:]
    body, index = bytearray(), bytearray(fstring('../../../') + struct.pack('<I', len(files)))
    for name, data in sorted(files.items()):
        index += fstring(name) + record(len(body), data)
        body += record(0, data) + data
    offset = len(body)
    body += index + struct.pack('<IIQQ', 0x5A6F12E1, 3, offset, len(index)) + hashlib.sha1(index).digest()
    out.write_bytes(body)
    print(out.name, len(body), hashlib.sha256(body).hexdigest())

main(Path(sys.argv[1]), Path(sys.argv[2]))
