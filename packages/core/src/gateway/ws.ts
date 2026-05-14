import { CURRENT_TOKEN as AUTH_TOKEN } from './security.js';

export const WS_ROUTE_PATTERN = '/v/:channel';

export function verifyWsToken(token: unknown): boolean {
  if (typeof token !== 'string') return false;
  return token === AUTH_TOKEN;
}