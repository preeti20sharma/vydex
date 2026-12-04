import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ThemeRoot } from '../ThemeRoot';
import { brand } from '../brand';
import { renderTokensCss } from '../tokens';
import { Button } from './Button';
import { CodeBlock } from './CodeBlock';
import { ComparisonTable } from './ComparisonTable';
import { UsageMeter, usageLevel } from './Dashboard';
import { DataTable } from './DataTable';
import { FileDropzone, formatBytes, matchesAccept } from './FileDropzone';
import { SegmentedControl } from './SegmentedControl';
import { SliderNumberInput, clampToStep } from './SliderNumberInput';
import { StatTile, formatStat } from './StatTile';

const wrap = (ui: React.ReactNode) => render(<ThemeRoot>{ui}</ThemeRoot>);

describe('design tokens', () => {
  it('tokens.css is generated from tokens.ts (run `pnpm tokens` if this fails)', () => {
    // Vitest runs from the package root.
    const onDisk = readFileSync(resolve(process.cwd(), 'tokens.css'), 'utf8');
    expect(onDisk).toBe(renderTokensCss());
  });

  it('keeps the specified palette', () => {
    const css = renderTokensCss();
    expect(css).toContain('--primary: #0F766E;');
    expect(css).toContain('--primary: #14B8A6;');
    expect(css).toContain('--accent: #F59E0B;');
    expect(css).toContain('--danger: #FB7185;');
  });
});

describe('brand', () => {
  it('comes from the repo-root brand.json', () => {
    expect(brand.name).toBe('Vaultstream');
  });
});

