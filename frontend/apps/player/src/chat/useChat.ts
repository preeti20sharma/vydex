import { useSyncExternalStore } from 'react';

import type { ChatClient, ChatState } from './client';

/** The chat client's state, re-rendering on every change. */
export function useChatState(client: ChatClient): ChatState {
  return useSyncExternalStore(client.subscribe, client.getState, client.getState);
}
