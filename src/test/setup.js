import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

// jsdom has no PointerEvent, and the switch component dispatches one when it is clicked. A real
// browser has it, so a test that fell over here would be reporting jsdom's gap, not a fault in the
// product. MouseEvent carries everything the component reads.
if (typeof window.PointerEvent !== 'function') {
  window.PointerEvent = class PointerEvent extends window.MouseEvent {
    constructor(type, params = {}) {
      super(type, params);
      this.pointerId = params.pointerId ?? 0;
      this.pointerType = params.pointerType ?? 'mouse';
    }
  };
  globalThis.PointerEvent = window.PointerEvent;
}

// In Node 22.4+ / 25+, globalThis.localStorage is defined natively by Node's experimental webstorage
// without methods if --localstorage-file is not specified, shadowing JSDOM's window.localStorage.
class MemoryStorage {
  constructor() {
    this._store = new Map();
  }
  get length() {
    return this._store.size;
  }
  getItem(key) {
    return this._store.has(String(key)) ? this._store.get(String(key)) : null;
  }
  setItem(key, value) {
    this._store.set(String(key), String(value));
  }
  removeItem(key) {
    this._store.delete(String(key));
  }
  clear() {
    this._store.clear();
  }
  key(index) {
    return Array.from(this._store.keys())[index] ?? null;
  }
}

function ensureStorage() {
  if (typeof globalThis.localStorage?.getItem !== 'function') {
    const storage = new MemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });
    if (typeof window !== 'undefined') {
      Object.defineProperty(window, 'localStorage', {
        value: storage,
        configurable: true,
        writable: true,
      });
    }
  }
}

ensureStorage();

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  ensureStorage();
  try {
    globalThis.localStorage.clear();
  } catch {}
  // Tests that put the page at a ?t= address put it back, so the next test starts at a bare URL.
  window.history.replaceState(null, '', '/');
});
