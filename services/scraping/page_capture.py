"""Deterministic page capture: comparison tables as rows x columns, plus the page text.

Works on any site that renders specs as <table> or ARIA table/grid markup. Pages without
such tables still keep their text, which the LLM reads with exact-quote validation.
"""
import asyncio
import json
import re
from datetime import datetime, timezone

from services.interpretation.locales import extend, words, words_by_code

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
    return parts.join(' | ');
  };
  // Row labels: the visible words only (not "... More" links or footnote markers).
  const labelOf = c => clean((c.innerText || c.textContent || '').split('\n')[0]).replace(/\s*(\.\.\.\s*more|\*)+$/i, '');
  const root = document.querySelector('main,[role="main"]') || document.body;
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
  return JSON.stringify({title: document.title, url: location.href, text: text.slice(0, 60000), grids, selects});
}'''

# English patterns, plus the words of every language in config/locales.json.
SEAT_TERMS = re.compile(extend(
    r'seat|lumbar|head ?rest|head restraint|upholster|leather|cloth|fabric|softex|suede|microfiber|vinyl|'
    r'massage|ventilat|heated|memory|reclin|fold|bench|captain|ottoman|cushion|bolster|\brows?\b|'
    r'\d+-way|passenger capacity|seating|msrp|curb weight', words('seat_terms')), re.I)
SAFETY_ONLY = re.compile(extend(r'seat ?belt|airbag|seat reminder|latch|child seat anchor', words('safety_only')), re.I)
# Other equipment that shares seat words ("leather-trimmed heated steering wheel", "rear-seat vents").
NOT_SEAT = re.compile(extend(
    r'steering wheel|shift (knob|lever)|gear ?(knob|selector)|pedals?|climate control|'
    r'\b(rear|front|2nd|3rd|second|third)[- ](row|seat)[- ](vents?|air|climate|usb|charging|ports?|entertainment|cup ?holders?)',
    words('not_seat')), re.I)
SEAT_OBJECT = re.compile(extend(r'seat|lumbar|head ?rest|head restraint|cushion|bolster|massage|reclin|bench|captain|ottoman|\d+-way',
                                words('seat_objects')), re.I)
CELL_WORDS = {status: '|'.join(map(re.escape, words(status))) for status in ('standard', 'optional', 'not_available')}


def is_seat_row(label):
    rest = NOT_SEAT.sub(' ', label)
    if rest != label and not SEAT_OBJECT.search(rest):
        return False
    return bool(SEAT_TERMS.search(rest)) and not (SAFETY_ONLY.search(label) and not re.search(r'heated|power|lumbar', label, re.I))


def package_name(cell):
    """The named package in a cell ("Cold Weather Package"), or None for generic wording
    such as "available as part of an option package"."""
    for part in cell.split('|'):
        if re.search(r'package|pkg', part, re.I) and re.sub(
                r'\b(available|as|part|of|an?|the|with|in|only|included|options?|optional|packages?|pkg)\b|\W', '', part.casefold()):
            return part.strip()
    return None


def cell_status(text):
    """standard / optional / not_available / unknown, or 'value' for a spelled-out value such as 'Cloth'."""
    t = ' '.join(text.casefold().split())
    if not t:
        return 'unknown'
    if (re.search(r'\bnot (available|offered|equipped|applicable)\b|\bunavailable\b', t) or re.fullmatch(r'(n/?a|none|no|[-–—])', t)
            or CELL_WORDS['not_available'] and re.fullmatch(CELL_WORDS['not_available'], t)):
        return 'not_available'
    if (re.search(r'\boption|\bpackage\b|\bpkg\b|\bavailable\b', t) or re.fullmatch(r'(o|○|opt)', t)
            or CELL_WORDS['optional'] and re.search(CELL_WORDS['optional'], t)):
        return 'optional'
    if re.match(r'(standard|std\b|s$|yes\b|✓|✔|●|included)', t) or CELL_WORDS['standard'] and re.match(CELL_WORDS['standard'], t):
        return 'standard'
    return 'value'


# Collapsed spec sections often hold no table until opened. Only in-page section toggles are clicked,
# never navigation menus, links or popups.
EXPAND_JS = r'''() => {
  const SECTION = /interior|seat|dimension|weight|capacit|package|spec|comfort|convenience|option|feature|price|msrp/i;
  let opened = 0;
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
DISMISS_JS = r'''() => {
  const BANNER = '[id*="cookie" i],[class*="cookie-banner" i],[id*="consent" i],[id*="onetrust" i],[class*="consent-banner" i]';
  for (const b of document.querySelectorAll('button,[role="button"]')) {
    const label = (b.getAttribute('aria-label') || b.innerText || '').trim();
    if (b.closest(BANNER) && /^(close|reject all|decline|accept( all)?( cookies)?|i accept|agree|got it|ok)$|close cookie/i.test(label)) {
      try { b.click(); } catch (e) {}
    }
  }
  for (const el of document.querySelectorAll(BANNER)) {
    if (el.closest('main,[role="main"]') || el === document.body) continue;
    el.style.setProperty('display', 'none', 'important');
  }
}'''


async def prepare(page):
    """Dismiss consent banners and open collapsed spec sections before reading the page."""
    try:
        await page.evaluate(DISMISS_JS)
        if await page.evaluate(EXPAND_JS):
            await asyncio.sleep(1.5)  # sections render their tables after opening
    except Exception:
        pass


STATUS_LINE = re.compile(r'(' + extend(r'standard|std|not available|unavailable|available|optional|opt|included|n/?a|[-–—✓✔●○]',
                                       [w for s in CELL_WORDS for w in words(s)]) + r')\*?', re.I)


def text_grids(text):
    """Comparison grids some sites draw with boxes instead of tables (e.g. kia.com specs-compare). In the page
    text each row is a label line followed by one status line per trim ("Standard", "Not Available", ...).
    Rows are kept only when at least three of them share the same number of trim columns."""
    lines = [l.strip() for l in text.splitlines() if l.strip()]
    runs, i = [], 0
    while i < len(lines):
        k = 0
        while i + 1 + k < len(lines) and STATUS_LINE.fullmatch(lines[i + 1 + k]):
            k += 1
        if k >= 2 and not STATUS_LINE.fullmatch(lines[i]):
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


def seat_grids(grids):
    for grid in grids:
        grid['rows'] = [r for r in grid['rows'] if is_seat_row(r['label'])]
    return [g for g in grids if g['rows']]


async def capture(page, kind='official'):
    """Run CAPTURE_JS on a Playwright or browser-use page and return a source record."""
    await prepare(page)
    raw = await page.evaluate(CAPTURE_JS)
    data = json.loads(raw) if isinstance(raw, str) else raw
    data['grids'] = seat_grids(data['grids']) or seat_grids(text_grids(data['text']))
    data['kind'] = kind
    data['retrieved_at'] = datetime.now(timezone.utc).isoformat()
    return data


# Year, price and powertrain lines. The additions match only non-ASCII text ("2026款", "¥439,800", "纯电"), so English
# excerpts, and the extraction cache keys built from them, stay unchanged.
KEEP_LINE = re.compile(extend(r'\b20\d\d\b|msrp|\$\d|curb weight|hybrid|electric|plug-in|20\d\d(?=[^\x00-\x7f])|[¥￥€£]\s?\d',
                              [w for ws in words_by_code('powertrain').values() for w in ws]), re.I)


def seat_text(text, limit=12000):
    """Seat-related paragraphs of a page, with a line of context either side."""
    lines = [l.strip() for l in text.splitlines() if l.strip()]
    keep = set()
    for i, line in enumerate(lines):
        if SEAT_TERMS.search(line) or KEEP_LINE.search(line):
            keep.update((i - 1, i, i + 1))
    return '\n'.join(lines[i] for i in sorted(keep) if 0 <= i < len(lines))[:limit]
