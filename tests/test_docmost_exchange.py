"""Docmost native IDs, URI-encoded paths and passive HTML reading."""

import json
from io import BytesIO
from zipfile import ZipFile

import pytest

from scripts.ingest import docmost_exchange as docmost


def archive(change=None):
    parent, child = 'Parent%20page.html', 'Parent%20page/Child.html'
    pages = {parent: {'pageId': 'p', 'slugId': 'a', 'parentPath': None},
             child: {'pageId': 'c', 'slugId': 'b', 'parentPath': parent}}
    if change is not None:
        change(pages)
    manifest = {'source': 'docmost', 'version': '0.98.0', 'pages': pages}
    result = BytesIO()
    with ZipFile(result, 'w') as zip_file:
        zip_file.writestr('docmost-metadata.json', json.dumps(manifest))
        zip_file.writestr('Parent page.html', '<head><title>Duplicate</title></head><body><h1>Parent page</h1>'
                          '<p><a href="Parent%20page/Child.html">Child</a></p><script>invisible</script></body>')
        zip_file.writestr('Parent page/Child.html', '<h1>Child</h1><p>Editable</p>')
    return result.getvalue()


def test_encoded_metadata_keys_bind_actual_page_files_body_and_links():
    _, manifest, pages = docmost.analyze(archive())
    parent = pages['Parent page.html']
    assert parent.paragraphs == ['Parent page', 'Child']
    assert docmost.links('Parent page.html', parent, {'Parent page/Child.html': 'child-ref'}) == (['child-ref'], [])
    assert manifest['pages']['Parent%20page/Child.html']['parentPath'] == 'Parent%20page.html'
    assert 1 not in parent.plain_regions and 1 in pages['Parent page/Child.html'].plain_regions


def test_metadata_scalar_has_a_format_diagnostic():
    result = BytesIO()
    with ZipFile(result, 'w') as zip_file:
        zip_file.writestr('docmost-metadata.json', 'null')
    with pytest.raises(ValueError, match="metadata must be a JSON object"):
        docmost.analyze(result.getvalue())


@pytest.mark.parametrize('key', ['a%2Fb.html', '../page.html', 'abc%5Cdef.html', 'not-encoded name.html',
                                 'file.md', '%2e%2e/p.html'])
def test_ambiguous_native_path_is_rejected(key):
    with pytest.raises(ValueError):
        docmost.member_path(key)


@pytest.mark.parametrize('change', [lambda rows: rows['Parent%20page/Child.html'].update(parentPath=None),
                                    lambda rows: rows['Parent%20page/Child.html'].update(slugId='a'),
                                    lambda rows: rows['Parent%20page/Child.html'].update(pageId='p'),
                                    lambda rows: rows['Parent%20page/Child.html'].update(parentPath='Gone.html')])
def test_missing_or_inconsistent_native_tree_stops_before_first_write(change, tmp_path):
    source = tmp_path / 'source.zip'
    source.write_bytes(archive(change))
    with pytest.raises(ValueError):
        docmost.import_archive(None, source)


def test_external_and_unresolved_links_are_reported_without_fetching():
    page = docmost.PageHTML(b'<h1>X</h1><a href="https://example.com/only">URL</a><a href="unlisted.html">Missing</a>')
    assert docmost.links('page.html', page, {}) == ([], ['https://example.com/only', 'unlisted.html'])


@pytest.mark.parametrize('pair', [('native', None), (None, 2), ('native', 1)])
def test_selected_export_requires_page_and_edited_version_before_creating_output(tmp_path, pair):
    dest = tmp_path / 'output.zip'
    with pytest.raises(ValueError):
        docmost.export_archive(None, 'collection', dest, *pair)
    assert not dest.exists()
