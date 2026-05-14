import { render } from './replace.js';
import { setupErrorHandlers } from './error.js';

var h = window.location.hostname || '127.0.0.1',
    p = window.location.port || '',
    c = window.location.pathname.split('/').filter(Boolean)[1] || '',
    t = new URLSearchParams(window.location.search).get('token') || '';

window.__LIVE_MDX_CHANNEL__ = c;
window.__LIVE_MDX_COMPILATION_ID__ = window.__LIVE_MDX_COMPILATION_ID__ || '';

var proto = window.location.protocol === 'https:' ? 'wss' : 'ws',
    ws = new WebSocket(proto + '://' + h + ':' + p + '/v/' + c + '?token=' + t),
    err = { ws: ws, channel: c, compilationId: '' };

setupErrorHandlers(err);

ws.onopen = function() {
  ws.send(JSON.stringify({ kind: 'init', compilationId: window.__LIVE_MDX_COMPILATION_ID__ }));
};

ws.onmessage = function(e) {
  try {
    var m = JSON.parse(e.data);
    if (m.kind === 'render') {
      if (m.compilationId === window.__LIVE_MDX_COMPILATION_ID__) return;
      err.compilationId = m.compilationId;
      window.__LIVE_MDX_COMPILATION_ID__ = m.compilationId;
      render(m.html, m.compilationId);
    } else if (m.kind === 'compile_error') {
      var el = document.createElement('div');
      el.className = 'le';
      el.textContent = 'Error\n' + (m.errors || []).map(function(x: { code?: string; message?: string }) { return '[' + (x.code || 'E') + '] ' + (x.message || ''); }).join('\n');
      document.body.innerHTML = '';
      document.body.appendChild(el);
    }
  } catch (_) {}
};