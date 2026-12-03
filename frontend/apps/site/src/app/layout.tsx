import InitColorSchemeScript from '@mui/material/InitColorSchemeScript';
import { brand } from '@vaultstream/ui/brand';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

import { BookDemoProvider, FloatingDemoButton } from '@/components/layout/BookDemo';
import { ChatLauncher } from '@/components/layout/ChatLauncher';
import { Footer } from '@/components/layout/Footer';
import { Header } from '@/components/layout/Header';
import { site } from '@/content/site';

import { Providers } from './providers';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: { default: `${brand.name}: ${brand.tagline}`, template: `%s | ${brand.name}` },
  description: brand.tagline,
  applicationName: brand.name,
  openGraph: { siteName: brand.name, type: 'website' },
  icons: { icon: '/favicon.svg' },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F8FAFC' },
    { media: '(prefers-color-scheme: dark)', color: '#0B1220' },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="bg-bg text-text antialiased">
        {/* Sets .light/.dark before first paint so there is no theme flash. */}
        <InitColorSchemeScript attribute="class" />
        <Providers>
          <BookDemoProvider>
            <a
              href="#main"
              className="sr-only z-[60] rounded-lg bg-card px-4 py-2 font-semibold focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
            >
              Skip to content
            </a>
            <Header />
            <main id="main" tabIndex={-1} className="outline-none">
              {children}
            </main>
            <Footer />
            <FloatingDemoButton />
            <ChatLauncher provider={site.chat.provider} url={site.chat.url} />
          </BookDemoProvider>
        </Providers>
      </body>
    </html>
  );
}
