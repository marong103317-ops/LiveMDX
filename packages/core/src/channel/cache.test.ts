// ref: docs/design/test-cases.md CH-04
import { describe, it, expect } from 'vitest';
import { LRUCache } from './cache.js';

describe('LRUCache (CH-04)', () => {
  it('starts empty', () => {
    const cache = new LRUCache<string, string>(100);
    expect(cache.size).toBe(0);
  });

  it('stores and retrieves a value', () => {
    const cache = new LRUCache<string, string>(100);
    cache.set('key1', 'value1');
    expect(cache.get('key1')).toBe('value1');
  });

  it('returns undefined for missing key', () => {
    const cache = new LRUCache<string, string>(100);
    expect(cache.get('nope')).toBeUndefined();
  });

  it('evicts the least recently used entry when over capacity', () => {
    const cache = new LRUCache<string, string>(3);
    cache.set('a', '1');
    cache.set('b', '2');
    cache.set('c', '3');
    cache.set('d', '4'); // 'a' should be evicted
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('b')).toBe('2');
    expect(cache.get('c')).toBe('3');
    expect(cache.get('d')).toBe('4');
    expect(cache.size).toBe(3);
  });

  it('updates LRU order on access (get)', () => {
    const cache = new LRUCache<string, string>(3);
    cache.set('a', '1');
    cache.set('b', '2');
    cache.set('c', '3');
    // Access 'a' to make it most recent
    cache.get('a');
    cache.set('d', '4'); // 'b' should be evicted (not 'a')
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe('1');
    expect(cache.get('c')).toBe('3');
    expect(cache.get('d')).toBe('4');
  });

  it('overwrites existing key and updates order', () => {
    const cache = new LRUCache<string, string>(3);
    cache.set('a', '1');
    cache.set('a', 'v2');
    expect(cache.get('a')).toBe('v2');
    expect(cache.size).toBe(1);
  });
});
