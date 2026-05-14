// ref: docs/design/test-cases.md RT-01, RT-02, RT-03, RT-04
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, executeReplace, showWarningBanner, hasInteractiveElements } from './replace.js';

describe('Runtime DOM replace — scroll, focus, delay (RT-01~04)', () => {
  let mockDoc: any;
  let mockWin: any;

  beforeEach(() => {
    mockDoc = {
      open: vi.fn(),
      write: vi.fn(),
      close: vi.fn(),
      querySelector: vi.fn().mockReturnValue(null),
      querySelectorAll: vi.fn().mockReturnValue([]),
      getElementById: vi.fn().mockReturnValue(null),
      createElement: vi.fn().mockReturnValue({ style: {}, textContent: '', className: '' }),
      body: { appendChild: vi.fn(), style: {} },
    };
    mockWin = {
      scrollY: 0,
      scrollTo: vi.fn(),
      document: mockDoc,
    };

    vi.stubGlobal('document', mockDoc);
    vi.stubGlobal('window', mockWin);
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  describe('hasInteractiveElements (RT-03, RT-04)', () => {
    it('returns false for page with no interactive elements (RT-04)', () => {
      mockDoc.querySelector.mockReturnValue(null);
      expect(hasInteractiveElements()).toBe(false);
    });

    it('returns true when <input> is present (RT-03)', () => {
      mockDoc.querySelector.mockReturnValue({});
      expect(hasInteractiveElements()).toBe(true);
    });

    it('returns true when <textarea> is present', () => {
      mockDoc.querySelector.mockReturnValue({});
      expect(hasInteractiveElements()).toBe(true);
    });

    it('returns true when <video> is present', () => {
      mockDoc.querySelector.mockReturnValue({});
      expect(hasInteractiveElements()).toBe(true);
    });

    it('returns true when <canvas> is present', () => {
      mockDoc.querySelector.mockReturnValue({});
      expect(hasInteractiveElements()).toBe(true);
    });
  });

  describe('showWarningBanner (RT-03)', () => {
    it('creates and appends a warning banner to the body', () => {
      const bannerEl: Record<string, any> = { style: {}, textContent: '', className: '' };
      mockDoc.createElement = vi.fn().mockReturnValue(bannerEl);

      showWarningBanner();

      expect(mockDoc.createElement).toHaveBeenCalledWith('div');
      expect(bannerEl.textContent).toContain('Wait');
      expect(mockDoc.body.appendChild).toHaveBeenCalledWith(bannerEl);
    });

    it('sets banner position to fixed and top z-index', () => {
      const bannerEl: Record<string, any> = { style: {}, textContent: '', className: '' };
      mockDoc.createElement = vi.fn().mockReturnValue(bannerEl);

      showWarningBanner();

      expect(bannerEl.style.cssText).toContain('fixed');
      expect(bannerEl.style.cssText).toContain('z-index');
    });
  });

  describe('executeReplace', () => {
    it('calls document.open/write/close with the html content', () => {
      executeReplace('<h1>New Content</h1>');

      expect(mockDoc.open).toHaveBeenCalled();
      expect(mockDoc.write).toHaveBeenCalledWith('<h1>New Content</h1>');
      expect(mockDoc.close).toHaveBeenCalled();
    });

    it('restores scrollY after replacement (RT-01)', () => {
      mockWin.scrollY = 250;

      executeReplace('<p>Content</p>');

      expect(mockWin.scrollTo).toHaveBeenCalledWith(0, 250);
    });

    it('does not scrollTo when scrollY is 0', () => {
      mockWin.scrollY = 0;

      executeReplace('<p>Content</p>');

      expect(mockWin.scrollTo).not.toHaveBeenCalled();
    });

    it('restores focus on an element with id after replacement (RT-02)', () => {
      const focusedEl = { id: 'my-input', focus: vi.fn() };
      mockDoc.activeElement = focusedEl;
      mockDoc.getElementById = vi.fn().mockReturnValue(focusedEl);

      executeReplace('<input id="my-input" />');

      expect(mockDoc.getElementById).toHaveBeenCalledWith('my-input');
      expect(focusedEl.focus).toHaveBeenCalled();
    });

    it('does not throw when focused element has no id', () => {
      mockDoc.activeElement = { id: '', focus: vi.fn() };

      expect(() => executeReplace('<p>test</p>')).not.toThrow();
    });
  });

  describe('render — dispatch (RT-03, RT-04)', () => {
    it('when no interactive elements, replaces immediately (RT-04)', () => {
      mockDoc.querySelector.mockReturnValue(null);

      render('<p>Hello</p>', 'cid-instant');

      expect(mockDoc.open).toHaveBeenCalled();
      expect(mockDoc.write).toHaveBeenCalledWith('<p>Hello</p>');
      expect(mockDoc.close).toHaveBeenCalled();
    });

    it('when interactive elements exist, delays 800ms then replaces (RT-03)', () => {
      mockDoc.querySelector.mockReturnValue({});

      render('<p>Delayed</p>', 'cid-delay');

      expect(mockDoc.open).not.toHaveBeenCalled();

      vi.advanceTimersByTime(800);

      expect(mockDoc.open).toHaveBeenCalled();
      expect(mockDoc.write).toHaveBeenCalledWith('<p>Delayed</p>');
    });

    it('shows warning banner when interactive elements exist (RT-03)', () => {
      mockDoc.querySelector.mockReturnValue({});
      const bannerEl = { style: {}, textContent: '', className: '' };
      mockDoc.createElement = vi.fn().mockReturnValue(bannerEl);

      render('<p>Warning test</p>', 'cid');

      expect(mockDoc.createElement).toHaveBeenCalledWith('div');
      expect(bannerEl.textContent).toContain('Wait');
      expect(mockDoc.body.appendChild).toHaveBeenCalledWith(bannerEl);
    });

    it('restores scrollY after delayed replacement (RT-01)', () => {
      mockDoc.querySelector.mockReturnValue({});
      mockWin.scrollY = 400;

      render('<p>Scroll restore</p>', 'cid');
      vi.advanceTimersByTime(800);

      expect(mockWin.scrollTo).toHaveBeenCalledWith(0, 400);
    });
  });
});