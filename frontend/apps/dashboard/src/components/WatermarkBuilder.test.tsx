import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { WatermarkLayer } from '@vaultstream/player-sdk';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { parseLayers } from '../lib/watermark';
import { renderWithProviders } from '../test/render';
import { WatermarkBuilder } from './WatermarkBuilder';

let latest: WatermarkLayer[] = [];

function Harness({ initial }: { initial: WatermarkLayer[] }) {
  const [layers, setLayers] = useState(initial);
  latest = layers;
  return (
    <WatermarkBuilder
      value={layers}
      onChange={(next) => {
        latest = next;
        setLayers(next);
      }}
    />
  );
}

const MOVING: WatermarkLayer = {
  type: 'moving',
  text: '{email}',
  color: '#FFFFFF',
  opacity: 0.6,
  size: 16,
  interval: 5000,
  skip: 0,
};

describe('Watermark builder', () => {
  it('round-trips layers between the form and JSON', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness initial={[MOVING]} />);

    // Form → JSON: a fixed layer added in the form appears in the JSON.
    await user.click(screen.getByRole('button', { name: 'Fixed text' }));
    expect(screen.getByRole('group', { name: 'Layer 2' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'JSON' }));
    const json = screen.getByLabelText('Layers (JSON)');
    expect(parseLayers((json as HTMLTextAreaElement).value)).toEqual([
      MOVING,
      {
        type: 'static',
        text: '{name}',
        color: '#FFFFFF',
        opacity: 0.4,
        size: 14,
        x: 0.05,
        y: 0.05,
      },
    ]);

    // JSON → form: legacy names (rtext, alpha, 0x colors) are normalized on the way back.
    await user.clear(json);
    await user.click(json);
    await user.paste(
      '[{"type":"rtext","text":"{userId} · {ip}","color":"0xff0000","alpha":0.3,"size":20}]',
    );
    expect(latest).toEqual([
      {
        type: 'moving',
        text: '{userId} · {ip}',
        color: '#FF0000',
        opacity: 0.3,
        size: 20,
        interval: 5000,
        skip: 0,
      },
    ]);
    await user.click(screen.getByRole('button', { name: 'Form' }));
    const layer = screen.getByRole('group', { name: 'Layer 1' });
    expect(within(layer).getByLabelText('Text')).toHaveValue('{userId} · {ip}');
    expect(within(layer).getByLabelText('Color')).toHaveValue('#FF0000');
    expect(screen.queryByRole('group', { name: 'Layer 2' })).not.toBeInTheDocument();
  });

  it('keeps you in JSON while it is invalid', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness initial={[MOVING]} />);
    await user.click(screen.getByRole('button', { name: 'JSON' }));
    const json = screen.getByLabelText('Layers (JSON)');
    await user.clear(json);
    await user.click(json);
    await user.paste('[{"type":"moving","text":"hi","opacity":5}]');
    expect(screen.getByRole('alert')).toHaveTextContent('Layer 1: opacity must be between');
    await user.click(screen.getByRole('button', { name: 'Form' }));
    expect(screen.getByLabelText('Layers (JSON)')).toBeInTheDocument();
    // The last valid value is kept.
    expect(latest).toEqual([]);
  });
});
