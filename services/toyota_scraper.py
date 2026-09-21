from __future__ import annotations

import argparse
import re
from datetime import datetime, timezone

from playwright.sync_api import Page, TimeoutError as PlaywrightTimeoutError, sync_playwright


BASE_URL = "https://www.toyota.com"
TOYOTA_MODELS = [
    "camry",
    "corolla",
    "corollahatchback",
    "prius",
    "priuspluginhybrid",
    "toyotacrown",
    "rav4",
    "rav4pluginhybrid",
    "corollacross",
    "highlander",
    "grandhighlander",
    "4runner",
    "landcruiser",
    "sequoia",
    "sienna",
    "tacoma",
    "tundra",
    "bz",
]
SECTION_PATHS = {
    "Interior": "interior",
    "Packages": "packages",
}
DEFAULT_SECTIONS = tuple(SECTION_PATHS)

# Adjust these lists if your definition of a "seat feature" changes.
SEAT_TERMS = (
    "seat",
    "seating",
    "headrest",
    "head restraint",
    "lumbar",
    "upholstery",
)
SAFETY_ONLY_TERMS = (
    "seatbelt",
    "seat belt",
    "airbag",
    "rear-seat reminder",
    "latch",
)


def chunks(items: list[dict], size: int):
    for start in range(0, len(items), size):
        yield items[start : start + size]


def wait_for_specs(page: Page) -> None:
    page.locator(".vehicle-bar-item-container").first.wait_for(
        state="visible", timeout=30_000
    )


def dismiss_cookie_banner(page: Page) -> None:
    button = page.get_by_role("button", name="Close Cookie Banner")
    try:
        if button.is_visible():
            button.click()
    except PlaywrightTimeoutError:
        pass


def discover_configurations(page: Page, model_slug: str) -> list[dict]:
    """Use Toyota's Change Model dialog to discover every grade/drivetrain ID."""
    page.goto(
        f"{BASE_URL}/{model_slug}/features/",
        wait_until="domcontentloaded",
        timeout=60_000,
    )
    wait_for_specs(page)
    dismiss_cookie_banner(page)

    change_button = page.locator("button.change").first
    change_button.wait_for(state="visible", timeout=30_000)
    change_button.click()

    grade_select = page.locator("select.tcom-select-grade").first
    trim_select = page.locator("select.tcom-select-trim").first
    grade_select.wait_for(state="attached", timeout=30_000)

    # Toyota creates the <select> before asynchronously adding its options.
    page.wait_for_function(
        """
        () => {
            const select = document.querySelector('select.tcom-select-grade');
            return select && [...select.options].some(option => option.value);
        }
        """,
        timeout=30_000,
    )

    grades = grade_select.locator("option").evaluate_all(
        "opts => opts.map(o => ({value: o.value, label: o.textContent.trim()}))"
        ".filter(o => o.value)"
    )

    configurations: list[dict] = []

    for grade in grades:
        print(f"Checking grade: {grade['label']}")
        grade_select.select_option(grade["value"])

        # `arg` must be a keyword argument in Playwright's Python API.
        page.wait_for_function(
            """
            gradeValue => {
                const gradeSelect =
                    document.querySelector('select.tcom-select-grade');
                const trimSelect =
                    document.querySelector('select.tcom-select-trim');

                if (!gradeSelect || !trimSelect) return false;

                const hasProductIds = [...trimSelect.options].some(
                    option => /^\\d+$/.test(option.value)
                );

                return gradeSelect.value === gradeValue &&
                       !trimSelect.disabled &&
                       hasProductIds;
            }
            """,
            arg=grade["value"],
            timeout=30_000,
        )

        trims = trim_select.locator("option").evaluate_all(
            "opts => opts.map(o => ({value: o.value, label: o.textContent.trim()}))"
            ".filter(o => /^\\d+$/.test(o.value))"
        )

        print(f"  Found {len(trims)} configuration(s)")

        for trim in trims:
            configurations.append(
                {
                    "product_id": trim["value"],
                    "grade": grade["label"],
                    "configuration": trim["label"],
                }
            )

    cancel_button = page.get_by_role("button", name="Cancel", exact=True).first
    if cancel_button.is_visible():
        cancel_button.click()

    # Keep the website's order while removing accidental duplicates.
    unique = {}
    for item in configurations:
        unique.setdefault(item["product_id"], item)
    return list(unique.values())



