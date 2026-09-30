import unittest
from unittest.mock import patch
from pathlib import Path
from services.browser.runtime import browser_profile, BrowserSetupError


class BrowserRuntimeTests(unittest.IsolatedAsyncioTestCase):
    async def test_missing_override_fails_before_browser_start(self):
        with patch.dict('os.environ', {'BROWSER_EXECUTABLE_PATH':'/nonexistent/browser'}):
            with self.assertRaisesRegex(BrowserSetupError, 'playwright install chromium'):
                await browser_profile()

    async def test_override_disables_extension_downloads(self):
        import sys
        with patch.dict('os.environ', {'BROWSER_EXECUTABLE_PATH':sys.executable}):
            profile = await browser_profile()
        self.assertEqual(Path(profile.executable_path), Path(sys.executable))
        self.assertFalse(profile.enable_default_extensions)
