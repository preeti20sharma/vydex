import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { brand } from '@vaultstream/ui/brand';
import { colors } from '@vaultstream/ui/tokens';
import { ImageResponse } from 'next/og';

import { allRoutes } from '@/lib/routes';
import { ogId } from '@/lib/seo';

/** One 1200x630 PNG per page, rendered once at build time (static export). */
export const dynamic = 'force-static';
export const dynamicParams = false;

export function generateStaticParams() {
  return allRoutes().map((r) => ({ id: `${ogId(r.path)}.png` }));
}

const fontFile = (file: string) =>
  readFile(join(process.cwd(), 'node_modules', '@fontsource', file));

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const route = allRoutes().find((r) => `${ogId(r.path)}.png` === id);
  if (!route) return new Response('Not found', { status: 404 });

  const [heading, body] = await Promise.all([
    fontFile('plus-jakarta-sans/files/plus-jakarta-sans-latin-800-normal.woff'),
    fontFile('inter/files/inter-latin-500-normal.woff'),
  ]);
  const ink = colors.light.ink;
  const title = route.ogTitle ?? route.title;

  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '72px 80px',
        backgroundColor: ink,
        backgroundImage:
          'radial-gradient(circle at 20% 0%, rgba(20,184,166,0.35), transparent 55%), radial-gradient(circle at 100% 100%, rgba(245,158,11,0.18), transparent 50%)',
        color: '#fff',
        fontFamily: 'Inter',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
        <svg width="56" height="56" viewBox="0 0 32 32">
          <path
            d="M16 2.5 4.5 7v8.4c0 7 4.9 12.6 11.5 14.1 6.6-1.5 11.5-7.1 11.5-14.1V7L16 2.5Z"
            fill={colors.dark.primary}
          />
          <path
            d="M13 10.8v10.4c0 .7.8 1.1 1.4.7l7.6-5.2a.85.85 0 0 0 0-1.4l-7.6-5.2c-.6-.4-1.4 0-1.4.7Z"
            fill={colors.dark.accent}
          />
        </svg>
        <span style={{ fontFamily: 'Jakarta', fontSize: 40 }}>{brand.name}</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <span
          style={{ fontSize: 28, color: '#5EEAD4', textTransform: 'uppercase', letterSpacing: 3 }}
        >
          {route.eyebrow}
        </span>
        <span
          style={{
            fontFamily: 'Jakarta',
            fontSize: title.length > 60 ? 58 : 68,
            lineHeight: 1.08,
            letterSpacing: -1.5,
            maxWidth: 1040,
          }}
        >
          {title}
        </span>
      </div>
      <span style={{ fontSize: 26, color: '#94A3B8' }}>{brand.domain}</span>
    </div>,
    {
      width: 1200,
      height: 630,
      fonts: [
        { name: 'Jakarta', data: heading, weight: 800, style: 'normal' },
        { name: 'Inter', data: body, weight: 500, style: 'normal' },
      ],
    },
  );
}
