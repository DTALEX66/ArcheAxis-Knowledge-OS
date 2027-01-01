"""Read selected public Zotero Web API v3 objects, their child records and collections."""

from __future__ import annotations

import json
import re
import urllib.parse
import urllib.request

from app.release import load_release_manifest


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError("unexpected redirect from the selected Zotero endpoint")


class PublicGroup:
    def __init__(self, group: int, page_size: int = 50):
        if group < 1 or not 1 <= page_size <= 100:
            raise ValueError("use a positive public group ID and a page size of 1 to 100")
        self.group = group
        self.page_size = page_size
        self.base = f"https://api.zotero.org/groups/{group}/"

    def _get(self, url, save_source):
        version = load_release_manifest()["product"]["version"]
        request = urllib.request.Request(url, headers={"Zotero-API-Version": "3", "User-Agent": f"AAOS-bibliography/{version}"})
        with urllib.request.build_opener(_NoRedirect()).open(request, timeout=30) as response:
            raw = response.read()
            headers = response.headers
            if headers.get("Zotero-API-Version") != "3":
                raise ValueError("Zotero API v3 response not confirmed")
            backoff = headers.get("Backoff")
            if backoff is not None and backoff.strip() != "0":
                delay = backoff.strip() if re.fullmatch(r"[0-9]{1,9}", backoff.strip()) else "unconfirmed"
                raise ValueError(f"Zotero requested backoff ({delay} seconds); capture stopped, no automatic retry")
        data = json.loads(raw)
        source = save_source("zotero-" + urllib.parse.urlsplit(url).path.strip("/").replace("/", "-") + ".json", raw)
        origin = {"source_id": source["source_id"], "sha256": source["sha256"], "url": url,
                  "api_version": headers.get("Zotero-API-Version"), "library_version": headers.get("Last-Modified-Version")}
        return data, origin, headers.get("Link", "")

    def _pages(self, endpoint, params, save_source):
        base = self.base + endpoint
        query = {**params, "limit": str(self.page_size)}
        url = base + "?" + urllib.parse.urlencode(query)
        offset, version = 0, None
        while url:
            pairs = urllib.parse.parse_qsl(urllib.parse.urlsplit(url).query, keep_blank_values=True,
                                           strict_parsing=True, max_num_fields=12)
            actual = dict(pairs)
            if (not url.startswith(base + "?") or "#" in url or len(actual) != len(pairs)
                    or actual.pop("start", "0") != str(offset)
                    or actual.pop("format", "json") != "json" or actual != query):
                raise ValueError("unexpected Zotero pagination endpoint, query or offset")
            data, origin, links = self._get(url, save_source)
            if not isinstance(data, list) or len(data) > self.page_size:
                raise ValueError("Zotero did not return the selected object page")
            if offset and origin["library_version"] != version:
                raise ValueError("Zotero collection or child list changed during capture")
            version = origin["library_version"]
            yield data, origin
            targets = re.findall(r'<([^>]+)>\s*;\s*rel\s*=\s*(?:"next"|next)(?=\s*(?:,|;|$))', links, re.I)
            if len(targets) > 1 or (not targets and re.search(r'\bnext\b', links, re.I)) or (targets and not data):
                raise ValueError("invalid Zotero next link")
            offset += len(data)
            url = targets[0] if targets else None

    def _item(self, row, expected=None, resource="items"):
        if not isinstance(row, dict):
            raise ValueError("invalid Zotero object")
        key, version, data = row.get("key"), row.get("version"), row.get("data")
        library, links = row.get("library"), row.get("links")
        if (not isinstance(key, str) or not re.fullmatch(r"[A-Z0-9]{8}", key)
                or expected is not None and key != expected
                or type(version) is not int or version < 1 or not isinstance(data, dict)
                or data.get("key") != key or type(data.get("version")) is not int or data["version"] != version
                or not isinstance(library, dict) or library.get("type") != "group" or type(library.get("id")) is not int
                or library["id"] != self.group
                or not isinstance(links, dict) or not isinstance(links.get("self"), dict)
                or links["self"].get("href") != self.base + resource + "/" + key):
            raise ValueError("Zotero item key, version, library or self link mismatch")
        return data

    def _children(self, item, pages, save_source):
        """One bibliographic parent, its direct children and attachment annotations only."""
        pending, seen, children = [item], {item["key"]}, []
        while pending:
            parent = pending.pop()
            key = parent["key"]
            meta = parent.get("meta", {})
            if not isinstance(meta, dict):
                raise ValueError("invalid Zotero child metadata")
            count = meta.get("numChildren")
            if count is not None and (type(count) is not int or count < 0):
                raise ValueError("invalid Zotero child count")
            if count == 0:
                continue
            found = 0
            for objects, page in self._pages(f"items/{key}/children", {"include": "data"}, save_source):
                pages.append(page)
                for child in objects:
                    data = self._item(child)
                    kind = data.get("itemType")
                    allowed = {"annotation"} if key != item["key"] else {"note", "attachment"}
                    if data.get("parentItem") != key or kind not in allowed or child["key"] in seen:
                        raise ValueError("Zotero child parent, type or identity mismatch")
                    seen.add(child["key"])
                    found += 1
                    if kind == "attachment":
                        pending.append(child)
                    fields = {k: data[k] for k in ("itemType", "parentItem", "title", "url", "note", "linkMode",
                              "contentType", "filename", "annotationType", "annotationText", "annotationComment",
                              "annotationPageLabel", "annotationPosition") if k in data}
                    # Use canonical child bytes so page order/size never changes document identity.
                    raw = json.dumps(child, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()
                    snapshot = save_source(f"zotero-{self.group}-{child['key']}-v{child['version']}.json", raw)
                    children.append({**fields, "key": child["key"], "version": child["version"],
                                     "source_id": snapshot["source_id"], "source_sha256": snapshot["sha256"],
                                     "source_kind": "canonical_api_object", "source_url": child["links"]["self"]["href"]})
            if count is not None and found != count:
                raise ValueError("Zotero attachment, note or annotation missing from the selected page set")
        return sorted(children, key=lambda child: child["key"])

    def capture(self, keys, collection, save_source):
        """Keep original API responses as Core sources; attachment records describe file availability."""
        if bool(keys) == bool(collection):
            raise ValueError("select item keys or one collection")
        selected = list(dict.fromkeys(keys or [collection]))
        if not all(re.fullmatch(r"[A-Z0-9]{8}", key) for key in selected):
            raise ValueError("Zotero item and collection keys have eight uppercase letters or digits")
        pages, records, expected, collections = [], [], {}, {}
        if collection:
            for rows, page in self._pages(f"collections/{collection}/items/top", {"include": "data"}, save_source):
                pages.append(page)
                for row in rows:
                    self._item(row)
                    if row["key"] in expected:
                        raise ValueError("repeated Zotero collection item")
                    expected[row["key"]] = row["version"]
        else:
            expected = dict.fromkeys(selected)

        def collect(key):
            pending = [key]
            while pending:
                current = pending.pop()
                if current in collections:
                    continue
                if not isinstance(current, str) or not re.fullmatch(r"[A-Z0-9]{8}", current):
                    raise ValueError("invalid Zotero collection identity")
                row, origin, _ = self._get(self.base + "collections/" + current, save_source)
                data = self._item(row, current, "collections")
                collections[current] = {"key": row["key"], "version": row["version"], "name": data["name"],
                                        "parent": data.get("parentCollection") or None, **origin}
                if collections[current]["parent"]:
                    pending.append(collections[current]["parent"])

        if collection:
            collect(collection)
        for key, version in expected.items():
            row, origin, _ = self._get(self.base + "items/" + key + "?include=data,csljson", save_source)
            self._item(row, key)
            if version is not None and row["version"] != version:
                raise ValueError(f"Zotero item {key} changed during capture")
            if row["data"].get("parentItem") or row["data"].get("itemType") in {"attachment", "note", "annotation"}:
                if collection:
                    records.append({"record": row, "origin": origin, "excluded": "not a top-level bibliography record"})
                    continue
                raise ValueError(f"select the bibliographic parent of Zotero item {key}")
            for collection_key in row["data"].get("collections", []):
                collect(collection_key)
            children = self._children(row, pages, save_source)
            # Preserve each relationship chain independently of other selected items.
            memberships = {}
            for member in row["data"].get("collections", []):
                cursor = member
                while cursor and cursor not in memberships:
                    memberships[cursor] = {field: value for field, value in collections[cursor].items() if field != "library_version"}
                    cursor = collections[cursor]["parent"]
            records.append({"record": row, "origin": origin, "children": children,
                            "collections": memberships})
        return records, pages, collections
