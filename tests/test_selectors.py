import unittest
from playwright.async_api import async_playwright
from services.agent.selectors import inspect_selectors, interact_selector


class SelectorBrowserTests(unittest.IsolatedAsyncioTestCase):
    async def test_native_and_custom_controls(self):
        async with async_playwright() as p:
            browser = await p.chromium.launch(headless=True)
            try:
                page = await browser.new_page()
                await page.set_content('''<select aria-label="Drive"><option>FWD</option><option>AWD</option></select>
                <div aria-label="Select Trim" aria-expanded="false" onclick="this.setAttribute('aria-expanded','true');document.querySelector('[role=listbox]').hidden=false">Choose</div>
                <ul role="listbox" hidden><li role="option" onclick="document.body.dataset.trim='Touring'">Touring</li></ul>''')
                found = await inspect_selectors(page)
                self.assertEqual([c['native'] for c in found['controls']], [True, False])
                await interact_selector(page, 'Drive', 'AWD')
                self.assertEqual(await page.locator('select').input_value(), 'AWD')
                result = await interact_selector(page, 'Select Trim')
                self.assertFalse(result['native'])
                self.assertEqual((await inspect_selectors(page))['options'][0]['text'], 'Touring')
                await interact_selector(page, 'Select Trim', 'Touring')
                self.assertEqual(await page.evaluate('document.body.dataset.trim'), 'Touring')
            finally:
                await browser.close()

    async def test_styled_select_cascade(self):
        # Styled selects: a transparent native SELECT plus a custom trigger with the same label,
        # and a trim selector that stays disabled until a configuration is chosen.
        async with async_playwright() as p:
            browser = await p.chromium.launch(headless=True)
            try:
                page = await browser.new_page()
                await page.set_content('''<div role="dialog">
                <select aria-label="Select Configuration" style="opacity:0;position:absolute;width:1px;height:1px"
                  onchange="document.getElementById('t').disabled=false"><option>&nbsp;</option><option>LE</option><option>XSE</option></select>
                <div aria-label="Select Configuration" aria-haspopup="listbox" aria-expanded="false">&nbsp;</div>
                <select id="t" aria-label="Select Trim" disabled style="opacity:0;position:absolute;width:1px;height:1px"><option>AWD</option></select>
                <div aria-label="Select Trim" aria-haspopup="listbox" aria-expanded="false">&nbsp;</div></div>''')
                labels = [c['label'] for c in (await inspect_selectors(page))['controls']]
                self.assertEqual(labels, ['Select Configuration', 'Select Trim'])
                self.assertIn('disabled', (await interact_selector(page, 'Select Trim'))['error'])
                self.assertEqual((await interact_selector(page, 'Select Configuration'))['options'], ['LE', 'XSE'])
                self.assertEqual((await interact_selector(page, 'Select Configuration', 'XSE'))['selected'], 'XSE')
                self.assertEqual((await interact_selector(page, 'Select Trim'))['options'], ['AWD'])
            finally:
                await browser.close()

    async def test_capture_opens_sections_and_hides_consent(self):
        from services.scraping.page_capture import capture
        async with async_playwright() as p:
            browser = await p.chromium.launch(headless=True)
            try:
                page = await browser.new_page()
                await page.set_content('''<div id="cookie-banner"><button aria-label="Close Cookie Banner">x</button></div>
                <nav><button aria-expanded="false" onclick="document.body.dataset.menu='open'">Features</button></nav>
                <main><button aria-expanded="false" onclick="this.setAttribute('aria-expanded','true');document.getElementById('s').hidden=false">Interior</button>
                <table id="s" hidden><tr><td>Heated front seats</td><td>standard</td><td>not available</td></tr></table></main>''')
                source = await capture(page)
                self.assertEqual(source['grids'][0]['rows'][0]['label'], 'Heated front seats')
                self.assertEqual(await page.evaluate("getComputedStyle(document.getElementById('cookie-banner')).display"), 'none')
                self.assertIsNone(await page.evaluate('document.body.dataset.menu'))  # navigation menus stay closed
            finally:
                await browser.close()
