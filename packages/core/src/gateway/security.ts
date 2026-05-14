// ref: docs/design/decisions.md DC-5
// TODO: DC-5 — Token generate/verify, CSP policy template, tokenPreHandler

import { randomBytes } from 'crypto';

export function generateToken(): string {
  return randomBytes(32).toString('hex');
}

export let CURRENT_TOKEN = generateToken();
export let TOKEN_CREATED_AT = Date.now();

export function resetToken(): void {
  CURRENT_TOKEN = generateToken();
  TOKEN_CREATED_AT = Date.now();
}

export function verifyToken(token: string): boolean {
  return token === CURRENT_TOKEN;
}

export function isTokenExpired(createdAt: number, maxAgeMs: number = 24 * 60 * 60 * 1000): boolean {
  return Date.now() - createdAt > maxAgeMs;
}

export class FailedAttemptsTracker {
  private attempts: Map<string, number[]> = new Map();
  private bannedIPs: Map<string, number> = new Map();
  private readonly maxAttempts: number;
  private readonly windowMs: number;
  private readonly banDurationMs: number;

  constructor(maxAttempts: number = 1000, windowMs: number = 1000, banDurationMs: number = 60000) {
    this.maxAttempts = maxAttempts;
    this.windowMs = windowMs;
    this.banDurationMs = banDurationMs;
  }

  recordFailedAttempt(ip: string): void {
    const now = Date.now();
    const attempts = this.attempts.get(ip) || [];
    
    attempts.push(now);
    
    const filteredAttempts = attempts.filter(time => now - time < this.windowMs);
    this.attempts.set(ip, filteredAttempts);
  }

  checkRateLimit(ip: string): boolean {
    const now = Date.now();
    
    if (this.bannedIPs.has(ip)) {
      const banEndTime = this.bannedIPs.get(ip)!;
      if (now < banEndTime) {
        return false;
      } else {
        this.bannedIPs.delete(ip);
        this.attempts.delete(ip);
      }
    }
    
    const attempts = this.attempts.get(ip) || [];
    const recentAttempts = attempts.filter(time => now - time < this.windowMs);
    this.attempts.set(ip, recentAttempts);
    
    if (recentAttempts.length >= this.maxAttempts) {
      this.bannedIPs.set(ip, now + this.banDurationMs);
      return false;
    }
    
    return true;
  }

  isBanned(ip: string): boolean {
    if (!this.bannedIPs.has(ip)) {
      return false;
    }
    
    const banEndTime = this.bannedIPs.get(ip)!;
    const isStillBanned = Date.now() < banEndTime;
    
    if (!isStillBanned) {
      this.bannedIPs.delete(ip);
    }
    
    return isStillBanned;
  }

  clear(ip: string): void {
    this.attempts.delete(ip);
    this.bannedIPs.delete(ip);
  }

  clearAll(): void {
    this.attempts.clear();
    this.bannedIPs.clear();
  }
}

export function buildCSP(): string {
  return `default-src 'self' data:;
script-src 'self' 'unsafe-inline';
style-src 'self' 'unsafe-inline';
connect-src 'self' ws://127.0.0.1:* http://127.0.0.1:* https://127.0.0.1:*;
img-src 'self' data:;`;
}
