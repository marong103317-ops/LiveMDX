export function showWarningBanner(): void {
  var b = document.createElement('div');
  b.textContent = 'Wait...';
  b.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:9;background:#f80;padding:6px';
  b.className = 'lb';
  document.body.appendChild(b);
}

export function executeReplace(html: string): void {
  var sy = window.scrollY,
      id = (document.activeElement as HTMLElement)?.id;

  document.open();
  document.write(html);
  document.close();

  if (id) {
    var r = document.getElementById(id);
    if (r) r.focus();
  }
  if (sy > 0) window.scrollTo(0, sy);
}

export function hasInteractiveElements(): boolean {
  return !!document.querySelector('input,textarea,video,canvas');
}

export function render(html: string, _compilationId: string): void {
  if (hasInteractiveElements()) {
    showWarningBanner();
    setTimeout(function() { executeReplace(html); }, 800);
  } else {
    executeReplace(html);
  }
}