def read_columns(page: Page) -> list[dict]:
    return page.locator(".vehicle-bar-item-container").evaluate_all(
        r"""
        cards => cards.map(card => {
            const buildHref = card.querySelector('a.build')?.getAttribute('href') || '';
            const match = buildHref.match(/\/model\/(\d+)/);
            return {
                product_id: match ? match[1] : null,
                grade: card.querySelector('.grade .series')?.textContent.trim() || '',
                configuration: card.querySelector('.trim')?.textContent.trim() || '',
                base_msrp: (() => {
                    const text = card.querySelector('.msrp')?.textContent || '';
                    const price = text.match(/\$([\d,]+)/);
                    return price ? Number(price[1].replaceAll(',', '')) : null;
                })()
            };
        })
        """
    )


def read_feature_rows(page: Page, sections: tuple[str, ...]) -> list[dict]:
    wanted = list(sections)
    return page.locator(".tcom-accordion").evaluate_all(
        """
        (accordions, wantedSections) => accordions
            .filter(a => wantedSections.includes(a.getAttribute('title')))
            .flatMap(a => [...a.querySelectorAll('tr.category-container')].map(row => {
                const title = row.querySelector('.category-title-content-block')
                    ?.textContent.trim() || '';
                const values = [...row.querySelectorAll('td.category-value')].map(cell => {
                    const icon = cell.querySelector('[aria-label]');
                    const note = cell.querySelector('.optional-package')
                        ?.textContent.trim() || '';
                    const text = cell.textContent.trim();
                    return {
                        status: icon?.getAttribute('aria-label') || text || 'unknown',
                        note
                    };
                });
                return {
                    section: a.getAttribute('title') || '',
                    feature_code: row.getAttribute('data-feature-code') || '',
                    feature: title,
                    values
                };
            }))
        """,
        wanted,
    )


def is_seat_feature(feature: str) -> bool:
    text = feature.casefold()
    has_seat_term = any(term in text for term in SEAT_TERMS)
    safety_only = any(term in text for term in SAFETY_ONLY_TERMS)
    return has_seat_term and not safety_only


