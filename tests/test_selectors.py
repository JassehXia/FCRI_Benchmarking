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
                self.assertEqual(result['options'], ['Touring'])  # the opened list comes back with the reply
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
                opened = await interact_selector(page, 'Select Configuration')
                self.assertEqual((opened['options'], opened['locked']), (['LE', 'XSE'], ['Select Trim']))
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
                # automobiles.honda.com: an "EXPAND ALL" control, and cells that are only icon-font classes.
                await page.set_content('''<main><a onclick="document.getElementById('h').hidden=false">EXPAND ALL</a>
                <table id="h" hidden><tr><td>Heated Front Seats</td><td><i class="mi-circle-check"></i></td><td><i class="mi-dash"></i></td></tr></table></main>''')
                self.assertEqual((await capture(page))['grids'][0]['rows'][0]['cells'], ['standard', 'not available'])
                # ford.com: an empty main landmark; the page text lives outside it.
                body = 'The 2026 Explorer Active has heated front seats and a power driver seat. ' * 5
                await page.set_content(f'<main hidden></main><section><p>{body}</p></section>')
                self.assertIn('heated front seats', (await capture(page))['text'])
            finally:
                await browser.close()


class SelectorReplyTests(unittest.TestCase):
    def test_reply_names_the_options_and_the_exact_next_call(self):
        from services.agent.selectors import selector_reply
        reply = selector_reply('Select Configuration', {'native': True, 'options': ['LE', 'XSE'], 'locked': ['Select Trim']})
        self.assertIn('Options: LE, XSE', reply)
        self.assertIn("interact_selector(label='Select Configuration', option=", reply)
        self.assertIn("'Select Trim' unlocks after that", reply)
        self.assertIn("Selected 'XSE'", selector_reply('Select Configuration', {'selected': 'XSE', 'native': True}))
        self.assertIn('screenshot', selector_reply('Trim', {'opened': True, 'options': []}))
        self.assertEqual(selector_reply('Trim', {'error': 'This selector is disabled'}), 'This selector is disabled')
