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
for a in data['assets']:
    assert a['source']==expected[a['key']] and a['output']==f"mobile/assets/{a['key']}.webp"
    source=root/a['source'];out=root/a['output']
    assert sha(source.read_bytes())==a['source_sha256']
    assert sha(out.read_bytes())==a['output_sha256'] and out.stat().st_size==a['bytes']
    im=Image.open(source).convert('RGB');dest=Image.open(out).convert('RGB')
    assert im.size==dest.size==(a['width'],a['height'])
    assert im.tobytes()==dest.tobytes()
    assert sha(dest.tobytes())==a['pixel_sha256']
    print('PASS',a['key'],im.size,a['pixel_sha256'])
