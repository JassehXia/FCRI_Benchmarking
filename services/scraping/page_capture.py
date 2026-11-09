"""Deterministic page capture: comparison tables as rows x columns, plus the page text.

Works on any site that renders specs as <table> or ARIA table/grid markup. Pages without
such tables still keep their text, which the LLM reads with exact-quote validation.
"""
import asyncio
import json
import re
from datetime import datetime, timezone
from functools import lru_cache
from types import SimpleNamespace

from services.interpretation.locales import extend, market_languages, words, words_by_code

CAPTURE_JS = r'''() => {
  const clean = s => (s || '').replace(/\s+/g, ' ').trim();
  const CELL = 'th,td,[role="cell"],[role="gridcell"],[role="rowheader"],[role="columnheader"]';
  const TABLE = 'table,[role="table"],[role="grid"]';
  // Icons carry their meaning in aria-label / alt / title ("standard", "not available", ...).
  const cellValue = c => {
    const parts = [];
    for (const el of [c, ...c.querySelectorAll('[aria-label],img[alt],[title]')]) {
      const v = clean(el.getAttribute('aria-label') || el.getAttribute('alt') || el.getAttribute('title'));
      if (v && !parts.includes(v)) parts.push(v);
    }
    const own = clean(c.textContent);
    if (own && !parts.includes(own)) parts.push(own);
    // Unlabelled icon fonts (automobiles.honda.com: <i class="mi-circle-check">, <i class="mi-dash">) carry it in the class.
    if (!parts.length) {
      const icons = [...c.querySelectorAll('i,svg,span')].map(e => e.getAttribute('class') || '').join(' ');
      if (/(^|[-_ ])(check|checkmark|tick)([-_ ]|$)/i.test(icons)) parts.push('standard');
      else if (/(^|[-_ ])(dash|cross|times|x-mark)([-_ ]|$)/i.test(icons)) parts.push('not available');
    }
    return parts.join(' | ');
  };
  // Row labels: the visible words only (not "... More" links or footnote markers).
  const labelOf = c => clean((c.innerText || c.textContent || '').split('\n')[0]).replace(/\s*(\.\.\.\s*more|\*)+$/i, '');
  // The main landmark, unless it is empty or hidden (ford.com's was: every page captured with no text, run 285).
  const main = document.querySelector('main,[role="main"]');
  const root = main && main.innerText.trim().length >= 200 ? main : document.body;
  const text = root.innerText;
  const grids = [];
  const seen = new Set();
  for (const t of document.querySelectorAll(TABLE)) {
    const header = [];
    const rows = [];
    for (const r of t.querySelectorAll('tr,[role="row"]')) {
      if (r.closest(TABLE) !== t) continue;
      const cells = [...r.children].filter(c => c.matches(CELL));
      if (cells.length < 2) continue;
      const values = cells.map(cellValue);
      if (!header.length && !rows.length && cells.every(c => c.tagName === 'TH' || c.getAttribute('role') === 'columnheader')) {
        header.push(...values.slice(1));
        continue;
      }
      const label = labelOf(cells[0]);
      if (label) rows.push({label, cells: values.slice(1)});
    }
    const key = JSON.stringify(rows.map(r => r.label));
    if (!rows.length || seen.has(key)) continue;
    seen.add(key);
    // Text just above the first visible row usually names the columns (trim cards, sticky headers).
    const first = rows.find(r => text.indexOf(r.label) > 0);
    const at = first ? text.indexOf(first.label) : -1;
    const holder = t.closest('[title]');
    grids.push({
      section: clean(holder ? holder.getAttribute('title') : ''),
      header,
      columns: Math.max(...rows.map(r => r.cells.length)),
      context: at > 0 ? text.slice(Math.max(0, at - 1500), at) : '',
      rows
    });
  }
  // Collapsed sections have no visible text; they share the column headings of the visible ones.
  const shared = (grids.find(g => g.context) || {}).context || text.slice(0, 1500);
  for (const g of grids) if (!g.context) g.context = shared;
  const selects = [...document.querySelectorAll('select')].filter(s => s.options.length > 1).slice(0, 5).map(s => ({
    label: clean(s.getAttribute('aria-label') || s.name || s.id),
    options: [...s.options].slice(0, 30).map(o => clean(o.textContent)).filter(Boolean)
  }));
  return JSON.stringify({title: document.title, url: location.href, lang: document.documentElement.lang || '',
                         text: text.slice(0, 60000), grids, selects});
}'''

SEAT_TERMS = (r'seat|lumbar|head ?rest|head restraint|upholster|leather|cloth|fabric|softex|suede|microfiber|vinyl|'
              r'massage|ventilat|heated|memory|reclin|fold|bench|captain|ottoman|cushion|bolster|\brows?\b|'
              r'\d+-way|passenger capacity|seating|msrp|curb weight')
