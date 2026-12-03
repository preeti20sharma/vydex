'use client';

import ChatBubbleRounded from '@mui/icons-material/ChatBubbleRounded';

import type { ChatProvider } from '@/content/site';

/**
 * Support chat slot, bottom-right. `link` opens any help or chat URL (a WhatsApp link, a help desk).
 * A third-party chat widget plugs in here once a vendor is chosen; `none` renders nothing.
 */
export function ChatLauncher({ provider, url }: { provider: ChatProvider; url: string }) {
  if (provider !== 'link' || !url) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat with support (opens in a new tab)"
      className="fixed bottom-5 right-5 z-40 inline-flex size-14 items-center justify-center rounded-full bg-primary text-on-primary shadow-card-hover transition-transform duration-150 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none"
    >
      <ChatBubbleRounded aria-hidden />
    </a>
  );
}
