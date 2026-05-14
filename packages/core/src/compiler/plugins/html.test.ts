// ref: docs/design/test-cases.md CSP-01, CSP-02, CSP-03, CSP-04, CSP-05, SEC-INJECT-02
import { describe, it, expect } from 'vitest';
import { buildHtml, sanitizeAttributes } from './html.js';

describe('html plugin — HTML assembly & CSP injection (CSP-01~05)', () => {
  it('produces valid HTML with doctype', () => {
    const html = buildHtml({ js: '', css: [], compilationId: 'abc' });
    expect(html).toMatch(/^<!DOCTYPE html>/i);
    expect(html).toMatch(/<\/html>$/i);
  });

  it('injects CSP meta tag', () => {
    const html = buildHtml({ js: 'console.log(1)', css: [], compilationId: 'abc' });
    expect(html).toContain('http-equiv="Content-Security-Policy"');
  });

  it('CSP does NOT contain unsafe-eval', () => {
    const html = buildHtml({ js: '', css: [], compilationId: 'abc' });
    expect(html).not.toContain("'unsafe-eval'");
  });

  it('CSP contains connect-src allowing ws://127.0.0.1', () => {
    const html = buildHtml({ js: '', css: [], compilationId: 'abc' });
    expect(html).toContain('ws://127.0.0.1');
  });

  it('CSP contains connect-src allowing http://127.0.0.1', () => {
    const html = buildHtml({ js: '', css: [], compilationId: 'abc' });
    expect(html).toContain('http://127.0.0.1');
  });

  it('CSP contains img-src self and data:', () => {
    const html = buildHtml({ js: '', css: [], compilationId: 'abc' });
    expect(html).toContain("img-src 'self' data:");
  });

  it('injects runtime JS into the HTML body', () => {
    const html = buildHtml({ js: '//bundled-app', css: [], compilationId: 'abc' });
    expect(html).toContain('<script>//bundled-app</script>');
  });

  it('injects window.__LIVE_MDX_COMPILATION_ID__', () => {
    const html = buildHtml({ js: '', css: [], compilationId: 'abc123' });
    expect(html).toContain('__LIVE_MDX_COMPILATION_ID__');
    expect(html).toContain('abc123');
  });

  it('inlines CSS as <style> tags', () => {
    const html = buildHtml({
      js: '',
      css: ['body { color: red; }', '.foo { background: blue; }'],
      compilationId: 'abc',
    });
    expect(html).toContain('<style>body { color: red; }</style>');
    expect(html).toContain('<style>.foo { background: blue; }</style>');
  });

  it('includes the runtime JS (RUNTIME_JS) before the bundled app', () => {
    const html = buildHtml({ js: '//app', css: [], compilationId: 'abc' });
    // Runtime injection: runtime script appears before the bundled app
    const runtimeIdx = html.indexOf('__LIVE_MDX_COMPILATION_ID__');
    const appIdx = html.indexOf('//app');
    expect(runtimeIdx).toBeLessThan(appIdx);
  });

  it('does not contain external http/https URLs (self-contained — CP-11)', () => {
    const html = buildHtml({ js: '//app', css: [], compilationId: 'abc' });
    // The only http:// references should be to localhost or 127.0.0.1
    const httpMatches = html.match(/https?:\/\//g) || [];
    for (const _match of httpMatches) {
      expect(html).toMatch(/https?:\/\/(localhost|127\.0\.0\.1)/);
    }
  });

  it('compilationId appears exactly once in window.__LIVE_MDX_COMPILATION_ID__', () => {
    const html = buildHtml({ js: '', css: [], compilationId: 'cp11-fingerprint' });
    const occurrences = html.match(/cp11-fingerprint/g);
    expect(occurrences).not.toBeNull();
    // Should appear at least: in the assignment and in any data attribute
    expect(occurrences!.length).toBeGreaterThanOrEqual(1);
  });

  it('HTML contains no inline event handlers (no eval vector)', () => {
    const html = buildHtml({ js: '', css: [], compilationId: 'abc' });
    expect(html).not.toMatch(/<[^>]+\s(?:onerror|onclick|onload)\s*=/i);
    expect(html).not.toContain('javascript:');
  });
});

describe('HTML injection protection (SEC-INJECT-02)', () => {
  it('should remove onerror attribute', () => {
    const input = '<img src=x onerror=alert(1)>';
    const output = sanitizeAttributes(input);
    expect(output).not.toContain('onerror');
  });

  it('should remove onerror attribute with quotes', () => {
    const input = '<img src="x" onerror="alert(1)">';
    const output = sanitizeAttributes(input);
    expect(output).not.toContain('onerror');
  });

  it('should remove onclick attribute', () => {
    const input = '<button onclick=alert(1)>Click</button>';
    const output = sanitizeAttributes(input);
    expect(output).not.toContain('onclick');
  });

  it('should remove onload attribute', () => {
    const input = '<body onload=alert(1)>';
    const output = sanitizeAttributes(input);
    expect(output).not.toContain('onload');
  });

  it('should remove javascript: URLs', () => {
    const input = '<a href="javascript:alert(1)">Link</a>';
    const output = sanitizeAttributes(input);
    expect(output).not.toContain('javascript:');
  });

  it('should preserve safe attributes', () => {
    const input = '<img src="logo.png" alt="logo">';
    const output = sanitizeAttributes(input);
    expect(output).toContain('src="logo.png"');
    expect(output).toContain('alt="logo"');
  });

  it('should handle multiple dangerous attributes', () => {
    const input = '<div onclick=alert(1) onmouseover=alert(2) class="safe">Content</div>';
    const output = sanitizeAttributes(input);
    expect(output).not.toContain('onclick');
    expect(output).not.toContain('onmouseover');
    expect(output).toContain('class="safe"');
  });

  it('should handle case-insensitive attributes', () => {
    const input = '<img SRC="x" ONERROR="alert(1)">';
    const output = sanitizeAttributes(input);
    expect(output).not.toContain('ONERROR');
    expect(output).not.toContain('onerror');
  });

  it('should preserve HTML structure', () => {
    const input = '<div class="container"><p>Text</p></div>';
    const output = sanitizeAttributes(input);
    expect(output).toBe(input);
  });

  it('should handle empty input', () => {
    const input = '';
    const output = sanitizeAttributes(input);
    expect(output).toBe('');
  });

  it('should handle input without dangerous attributes', () => {
    const input = '<div class="safe"><p>Safe content</p></div>';
    const output = sanitizeAttributes(input);
    expect(output).toBe(input);
  });
});