def scrape_model(
    model_slug: str,
    headless: bool = True,
    sections: tuple[str, ...] = DEFAULT_SECTIONS,
) -> dict:
    scraped_at = datetime.now(timezone.utc).isoformat()

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=headless)
        context = browser.new_context(viewport={"width": 1600, "height": 1000})
        page = context.new_page()

        configurations = discover_configurations(page, model_slug)
        if not configurations:
            browser.close()
            raise RuntimeError(f"No configurations found for {model_slug!r}")

        print(f"Found {len(configurations)} configurations:")
        for config in configurations:
            print(
                f"  {config['product_id']}: {config['grade']} - "
                f"{config['configuration']}"
            )

        all_records: list[dict] = []
        prices: list[int] = []

        # Toyota's comparison page supports three configurations at a time.
        for batch in chunks(configurations, 3):
            product_ids = "/".join(item["product_id"] for item in batch)

            # Load each category directly instead of clicking Toyota's
            # duplicated and animated accordion controls.
            for section in sections:
                section_path = SECTION_PATHS.get(section)
                if section_path is None:
                    print(f"No URL path configured for section: {section}")
                    continue

                comparison_url = (
                    f"{BASE_URL}/{model_slug}/features/"
                    f"{section_path}/{product_ids}"
                )
                print(f"Scraping section: {section}")

                page.goto(
                    comparison_url,
                    wait_until="domcontentloaded",
                    timeout=60_000,
                )
                wait_for_specs(page)

                try:
                    page.wait_for_function(
                        """
                        sectionTitle => [...document.querySelectorAll('.tcom-accordion')]
                            .some(accordion =>
                                accordion.getAttribute('title') === sectionTitle &&
                                accordion.querySelectorAll('tr.category-container').length > 0
                            )
                        """,
                        arg=section,
                        timeout=30_000 if section == "Interior" else 5_000,
                    )
                except PlaywrightTimeoutError:
                    if section == "Interior":
                        raise RuntimeError(
                            f"No Interior data found for {model_slug!r}"
                        )
                    print(f"Skipping unavailable section: {section}")
                    continue

                columns = read_columns(page)
                prices.extend(
                    column["base_msrp"]
                    for column in columns
                    if column.get("base_msrp") is not None
                )
                rows = read_feature_rows(page, (section,))
                heading_text = page.locator("h1").first.inner_text()
                year_match = re.search(r"(20\d{2})", heading_text)
                model_year = year_match.group(1) if year_match else ""

                for row in rows:
                    for index, value in enumerate(row["values"]):
                        if index >= len(columns):
                            continue
                        column = columns[index]
                        all_records.append(
                            {
                                "model": model_slug,
                                "model_year": model_year,
                                "product_id": column["product_id"],
                                "grade": column["grade"],
                                "configuration": column["configuration"],
                                "section": row["section"],
                                "feature_code": row["feature_code"],
                                "feature": row["feature"],
                                "status": value["status"],
                                "note": value["note"],
                                "source_url": page.url,
                                "scraped_at": scraped_at,
                            }
                        )

        browser.close()

    # A product can occasionally appear twice across responsive page markup.
    unique = {}
    for record in all_records:
        key = (
            record["product_id"],
            record["section"],
            record["feature_code"],
            record["feature"],
        )
        unique[key] = record
    all_records = list(unique.values())
    seat_records = [r for r in all_records if is_seat_feature(r["feature"])]

    if not seat_records:
        raise RuntimeError(f"No seat features found for {model_slug!r}")

    return {
        "model": model_slug,
        "url": f"{BASE_URL}/{model_slug}/features/",
        "starting_price": min(prices) if prices else None,
        "seat_features": seat_records,
    }


def scrape_all_toyota_models(headless: bool = True) -> list[dict]:
    """Scrape all configured Toyota models and return FastAPI-ready data."""
    models_data: list[dict] = []
    failures: list[str] = []

    for model_slug in TOYOTA_MODELS:
        print(f"\nScraping Toyota {model_slug}...")
        try:
            models_data.append(scrape_model(model_slug, headless=headless))
        except Exception as error:
            message = f"{model_slug}: {error}"
            failures.append(message)
            print(f"Failed: {message}")

    if not models_data:
        raise RuntimeError(
            "No Toyota models were scraped successfully. " + "; ".join(failures)
        )

    if failures:
        print("Models skipped: " + "; ".join(failures))

    return models_data


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Scrape Toyota feature availability for every model configuration."
    )
    parser.add_argument(
        "model",
        nargs="?",
        default="camry",
        help="Toyota URL slug, such as camry, rav4, corolla, or highlander",
    )
    parser.add_argument(
        "--show-browser",
        action="store_true",
        help="Run Chromium visibly instead of headlessly",
    )
    args = parser.parse_args()

    if args.model.lower() == "all":
        results = scrape_all_toyota_models(headless=not args.show_browser)
        print(f"Scraped {len(results)} Toyota models.")
    else:
        result = scrape_model(
            model_slug=args.model.strip("/"),
            headless=not args.show_browser,
        )
        print(
            f"Scraped {len(result['seat_features'])} seat-feature records "
            f"for {result['model']}."
        )


if __name__ == "__main__":
    main()
