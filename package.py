#!/usr/bin/env python3
"""Package a prebuilt binary: python3 package.py linux amd64 /tmp/dockyard-db"""
import json
import pathlib
import sys
import zipfile
os_name, arch, binary = sys.argv[1:]
root = pathlib.Path(__file__).resolve().parent
manifest = json.loads((root / 'plugin.json').read_text())
command = 'dockyard-db.exe' if os_name == 'windows' else 'dockyard-db'
manifest['runtime']['command'] = command
output = root / 'dist' / f'db-{os_name}-{arch}.zip'
output.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as package:
    package.writestr('plugin.json', json.dumps(manifest, ensure_ascii=False, indent=2))
    package.writestr('dockyard-package.json', json.dumps({'os': os_name, 'arch': arch}))
    package.write(binary, command)
print(output)
