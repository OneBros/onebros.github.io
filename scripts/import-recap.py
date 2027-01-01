"""Import Waves' recap from a local DOCX or a Google Docs sharing link."""
import argparse
import io
import json
import re
import subprocess
import zipfile
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPException
from pathlib import Path
from posixpath import normpath
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import urlopen
from urllib.error import URLError

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'data' / 'recaps'
W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
R = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
TABLES = {
    'Run Submissions': ['Role', 'Game', 'Player', 'Run'],
    'World’s First': ['Game', 'Player', 'Fight'],
    'Unique & Elite Master+ Kills': ['Game', 'Player', 'Kill'],
    'Hitless Runs & Speed Runs': ['Game', 'Player', 'Run'],
}
REQUIRED = {'Membership Count', 'Major Announcements', 'Quiz'} | set(TABLES)
HEADINGS = REQUIRED | {'Guides'}
COMBINED = 'Onebros: December 2026 & End of Year Notes'
SHOUTOUTS = 'Community Shoutouts'
VERIFIED = 'Verified Runs: 2026'


def split_december(rows):
    """Apply the two reviewed corrections after source exclusions."""
    for row in rows:
        if row['Game'] != 'Sekiro' or row['Player'] not in ('Diavolo6371', 'gonald'):
            yield row
            continue
        row = dict(row, proofs=[p[:] for p in row['proofs']])
        moved = []
        seen = False
        for paragraph in row['proofs']:
            for part in paragraph[:]:
                url = part.get('url', '')
                if row['Player'] == 'Diavolo6371' and video_id(url) == 'BX4hJFPhhy0':
                    if seen:
                        paragraph.remove(part)
                    seen = True
                if row['Player'] == 'gonald' and video_id(url) == 'acN6SraPfa4':
                    moved.append([part])
                    paragraph.remove(part)
        row['proofs'] = [p for p in row['proofs'] if any(x['text'].strip() for x in p)]
        yield row
        if moved:
            yield dict(row, Game='Elden Ring', proofs=moved)


def open_doc(source):
    if '://' not in source:
        return zipfile.ZipFile(source)
    url = urlsplit(source)
    match = re.fullmatch(r'/document/d/([A-Za-z0-9_-]+)(?:/edit|/view|/preview)?/?', url.path)
    if url.scheme != 'https' or url.netloc != 'docs.google.com' or not match:
        raise ValueError('Expected an HTTPS Google Docs document link')
    # Export in memory. Never forward sharing parameters or browser credentials.
    endpoint = 'https://docs.google.com/document/d/{}/export?format=docx'.format(match.group(1))
    try:
        with urlopen(endpoint, timeout=30) as response:
            data = io.BytesIO(response.read())
    except URLError as error:
        raise ValueError('Google Docs export failed: {}'.format(error.reason))
    if not zipfile.is_zipfile(data):
        raise ValueError('No DOCX received. Check download access or use a local DOCX.')
    return zipfile.ZipFile(data)


def plain(node):
    return ''.join(t.text or '' for t in node.iter(W + 't'))


def table(node, headers, links, excluded):
    rows = []
    active = {}
    for i, row in enumerate(node.findall(W + 'tr')):
        values = []
        cells = row.findall(W + 'tc')
        for col, cell in enumerate(cells):
            merge = cell.find('.//' + W + 'vMerge')
            value = plain(cell).strip()
            if merge is None:
                active.pop(col, None)
            elif merge.get(W + 'val') == 'restart':
                active[col] = value
            else:
                value = active[col]
            values.append(value)
        if not i:
            if values != headers:
                raise ValueError('Expected {}, found {}'.format(headers, values))
            continue
        if len(values) != len(headers):
            raise ValueError('Unexpected cell count')
        entry = dict(zip(headers[:-1], values[:-1]))
        key = [entry.get('Role', ''), entry['Game'], entry['Player']]
        if key in excluded.get('entries', []):
            continue
        entry['proofs'] = []
        proof_excluded = False
        for p in cells[-1].findall(W + 'p'):
            excluded_links = []
            parts = links(p, excluded_links)
            if parts:
                entry['proofs'].append(parts)
            proof_excluded = proof_excluded or bool(excluded_links)
        # Do not restore a specifically withheld role link from the verified runs catalog.
        if proof_excluded:
            entry['proofExcluded'] = True
        rows.append(entry)
    return rows


