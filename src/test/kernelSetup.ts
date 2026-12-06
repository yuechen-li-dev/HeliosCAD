// The SDK resolves its runtime base against the page; Node has none. Kernel tests pass the runtime folder explicitly.
if (!globalThis.location) Object.defineProperty(globalThis, 'location', { configurable: true, value: new URL('file:///') });
