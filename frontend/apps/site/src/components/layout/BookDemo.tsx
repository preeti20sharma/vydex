'use client';

import EventRounded from '@mui/icons-material/EventRounded';
import { Button, Dialog, type ButtonProps } from '@vaultstream/ui';
import NextLink from 'next/link';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

import { site } from '@/content/site';

interface BookDemoContextValue {
  open: () => void;
}

const BookDemoContext = createContext<BookDemoContextValue>({ open: () => {} });

/** Owns the single "Book a demo" modal; any button on the page can open it. */
export function BookDemoProvider({ children }: { children: ReactNode }) {
  const [isOpen, setOpen] = useState(false);
  const open = useCallback(() => setOpen(true), []);
  const value = useMemo(() => ({ open }), [open]);

  return (
    <BookDemoContext.Provider value={value}>
      {children}
      <Dialog
        open={isOpen}
        onClose={() => setOpen(false)}
        maxWidth="md"
        title="Book a demo"
        description="A 30-minute call with a video security specialist. Bring a sample of your content and your current setup."
      >
        {site.demoCalendarUrl ? (
          <iframe
            src={site.demoCalendarUrl}
            title="Pick a time for your demo"
            className="h-[620px] w-full rounded-xl border border-border bg-card"
            loading="lazy"
          />
        ) : (
          <div className="flex flex-col items-start gap-4 pb-4">
            <p className="text-sm text-text-muted">
              Tell us a little about your videos and we will reply within one business day with
              times that suit you.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                href="/contact/?topic=demo"
                LinkComponent={NextLink}
                onClick={() => setOpen(false)}
              >
                Request a demo
              </Button>
              <Button
                variant="outline"
                href={`mailto:${site.contact.salesEmail}?subject=Demo%20request`}
              >
                Email {site.contact.salesEmail}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </BookDemoContext.Provider>
  );
}

export const useBookDemo = () => useContext(BookDemoContext);

/** Button that opens the demo modal. */
export function BookDemoButton({ children = 'Book a demo', ...props }: ButtonProps) {
  const { open } = useBookDemo();
  return (
    <Button onClick={open} {...props}>
      {children}
    </Button>
  );
}

/** Floating "Book a demo" button, bottom-left so it never covers the chat launcher. */
export function FloatingDemoButton() {
  const { open } = useBookDemo();
  return (
    <button
      type="button"
      onClick={open}
      className="fixed bottom-5 left-5 z-40 hidden items-center gap-2 rounded-full bg-ink px-4 py-3 text-sm font-semibold text-white shadow-card-hover ring-1 ring-white/10 transition-transform duration-150 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none sm:inline-flex dark:bg-primary dark:text-on-primary"
    >
      <EventRounded fontSize="small" aria-hidden />
      Book a demo
    </button>
  );
}
