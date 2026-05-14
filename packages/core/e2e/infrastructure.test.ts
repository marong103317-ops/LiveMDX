import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { chromium } from 'playwright';
import { pathToFileURL } from 'url';
import type { Browser, Page } from 'playwright';
import {
  compileHtml,
  writeTempHtml,
  cleanupTempFiles,
  collectCSPViolations,
} from './helpers.js';

// ── Shared browser instance ──────────────────────────────────────────────────
// Launched once per test file to avoid cold-start overhead across tests.
let browser: Browser;
let page: Page;

beforeAll(async () => {
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
  });
  page = await browser.newPage();
}, 20_000);

afterAll(async () => {
  await page?.close();
  await browser?.close();
  cleanupTempFiles();
});

// ── Tests ────────────────────────────────────────────────────────────────────

describe('compileHtml (unit-level checks)', () => {
  /**
   * Verify that the generated HTML includes the live buildCSP() output,
   * specifically the `connect-src` directive required for WebSocket
   * and HTTP connections back to the daemon.
   */
  it('produces HTML with CSP meta tag containing connect-src', () => {
    const html = compileHtml({ bodyContent: '<h1>Test</h1>' });
    expect(html).toContain('<meta http-equiv="Content-Security-Policy"');
    expect(html).toContain('connect-src');
  });

  /**
   * Verify that `img-src` is present in the CSP, which is needed for
   * embedding images via data: URIs or self-origin.
   */
  it('produces HTML with CSP meta tag containing img-src', () => {
    const html = compileHtml();
    expect(html).toContain('img-src');
  });

  /**
   * `unsafe-eval` must NEVER appear in the CSP.
   * This is a hard security requirement — no eval(), no new Function(),
   * no inline event handlers.
   */
  it('produces HTML without unsafe-eval in CSP', () => {
    const html = compileHtml();
    expect(html).not.toContain('unsafe-eval');
  });
});

describe('Playwright browser integration', () => {
  /**
   * End-to-end: write compiled HTML to a temp file, load it in Chrome
   * via file:// protocol, and verify the expected DOM content is present.
   */
  it('loads compiled HTML and verifies expected content', async () => {
    const testId = `e2e-content-${Date.now()}`;
    const html = compileHtml({
      bodyContent: `<div id="test-marker">${testId}</div>`,
    });
    const filePath = writeTempHtml(html);
    const fileUrl = pathToFileURL(filePath).href;

    await page.goto(fileUrl, { waitUntil: 'domcontentloaded' });

    const text = await page.textContent('#test-marker');
    expect(text).toBe(testId);
  });

  /**
   * Inject a script that performs a fetch to a non-whitelisted origin.
   * Since the CSP only permits connect-src to localhost/127.0.0.1,
   * this should trigger a securitypolicyviolation event.
   *
   * The violation listener (injected by compileHtml) stores the
   * violated directive name on window.__cspViolations, which we
   * retrieve via collectCSPViolations.
   */
  it('captures CSP violations when a script triggers them', async () => {
    const html = compileHtml({
      bodyContent: '<h1>CSP Violation Test</h1>',
      // fetch to a non-whitelisted origin should violate connect-src
      scriptContent:
        'fetch("https://example.com/").catch(function(){});',
    });
    const filePath = writeTempHtml(html);
    const fileUrl = pathToFileURL(filePath).href;

    await page.goto(fileUrl, { waitUntil: 'domcontentloaded' });

    // Allow a short settle time for the violation event to fire and be stored
    await page.waitForTimeout(500);

    const violations = await collectCSPViolations(page);

    // We expect at least a connect-src violation from the fetch to example.com
    expect(violations).toContain('connect-src');
  });
});