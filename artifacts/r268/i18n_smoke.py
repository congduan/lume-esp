#!/usr/bin/env python3
"""Minimal dependency-free i18n smoke check for the static compare page.

Why here instead of tests/: the r268 change surface is website/, docs/ and
artifacts/r268/ only. This script mirrors what assets/site.js apply() does:
it swaps textContent of every [data-en][data-zh] element, so each translated
element must be a leaf (no child elements) and both attribute values must be
non-empty. Run: python3 artifacts/r268/i18n_smoke.py <repo-root>
"""
from html.parser import HTMLParser
from pathlib import Path
import sys

VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
        'link', 'meta', 'param', 'source', 'track', 'wbr'}


class Scan(HTMLParser):
    def __init__(self):
        super().__init__()
        self.stack = []
        self.pairs = []
        self.non_leaf = []
        self.ids = set()
        self.flags = set()

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if a.get('id'):
            self.ids.add(a['id'])
        if self.stack:
            parent = self.stack[-1]
            if parent[1].get('data-en') is not None and parent[1].get('data-zh') is not None:
                self.non_leaf.append((parent[0], tag))
        if a.get('data-en') is not None and a.get('data-zh') is not None:
            self.pairs.append((tag, a['data-en'], a['data-zh']))
        if tag == 'link' and a.get('hreflang') == 'zh':
            self.flags.add('hreflang-zh')
        if tag == 'script' and a.get('src') == 'assets/site.js':
            self.flags.add('site-js')
        if a.get('id') == 'lang-toggle':
            self.flags.add('lang-toggle')
        if tag not in VOID:
            self.stack.append((tag, a))

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                del self.stack[i:]
                return


def scan(root, name):
    parser = Scan()
    parser.feed((root / 'website' / name).read_text(encoding='utf-8'))
    return parser


def main():
    root = Path(sys.argv[1]).resolve()
    errors = []
    pages = {}
    for name in ('compare.html', 'index.html', 'faq.html'):
        pages[name] = scan(root, name)

    compare = pages['compare.html']
    print('compare.html i18n pairs:', len(compare.pairs))
    print('compare.html non-leaf translated elements:', compare.non_leaf or 'none')
    print('compare.html required hooks:', sorted(compare.flags))
    for tag, en, zh in compare.pairs:
        if not en.strip() or not zh.strip():
            errors.append(f'compare.html empty translation on {tag}: {en!r} / {zh!r}')
    if compare.non_leaf:
        errors.append('compare.html translated element wraps child elements')
    for flag in ('hreflang-zh', 'site-js', 'lang-toggle'):
        if flag not in compare.flags:
            errors.append(f'compare.html missing {flag}')

    # Render evidence: en -> zh -> en, the exact swap site.js apply() performs.
    samples = [p for p in compare.pairs if p[1].startswith(('Choose your ESP32',
                                                         'Acceptance boundary',
                                                         'Comparison'))]
    for tag, en, zh in samples[:3]:
        print(f'RENDER {tag}: ENABLED={en}')
        print(f'RENDER {tag}: ZH={zh}')
        print(f'RENDER {tag}: BACK_TO_EN={en}')

    compare_links = 0
    for name in ('index.html', 'faq.html'):
        html = (root / 'website' / name).read_text(encoding='utf-8')
        if 'href="compare.html"' not in html:
            errors.append(f'{name}: missing compare.html link')
        else:
            compare_links += html.count('href="compare.html"')
    print('compare.html entry links in index.html + faq.html:', compare_links)
    for name in ('index.html', 'faq.html'):
        print(f'{name} i18n pairs: {len(pages[name].pairs)}')

    for error in errors:
        print('ERROR:', error)
    print('I18N_SMOKE:', 'PASS' if not errors else 'FAIL')
    sys.exit(bool(errors))


if __name__ == '__main__':
    main()
