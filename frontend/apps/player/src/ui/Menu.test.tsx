import { fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Menu } from './Menu';

function Harness({ onPick }: { onPick: (rate: number) => void }) {
  const [open, setOpen] = useState<'settings' | 'speed' | null>(null);
  return (
    <div>
      <button type="button" aria-expanded={!!open} onClick={() => setOpen('settings')}>
        Settings
      </button>
      {open === 'settings' ? (
        <Menu
          key="settings"
          label="Settings"
          onClose={() => setOpen(null)}
          items={[
            { key: 'speed', label: 'Speed', value: 'Normal', onSelect: () => setOpen('speed') },
          ]}
        />
      ) : null}
      {open === 'speed' ? (
        <Menu
          key="speed"
          label="Playback speed"
          title="Speed"
          onBack={() => setOpen('settings')}
          onClose={() => setOpen(null)}
          items={[1, 1.5, 2].map((rate) => ({
            key: String(rate),
            label: `${rate}×`,
            selected: rate === 1,
            onSelect: () => {
              onPick(rate);
              setOpen(null);
            },
          }))}
        />
      ) : null}
    </div>
  );
}

describe('player menu keyboard', () => {
  it('takes focus, moves with the arrow keys, and gives focus back when it closes', async () => {
    const onPick = vi.fn();
    const { container } = render(<Harness onPick={onPick} />);
    const trigger = screen.getByRole('button', { name: 'Settings' });
    trigger.focus();
    fireEvent.click(trigger);

    const speed = screen.getByRole('menuitem', { name: /Speed/ });
    expect(speed).toHaveFocus();
    fireEvent.click(speed);

    // The submenu focuses the checked rate; Down moves on, End wraps to the last.
    expect(screen.getByRole('menuitemradio', { name: '1×' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowDown' });
    expect(screen.getByRole('menuitemradio', { name: '1.5×' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement as Element, { key: 'End' });
    expect(screen.getByRole('menuitemradio', { name: '2×' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement as Element, { key: 'Home' });
    expect(screen.getByRole('menuitem', { name: /Back to settings/ })).toHaveFocus();

    // jsdom has no layout, so colour contrast is checked in the browser (e2e), not here.
    const results = await axe.run(container, {
      runOnly: ['wcag2a', 'wcag2aa'],
      rules: { 'color-contrast': { enabled: false } },
    });
    expect(results.violations.map((v) => v.id)).toEqual([]);

    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowUp' });
    fireEvent.click(document.activeElement as Element);
    expect(onPick).toHaveBeenCalledWith(2);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('closes on Escape without the key reaching the player', () => {
    const outer = vi.fn();
    render(
      <div onKeyDown={outer}>
        <Harness onPick={vi.fn()} />
      </div>,
    );
    const trigger = screen.getByRole('button', { name: 'Settings' });
    trigger.focus();
    fireEvent.click(trigger);
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowDown' });
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(outer).not.toHaveBeenCalled();
  });
});