describe('Button', () => {
  it('blocks clicks while loading', async () => {
    const onClick = vi.fn();
    wrap(
      <Button loading onClick={onClick}>
        Save
      </Button>,
    );
    const button = screen.getByRole('button', { name: /save/i });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(button).catch(() => {});
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('SliderNumberInput', () => {
  it('clamps and snaps to the step', () => {
    expect(clampToStep(250, 200, 25000, 100)).toBe(300);
    expect(clampToStep(99999, 200, 25000, 100)).toBe(25000);
    expect(clampToStep(-5, 0, 10, 0.1)).toBe(0);
    expect(clampToStep(0.30000000000000004, 0, 1, 0.1)).toBe(0.3);
    expect(clampToStep(Number.NaN, 5, 10, 1)).toBe(5);
  });

  it('keeps the number field and slider in sync', async () => {
    function Harness() {
      const [v, setV] = useState(2500);
      return (
        <SliderNumberInput
          label="Bitrate"
          unit="kbps"
          min={200}
          max={25000}
          step={100}
          value={v}
          onChange={setV}
        />
      );
    }
    wrap(<Harness />);
    const input = screen.getByLabelText('Bitrate', { selector: 'input[type="number"]' });
    await userEvent.clear(input);
    await userEvent.type(input, '99999{Enter}');
    expect(input).toHaveValue(25000);
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuenow', '25000');
  });
});

describe('UsageMeter', () => {
  it.each([
    [10, 100, 'ok'],
    [80, 100, 'warning'],
    [99, 100, 'warning'],
    [100, 100, 'exceeded'],
    [150, 100, 'exceeded'],
    [0, 0, 'ok'],
  ] as const)('%i of %i is %s', (used, total, level) => {
    expect(usageLevel(used, total)).toBe(level);
  });

  it('warns at the limit', () => {
    wrap(<UsageMeter label="Bandwidth" used={5} total={5} format={(n) => `${n} GB`} />);
    expect(screen.getByText(/limit reached/i)).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '5 GB of 5 GB used');
  });
});

describe('FileDropzone', () => {
  it('matches extensions and mime wildcards', () => {
    const srt = new File(['1'], 'captions.SRT', { type: '' });
    const mp4 = new File(['1'], 'a.mp4', { type: 'video/mp4' });
    expect(matchesAccept(srt, ['.srt', '.vtt'])).toBe(true);
    expect(matchesAccept(mp4, ['video/*'])).toBe(true);
    expect(matchesAccept(mp4, ['.srt'])).toBe(false);
    // Decimal units, like billing: 1 GB = 1000 MB.
    expect(formatBytes(1500)).toBe('1.5 KB');
    expect(formatBytes(5 * 10 ** 9)).toBe('5.0 GB');
    expect(formatBytes(10 ** 9)).toBe('1.0 GB');
    expect(formatBytes(999_600_000)).toBe('1.0 GB');
    expect(formatBytes(954_000_000)).toBe('954 MB');
    expect(formatBytes(400 * 10 ** 9)).toBe('400 GB');
  });

  it('splits accepted and rejected files', () => {
    const onFiles = vi.fn();
    wrap(<FileDropzone onFiles={onFiles} accept={['.vtt']} maxSize={10} />);
    const ok = new File(['WEBVTT'], 'ok.vtt');
    const big = new File(['x'.repeat(50)], 'big.vtt');
    const wrong = new File(['x'], 'movie.mp4', { type: 'video/mp4' });
    fireEvent.change(screen.getByTestId('file-input'), { target: { files: [ok, big, wrong] } });
    const [accepted, rejected] = onFiles.mock.calls[0]!;
    expect(accepted.map((f: File) => f.name)).toEqual(['ok.vtt']);
    expect(rejected.map((r: { reason: string }) => r.reason)).toEqual([
      'Larger than 10 B',
      'File type not supported',
    ]);
  });

  it('opens the picker from the keyboard', async () => {
    wrap(<FileDropzone onFiles={() => {}} />);
    const input = screen.getByTestId('file-input') as HTMLInputElement;
    const click = vi.spyOn(input, 'click');
    screen.getByRole('button').focus();
    await userEvent.keyboard('{Enter}');
    expect(click).toHaveBeenCalled();
  });
});

describe('CodeBlock', () => {
  it('switches language and copies the visible sample', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    wrap(
      <CodeBlock
        samples={[
          { label: 'cURL', language: 'bash', code: 'curl -X POST' },
          { label: 'Python', language: 'python', code: 'requests.post()' },
        ]}
      />,
    );
    await user.click(screen.getByRole('tab', { name: 'Python' }));
    expect(screen.getByRole('tab', { name: 'Python' })).toHaveAttribute('aria-selected', 'true');
    await user.click(screen.getByRole('button', { name: /copy python code/i }));
    expect(writeText).toHaveBeenCalledWith('requests.post()');
    expect(await screen.findByText('Copied')).toBeInTheDocument();
  });
});

describe('SegmentedControl', () => {
  it('never deselects the current value', async () => {
    const onChange = vi.fn();
    wrap(
      <SegmentedControl
        aria-label="Billing period"
        value="yearly"
        onChange={onChange}
        options={[
          { value: 'quarterly', label: 'Quarterly' },
          { value: 'yearly', label: 'Yearly' },
        ]}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Yearly' }));
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Quarterly' }));
    expect(onChange).toHaveBeenCalledWith('quarterly');
  });
});

describe('DataTable', () => {
  const columns = [{ key: 'name', header: 'Name', render: (r: { id: string }) => r.id }];

  it('renders the empty state', () => {
    wrap(
      <DataTable
        caption="Videos"
        columns={columns}
        rows={[]}
        getRowId={(r) => r.id}
        empty={{ title: 'No videos yet' }}
      />,
    );
    expect(screen.getByText('No videos yet')).toBeInTheDocument();
  });

  it('renders the error state with retry', async () => {
    const onRetry = vi.fn();
    wrap(
      <DataTable
        caption="Videos"
        columns={columns}
        rows={undefined}
        error
        onRetry={onRetry}
        getRowId={(r) => r.id}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('renders rows', () => {
    wrap(
      <DataTable
        caption="Videos"
        columns={columns}
        rows={[{ id: 'abc' }]}
        getRowId={(r) => r.id}
      />,
    );
    expect(screen.getByRole('table', { name: 'Videos' })).toBeInTheDocument();
    expect(screen.getByText('abc')).toBeInTheDocument();
  });
});

describe('ComparisonTable', () => {
  it('announces included and missing features', () => {
    wrap(
      <ComparisonTable
        caption="Plans"
        columns={[
          { key: 'a', label: 'A' },
          { key: 'b', label: 'B' },
        ]}
        sections={[
          {
            title: 'Security',
            rows: [
              { key: 'drm', label: 'DRM', tooltip: 'Widevine', values: { a: true, b: false } },
            ],
          },
        ]}
      />,
    );
    expect(screen.getByText('Included')).toBeInTheDocument();
    expect(screen.getByText('Not included')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'About DRM' })).toBeInTheDocument();
  });
});

describe('StatTile', () => {
  it('exposes the final value to assistive tech', () => {
    wrap(<StatTile label="Videos" value={2400000} compact suffix="+" countUp={false} />);
    expect(screen.getByText('2.4M+', { selector: '.sr-only' })).toBeInTheDocument();
    expect(formatStat(1234.5, { decimals: 1 })).toBe('1,234.5');
  });
});
