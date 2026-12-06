#!/usr/bin/env python3
"""Check static links and compare the API catalog with lume.d.ts declarations."""
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit, unquote
import json
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / 'website'
TYPES = ROOT / 'runtime/types/lume.d.ts'

class Scan(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = set()
        self.links = []
        self.api = []
        self.signatures = {}
        self._row = None
        self._code_index = 0
        self._in_code = False
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if 'id' in a:
            self.ids.add(a['id'])
        for key in ('href', 'src'):
            if key in a:
                self.links.append(a[key])
        if 'data-api' in a and tag == 'tr':
            self._row = a.get('data-name', '')
            self.api.append(self._row)
            self._code_index = 0
        if tag == 'code' and self._row:
            self._in_code = True
            self._code_index += 1
    def handle_endtag(self, tag):
        if tag == 'code':
            self._in_code = False
        if tag == 'tr':
            self._row = None
    def handle_data(self, data):
        if self._in_code and self._code_index == 2 and self._row:
            self.signatures[self._row] = self.signatures.get(self._row, '') + data

def type_functions(source):
    names=[]
    namespace=None
    depth=0
    nested=[]
    for line in source.splitlines():
        match=re.match(r'\s*declare namespace (lume(?:\.[\w]+)*)\s*\{', line)
        if match:
            namespace=match.group(1)
            depth=1
            nested=[]
            continue
        if namespace is None:
            continue
        inner=re.match(r'\s*namespace (\w+)\s*\{',line)
        if inner:
            nested.append((inner.group(1),depth))
        func=re.match(r'\s*function\s+(\w+)(?:<[^>]+>)?\s*\(',line)
        if func:
            names.append('.'.join([namespace]+[n for n,_ in nested]+[func.group(1)]))
        depth+=line.count('{')-line.count('}')
        nested=[(n,d) for n,d in nested if depth>d]
        if depth<=0:
            namespace=None
    return names

pages={p.name:Scan() for p in SITE.glob('*.html')}
for name,parser in pages.items():
    parser.feed((SITE/name).read_text())
errors=[]
for name,parser in pages.items():
    for link in parser.links:
        parsed=urlsplit(link)
        if parsed.scheme or parsed.netloc or link.startswith(('mailto:','tel:')):
            continue
        target=(SITE/name).parent/unquote(parsed.path) if parsed.path else SITE/name
        if not target.exists():
            errors.append(f'{name}: missing {link}')
            continue
        if parsed.fragment and target.suffix=='.html':
            target_parser=pages.get(target.name)
            if target_parser is None or unquote(parsed.fragment) not in target_parser.ids:
                errors.append(f'{name}: missing anchor {link}')
actual=pages['api.html'].api
source=TYPES.read_text()
expected=type_functions(source)
# Confirm every shown signature is a declaration in the type file, including
# the multiline animation options object. Whitespace is presentation only.
flat=lambda value: re.sub(r'\s+', '', value)
for name, signature in pages['api.html'].signatures.items():
    if flat(signature) not in flat(source):
        errors.append(f'API signature mismatch: {name}')
missing=sorted(set(expected)-set(actual))
extra=sorted(set(actual)-set(expected))
duplicates=sorted(n for n in set(actual) if actual.count(n)>1)
if missing: errors.append('API missing: '+', '.join(missing))
if extra: errors.append('API invented: '+', '.join(extra))
if duplicates: errors.append('API duplicates: '+', '.join(duplicates))
# SEO basics: every indexable page carries a canonical + og tags; sitemap and
# robots.txt exist, sitemap URLs match the real pages, and the OG cover exists.
BASE='https://congduan.github.io/lume-esp'
for name,parser in pages.items():
    html=(SITE/name).read_text()
    if name=='404.html':
        if 'noindex' not in html:
            errors.append(f'{name}: missing noindex')
        continue
    if f'rel="canonical" href="{BASE}/{name}"' not in html:
        errors.append(f'{name}: missing canonical')
    for marker in ('og:title','og:description','og:image'):
        if marker not in html:
            errors.append(f'{name}: missing {marker}')
sitemap=(SITE/'sitemap.xml').read_text()
for url in re.findall(r'<loc>([^<]+)</loc>',sitemap):
    path=url[len(BASE):].lstrip('/')
    if not path:
        path='index.html'
    if path=='index.html':
        if url!=BASE+'/': errors.append(f'sitemap: index url should be {BASE}/')
    elif not (SITE/path).exists():
        errors.append(f'sitemap: {url} has no file')
if not (SITE/'robots.txt').exists():
    errors.append('website: missing robots.txt')
elif f'Sitemap: {BASE}/sitemap.xml' not in (SITE/'robots.txt').read_text():
    errors.append('robots.txt: missing sitemap declaration')
if not (SITE/'assets/og-cover.png').exists():
    errors.append('website: missing assets/og-cover.png')
# r329: verify website/wasm/fw/lume.json shape only (freshness is checked per
# `lume check` run so low-disk rounds without firmware rebuilds stay green).
FW_REQUIRED_KEYS=('rom','bootloader','ptable','app')
fw_dir=SITE/'wasm/fw'
fw_manifest_path=fw_dir/'lume.json'
fw_base_commit=None
fw_files_ok=0
if not fw_manifest_path.exists():
    errors.append('website/wasm/fw/lume.json: missing manifest')
else:
    try:
        fw_manifest=json.loads(fw_manifest_path.read_text())
    except Exception as exc:
        errors.append(f'website/wasm/fw/lume.json: invalid JSON ({exc})')
        fw_manifest=None
    if isinstance(fw_manifest,dict):
        files_obj=fw_manifest.get('files')
        if not isinstance(files_obj,dict):
            errors.append('website/wasm/fw/lume.json: missing files object')
        else:
            for key in FW_REQUIRED_KEYS:
                rel_name=files_obj.get(key)
                if not isinstance(rel_name,str) or not rel_name.strip():
                    errors.append(f'website/wasm/fw/lume.json: missing files.{key}')
                    continue
                asset=fw_dir/rel_name
                if not asset.is_file() or asset.stat().st_size<=0:
                    errors.append(f'website/wasm/fw/lume.json: missing or empty {rel_name} (files.{key})')
                else:
                    fw_files_ok+=1
        note=fw_manifest.get('_note')
        note_match=re.search(r'\bbase commit\s+([0-9a-fA-F]{7,40})\b',note) if isinstance(note,str) else None
        if not note_match:
            errors.append('website/wasm/fw/lume.json: _note missing parseable base commit')
        else:
            fw_base_commit=note_match.group(1)
    elif fw_manifest is not None:
        errors.append('website/wasm/fw/lume.json: top-level JSON must be an object')
# r189: the example gallery is generated from the playground catalog; a stale
# examples.html would silently show the wrong app set, so reuse the generator's
# --check mode (same contract as gen_api_docs.py --check).
gallery = subprocess.run([sys.executable, str(ROOT/'scripts/gen_examples_gallery.py'), '--check'],
                         cwd=ROOT, capture_output=True, text=True)
print(gallery.stdout.strip())
if gallery.returncode != 0:
    errors.append('examples.html gallery is stale: run python3 scripts/gen_examples_gallery.py')
    if gallery.stderr.strip():
        print(gallery.stderr.strip())
print(f'HTML pages: {len(pages)}; internal href/src and anchors checked')
print(f'FW manifest: website/wasm/fw/lume.json (base {fw_base_commit or "unknown"}, {fw_files_ok}/{len(FW_REQUIRED_KEYS)} files ok)')
print(f'API: {len(actual)} catalog entries, {len(expected)} type declarations, {len(set(n.rsplit(".",1)[0] for n in expected))} function namespaces')
print('API missing:',missing or 'none')
print('API invented:',extra or 'none')
print('API duplicates:',duplicates or 'none')
print('API signatures not found in lume.d.ts:', [e for e in errors if 'signature mismatch' in e] or 'none')
for error in errors: print('ERROR:',error)
sys.exit(bool(errors))
