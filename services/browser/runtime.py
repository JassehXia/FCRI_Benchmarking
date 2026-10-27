"""Resolve the installed Playwright browser instead of installing during a job."""
import os
from pathlib import Path
from playwright.async_api import async_playwright


class BrowserSetupError(RuntimeError):
    pass


async def browser_profile(accept_language='en-US,en;q=0.9'):
    from browser_use.browser import BrowserProfile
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
        user_agent='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        headers={
            'Accept-Language': accept_language,
            'Upgrade-Insecure-Requests': '1',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
        },
    )
