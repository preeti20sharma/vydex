import type { Meta, StoryObj } from '@storybook/react';

import { colors, radii, typeScale } from '../tokens';

const meta: Meta = { title: 'Foundations/Tokens', tags: ['autodocs'] };
export default meta;

export const Colors: StoryObj = {
  render: () => (
    <div className="grid gap-8 md:grid-cols-2">
      {(['light', 'dark'] as const).map((mode) => (
        <section key={mode}>
          <h2 className="mb-3 font-heading text-h4 capitalize">{mode}</h2>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {Object.entries(colors[mode]).map(([name, value]) => (
              <li key={name} className="overflow-hidden rounded-xl border border-border bg-card">
                <span className="block h-14" style={{ background: value }} />
                <span className="block px-3 py-2 text-xs">
                  <span className="block font-semibold">{name}</span>
                  <span className="font-mono text-text-muted">{value}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  ),
};

export const Typography: StoryObj = {
  render: () => (
    <div className="flex flex-col gap-4">
      <p className="font-heading text-display">Display 56 Plus Jakarta Sans</p>
      <p className="font-heading text-h1">Heading 44</p>
      <p className="font-heading text-h2">Heading 34</p>
      <p className="font-heading text-h3">Heading 26</p>
      <p className="font-heading text-h4">Heading 20</p>
      <p className="text-base">
        Body 16 Inter, line-height 1.6. Secure every stream without slowing playback.
      </p>
      <p className="text-sm text-text-muted">Small 14 for secondary text</p>
      <p className="text-xs text-text-muted">Caption 12</p>
      <code className="font-mono text-sm">JetBrains Mono: POST /v1/videos/{'{id}'}/otp</code>
      <p className="text-xs text-text-muted">Scale: {Object.values(typeScale).join(' / ')} px</p>
    </div>
  ),
};

export const Shape: StoryObj = {
  render: () => (
    <div className="flex flex-wrap items-end gap-6">
      {Object.entries(radii).map(([name, r]) => (
        <div key={name} className="text-center text-xs">
          <div
            className="size-24 border border-border bg-card shadow-card"
            style={{ borderRadius: Math.min(r, 48) }}
          />
          <p className="mt-2 font-semibold">{name}</p>
          <p className="text-text-muted">{r === 9999 ? 'full' : `${r}px`}</p>
        </div>
      ))}
      <div
        className="hover-lift size-24 rounded-card border border-border bg-card shadow-card"
        title="Hover me"
      />
    </div>
  ),
};
