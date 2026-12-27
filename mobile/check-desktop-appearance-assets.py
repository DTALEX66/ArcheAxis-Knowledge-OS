"""Verify unchanged decoded RGB of the current PC assets and PWA derivatives."""
from pathlib import Path
import hashlib,json
from PIL import Image
root=Path(__file__).resolve().parent.parent
data=json.loads((root/'mobile/desktop-appearance-assets.json').read_text())
assert data['schema']=='aaos.mobile-desktop-appearance-assets/v1'
expected={'lake':'frontend/src/assets/sideglass/approved-lake-orbit.png','sea':'frontend/src/assets/tide/sea.webp','night':'frontend/src/assets/tide/night.webp'}
assert len(data['assets'])==3 and {a['key'] for a in data['assets']}==expected.keys()
sha=lambda b:hashlib.sha256(b).hexdigest()
manifest_bytes=(root/'mobile/assets.manifest.json').read_bytes()
provenance=json.loads((root/'mobile/ASSET-PROVENANCE.json').read_text(encoding='utf-8'))
assert sha(manifest_bytes)==provenance['manifest_sha256'], 'stale mobile manifest provenance'
visuals=json.loads(manifest_bytes)['visuals']
keys={'lake','sea','night','arch','wave','leaf','city'}
assert len(visuals)==len(keys) and {v['key'] for v in visuals}==keys==provenance['assets'].keys()
for visual in visuals:
    key=visual['key']
    recorded=provenance['assets'][key]
    assert visual['path']==recorded['path']==f'mobile/assets/{key}.webp'
    payload=(root/visual['path']).read_bytes()
    assert len(payload)==visual['bytes']==recorded['bytes'] and sha(payload)==visual['sha256']==recorded['sha256']
for a in data['assets']:
    recorded=provenance['assets'][a['key']]
    assert all(recorded[k]==a[k] for k in ('source','source_sha256'))
    assert recorded['decoded_rgb_sha256']==a['pixel_sha256']
    assert a['source']==expected[a['key']] and a['output']==f"mobile/assets/{a['key']}.webp"
    source=root/a['source'];out=root/a['output']
    assert sha(source.read_bytes())==a['source_sha256']
    assert sha(out.read_bytes())==a['output_sha256'] and out.stat().st_size==a['bytes']
    im=Image.open(source).convert('RGB');dest=Image.open(out).convert('RGB')
    assert im.size==dest.size==(a['width'],a['height'])
    assert im.tobytes()==dest.tobytes()
    assert sha(dest.tobytes())==a['pixel_sha256']
    print('PASS',a['key'],im.size,a['pixel_sha256'])
