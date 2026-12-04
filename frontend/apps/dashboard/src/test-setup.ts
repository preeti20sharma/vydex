import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';

// findBy* waits up to 1 s by default; lazy pages can take longer when the whole workspace tests at once.
configure({ asyncUtilTimeout: 4000 });

if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
}

// Every write needs the CSRF cookie; tests start with one so no /csrf/ round trip is made.
document.cookie = 'vs_csrftoken=test-token';

// The notifications socket has no server in tests; realtime updates are tested by calling the
// message handler directly.
Reflect.deleteProperty(globalThis, 'WebSocket');
