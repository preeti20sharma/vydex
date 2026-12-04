'use client';

import { SegmentedControl, SliderNumberInput } from '@vaultstream/ui';
import NextLink from 'next/link';
import { useId, useState } from 'react';

import { pickPlan, type RecommendCandidate } from '@/lib/recommend';
import {
  formatGB,
  formatKbps,
  formatMB,
  formatMbps,
  liveBandwidth,
  presetForBitrate,
  RESOLUTION_PRESETS,
  vodBandwidth,
  type ResolutionId,
} from '@/lib/tools/bandwidth';

import { Panel, ResultTile } from './parts';

export interface PlanHint extends RecommendCandidate {
  name: string;
}

const hours = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
};

const count = (n: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(n);

/**
 * VOD and live bandwidth calculators. Resolution presets set the bitrate; every input is a slider
 * paired with a number field. Results update as you type.
 */
export function BandwidthCalculator({
  mode,
  plans,
  pricingPath,
}: {
  mode: 'vod' | 'live';
  /** Plans for the "fits" hint, smallest first, with the limit the calculator compares against. */
  plans: PlanHint[];
  pricingPath: string;
}) {
  const id = useId();
  const [bitrate, setBitrate] = useState(5000);
  const [audience, setAudience] = useState(mode === 'vod' ? 1000 : 500);
  const [minutes, setMinutes] = useState(mode === 'vod' ? 30 : 60);

  const preset = presetForBitrate(bitrate);
  const vod = vodBandwidth({ bitrateKbps: bitrate, viewers: audience, minutes });
  const live = liveBandwidth({
    bitrateKbps: bitrate,
    concurrentViewers: audience,
    durationMinutes: minutes,
  });
  const total = mode === 'vod' ? vod.totalGB : live.totalGB;
  const plan = plans.length ? pickPlan(plans, mode === 'vod' ? total : audience) : null;

  return (
    <div className="flex flex-col gap-6">
      <Panel title="Your video" titleId={`${id}-inputs`}>
        <div className="flex flex-col gap-7">
          <div>
            <p id={`${id}-preset`} className="mb-2 text-sm font-semibold text-text">
              Resolution preset
            </p>
            <div className="overflow-x-auto pb-1">
              <SegmentedControl<ResolutionId | 'custom'>
                aria-label="Resolution preset"
                size="sm"
                value={preset?.id ?? 'custom'}
                onChange={(v) => {
                  const p = RESOLUTION_PRESETS.find((x) => x.id === v);
                  if (p) setBitrate(p.kbps);
                }}
                options={RESOLUTION_PRESETS.map((p) => ({ value: p.id, label: p.label }))}
              />
            </div>
            <p className="mt-2 text-xs text-text-muted" aria-live="polite">
              {preset
                ? `${preset.label} at a typical ${formatKbps(preset.kbps)}.`
                : `Custom bitrate of ${formatKbps(bitrate)}.`}
            </p>
          </div>

          <SliderNumberInput
            label="Video bitrate"
            unit="kbps"
            value={bitrate}
            onChange={setBitrate}
            min={200}
            max={25000}
            step={100}
            formatValue={formatKbps}
            helperText="Average bitrate of the rendition viewers watch. Presets set this for you."
          />
          <SliderNumberInput
            label={mode === 'vod' ? 'Viewers' : 'Concurrent viewers'}
            value={audience}
            onChange={setAudience}
            min={1}
            max={100000}
            step={1}
            formatValue={count}
            helperText={
              mode === 'vod'
                ? 'People who watch in the period you are planning for, for example a month.'
                : 'The most people you expect to be watching at the same moment.'
            }
          />
          <SliderNumberInput
            label={mode === 'vod' ? 'Minutes watched per viewer' : 'Stream length'}
            unit="min"
            value={minutes}
            onChange={setMinutes}
            min={1}
            max={mode === 'vod' ? 1200 : 720}
            step={1}
            formatValue={hours}
            helperText={
              mode === 'vod'
                ? 'Average viewing time per person across all your videos.'
                : 'How long you will be live, in minutes.'
            }
          />
        </div>
      </Panel>

      <Panel title="Estimate" titleId={`${id}-results`}>
        <dl
          className="grid gap-3 sm:grid-cols-3"
          aria-labelledby={`${id}-results`}
          aria-live="polite"
        >
          <ResultTile
            label="Per viewer"
            value={formatMB(vod.perViewerMB)}
            detail={`${formatKbps(bitrate)} for ${hours(minutes)}`}
          />
          <ResultTile
            emphasis
            label={mode === 'vod' ? 'Total bandwidth' : 'Total for the stream'}
            value={formatGB(total)}
            detail={`${count(audience)} ${mode === 'vod' ? 'viewers' : 'concurrent viewers'}`}
          />
          {mode === 'vod' ? (
            <ResultTile
              label="Watch time"
              value={`${count(vod.watchHours)} h`}
              detail="Hours of video delivered"
            />
          ) : (
            <ResultTile
              label="Peak delivery rate"
              value={formatMbps(live.peakMbps)}
              detail="Bitrate × concurrent viewers"
            />
          )}
        </dl>

        {plan ? (
          <p className="mt-5 text-sm text-text-muted">
            {plan.custom ? (
              <>
                That is more than our listed plans cover. The{' '}
                <strong className="text-text">{plan.name}</strong> plan is sized to your audience.
              </>
            ) : (
              <>
                {mode === 'vod' ? 'At this monthly usage, the ' : 'For this audience, the '}
                <strong className="text-text">{plan.name}</strong> plan is the smallest that fits.
              </>
            )}{' '}
            <NextLink href={pricingPath} className="font-semibold text-primary hover:underline">
              Compare plans
            </NextLink>
          </p>
        ) : null}

        <div className="mt-5 rounded-xl border border-border bg-bg p-4 text-sm text-text-muted">
          <p className="font-semibold text-text">Assumptions</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>
              Per-viewer MB = bitrate (kbps) × minutes × 60 ÷ 8 ÷ 1,000. Total GB = per-viewer MB ×{' '}
              {mode === 'vod' ? 'viewers' : 'concurrent viewers'} ÷ 1,000.
            </li>
            <li>Decimal units: 1 GB is 1,000 MB, the way hosting plans and CDNs bill.</li>
            <li>
              {mode === 'vod'
                ? 'Every viewer watches at the chosen bitrate. Adaptive streaming usually delivers less on phones and slow networks.'
                : 'Every concurrent viewer watches the whole stream at the chosen bitrate, with no one joining late or leaving early.'}
            </li>
            <li>Audio, captions and a few percent of protocol overhead are not included.</li>
          </ul>
        </div>
      </Panel>
    </div>
  );
}
