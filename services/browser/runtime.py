"""Browsers for scraping: local Chromium, or an AWS AgentCore browser when BROWSER_BACKEND=agentcore."""
import asyncio
import os
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from playwright.async_api import async_playwright

AGENTCORE_BROWSER = 'aws.browser.v1'
USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'


class BrowserSetupError(RuntimeError):
    pass


def use_agentcore():
    return os.getenv('BROWSER_BACKEND', 'local').lower() == 'agentcore'


@asynccontextmanager
async def agentcore_session(timeout_s=3600):
    """Start an AgentCore browser and yield (websocket URL, signed connect headers).
    The session is always stopped on exit: an open session bills until it times out."""
    import boto3
    from botocore.auth import SigV4Auth
    from botocore.awsrequest import AWSRequest
    region = os.getenv('AWS_REGION', 'us-east-1')
    client = boto3.client('bedrock-agentcore', region_name=region)
    session_id = (await asyncio.to_thread(
        client.start_browser_session, browserIdentifier=AGENTCORE_BROWSER, name=f'fcri-{uuid.uuid4().hex[:12]}',
        sessionTimeoutSeconds=timeout_s))['sessionId']
    try:
        host = f'bedrock-agentcore.{region}.amazonaws.com'
        path = f'/browser-streams/{AGENTCORE_BROWSER}/sessions/{session_id}/automation'
        request = AWSRequest('GET', f'https://{host}{path}', headers={
            'host': host, 'x-amz-date': datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')})
        credentials = boto3.Session().get_credentials().get_frozen_credentials()
        SigV4Auth(credentials, 'bedrock-agentcore', region).add_auth(request)
        yield f'wss://{host}{path}', {k: v for k, v in request.headers.items() if k.lower() != 'host'}
    finally:
        try:
            await asyncio.to_thread(client.stop_browser_session, browserIdentifier=AGENTCORE_BROWSER, sessionId=session_id)
        except Exception:
            pass  # it still ends at sessionTimeoutSeconds


@asynccontextmanager
async def launch_chromium(playwright, profile, args=()):
    """A Playwright browser: AgentCore's when BROWSER_BACKEND=agentcore, else the local Chromium.
    On AgentCore, give every new_page/new_context a user_agent: its default one gets a 403 from Honda."""
    if use_agentcore():
        async with agentcore_session() as (url, headers):
            browser = await playwright.chromium.connect_over_cdp(url, headers=headers)
            try:
                yield browser
            finally:
                await browser.close()
    else:
        browser = await playwright.chromium.launch(headless=True, executable_path=profile.executable_path, args=list(args))
        try:
            yield browser
        finally:
            await browser.close()


def set_user_agent(session, user_agent):
    """browser-use ignores BrowserProfile.user_agent on a remote browser, so set it over DevTools on every tab
    before each navigation (NavigationStartedEvent is awaited before the page loads)."""
    from browser_use.browser.events import NavigationStartedEvent, TabCreatedEvent

    async def override(event):
        cdp = await session.get_or_create_cdp_session(event.target_id, focus=False)
        await cdp.cdp_client.send.Network.setUserAgentOverride(params={'userAgent': user_agent}, session_id=cdp.session_id)

    session.event_bus.on(TabCreatedEvent, override)
    session.event_bus.on(NavigationStartedEvent, override)


async def browser_profile(accept_language='en-US,en;q=0.9'):
    from browser_use.browser import BrowserProfile
    if use_agentcore():  # no local Chromium; run_agent adds cdp_url and the connect headers
        return BrowserProfile(headless=True, enable_default_extensions=False, user_agent=USER_AGENT)
    executable = os.getenv('BROWSER_EXECUTABLE_PATH')
    if not executable:
        async with async_playwright() as playwright:
            executable = playwright.chromium.executable_path
    path = Path(executable).expanduser()
    if not path.is_file() or not os.access(path, os.X_OK):
        raise BrowserSetupError(
            'Chromium executable not found. Activate .venv-agent and run '
            '`python -m playwright install chromium`, then restart the backend. '
            'Alternatively set BROWSER_EXECUTABLE_PATH to an installed Chrome executable.'
        )
    return BrowserProfile(
        headless=True,
        executable_path=str(path),
        enable_default_extensions=False,
        args=['--disable-blink-features=AutomationControlled'],
        user_agent=USER_AGENT,
        headers={
            'Accept-Language': accept_language,
            'Upgrade-Insecure-Requests': '1',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
        },
    )
