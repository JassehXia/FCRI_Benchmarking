"""Run after the dashboard build: .venv/Scripts/python.exe tests/check_verbatims_browser.py.

Real Chromium, fixture APIs, no live services or model calls.
"""
import asyncio
import functools
import json
import re
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.async_api import async_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
ROW = dict(id='fixture-1', maker='HONDA', model='ODYSSEY', my='2026', market='US',
           topic='cushion', sentiment='negative', source_category='owner', source_name='Owner review fixture',
           source_url='https://example.com/review', quote='The seats are too firm on long trips.',
           identity_excerpt='My 2026 Honda Odyssey seats are too firm on long trips.', publication_date=None)
MANUAL = dict(id='custom_preserved', make='HONDA', model='ODYSSEY', year='2026', topic='cushion',
              sentiment='negative', sourceType='internal', sourceName='Manual fixture',
              quote='My manually saved seat observation.', context='manual', date='2026-01-01')


async def check():
    handler = functools.partial(SimpleHTTPRequestHandler, directory=str(ROOT / 'Frontend/Search_Dashboard/dist'))
    server = ThreadingHTTPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    rows, errors, posted = [ROW], [], []
    state = {'fail': False}
    ready = asyncio.Event()
    try:
        async with async_playwright() as playwright:
            browser = await playwright.chromium.launch(headless=True)
            page = await browser.new_page(viewport={'width': 1440, 'height': 1000})
            page.on('pageerror', lambda error: errors.append(str(error)))
            await page.add_init_script("localStorage.setItem('fcri_user_verbatims', " + json.dumps(json.dumps([MANUAL])) + ");")

            async def api(route):
                if '/api/verbatims' in route.request.url:
                    await ready.wait()
                    await route.fulfill(status=503 if state['fail'] else 200,
                                        json={'detail': 'fixture error'} if state['fail'] else {'rows': rows})
                elif '/api/chat/sessions' in route.request.url:
                    await route.fulfill(json={'sessions': []})
                elif '/api/chat' in route.request.url and route.request.method == 'POST':
                    confirm = {'brand': 'TOYOTA', 'model': 'CAMRY', 'year': 2026, 'market': 'US',
                               'url': 'https://www.toyota.com/camry', 'verbatim_urls': ['https://example.com/confirmed-review']}
                    body = 'event: delta\ndata: ' + json.dumps({'text': 'Ready to collect.'}) + '\n\n'
                    body += 'event: scrape_confirm\ndata: ' + json.dumps(confirm) + '\n\nevent: done\ndata: {}\n\n'
                    await route.fulfill(content_type='text/event-stream', body=body)
                elif '/api/agent/suggest-url' in route.request.url:
                    await route.fulfill(json={'url': 'https://automobiles.honda.com/odyssey', 'market': 'US', 'segment': 'MPV'})
                elif '/api/agent/collect' in route.request.url and route.request.method == 'POST':
                    posted.append(route.request.post_data_json)
                    await route.fulfill(status=202, json={'run_id': 37, 'status': 'queued'})
                elif '/api/agent/collections/' in route.request.url:
                    await route.fulfill(json={'status': 'queued', 'phase': 'fixture run'})
                else:
                    await route.fulfill(json={'rows': []})
            await page.route('**/api/**', api)
            await page.goto(f'http://127.0.0.1:{server.server_port}', wait_until='networkidle')
            await page.get_by_role('button', name='Close tutorial', exact=True).click()
            await page.get_by_role('button', name=re.compile('Voice of Customer')).first.click()
            await expect(page.get_by_role('status').filter(has_text='Loading saved feedback')).to_be_visible()
            ready.set()
            await expect(page.get_by_text(ROW['quote'], exact=False)).to_be_visible()
            await expect(page.get_by_text(MANUAL['quote'], exact=False)).to_be_visible()
            await expect(page.get_by_text('Manual · unverified', exact=True)).to_be_visible()
            await expect(page.get_by_text('Owner feedback', exact=True)).to_be_visible()
            await expect(page.get_by_role('link', name=ROW['source_name'])).to_have_attribute('href', ROW['source_url'])
            await expect(page.get_by_text('1 collected verbatims', exact=False)).to_be_visible()
            await page.get_by_label('Year', exact=True).select_option('2026')
            await page.get_by_label('Model', exact=True).select_option('ODYSSEY')

            rows.append({**ROW, 'id': 'fixture-2', 'quote': 'The seat cushion feels too short.', 'source_category': 'expert'})
            await page.evaluate("window.dispatchEvent(new Event('fcri:scrape-finished'))")
            await expect(page.get_by_text('Expert review', exact=True)).to_be_visible()
            await expect(page.get_by_text('2 collected verbatims', exact=False)).to_be_visible()
            await expect(page.get_by_label('Year', exact=True)).to_have_value('2026')
            await expect(page.get_by_label('Model', exact=True)).to_have_value('ODYSSEY')
            await page.screenshot(path=str(ROOT / 'output/verbatims-desktop.png'), full_page=True)
            await page.set_viewport_size({'width': 390, 'height': 844})
            await page.screenshot(path=str(ROOT / 'output/verbatims-mobile.png'), full_page=True)

            await page.get_by_role('textbox', name='Search feedback').fill('no matching feedback')
            await expect(page.get_by_text('No verbatim feedback matches', exact=False)).to_be_visible()
            await page.get_by_role('textbox', name='Search feedback').fill('')
            state['fail'] = True
            await page.evaluate("window.dispatchEvent(new Event('fcri:scrape-finished'))")
            await expect(page.get_by_role('alert')).to_contain_text('Could not load saved feedback')
            state['fail'] = False
            await page.get_by_role('button', name='Retry', exact=True).click()
            await expect(page.get_by_role('alert')).to_have_count(0)
            await page.set_viewport_size({'width': 1440, 'height': 1000})
            await page.get_by_role('button', name='Chat with Adam', exact=True).click()
            await page.get_by_role('button', name='Start Scrape', exact=True).click()
            form = page.locator('form').filter(has=page.locator('#scrape-brand'))
            await form.get_by_label('Brand *', exact=True).fill('Honda')
            await form.get_by_label('Model *', exact=True).fill('Odyssey')
            await form.get_by_label('Market *', exact=True).select_option('US')
            await expect(form.get_by_role('checkbox', name=re.compile('Collect seating feedback'))).to_be_checked()
            await form.get_by_label('Optional review or forum URLs', exact=False).fill('https://example.com/forum')
            await form.get_by_role('button', name='Start Scrape', exact=True).click()
            await expect(form).to_have_count(0)
            assert posted[-1]['collect_verbatims'] is True
            assert posted[-1]['verbatim_urls'] == ['https://example.com/forum']
            assert posted[-1]['max_model_calls'] == 40
            prompt = page.get_by_placeholder('Ask Adam about seats, trims, or find a vehicle...')
            await prompt.fill('Collect the 2026 Camry')
            await prompt.press('Enter')
            await expect(page.get_by_role('button', name='Confirm & Start Scrape', exact=True)).to_be_visible()
            await expect(page.get_by_label('Optional review or forum URLs', exact=False)).to_have_value('https://example.com/confirmed-review')
            await page.get_by_role('checkbox', name=re.compile('Collect seating feedback')).uncheck()
            await page.get_by_role('button', name='Confirm & Start Scrape', exact=True).click()
            await expect(page.get_by_role('button', name='Confirm & Start Scrape', exact=True)).to_have_count(0)
            assert posted[-1]['collect_verbatims'] is False
            assert not errors, errors
            await browser.close()
            print('PASS: loading, sources, labels, filters, counts, manual preservation, refresh, empty/error/retry, desktop/mobile, scrape controls and request, console')
    finally:
        server.shutdown()
        server.server_close()


if __name__ == '__main__':
    asyncio.run(check())