def convert(doc, period, excluded):
    rels = {r.get('Id'): r.get('Target') for r in ET.fromstring(doc.read('word/_rels/document.xml.rels'))}
    body = ET.fromstring(doc.read('word/document.xml')).find(W + 'body')
    images = {}

    def links(p, excluded_links=None):
        parts = []
        for child in p:
            label = plain(child)
            if child.tag == W + 'hyperlink':
                url = rels[child.get(R + 'id')]
                if urlsplit(url).scheme not in ('http', 'https'):
                    raise ValueError('Unsupported hyperlink')
                if url in excluded.get('urls', []):
                    if excluded_links is not None:
                        excluded_links.append(url)
                    return []
                # Both titled YouTube chips and visible URLs use relationship targets.
                parts.append(dict(text=label if label.strip() else url, url=url))
            elif label:
                parts.append(dict(text=label))
        return parts if any(part['text'].strip() for part in parts) else []

    sections = []
    seen = set()
    result = dict(period=period, intro=[], sections=sections)
    combined = False
    for node in body:
        if node.tag == W + 'tbl':
            if not sections or sections[-1]['title'] not in TABLES or 'entries' in sections[-1]:
                raise ValueError('Unexpected or duplicate table')
            section = sections[-1]
            section['entries'] = table(node, TABLES[section['title']], links, excluded)
            continue
        if node.tag != W + 'p':
            continue
        text = plain(node).strip()
        if text and 'title' not in result:
            result['title'] = text
            combined = text == COMBINED
            if combined and period not in ('2026', '2026-12'):
                raise ValueError('Expected 2026 or 2026-12')
            continue
        for item in node.iter():
            if R + 'embed' in item.attrib:
                target = normpath('word/' + rels[item.get(R + 'embed')])
                ext = Path(target).suffix.lower()
                if ext not in ('.png', '.jpeg', '.jpg'):
                    raise ValueError(target)
                if combined and (sections[-1]['title'] == VERIFIED) != (period == '2026'):
                    continue
                src = 'assets/recaps/{}-{}{}'.format(period, len(images)+1, ext)
                images[src] = doc.read(target)
                sections[-1].setdefault('images', []).append(src)
        if not text:
            continue
        clean = text.lstrip('.').replace("'", "’")
        if combined:
            if clean.startswith('Before the monthly and end of year recap'):
                sections.append(dict(title=SHOUTOUTS, paragraphs=[]))
            if clean == VERIFIED:
                sections.append(dict(title=VERIFIED, paragraphs=[]))
                continue
            clean = clean.replace('World’s First/Record', 'World’s First').replace(
                'Hitless Runs & Speed Runs & Unique Runs:', 'Hitless Runs & Speed Runs:')
        heading = next((h for h in HEADINGS if clean.rstrip(':') == h or
                        clean.startswith((h + ' (', h + ' as '))), None)
        if heading:
            if heading in seen:
                raise ValueError('Duplicate section: ' + heading)
            seen.add(heading)
            sections.append(dict(title=heading, paragraphs=[]))
            note = clean[len(heading):].strip(': ')
            if heading == 'Membership Count':
                sections[-1]['paragraphs'].append(links(node))
            elif note:
                sections[-1]['paragraphs'].append([dict(text=text[text.index('('):].rstrip(':'))])
        else:
            parts = links(node)
            if parts:
                (sections[-1]['paragraphs'] if sections else result['intro']).append(parts)
    missing = (REQUIRED - seen) | (set(TABLES) - {s['title'] for s in sections if 'entries' in s})
    if missing:
        raise ValueError('Missing sections or tables: ' + ', '.join(sorted(missing)))
    if combined:
        annual = [s for s in sections if s['title'] in (SHOUTOUTS, VERIFIED)]
        if [s['title'] for s in annual] != [SHOUTOUTS, VERIFIED] or len(images) != 1:
            raise ValueError('Check annual sections and images')
        if period == '2026':
            result.update(title='Onebros: End of Year Recap 2026', intro=[], sections=annual)
            # Transcribed from the embedded table, independent of the live catalog.
            annual[1]['statistics'] = {
                'date': 'December 25, 2026',
                'roles': ['Champion', 'Legend', 'Master', 'Elite Master', 'Grand Master',
                          'Hitless Scholar', 'Hitless Sage'],
                'games': [
                    ['Bloodborne', 1, 0, 0, 1, 0, 1, 2],
                    ['Dark Souls 1', 3, 2, 5, 0, 2, 0, 2],
                    ['Dark Souls 2', 0, 0, 1, 0, 4, 0, 1],
                    ['Dark Souls 3', 0, 0, 1, 0, 4, 0, 1],
                    ['Demon’s Souls', 0, 0, 1, 1, 1, 0, 1],
                    ['Elden Ring', 6, 1, 5, 0, 0, 0, 4],
                    ['Elden Ring SOTE', 1, 0, 0, 0, 0, 0, 0],
                    ['Sekiro', 2, 4, 2, 3, 2, 2, 9]
                ]
            }
        else:
            result.update(title='Onebros: December 2026', annual='2026',
                          sections=[s for s in sections if s not in annual])
            for section in result['sections']:
                if section['title'] == 'Unique & Elite Master+ Kills':
                    section['entries'] = list(split_december(section['entries']))
                if section['title'] == 'World’s First':
                    section['title'] += '/Record'
                if section['title'] == 'Hitless Runs & Speed Runs':
                    section['title'] += ' & Unique Runs'
    return result, images


