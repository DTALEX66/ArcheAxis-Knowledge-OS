"""Two native Word drawing instances reuse one image; a linked picture and spare part stay separate."""
import base64
import hashlib
import io
import json
from pathlib import Path
import subprocess
import sys
import zipfile


ROOT = Path(__file__).resolve().parents[2]
W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
A = "http://schemas.openxmlformats.org/drawingml/2006/main"
WP = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
PIC = "http://schemas.openxmlformats.org/drawingml/2006/picture"
RELS = "http://schemas.openxmlformats.org/package/2006/relationships"
MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4v1ILAAR9AdOo2L5KAAAAAElFTkSuQmCC")


def drawing(index, label, pointer):
    return f"""<w:p><w:r><w:drawing><wp:inline>
      <wp:extent cx="9525" cy="9525"/><wp:docPr id="{index}" name="Picture {index}" descr="{label}"/>
      <a:graphic><a:graphicData uri="{PIC}"><pic:pic>
        <pic:nvPicPr><pic:cNvPr id="0" name="pixel"/><pic:cNvPicPr/></pic:nvPicPr>
        <pic:blipFill><a:blip {pointer}/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
        <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="9525" cy="9525"/></a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
      </pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>"""


def picture_docx():
    body = (drawing(1, "First pixel", 'r:embed="picture"') + drawing(2, "", 'r:embed="picture"')
            + drawing(3, "Remote", 'r:link="external"'))
    members = {
        "[Content_Types].xml": f"""<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
          <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
          <Default Extension="png" ContentType="image/png"/>
          <Override PartName="/word/document.xml" ContentType="{MIME}.main+xml"/></Types>""",
        "_rels/.rels": f"""<Relationships xmlns="{RELS}">
          <Relationship Id="doc" Type="{R}/officeDocument" Target="word/document.xml"/></Relationships>""",
        "word/document.xml": f"""<w:document xmlns:w="{W}" xmlns:r="{R}" xmlns:a="{A}"
          xmlns:wp="{WP}" xmlns:pic="{PIC}"><w:body>{body}<w:sectPr/></w:body></w:document>""",
        "word/_rels/document.xml.rels": f"""<Relationships xmlns="{RELS}">
          <Relationship Id="picture" Type="{R}/image" Target="media/used.png"/>
          <Relationship Id="spare" Type="{R}/image" Target="media/unused.png"/>
          <Relationship Id="external" Type="{R}/image" TargetMode="External"
             Target="https://example.invalid/pixel.png"/></Relationships>""",
        "word/media/used.png": PNG,
        "word/media/unused.png": PNG,
    }
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as archive:
        for name, data in members.items():
            archive.writestr(zipfile.ZipInfo(name), data)
    return out.getvalue()


def test_image_only_docx_positions_and_original_member_identity(tmp_path):
    raw = picture_docx()
    source_sha = hashlib.sha256(raw).hexdigest()
    source = tmp_path / "input" / source_sha
    source.parent.mkdir()
    source.write_bytes(raw)
    request = {"schema": "archeaxis.worker-request/v1", "type": "job_request", "job_id": "docx-pictures",
               "request_id": "docx-pictures", "attempt": 1, "protocol_minor": 0, "capability": "office.structure",
               "capability_version": "1", "deadline_ms": 30000, "parameters": {},
               "inputs": [{"uri": "job://input/" + source_sha, "sha256": source_sha, "media_type": MIME}]}
    worker = ROOT / "services/python-workers/document/worker_office.py"
    transfer = tmp_path / "attempt"
    transfer.mkdir()
    run = subprocess.run([sys.executable, "-B", str(worker), "--staging-root", str(tmp_path),
                          "--artifact-root", str(transfer)],
                         input=json.dumps(request) + "\n", capture_output=True, text=True, encoding="utf8",
                         timeout=30)
    assert run.returncode == 0, run.stdout + run.stderr
    hello, result = map(json.loads, run.stdout.splitlines())
    assert "office.structure" in hello["capabilities"] and result["status"] == "succeeded"
    artifacts = {item["kind"]: (tmp_path / "output" / item["sha256"]).read_bytes()
                 for item in result["outputs"]}
    assert set(artifacts) == {"text", "document_structure", "loss_report"}
    text = artifacts["text"].decode()
    assert text == "Image: First pixel\nImage: word/media/used.png"
    params = json.loads(artifacts["loss_report"])["params"]
    assert (params["media_files"], params["body_image_occurrences"], params["unresolved_body_image_references"]) == (2, 2, 1)
    facts = params["worker_structure"]
    assert len(facts) == 2
    for i, fact in enumerate(facts, 1):
        assert fact["kind"] == "embedded_image"
        assert fact["path"] == [f"body-paragraph-{i}", "drawing-1", "blip-1"]
        assert fact["relationship_id"] == "picture"
        assert fact["member_path"] == "word/media/used.png"
        assert fact["member_sha256"] == hashlib.sha256(PNG).hexdigest()
        assert fact["member_media_type"] == "image/png"
        assert text[fact["char_start"]:fact["char_end"]] == text.splitlines()[i - 1]
    assert params["structure"]["extractable_members"] == [{
        "name": "word/media/used.png", "file": "docx-picture-1", "bytes": len(PNG),
        "sha256": hashlib.sha256(PNG).hexdigest(),
    }]
    assert list((transfer / "members").iterdir()) == [transfer / "members/docx-picture-1"]
    assert (transfer / "members/docx-picture-1").read_bytes() == PNG
    assert source.read_bytes() == raw
