"""Public group capture tests. Synthetic response bytes only. Never contact Zotero."""
from copy import deepcopy
from hashlib import sha256
import json
from urllib.parse import parse_qs, urlsplit
import pytest
from scripts.ingest.zotero_public import PublicGroup

ROOT, FILE, NOTE, ANN, NEXT = "ITEM0018", "FILE0018", "NOTE0018", "ANNO0018", "ANNO0019"


class StaticGroup(PublicGroup):
    def __init__(self, size=2):
        super().__init__(18, size)
        self.base = "https://zotero.invalid/groups/18/"
        self.requested = []
        self.sources = {}
        self.next_override = None
        self.version_change = False
        self.rows = {
            ROOT: self.obj(ROOT, "journalArticle", children=2),
            FILE: self.obj(FILE, "attachment", ROOT, 2, filename="one.pdf", linkMode="imported_file"),
            NOTE: self.obj(NOTE, "note", ROOT, note="<p>Note is not an annotation.</p>"),
            ANN: self.obj(ANN, "annotation", FILE, annotationType="highlight", annotationText="Point",
                          annotationComment="Selected", annotationPageLabel="2",
                          annotationPosition='{"pageIndex":1,"rects":[[8,12,42,24]]}'),
            NEXT: self.obj(NEXT, "annotation", FILE, annotationType="note", annotationComment="Second"),
        }

    def obj(self, key, kind, parent=None, children=0, **fields):
        data = {"itemType": kind, "key": key, "version": 7, **fields}
        if parent:
            data["parentItem"] = parent
        return {"key": key, "version": 7, "library": {"type": "group", "id": self.group},
                "data": data, "meta": {"numChildren": children}, "links": {"self": {"href": self.base+"items/"+key}}}

    def save(self, name, raw):
        digest = sha256(raw).hexdigest()
        self.sources[digest] = raw
        return {"source_id": "src_"+digest, "sha256": digest}

    def _get(self, url, save_source):
        self.requested.append(url)
        assert url.startswith(self.base)
        endpoint, query = url[len(self.base):].split("?", 1)
        start = int(parse_qs(query).get("start", [0])[0])
        links = ""
        if endpoint == f"items/{ROOT}":
            payload = self.rows[ROOT]
        else:
            keys = {f"items/{ROOT}/children": [FILE, NOTE], f"items/{FILE}/children": [ANN, NEXT]}[endpoint]
            stop = start + self.page_size
            payload = [self.rows[k] for k in keys[start:stop]]
            if stop < len(keys):
                href = f"{self.base}{endpoint}?start={stop}&include=data&limit={self.page_size}"
                links = f'<{href}>; rel="next"'
                if self.next_override is not None and endpoint == f"items/{FILE}/children":
                    links = self.next_override(href)
        raw = json.dumps(payload, sort_keys=True).encode()
        source = save_source("page.json", raw)
        origin = {**source, "url": url, "api_version": "3",
                  "library_version": "9" if self.version_change and start else "8"}
        return payload, origin, links

    def get(self):
        rows, pages, collections = self.capture([ROOT, ROOT], None, self.save)
        assert len(rows) == 1 and not collections
        return rows[0], pages


def test_annotation_identity_pagination_and_replay():
    group = StaticGroup(1)
    row, pages = group.get()
    assert len(pages) == 4
    children = {c["key"]: c for c in row["children"]}
    assert set(children) == {FILE, NOTE, ANN, NEXT}
    assert children[NOTE]["note"] == group.rows[NOTE]["data"]["note"]
    annotation = children[ANN]
    assert annotation["parentItem"] == FILE and annotation["version"] == 7
    assert annotation["annotationText"] == "Point" and annotation["annotationPageLabel"] == "2"
    assert json.loads(annotation["annotationPosition"])["pageIndex"] == 1
    assert json.loads(group.sources[annotation["source_sha256"]]) == group.rows[ANN]
    assert children[FILE]["parentItem"] == ROOT and "md5" not in children[FILE]
    assert len(group.requested) == len(set(group.requested)) == 5
    originals = deepcopy(group.sources)
    assert group.get()[0] == row and group.sources == originals
    assert StaticGroup(2).get()[0] == row


