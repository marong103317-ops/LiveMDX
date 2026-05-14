// ref: docs/design/test-cases.md AUTH-03, AUTH-04
import { describe, it, expect } from 'vitest';
import { verifyWsToken, WS_ROUTE_PATTERN } from './ws.js';
import { CURRENT_TOKEN } from './security.js';

describe('WebSocket gateway — auth & routing (AUTH-03, AUTH-04)', () => {
  describe('WS_ROUTE_PATTERN', () => {
    it('matches /v/:channel path pattern', () => {
      expect(WS_ROUTE_PATTERN).toBe('/v/:channel');
    });
  });

  describe('verifyWsToken', () => {
    it('returns true for a valid token', () => {
      const result = verifyWsToken(CURRENT_TOKEN);
      expect(result).toBe(true);
    });

    it('returns false for an invalid token', () => {
      const result = verifyWsToken('invalid-token');
      expect(result).toBe(false);
    });

    it('returns false for an empty token', () => {
      const result = verifyWsToken('');
      expect(result).toBe(false);
    });

    it('returns false for missing token (undefined)', () => {
      const result = verifyWsToken(undefined as any);
      expect(result).toBe(false);
    });

    it('returns false for a wrong token', () => {
      const wrongToken = 'a' + CURRENT_TOKEN.slice(1);
      expect(verifyWsToken(wrongToken)).toBe(false);
    });

    it('returns false for null token', () => {
      const result = verifyWsToken(null as any);
      expect(result).toBe(false);
    });

    it('returns false for number token', () => {
      const result = verifyWsToken(12345 as any);
      expect(result).toBe(false);
    });

    it('returns false for boolean token', () => {
      const result = verifyWsToken(true as any);
      expect(result).toBe(false);
    });

    it('returns false for object token', () => {
      const result = verifyWsToken({} as any);
      expect(result).toBe(false);
    });

    it('returns false for array token', () => {
      const result = verifyWsToken([] as any);
      expect(result).toBe(false);
    });
  });
});