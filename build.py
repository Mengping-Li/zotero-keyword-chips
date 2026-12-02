from pathlib import Path
import hashlib
import json
import zipfile

root = Path(__file__).resolve().parent
manifest = json.loads((root / 'src/manifest.json').read_text())
addon = manifest['applications']['zotero']
for required in ('id', 'update_url', 'strict_max_version'):
    if not addon.get(required):
        raise ValueError(f'Missing required Zotero manifest field: {required}')
out = root / 'dist' / f"keyword-chips-{manifest['version']}.xpi"
out.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as archive:
    for path in sorted((root / 'src').rglob('*')):
        if path.is_file():
            archive.write(path, path.relative_to(root / 'src'))
digest = hashlib.sha256(out.read_bytes()).hexdigest()
(out.parent / 'SHA256SUMS.txt').write_text(f'{digest}  {out.name}\n')
print(out)
print('SHA256:', digest)
