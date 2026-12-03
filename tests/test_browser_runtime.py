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


import asyncio

from unittest.mock import AsyncMock, MagicMock, patch

from services.browser import runtime
class AgentCoreSessionTests(unittest.TestCase):
    def run_session(self, body):
        client = MagicMock()
        client.start_browser_session.return_value = {'sessionId': 'S1'}
        creds = MagicMock(access_key='AKIDEXAMPLE', secret_key='secret', token='tok')

        async def go():
            async with runtime.agentcore_session(600) as (url, headers):
                return body(url, headers)

        with patch('boto3.client', return_value=client), \
             patch('boto3.Session') as session, patch.dict('os.environ', {'AWS_REGION': 'us-east-1'}):
            session.return_value.get_credentials.return_value.get_frozen_credentials.return_value = creds
            try:
                return asyncio.run(go()), client
            except RuntimeError:
                return None, client

    def test_yields_a_signed_websocket_and_stops_the_session(self):
        (url, headers), client = self.run_session(lambda u, h: (u, h))
        self.assertEqual(url, 'wss://bedrock-agentcore.us-east-1.amazonaws.com/browser-streams/aws.browser.v1/sessions/S1/automation')
        self.assertTrue(headers['Authorization'].startswith('AWS4-HMAC-SHA256'))
        self.assertEqual(headers['X-Amz-Security-Token'], 'tok')
        client.stop_browser_session.assert_called_once_with(browserIdentifier='aws.browser.v1', sessionId='S1')

    def test_session_is_stopped_when_the_scrape_fails(self):
        def fail(url, headers):
            raise RuntimeError('page crashed')
        _, client = self.run_session(fail)
        client.stop_browser_session.assert_called_once()


class LaunchTests(unittest.TestCase):
    def test_local_backend_launches_local_chromium(self):
        playwright = MagicMock()
        playwright.chromium.launch = AsyncMock(return_value=AsyncMock())

        async def go():
            async with runtime.launch_chromium(playwright, MagicMock(executable_path='/chrome')):
                pass

        with patch.dict('os.environ', {'BROWSER_BACKEND': 'local'}):
            asyncio.run(go())
        playwright.chromium.launch.assert_awaited_once()
        playwright.chromium.connect_over_cdp.assert_not_called()