def video_links(recap):
    # Verified submissions use the catalog's own challenge titles.
    for section in recap.get('sections', []):
        if section['title'] == 'Run Submissions':
            continue
        proofs = [p for entry in section.get('entries', []) for p in entry['proofs']]
        if section['title'] == 'Guides':
            proofs.extend(section['paragraphs'])
        for paragraph in proofs:
            for part in paragraph:
                if part.get('url') and re.match(r'https?://', part['text'].strip(), re.I):
                    yield part


def video_id(url):
    parsed = urlsplit(url)
    if parsed.hostname == 'youtu.be':
        value = parsed.path.strip('/')
    elif parsed.hostname in ('youtube.com', 'www.youtube.com', 'm.youtube.com'):
        if parsed.path == '/watch':
            value = parse_qs(parsed.query).get('v', [''])[0]
        elif parsed.path.startswith(('/shorts/', '/live/', '/embed/')):
            value = parsed.path.split('/')[2]
        else:
            return None
    else:
        return None
    return value if re.fullmatch(r'[\w-]{11}', value, re.ASCII) else None


def youtube_title(key):
    query = urlencode({'url': 'https://www.youtube.com/watch?v=' + key, 'format': 'json'})
    try:
        with urlopen('https://www.youtube.com/oembed?' + query, timeout=12) as response:
            data = json.loads(response.read().decode('utf-8'))
        if isinstance(data, dict) and data.get('type') == 'video':
            title = data.get('title')
            if isinstance(title, str) and title.strip():
                return title.strip()
    except (OSError, HTTPException, ValueError):
        pass  # Private, unavailable or temporarily unreachable: keep the fallback.
    return None


def enrich_titles(recap, previous, fetch):
    titles = {video_id(p['url']): p['videoTitle'] for p in video_links(previous) if p.get('videoTitle')}
    links = list(video_links(recap))
    if fetch:
        keys = sorted({video_id(p['url']) for p in links} - set(titles) - {None})
        with ThreadPoolExecutor(max_workers=3) as pool:
            titles.update(zip(keys, pool.map(youtube_title, keys)))
    for part in links:
        key = video_id(part['url'])
        if key and titles.get(key):
            part['videoTitle'] = titles[key]
    if fetch:
        count = sum(bool(p.get('videoTitle')) for p in links)
        print('Video titles: {} of {}, fallback: {}'.format(count, len(links), len(links) - count))


def write_json(path, value):
    path.write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode())


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source')
    parser.add_argument('period', metavar='YYYY[-MM]')
    parser.add_argument('exclusions', nargs='?', type=Path)
    parser.add_argument('--check', action='store_true', help='Compare with the local issue without writing')
    parser.add_argument('--fetch-titles', action='store_true', help='Look up untitled videos via YouTube oEmbed')
    parser.add_argument('--fetch-avatars', action='store_true', help='Refresh local participant images after import (Node 18+ and yt-dlp)')
    args = parser.parse_args()
    if args.check and args.fetch_avatars:
        parser.error('--fetch-avatars writes assets and cannot be combined with --check')
    period = args.period
    if not re.fullmatch(r'\d{4}(-(0[1-9]|1[012]))?', period):
        parser.error('Expected YYYY or YYYY-MM')
    destination = DATA / (period + '.json')
    if destination.exists() and not args.exclusions and not args.check:
        parser.error('Re-import requires a private exclusions file ({} if none).')
    exclusions = json.loads(args.exclusions.read_text(encoding='utf-8-sig')) if args.exclusions else {}
    if set(exclusions) - {'entries', 'urls'}:
        parser.error('Unknown exclusion field')
    try:
        with open_doc(args.source) as doc:
            recap, images = convert(doc, period, exclusions)
    except (ValueError, KeyError, OSError, zipfile.BadZipFile, ET.ParseError) as error:
        parser.error(str(error))
    previous = json.loads(destination.read_text(encoding='utf-8')) if destination.exists() else {}
    enrich_titles(recap, previous, args.fetch_titles)
    if args.check:
        if previous != recap:
            parser.error('Local recap missing or different')
        for src, content in images.items():
            if not (ROOT / src).exists() or (ROOT / src).read_bytes() != content:
                parser.error('Local image missing or different: ' + src)
        print('Recap and images match. No files written.')
        parser.exit()
    DATA.mkdir(parents=True, exist_ok=True)
    for src, content in images.items():
        (ROOT / src).parent.mkdir(parents=True, exist_ok=True)
        (ROOT / src).write_bytes(content)
    write_json(destination, recap)
    ids = [p.stem for p in DATA.glob('[0-9]*.json')]
    write_json(DATA / 'index.json', sorted(ids, key=lambda p: (p[:4], len(p) == 4, p), reverse=True))
    if args.fetch_avatars:
        subprocess.check_call(['node', str(ROOT / 'scripts' / 'recap-avatars.js')], cwd=str(ROOT))