@pytest.mark.parametrize("target,change", [
    (ROOT, lambda item: item["library"].update(id=19)),
    (FILE, lambda item: item["data"].update(parentItem=ANN)),
    (FILE, lambda item: item["meta"].update(numChildren=3)),
    (ANN, lambda item: item["data"].update(parentItem=ROOT)),
    (ANN, lambda item: item["data"].update(itemType="attachment")),
    (ANN, lambda item: item["data"].update(version=8)),
    (ANN, lambda item: item["data"].update(key=NOTE)),
    (ANN, lambda item: item["library"].update(type="user")),
    (ANN, lambda item: item["links"]["self"].update(href="https://other.invalid/")),
])
def test_parent_library_and_version_rejected_without_retry(target, change):
    group = StaticGroup()
    before = deepcopy(group.get()[0])
    group.requested.clear()
    change(group.rows[target])
    with pytest.raises(ValueError):
        group.get()
    assert len(group.requested) == len(set(group.requested))
    assert before["record"]["library"]["id"] == 18
    assert before["children"] == StaticGroup().get()[0]["children"]


@pytest.mark.parametrize("bad", [
    lambda url: url.replace("zotero.invalid", "other.invalid"),
    lambda url: url.replace("/groups/18/", "/groups/19/"),
    lambda url: url.replace("/"+FILE+"/", "/"+ROOT+"/"),
    lambda url: url.replace("/children", "/children/../other"),
    lambda url: url.replace("start=1", "start=0"),
    lambda url: url.replace("start=1", "start=2"),
    lambda url: url.replace("include=data", "include=other"),
    lambda url: url.replace("limit=1", "limit=50"),
    lambda url: url+"&start=1",
    lambda url: url+"#fragment",
])
def test_invalid_next_never_fetched(bad):
    group = StaticGroup(1)
    group.next_override = lambda url: f'<{bad(url)}>; rel="next"'
    with pytest.raises(ValueError):
        group.get()
    assert len(group.requested) == len(set(group.requested)) == 4


def test_conflicting_next_duplicate_child_and_stale_page():
    group = StaticGroup(1)
    group.next_override = lambda url: f'<{url}>; rel="next", <{url}>; rel="next"'
    with pytest.raises(ValueError):
        group.get()
    assert len(group.requested) == 4
    group = StaticGroup(1)
    group.rows[NEXT] = deepcopy(group.rows[ANN])
    with pytest.raises(ValueError):
        group.get()
    group = StaticGroup(1)
    group.version_change = True
    with pytest.raises(ValueError):
        group.get()
    assert len(group.requested) == len(set(group.requested)) == 3


def test_zero_count_skips_attachment_and_missing_count_uses_one_scoped_lookup():
    group = StaticGroup(2)
    group.rows[FILE]["meta"]["numChildren"] = 0
    assert len(group.get()[0]["children"]) == 2
    assert len(group.requested) == 2
    group = StaticGroup(2)
    del group.rows[FILE]["meta"]["numChildren"]
    assert len(group.get()[0]["children"]) == 4
    assert len(group.requested) == 3


@pytest.mark.parametrize("headers", [{"Backoff": "60", "Zotero-API-Version": "3"}, {"Zotero-API-Version": "2"}, {}])
def test_rate_limit_or_unconfirmed_api_stops_before_any_followup(monkeypatch, headers):
    requests = []

    class Responder:
        def open(self, req, timeout):
            requests.append(req.full_url)
            self.headers = headers
            return self

        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def read(self):
            return b"{}"

    monkeypatch.setattr("urllib.request.build_opener", lambda *args: Responder())
    group = PublicGroup(18)
    with pytest.raises(ValueError, match="backoff" if "Backoff" in headers else "v3 response"):
        group.capture([ROOT], None, lambda *args: pytest.fail("no unqualified source"))
    assert len(requests) == 1
