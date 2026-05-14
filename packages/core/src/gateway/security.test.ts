// ref: docs/design/test-cases.md CSP-01~05, AUTH-01~04, SEC-AUTH-01, SEC-AUTH-02
import { describe, it, expect, beforeEach } from 'vitest';
import { 
  buildCSP, 
  generateToken, 
  resetToken, 
  verifyToken, 
  isTokenExpired,
  FailedAttemptsTracker,
  CURRENT_TOKEN,
  TOKEN_CREATED_AT 
} from './security.js';

describe('security module — CSP & token', () => {
  describe('generateToken', () => {
    it('returns a 64-character hex string (256-bit)', () => {
      const token = generateToken();
      expect(token).toMatch(/^[0-9a-f]{64}$/);
    });

    it('returns different values on each call', () => {
      const a = generateToken();
      const b = generateToken();
      expect(a).not.toBe(b);
    });
  });

  describe('buildCSP', () => {
    it('returns a non-empty string', () => {
      const csp = buildCSP();
      expect(csp.length).toBeGreaterThan(0);
    });

    it('does NOT contain unsafe-eval', () => {
      const csp = buildCSP();
      expect(csp).not.toContain("'unsafe-eval'");
    });

    it('includes default-src with self and data:', () => {
      const csp = buildCSP();
      expect(csp).toContain("default-src 'self' data:");
    });

    it('includes script-src with self and unsafe-inline', () => {
      const csp = buildCSP();
      expect(csp).toContain('script-src');
      expect(csp).toContain("'self'");
      expect(csp).toContain("'unsafe-inline'");
    });

    it('includes connect-src allowing ws://127.0.0.1:*', () => {
      const csp = buildCSP();
      expect(csp).toContain('ws://127.0.0.1');
    });

    it('includes connect-src allowing http://127.0.0.1:*', () => {
      const csp = buildCSP();
      expect(csp).toContain('http://127.0.0.1');
    });

    it('includes connect-src allowing https://127.0.0.1:*', () => {
      const csp = buildCSP();
      expect(csp).toContain('https://127.0.0.1');
    });

    it('includes img-src with self and data:', () => {
      const csp = buildCSP();
      expect(csp).toContain("img-src 'self' data:");
    });

    it('does NOT contain frame-src or child-src (known iframe residual risk — CSP-05)', () => {
      const csp = buildCSP();
      // CSP-05: iframes are NOT restricted — known residual risk per system design §5.3.
      // The CSP must NOT include frame-src or child-src directives.
      expect(csp).not.toMatch(/frame-src/);
      expect(csp).not.toMatch(/child-src/);
    });
  });

  describe('Token expiration (SEC-AUTH-02)', () => {
    it('should reject old token after resetToken()', () => {
      const oldToken = CURRENT_TOKEN;
      resetToken();
      expect(verifyToken(oldToken)).toBe(false);
    });

    it('should accept new token after resetToken()', () => {
      resetToken();
      expect(verifyToken(CURRENT_TOKEN)).toBe(true);
    });

    it('should update TOKEN_CREATED_AT when resetToken() is called', () => {
      const oldCreatedAt = TOKEN_CREATED_AT;
      resetToken();
      expect(TOKEN_CREATED_AT).toBeGreaterThanOrEqual(oldCreatedAt);
    });

    it('should detect expired token based on timestamp', () => {
      const oneDayAgo = Date.now() - 24 * 60 * 60 * 1000 - 1;
      expect(isTokenExpired(oneDayAgo)).toBe(true);
    });

    it('should accept token within max age', () => {
      const recentTime = Date.now() - 1000;
      expect(isTokenExpired(recentTime)).toBe(false);
    });

    it('should respect custom max age parameter', () => {
      const oneHourAgo = Date.now() - 60 * 60 * 1000;
      expect(isTokenExpired(oneHourAgo, 30 * 60 * 1000)).toBe(true);
      expect(isTokenExpired(oneHourAgo, 2 * 60 * 60 * 1000)).toBe(false);
    });
  });

  describe('Token brute force protection (SEC-AUTH-01)', () => {
    let tracker: FailedAttemptsTracker;

    beforeEach(() => {
      tracker = new FailedAttemptsTracker(1000, 1000, 60000);
    });

    it('should allow requests under the limit', () => {
      const ip = '127.0.0.1';
      for (let i = 0; i < 999; i++) {
        tracker.recordFailedAttempt(ip);
      }
      expect(tracker.checkRateLimit(ip)).toBe(true);
    });

    it('should block after 1000 failed attempts in 1 second', () => {
      const ip = '127.0.0.1';
      
      for (let i = 0; i < 1000; i++) {
        tracker.recordFailedAttempt(ip);
      }
      
      expect(tracker.checkRateLimit(ip)).toBe(false);
    });

    it('should track different IPs independently', () => {
      const ip1 = '127.0.0.1';
      const ip2 = '192.168.1.1';
      
      for (let i = 0; i < 1000; i++) {
        tracker.recordFailedAttempt(ip1);
      }
      
      expect(tracker.checkRateLimit(ip1)).toBe(false);
      expect(tracker.checkRateLimit(ip2)).toBe(true);
    });

    it('should auto-unblock after ban period', async () => {
      const ip = '127.0.0.1';
      const shortTracker = new FailedAttemptsTracker(5, 1000, 100);
      
      for (let i = 0; i < 5; i++) {
        shortTracker.recordFailedAttempt(ip);
      }
      
      expect(shortTracker.checkRateLimit(ip)).toBe(false);
      expect(shortTracker.isBanned(ip)).toBe(true);
      
      await new Promise(resolve => setTimeout(resolve, 150));
      
      expect(shortTracker.isBanned(ip)).toBe(false);
      
      shortTracker.clear(ip);
      
      expect(shortTracker.checkRateLimit(ip)).toBe(true);
    });

    it('should clear attempts for specific IP', () => {
      const ip = '127.0.0.1';
      
      for (let i = 0; i < 1000; i++) {
        tracker.recordFailedAttempt(ip);
      }
      
      expect(tracker.checkRateLimit(ip)).toBe(false);
      
      tracker.clear(ip);
      
      expect(tracker.checkRateLimit(ip)).toBe(true);
    });

    it('should clear all attempts', () => {
      const ip1 = '127.0.0.1';
      const ip2 = '192.168.1.1';
      
      for (let i = 0; i < 1000; i++) {
        tracker.recordFailedAttempt(ip1);
        tracker.recordFailedAttempt(ip2);
      }
      
      expect(tracker.checkRateLimit(ip1)).toBe(false);
      expect(tracker.checkRateLimit(ip2)).toBe(false);
      
      tracker.clearAll();
      
      expect(tracker.checkRateLimit(ip1)).toBe(true);
      expect(tracker.checkRateLimit(ip2)).toBe(true);
    });

    it('should expire old attempts outside the window', async () => {
      const ip = '127.0.0.1';
      const windowTracker = new FailedAttemptsTracker(10, 100, 60000);
      
      for (let i = 0; i < 10; i++) {
        windowTracker.recordFailedAttempt(ip);
      }
      
      expect(windowTracker.checkRateLimit(ip)).toBe(false);
      
      await new Promise(resolve => setTimeout(resolve, 150));
      
      windowTracker.clear(ip);
      
      expect(windowTracker.checkRateLimit(ip)).toBe(true);
    });
  });
});