SAFETY_ONLY = r'seat ?belt|airbag|seat reminder|latch|child seat anchor'
# Other equipment that shares seat words ("leather-trimmed heated steering wheel", "rear-seat vents").
NOT_SEAT = (r'steering wheel|shift (knob|lever)|gear ?(knob|selector)|pedals?|climate control|'
            r'\b(rear|front|2nd|3rd|second|third)[- ](row|seat)[- ](vents?|air|climate|usb|charging|ports?|entertainment|cup ?holders?)')
SEAT_OBJECT = r'seat|lumbar|head ?rest|head restraint|cushion|bolster|massage|reclin|bench|captain|ottoman|\d+-way'
STATUS_WORDS = r'standard|std|not available|unavailable|available|optional|opt|included|n/?a|[-–—✓✔●○]'
# Year, price and powertrain lines ("2026款", "¥439,800" and "纯电" only through a market's own languages).
KEEP_LINE = r'\b20\d\d\b|msrp|\$\d|curb weight|hybrid|electric|plug-in|20\d\d(?=[^\x00-\x7f])|[¥￥€£]\s?\d'


@lru_cache(maxsize=None)
def vocab(market='US'):
    """The English patterns above plus the words of the market's own languages (config/locales.json). Other languages'
    words are left out, so a US run reads pages exactly as before and a German "Option" never touches a Chinese run."""
    languages = market_languages(market)
    w = lambda kind: words(kind, languages)
    cells = {status: '|'.join(map(re.escape, w(status))) for status in ('standard', 'optional', 'not_available')}
    return SimpleNamespace(
        seat_terms=re.compile(extend(SEAT_TERMS, w('seat_terms')), re.I),
        safety_only=re.compile(extend(SAFETY_ONLY, w('safety_only')), re.I),
        not_seat=re.compile(extend(NOT_SEAT, w('not_seat')), re.I),
        seat_object=re.compile(extend(SEAT_OBJECT, w('seat_objects')), re.I),
        cells={status: re.compile(pattern, re.I) for status, pattern in cells.items() if pattern},
        status_line=re.compile(r'(' + extend(STATUS_WORDS, [x for s in cells for x in w(s)]) + r')\*?', re.I),
        keep_line=re.compile(extend(KEEP_LINE, [x for xs in words_by_code('powertrain', languages).values() for x in xs]), re.I))


def is_seat_row(label, market='US'):
    v = vocab(market)
    rest = v.not_seat.sub(' ', label)
    if rest != label and not v.seat_object.search(rest):
        return False
    return bool(v.seat_terms.search(rest)) and not (v.safety_only.search(label) and not re.search(r'heated|power|lumbar', label, re.I))


def package_name(cell):
    """The named package in a cell ("Cold Weather Package"), or None for generic wording
    such as "available as part of an option package"."""
    for part in cell.split('|'):
        if re.search(r'package|pkg', part, re.I) and re.sub(
                r'\b(available|as|part|of|an?|the|with|in|only|included|options?|optional|packages?|pkg)\b|\W', '', part.casefold()):
            return part.strip()
    return None


def cell_status(text, market='US'):
    """standard / optional / not_available / unknown, or 'value' for a spelled-out value such as 'Cloth'."""
    t = ' '.join(text.casefold().split())
    if not t:
        return 'unknown'
    cells = vocab(market).cells
    if (re.search(r'\bnot (available|offered|equipped|applicable)\b|\bunavailable\b', t) or re.fullmatch(r'(n/?a|none|no|[-–—])', t)
            or 'not_available' in cells and cells['not_available'].fullmatch(t)):
        return 'not_available'
    if (re.search(r'\boption|\bpackage\b|\bpkg\b|\bavailable\b', t) or re.fullmatch(r'(o|○|opt)', t)
            or 'optional' in cells and cells['optional'].search(t)):
        return 'optional'
    if re.match(r'(standard|std\b|s$|yes\b|✓|✔|●|included)', t) or 'standard' in cells and cells['standard'].match(t):
        return 'standard'
    return 'value'


# Collapsed spec sections often hold no table until opened. Only in-page section toggles are clicked,
# never navigation menus, links or popups.
EXPAND_JS = r'''() => {
  const SECTION = /interior|seat|dimension|weight|capacit|package|spec|comfort|convenience|option|feature|price|msrp/i;
  let opened = 0;
  const outside = b => b.closest('nav,header,footer,[role="navigation"],[role="dialog"],[aria-modal="true"]');
  // A comparison's own "Expand all" control (automobiles.honda.com) opens sections without aria-expanded.
  for (const b of document.querySelectorAll('button,[role="button"],a:not([href]),a[href="#"]')) {
    if (/^\s*expand all\s*$/i.test(b.innerText || '') && !outside(b)) { b.click(); opened++; }
  }
  for (const b of document.querySelectorAll('button[aria-expanded="false"],[role="button"][aria-expanded="false"]')) {
    const label = (b.innerText || b.getAttribute('aria-label') || '').trim();
    if (!label || label.length > 40 || !SECTION.test(label) || b.getAttribute('aria-haspopup')
        || b.closest('nav,header,footer,[role="navigation"],[role="dialog"],[aria-modal="true"]')) continue;
    b.click();
    opened++;
  }
  return opened;
}'''

