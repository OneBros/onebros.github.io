import importlib.util
import json
import sys
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path


sys.dont_write_bytecode = True
SPEC = importlib.util.spec_from_file_location(
    "import_recap", str(Path(__file__).with_name("import-recap.py"))
)
IMPORTER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(IMPORTER)

W = IMPORTER.W
R = IMPORTER.R
EXCLUDED_URL = "https://example.test/withheld"
KEPT_URL = "https://example.test/kept"


def paragraph(text="", link_id=None):
    node = ET.Element(W + "p")
    parent = node
    if link_id:
        parent = ET.SubElement(node, W + "hyperlink", {R + "id": link_id})
    if text:
        run = ET.SubElement(parent, W + "r")
        ET.SubElement(run, W + "t").text = text
    return node


def make_table(headers, rows):
    table = ET.Element(W + "tbl")
    for values in [headers] + rows:
        row = ET.SubElement(table, W + "tr")
        for value in values:
            cell = ET.SubElement(row, W + "tc")
            if isinstance(value, tuple):
                cell.append(paragraph(value[0], value[1]))
            else:
                cell.append(paragraph(value or ""))
    return table


class FakeDocument:
    def __init__(self):
        body = ET.Element(W + "body")
        body.append(paragraph("Onebros: Test"))
        relationships = ET.Element(
            "{http://schemas.openxmlformats.org/package/2006/relationships}Relationships"
        )
        ET.SubElement(relationships, "{http://schemas.openxmlformats.org/package/2006/relationships}Relationship", {
            "Id": "rIdExcluded", "Target": EXCLUDED_URL
        })
        ET.SubElement(relationships, "{http://schemas.openxmlformats.org/package/2006/relationships}Relationship", {
            "Id": "rIdKept", "Target": KEPT_URL
        })

        headings = ["Membership Count", "Major Announcements"]
        headings.extend(IMPORTER.TABLES)
        headings.append("Quiz")
        for heading in headings:
            body.append(paragraph(heading))
            if heading not in IMPORTER.TABLES:
                continue
            rows = []
            if heading == "Run Submissions":
                rows = [
                    ["Champion", "DS3", "No Proof", ""],
                    ["Master", "DS3", "Withheld", (EXCLUDED_URL, "rIdExcluded")],
                    ["Legend", "DS3", "Kept", (KEPT_URL, "rIdKept")],
                ]
            body.append(make_table(IMPORTER.TABLES[heading], rows))

        document = ET.Element(W + "document")
        document.append(body)
        self.files = {
            "word/document.xml": ET.tostring(document, encoding="utf-8"),
            "word/_rels/document.xml.rels": ET.tostring(relationships, encoding="utf-8"),
        }

    def read(self, name):
        return self.files[name]


class ImportRecapTests(unittest.TestCase):
    def test_december_corrections_and_links(self):
        issue = json.loads((IMPORTER.DATA / '2026-12.json').read_text(encoding='utf-8'))
        rows = [row for s in issue['sections'] for row in s.get('entries', [])]
        self.assertEqual(len(rows), 34)
        urls = [part['url'] for row in rows for p in row['proofs'] for part in p if 'url' in part]
        self.assertEqual(len(urls), 75)
        self.assertEqual(len(set(urls)), 75)
        self.assertIn('https://youtu.be/JeeBSavElrs', urls)
        self.assertEqual([r['Game'] for r in rows if r['Player'] == 'gonald'], ['Sekiro', 'Elden Ring'])
        self.assertEqual(list(IMPORTER.split_december(rows)), rows)

    def test_historical_totals_and_period_order(self):
        periods = json.loads((IMPORTER.DATA / 'index.json').read_text(encoding='utf-8'))
        self.assertEqual([p for p in periods if p.startswith('2026')],
                         ['2026', '2026-12', '2026-11', '2026-10'])
        issue = json.loads((IMPORTER.DATA / '2026.json').read_text(encoding='utf-8'))
        games = issue['sections'][1]['statistics']['games']
        self.assertEqual([sum(row[1:]) for row in games], [5, 14, 6, 6, 4, 16, 1, 24])
        self.assertEqual([sum(col) for col in list(zip(*games))[1:]], [13, 7, 15, 5, 13, 3, 20])

    def test_only_rows_with_an_excluded_proof_are_marked(self):
        recap, _ = IMPORTER.convert(
            FakeDocument(), "2026-12", {"urls": [EXCLUDED_URL]}
        )
        section = next(
            section for section in recap["sections"]
            if section["title"] == "Run Submissions"
        )
        rows = {row["Player"]: row for row in section["entries"]}

        self.assertNotIn("proofExcluded", rows["No Proof"])
        self.assertTrue(rows["Withheld"]["proofExcluded"])
        self.assertNotIn("proofExcluded", rows["Kept"])
        self.assertEqual(rows["Kept"]["proofs"][0][0]["url"], KEPT_URL)


if __name__ == "__main__":
    unittest.main()
