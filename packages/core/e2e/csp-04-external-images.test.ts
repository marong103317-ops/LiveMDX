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

// ── Test constants ───────────────────────────────────────────────────────────

/**
 * External image URL that CSP must block.
 * Uses example.com (IANA reserved) to avoid accidental real-network traffic,
 * but any non-self origin will trigger `img-src 'self' data:` violation.
 */
const EXTERNAL_IMG_URL = 'https://example.com/photo.jpg';

/**
 * Valid data: URI SVG — a 10x10 red square.
 * Must be allowed by `img-src 'self' data:` because data: is explicitly
 * whitelisted in the CSP policy.
 *
 * URL-encoded so it survives HTML attribute parsing without escaping issues.
 * Decoded: <svg xmlns='http://www.w3.org/2000/svg' width='10' height='10'>
 *            <rect width='10' height='10' fill='red'/></svg>
 */
const DATA_URI_SVG =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='10'%3E%3Crect width='10' height='10' fill='red'/%3E%3C/svg%3E";

// ── Tests ────────────────────────────────────────────────────────────────────

describe('CSP-04 — external image loading is blocked, data: URI images are allowed', () => {
  /**
   * End-to-end verification of CSP-04:
   *
   * 1. An external image (https://example.com/photo.jpg) is blocked by
   *    `img-src 'self' data:` — it must NOT load (naturalWidth === 0).
   * 2. A data: URI image (inline SVG) IS allowed — it must load
   *    (naturalWidth > 0), proving the policy is not overly aggressive.
   * 3. An `img-src` CSP violation must be reported for the blocked image.
   */
  it('blocks external images and allows data: URI images', async () => {
    // ── Compile HTML with both images in the body ─────────────────────────
    const html = compileHtml({
      bodyContent: `
<img id="external-img" src="${EXTERNAL_IMG_URL}" alt="should be blocked">
<img id="local-img" src="${DATA_URI_SVG}" alt="should load">`,
    });

    const filePath = writeTempHtml(html);
    const fileUrl = pathToFileURL(filePath).href;

    await page.goto(fileUrl, { waitUntil: 'domcontentloaded' });

    // Wait for the browser to attempt loading the external image.
    // The CSP check happens synchronously during resource load initiation,
    // but the violation event is dispatched asynchronously as a task.
    // 2000ms is generous to account for any network/TLS timeout attempts
    // that Chrome may make before the CSP block takes effect.
    await page.waitForTimeout(2000);

    // ── Collect CSP violations ────────────────────────────────────────────
    const violations = await collectCSPViolations(page);

    // The external image must have triggered an img-src violation.
    expect(violations).toContain('img-src');

    // ── Verify external image did NOT load ────────────────────────────────
    const externalNaturalWidth = await page.evaluate(() => {
      const img = document.getElementById(
        'external-img',
      ) as HTMLImageElement | null;
      return img?.naturalWidth ?? -1;
    });
    expect(
      externalNaturalWidth,
      'External image naturalWidth must be 0 (blocked by CSP)',
    ).toBe(0);

    // ── Verify data: URI image DID load ───────────────────────────────────
    const localNaturalWidth = await page.evaluate(() => {
      const img = document.getElementById(
        'local-img',
      ) as HTMLImageElement | null;
      return img?.naturalWidth ?? -1;
    });
    expect(
      localNaturalWidth,
      'Data URI image naturalWidth must be > 0 (allowed by CSP)',
    ).toBeGreaterThan(0);
  });
});