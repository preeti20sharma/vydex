import '@testing-library/jest-dom/vitest';

import { configure } from '@testing-library/react';

// Rendering a whole page can take over a second on a busy machine, which is the default wait.
configure({ asyncUtilTimeout: 10_000 });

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