# Consent banners stay in the agent's element list after closing and it keeps re-clicking them.
# Consent words of other languages (config/locales.json) are written into the script, so it needs no arguments.
DISMISS_JS = r'''() => {
  const BANNER = '[id*="cookie" i],[class*="cookie-banner" i],[id*="consent" i],[id*="onetrust" i],[class*="consent-banner" i]';
  const extra = __CONSENT__.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const ACCEPT = new RegExp('^(close|reject all|decline|accept( all)?( cookies)?|i accept|agree|got it|ok'
                            + (extra.length ? '|' + extra.join('|') : '') + ')$|close cookie', 'i');
  // Banners without a known id or class: a consent button whose surrounding text mentions cookies.
  const nearCookie = b => /cookie/i.test(((b.parentElement && b.parentElement.parentElement) || b).innerText || '');
  for (const b of document.querySelectorAll('button,[role="button"]')) {
    const label = (b.getAttribute('aria-label') || b.innerText || '').trim();
    if ((b.closest(BANNER) || nearCookie(b)) && ACCEPT.test(label)) {
      try { b.click(); } catch (e) {}
    }
  }
  for (const el of document.querySelectorAll(BANNER)) {
    if (el.closest('main,[role="main"]') || el === document.body) continue;
    el.style.setProperty('display', 'none', 'important');
  }
}'''.replace('__CONSENT__', json.dumps(words('consent'), ensure_ascii=False))


async def prepare(page):
    """Dismiss consent banners and open collapsed spec sections before reading the page."""
    try:
        await page.evaluate(DISMISS_JS)
        if await page.evaluate(EXPAND_JS):
            await asyncio.sleep(1.5)  # sections render their tables after opening
    except Exception:
        pass


def text_grids(text, market='US'):
    """Comparison grids some sites draw with boxes instead of tables (e.g. kia.com specs-compare). In the page
    text each row is a label line followed by one status line per trim ("Standard", "Not Available", ...).
    Rows are kept only when at least three of them share the same number of trim columns."""
    status_line = vocab(market).status_line
    lines = [l.strip() for l in text.splitlines() if l.strip()]
    runs, i = [], 0
    while i < len(lines):
        k = 0
        while i + 1 + k < len(lines) and status_line.fullmatch(lines[i + 1 + k]):
            k += 1
        if k >= 2 and not status_line.fullmatch(lines[i]):
            runs.append((i, k))
            i += 1 + k
        else:
            i += 1
    counts = {}
    for _, k in runs:
        counts[k] = counts.get(k, 0) + 1
    if not counts or max(counts.values()) < 3:
        return []
    columns = max(counts, key=counts.get)
    rows = [{'label': re.sub(r'\*+$', '', lines[i]).strip(), 'cells': lines[i + 1:i + 1 + columns]}
            for i, k in runs if k == columns]
    first = next(i for i, k in runs if k == columns)
    context = '\n'.join(lines[max(0, first - 60):first])[-1500:]
    return [{'section': '', 'header': [], 'columns': columns, 'context': context, 'rows': rows, 'from_text': True}]


def seat_grids(grids, market='US'):
    for grid in grids:
        grid['rows'] = [r for r in grid['rows'] if is_seat_row(r['label'], market)]
    return [g for g in grids if g['rows']]


async def capture(page, kind='official', market='US'):
    """Run CAPTURE_JS on a Playwright or browser-use page and return a source record."""
    await prepare(page)
    raw = await page.evaluate(CAPTURE_JS)
    data = json.loads(raw) if isinstance(raw, str) else raw
    data['grids'] = seat_grids(data['grids'], market) or seat_grids(text_grids(data['text'], market), market)
    data['kind'] = kind
    data['retrieved_at'] = datetime.now(timezone.utc).isoformat()
    return data


def seat_text(text, limit=12000, market='US'):
    """Seat-related paragraphs of a page, with a line of context either side."""
    v = vocab(market)
    lines = [l.strip() for l in text.splitlines() if l.strip()]
    keep = set()
    for i, line in enumerate(lines):
        if v.seat_terms.search(line) or v.keep_line.search(line):
            keep.update((i - 1, i, i + 1))
    return '\n'.join(lines[i] for i in sorted(keep) if 0 <= i < len(lines))[:limit]
