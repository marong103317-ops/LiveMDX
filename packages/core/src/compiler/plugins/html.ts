import { createHash } from 'crypto';
import type { Plugin } from 'esbuild';
import { buildCSP } from '../../gateway/security.js';
import { RUNTIME_JS } from '../_runtime.js';

const DANGEROUS_ATTRIBUTES = [
  'onerror',
  'onload',
  'onclick',
  'onmouseover',
  'onmouseout',
  'onmouseenter',
  'onmouseleave',
  'onfocus',
  'onblur',
  'onchange',
  'onsubmit',
  'onkeydown',
  'onkeyup',
  'onkeypress',
  'ondrag',
  'ondragend',
  'ondragenter',
  'ondragleave',
  'ondragover',
  'ondragstart',
  'ondrop',
  'onscroll',
  'onwheel',
];

export function sanitizeAttributes(html: string): string {
  let result = html;

  for (const attr of DANGEROUS_ATTRIBUTES) {
    const regex = new RegExp(`\\s${attr}\\s*=\\s*["'][^"']*["']`, 'gi');
    result = result.replace(regex, '');

    const regexNoQuotes = new RegExp(`\\s${attr}\\s*=\\s*[^\\s>]+`, 'gi');
    result = result.replace(regexNoQuotes, '');
  }

  result = result.replace(/javascript\s*:/gi, '');

  return result;
}

export interface BuildHtmlInput {
  js: string;
  css: string[];
  compilationId: string;
}

export function buildHtml(input: BuildHtmlInput): string {
  const csp = buildCSP();
  const styleTags = input.css.map((c) => `<style>${c}</style>`).join('\n');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<title>LiveMDX</title>
${styleTags}
</head>
<body>
<div id="__livemdx_root"></div>
<script>
(function() {
  window.__LIVE_MDX_COMPILATION_ID__ = ${JSON.stringify(input.compilationId)};
})();
</script>
<script>${input.js}</script>
<script>${RUNTIME_JS}</script>
</body>
</html>`;
}

export function htmlPlugin(cssCollector: string[], compilationId: string): Plugin {
  return {
    name: 'livemdx-html',
    setup(build) {
      build.onEnd((result) => {
        if (result.errors.length > 0) return;
        if (!result.outputFiles || result.outputFiles.length === 0) return;

        const js = result.outputFiles[0].text;
        const html = buildHtml({ js, css: cssCollector, compilationId });
        const hash = createHash('sha256').update(html).digest('hex');

        result.outputFiles = [{
          path: 'index.html',
          text: html,
          contents: new TextEncoder().encode(html),
          hash,
        }];
      });
    },
  };
}