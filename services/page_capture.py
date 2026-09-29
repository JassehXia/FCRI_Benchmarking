"""Deterministic page capture: comparison tables as rows x columns, plus the page text.

Works on any site that renders specs as <table> or ARIA table/grid markup. Pages without
such tables still keep their text, which the LLM reads with exact-quote validation.
"""
import json
import re
from datetime import datetime, timezone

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

SEAT_TERMS = re.compile(
    r'seat|lumbar|head ?rest|head restraint|upholster|leather|cloth|fabric|softex|suede|microfiber|vinyl|'
    r'massage|ventilat|heated|memory|reclin|fold|bench|captain|ottoman|cushion|bolster|\brows?\b|'
    r'\d+-way|passenger capacity|seating|msrp|curb weight', re.I)
SAFETY_ONLY = re.compile(r'seat ?belt|airbag|seat reminder|latch|child seat anchor', re.I)


def is_seat_row(label):
    return bool(SEAT_TERMS.search(label)) and not (SAFETY_ONLY.search(label) and not re.search(r'heated|power|lumbar', label, re.I))


def cell_status(text):
    """standard / optional / not_available / unknown, or 'value' for a spelled-out value such as 'Cloth'."""
    t = ' '.join(text.casefold().split())
    if not t:
        return 'unknown'
    if re.search(r'\bnot (available|offered|equipped|applicable)\b|\bunavailable\b', t) or re.fullmatch(r'(n/?a|none|no|[-–—])', t):
        return 'not_available'
    if re.search(r'\boption|\bpackage\b|\bpkg\b|\bavailable\b', t) or re.fullmatch(r'(o|○|opt)', t):
        return 'optional'
    if re.match(r'(standard|std\b|s$|yes\b|✓|✔|●|included)', t):
        return 'standard'
    return 'value'


async def capture(page, kind='official'):
    """Run CAPTURE_JS on a Playwright or browser-use page and return a source record."""
    raw = await page.evaluate(CAPTURE_JS)
    data = json.loads(raw) if isinstance(raw, str) else raw
    for grid in data['grids']:
        grid['rows'] = [r for r in grid['rows'] if is_seat_row(r['label'])]
    data['grids'] = [g for g in data['grids'] if g['rows']]
    data['kind'] = kind
    data['retrieved_at'] = datetime.now(timezone.utc).isoformat()
    return data


def seat_text(text, limit=12000):
    """Seat-related paragraphs of a page, with a line of context either side."""
    lines = [l.strip() for l in text.splitlines() if l.strip()]
    keep = set()
    for i, line in enumerate(lines):
        if SEAT_TERMS.search(line) or re.search(r'\b20\d\d\b|msrp|\$\d|curb weight|hybrid|electric|plug-in', line, re.I):
            keep.update((i - 1, i, i + 1))
    return '\n'.join(lines[i] for i in sorted(keep) if 0 <= i < len(lines))[:limit]
