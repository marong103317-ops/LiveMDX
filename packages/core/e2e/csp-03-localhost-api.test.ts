import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { chromium } from 'playwright';
import { createServer } from 'http';
import { pathToFileURL } from 'url';
import type { Browser, Page } from 'playwright';
import type { Server } from 'http';
import {
  compileHtml,
  writeTempHtml,
  cleanupTempFiles,
  collectCSPViolations,
} from './helpers.js';

// ── Shared state ─────────────────────────────────────────────────────────────

let browser: Browser;
let page: Page;
let server: Server;
let port: number;

// ── Lifecycle ────────────────────────────────────────────────────────────────

beforeAll(async () => {
  // ── Start local HTTP server on 127.0.0.1 with a random port ────────────

  // eslint-disable-next-line @typescript-eslint/no-misused-promises
  server = createServer((req, res) => {
    // Allow cross-origin requests from file:// origins
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.url === '/test') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    } else {
      res.writeHead(404);
      res.end();
    }
  });

  await new Promise<void>((resolve) => {
    // Port 0 lets the OS assign a random available port.
    // Bind to 127.0.0.1 only — never expose to the network.
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        port = addr.port;
      } else {
        throw new Error('Server did not return a valid address');
      }
      resolve();
    });
  });

  // ── Launch Playwright with system Chrome ───────────────────────────────
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
  });
  page = await browser.newPage();
}, 20_000);

afterAll(async () => {
  // Close browser resources first, then server, then temp files
  await page?.close();
  await browser?.close();
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
  cleanupTempFiles();
});

// ── Tests ────────────────────────────────────────────────────────────────────

describe('CSP-03 — 放行本地 API 请求', () => {
  /**
   * ## CORE REDLINE — CSP-03: localhost fetch allowed
   *
   * The CSP policy MUST allow `connect-src` to `http://localhost:*` so that
   * the runtime script can communicate with the daemon's HTTP API.
   *
   * This test:
   * 1. Starts a temporary HTTP server on 127.0.0.1 responding with
   *    `{"ok":true}` at `GET /test`.
   * 2. Compiles an HTML page whose embedded script fetches that endpoint.
   * 3. Verifies that NO `connect-src` CSP violation is triggered.
   * 4. Verifies that the fetch actually succeeds (body attribute set).
   *
   * If this test fails, the product's core daemon communication is broken.
   */
  it('should allow fetch to localhost without CSP violation', async () => {
    // Construct a script that fetches the local test endpoint and stores
    // the result (or error) on the body element as a data attribute so
    // we can assert on it from the test.
    const fetchScript = `
      var target = 'http://localhost:${port}/test';
      fetch(target)
        .then(function (r) { return r.json(); })
        .then(function (data) {
          document.body.setAttribute(
            'data-fetch-result',
            JSON.stringify(data)
          );
        })
        .catch(function (err) {
          document.body.setAttribute(
            'data-fetch-error',
            err.message
          );
        });
    `;

    const html = compileHtml({
      bodyContent: '<h1>CSP-03 Localhost API Test</h1>',
      scriptContent: fetchScript,
    });

    const filePath = writeTempHtml(html);
    const fileUrl = pathToFileURL(filePath).href;

    await page.goto(fileUrl, { waitUntil: 'domcontentloaded' });

    // Allow time for the script to execute and the fetch to resolve.
    // CSP-protected pages loaded via file:// may have slightly delayed
    // script execution; 3 seconds is a generous safety margin.
    await page.waitForTimeout(3000);

    // ── Assertion 1: NO connect-src violation ────────────────────────────
    const violations = await collectCSPViolations(page);
    expect(violations).not.toContain('connect-src');

    // ── Assertion 2: The fetch SUCCEEDED ────────────────────────────────
    const fetchResult = await page.evaluate(() => {
      return document.body.getAttribute('data-fetch-result');
    });
    expect(fetchResult).toBe(JSON.stringify({ ok: true }));

    // ── Assertion 3: No error was recorded ──────────────────────────────
    const fetchError = await page.evaluate(() => {
      return document.body.getAttribute('data-fetch-error');
    });
    expect(fetchError).toBeNull();
  });
});