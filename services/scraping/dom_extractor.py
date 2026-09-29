"""
DOM Harvester Service: Model- & Domain-Agnostic Playwright Extraction Abstraction.

Extracts all structured comparison grids, specification tables, and candidate media
without hardcoded keyword filters, delegating semantic classification to Gemini and YOLO-World.
Supports both native Playwright Page instances and browser-use wrappers.
"""

import re
import json
import asyncio
import logging
from typing import Any, Optional

logger = logging.getLogger(__name__)


class PlaywrightDOMHarvester:
    """
    Model-agnostic, domain-agnostic DOM extraction service.
    Extracts all structured comparison grids, specification tables, and media,
    allowing Gemini to determine rows, trims, and categories dynamically.
    """

    TABLE_SELECTORS = (
        "table, [role='table'], [role='grid'], "
        "[class*='specification' i], [class*='features-specs' i], "
        "[class*='spec-table' i], [class*='specs-table' i], "
        "[class*='compare-table' i], [class*='comparison-table' i], "
        "[class*='spec-matrix' i], [class*='matrix' i], [class*='accordion' i]"
    )
    FEATURE_SELECTORS = (
        "section, div.feature, li, p, h2, h3, h4, tr, "
        "[class*='feature' i], [class*='spec' i]"
    )
    ACCORDION_SELECTORS = (
        "summary, details summary, "
        "button[aria-expanded='false'], [role='button'][aria-expanded='false'], "
        "[aria-expanded='false'], "
        "button[class*='accordion' i], [class*='accordion' i] button, "
        "[class*='accordion-header' i], [class*='accordion-toggle' i], "
        "[class*='accordion-btn' i], [class*='accordion-title' i], "
        "[data-toggle='collapse'].collapsed, .accordion-toggle.collapsed, "
        "[class*='expand' i][role='button'], [class*='collapse-toggle' i]"
    )
    HEADER_SELECTORS = (
        "thead th, th[scope='col'], [role='columnheader'], "
        "[class*='trim-header' i], [class*='trim-card' i], [class*='trim-item' i], "
        "[class*='grade-header' i], [class*='grade-card' i], [class*='grade-item' i], "
        "[class*='vehicle-card' i], [class*='vehiclecard' i], [class*='vehicle-header' i], "
        "[class*='model-card' i], [class*='variant-card' i], "
        "[class*='compare-card' i], [class*='compare-header' i], [class*='compare-item' i], [class*='compare-col' i]"
    )


    @classmethod
    def _parse_eval_result(cls, res: Any) -> Any:
        """
        Normalizes return values from page.evaluate across both native Playwright
        (which returns native Python structures) and browser-use (which returns JSON-stringified results).
        """
        if isinstance(res, str):
            res_clean = res.strip()
            if (res_clean.startswith("[") and res_clean.endswith("]")) or (res_clean.startswith("{") and res_clean.endswith("}")):
                try:
                    return json.loads(res_clean)
                except Exception:
                    pass
        return res

    @classmethod
    async def get_page_snapshot(cls, page: Any) -> tuple[str, str]:
        """
        Returns (page_title, full_html_content).
        """
        title = ""
        html = ""

        try:
            if hasattr(page, "title") and callable(page.title):
                title = await page.title()
            elif hasattr(page, "get_title") and callable(page.get_title):
                title = await page.get_title()
            else:
                title = await page.evaluate("() => document.title")
        except Exception as e:
            logger.debug(f"[DOMHarvester] Title notice: {e}")

        try:
            if hasattr(page, "content") and callable(page.content):
                html = await page.content()
            else:
                html = await page.evaluate("() => document.documentElement.outerHTML")
        except Exception as e:
            logger.debug(f"[DOMHarvester] HTML snapshot notice: {e}")

        return str(title or "").strip(), str(html or "")

    @classmethod
    async def expand_spec_sections(
        cls,
        page: Any,
        target_keywords: Optional[list[str]] = None,
        settle_delay_seconds: float = 1.2,
    ) -> int:
        """
        Expands collapsed accordions, tabs, and <details> sections.
        If target_keywords is provided, filters to matching sections;
        otherwise expands all closed sections on the page.
        """
        kw_regex = f"new RegExp('{ '|'.join(target_keywords) }', 'i')" if target_keywords else "null"

        script = f"""() => {{
            let count = 0;
            // 1. Open HTML5 <details>
            document.querySelectorAll('details:not([open])').forEach(d => {{
                d.setAttribute('open', 'true');
                count++;
            }});

            // 2. Click collapsed buttons / accordions
            const regex = {kw_regex};
            const targets = Array.from(document.querySelectorAll({json.dumps(cls.ACCORDION_SELECTORS)}));
            for (const el of targets) {{
                const text = (el.innerText || el.textContent || '').trim().toLowerCase();
                const isClosed = el.classList.contains('is-closed') || 
                                 el.classList.contains('collapsed') || 
                                 el.getAttribute('aria-expanded') === 'false';
                const matches = regex ? regex.test(text) : true;
                if (isClosed && matches) {{
                    try {{
                        el.click();
                        count++;
                    }} catch(e) {{}}
                }}
            }}
            return count;
        }}"""

        try:
            expanded_count = await page.evaluate(script)
            if isinstance(expanded_count, str) and expanded_count.isdigit():
                expanded_count = int(expanded_count)
            if settle_delay_seconds > 0:
                await asyncio.sleep(settle_delay_seconds)
            return int(expanded_count or 0)
        except Exception as e:
            logger.debug(f"[DOMHarvester] Accordion expansion notice: {e}")
            return 0

    @classmethod
    async def extract_tables(
        cls,
        page: Any,
        keywords: Optional[list[str]] = None,
        max_tables: int = 15,
        max_chars_per_table: int = 60000,
    ) -> list[str]:
        """
        Extracts comparison and specification tables.
        If keywords are omitted, extracts ALL structured tables on the page.
        """
        # Fast path: Native Playwright Locator
        if hasattr(page, "locator"):
            try:
                table_loc = page.locator(cls.TABLE_SELECTORS)
                if keywords:
                    pattern = re.compile("|".join(keywords), re.I)
                    table_loc = table_loc.filter(has_text=pattern)
                raw = await table_loc.all_inner_texts()
                tables = [t.strip()[:max_chars_per_table] for t in raw if len(t.strip()) > 20]
                if tables:
                    return tables[:max_tables]
            except Exception as e:
                logger.debug(f"[DOMHarvester] Locator table extraction fallback: {e}")

        # General evaluate for browser-use page
        kw_check = f"new RegExp('{ '|'.join(keywords) }', 'i').test(text)" if keywords else "true"
        script = f"""() => {{
            const result = [];
            const tableEls = document.querySelectorAll({json.dumps(cls.TABLE_SELECTORS)});
            tableEls.forEach(t => {{
                const text = (t.innerText || t.textContent || '').trim();
                if (text.length > 20 && ({kw_check})) {{
                    result.push(text.slice(0, {max_chars_per_table}));
                }}
            }});
            return result;
        }}"""
        try:
            res = await page.evaluate(script)
            res = cls._parse_eval_result(res)
            tables = res if isinstance(res, list) else []

            # Extract comparison trim headers (e.g. column headers, trim cards, grade cards)
            try:
                headers_script = f"""() => {{
                    const items = Array.from(document.querySelectorAll({json.dumps(cls.HEADER_SELECTORS)}));
                    const seen = new Set();
                    const headers = [];
                    // Industry-wide interactive action noise regex (generic verbs, button commands)
                    const actionRegex = /^(change|select|choose|add|remove|swap|clear|replace|close|collapse|expand|filter|sort|edit|save|compare)\\b/i;

                    for (const el of items) {{
                        const raw = (el.innerText || el.textContent || '').trim();
                        if (!raw) continue;
                        // Strip action button texts and retain substantive trim / powertrain lines
                        const lines = raw.split('\\n')
                            .map(l => l.trim())
                            .filter(l => l.length > 0 && !actionRegex.test(l));
                        const cleanText = lines.join(' - ');

                        if (cleanText.length >= 2 && cleanText.length < 350 && !seen.has(cleanText)) {{
                            seen.add(cleanText);
                            headers.push(cleanText);
                        }}
                    }}
                    return headers;
                }}"""
                raw_headers = await page.evaluate(headers_script)
                headers_list = cls._parse_eval_result(raw_headers)
                if isinstance(headers_list, list) and headers_list:
                    header_block = "=== COMPARISON VEHICLE TRIMS ===\n" + "\n---\n".join(headers_list)
                    tables.insert(0, header_block)
            except Exception as e:
                logger.debug(f"[DOMHarvester] Header extraction notice: {e}")

            return tables[:max_tables]
        except Exception as e:
            logger.warning(f"[DOMHarvester] Table extraction error: {e}")
            return []

    @classmethod
    async def extract_feature_bullets(
        cls,
        page: Any,
        keywords: Optional[list[str]] = None,
        min_chars: int = 20,
        max_chars: int = 500,
        max_items: int = 100,
    ) -> list[str]:
        """
        Extracts individual specification and feature bullet points.
        If keywords are omitted, gathers all substantive feature items.
        """
        if hasattr(page, "locator"):
            try:
                candidate_loc = page.locator(cls.FEATURE_SELECTORS)
                if keywords:
                    pattern = re.compile("|".join(keywords), re.I)
                    candidate_loc = candidate_loc.filter(has_text=pattern)
                raw = await candidate_loc.all_inner_texts()
                items = list(dict.fromkeys(
                    t.strip() for t in raw if min_chars < len(t.strip()) < max_chars
                ))
                if items:
                    return items[:max_items]
            except Exception as e:
                logger.debug(f"[DOMHarvester] Locator seating extraction fallback: {e}")

        kw_check = f"new RegExp('{ '|'.join(keywords) }', 'i').test(text)" if keywords else "true"
        script = f"""() => {{
            const result = [];
            const candidateEls = document.querySelectorAll({json.dumps(cls.FEATURE_SELECTORS)});
            candidateEls.forEach(el => {{
                const text = (el.innerText || el.textContent || '').trim();
                if (text.length > {min_chars} && text.length < {max_chars} && ({kw_check})) {{
                    result.push(text);
                }}
            }});
            return result;
        }}"""
        try:
            res = await page.evaluate(script)
            res = cls._parse_eval_result(res)
            if isinstance(res, list):
                return list(dict.fromkeys(res))[:max_items]
            return []
        except Exception as e:
            logger.warning(f"[DOMHarvester] Feature bullets extraction error: {e}")
            return []

    # Backward compatibility alias
    extract_seating_bullets = extract_feature_bullets

    @classmethod
    async def extract_candidate_images(
        cls,
        page: Any,
        min_width: int = 300,
        min_height: int = 200,
    ) -> list[dict[str, Any]]:
        """
        Extracts high-resolution vehicle media (ignoring tracking pixels and icons).
        Classification of cabin vs exterior is handled downstream via YOLO-World / Vision.
        """
        script = f"""() => {{
            return Array.from(document.querySelectorAll('img'))
                .map(img => ({{
                    src: img.src || img.getAttribute('data-src') || '',
                    alt: (img.alt || img.getAttribute('aria-label') || '').toLowerCase(),
                    width: img.naturalWidth || img.width || 0,
                    height: img.naturalHeight || img.height || 0
                }}))
                .filter(i => 
                    i.src && 
                    !i.src.startsWith('data:image') && 
                    !i.src.includes('pixel') && 
                    !i.src.includes('analytics') &&
                    (i.width >= {min_width} || i.height >= {min_height} || i.width === 0)
                );
        }}"""
        try:
            res = await page.evaluate(script)
            res = cls._parse_eval_result(res)
            return res if isinstance(res, list) else []
        except Exception as e:
            logger.warning(f"[DOMHarvester] Image candidate extraction error: {e}")
            return []

    @classmethod
    async def extract_lineup_anchors(cls, page: Any) -> list[dict[str, str]]:
        """
        Discovers vehicle model links from a manufacturer lineup portal
        using dynamic card, heading, and anchor inspection.
        """
        script = """() => {
            const results = [];
            const noiseRegex = /(dealer|inventory|find|locate|privacy|terms|contact|career|shop|build|owner|service|search|finance|credit|help|access|sitemap|cookie|press|media|electrified|crossover|suv|sedan|truck|minivan|hybrid|all-vehicles|news|login|account|faq|legal|warranty|recall|save|dashboard|setting|compare|certified|used|accessories|parts|merchandise)/i;
            const actionRegex = /^(explore|build|view|learn more|see details|details|specs|features|get started|starting at|starting msrp|search inventory|view inventory|all vehicles|my saves|settings|compare|save)$/i;

            const scope = document.querySelector('main, #main, [role="main"]') || document.body;
            const links = Array.from(scope.querySelectorAll('a[href]'));
            const seen = new Set();

            for (const a of links) {
                if (a.closest('header, nav, footer, [role="navigation"], [role="banner"], [role="contentinfo"]')) continue;

                const href = a.getAttribute('href') || '';
                if (!href || href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('mailto:') || href.startsWith('tel:')) continue;
                if (noiseRegex.test(href)) continue;

                const aria = (a.getAttribute('aria-label') || '').trim();
                const heading = a.querySelector('h2, h3, h4, h5, [class*="name" i], [class*="title" i], [class*="model" i], [class*="heading" i]');
                const headingText = heading ? heading.innerText.trim() : '';
                const rawText = a.innerText.trim();

                let candidate = headingText || aria || rawText;
                candidate = candidate.split('\\n')[0].trim();

                if (!candidate || candidate.length < 2 || candidate.length > 60) continue;
                if (noiseRegex.test(candidate) || actionRegex.test(candidate)) continue;
                if (/^\\$|\\b(mpg|hp|lbs|msrp|starting)\\b/i.test(candidate)) continue;

                let cleanModel = candidate
                    .replace(/^(explore|view|build|discover|see details for)\\s+(your\\s+)?(vehicle\\s+)?/i, '')
                    .replace(/^202[0-9]\\s+/i, '')
                    .trim();

                if (!cleanModel || actionRegex.test(cleanModel) || noiseRegex.test(cleanModel)) continue;

                const key = cleanModel.toLowerCase();
                if (!seen.has(key)) {
                    seen.add(key);
                    results.push({
                        model: cleanModel,
                        href: href
                    });
                }
            }
            return results;
        }"""
        try:
            items = await page.evaluate(script)
            items = cls._parse_eval_result(items)
            return items if isinstance(items, list) else []
        except Exception as e:
            logger.warning(f"[DOMHarvester] Lineup anchors extraction error: {e}")
            return []
