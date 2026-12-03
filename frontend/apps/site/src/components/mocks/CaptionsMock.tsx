'use client';

import ClosedCaptionRounded from '@mui/icons-material/ClosedCaptionRounded';
import { useState } from 'react';

import { MockWindow, useTicker, VideoScene } from './parts';

const TRACKS = {
  English: [
    'Each viewer gets a licence that expires in minutes.',
    'Your name stays on screen while you watch.',
  ],
  Español: [
    'Cada espectador recibe una licencia que caduca en minutos.',
    'Tu nombre permanece en pantalla mientras ves.',
  ],
  Français: [
    'Chaque spectateur reçoit une licence qui expire en quelques minutes.',
    'Votre nom reste à l’écran pendant la lecture.',
  ],
  Deutsch: [
    'Jeder Zuschauer erhält eine Lizenz, die nach Minuten abläuft.',
    'Ihr Name bleibt beim Ansehen sichtbar.',
  ],
  हिन्दी: [
    'हर दर्शक को कुछ मिनटों में समाप्त होने वाला लाइसेंस मिलता है।',
    'देखते समय आपका नाम स्क्रीन पर रहता है।',
  ],
  Off: ['', ''],
} as const;
type Lang = keyof typeof TRACKS;

/** Caption language menu that switches the caption line on a mock player. */
export function CaptionsMock() {
  const [lang, setLang] = useState<Lang>('English');
  const line = TRACKS[lang][useTicker(3500) % 2];
  return (
    <MockWindow title="Captions · 5 languages">
      <div className="grid md:grid-cols-[1.4fr_1fr]">
        <div className="relative aspect-video bg-ink">
          <VideoScene />
          {line ? (
            <p className="absolute inset-x-6 bottom-5 m-0 text-center">
              <span
                lang={lang === 'हिन्दी' ? 'hi' : undefined}
                className="rounded-md bg-black/70 px-2 py-1 text-sm leading-relaxed text-white [box-decoration-break:clone]"
              >
                {line}
              </span>
            </p>
          ) : null}
        </div>
        <fieldset className="m-0 flex flex-col gap-1 border-0 p-3">
          <legend className="mb-2 flex items-center gap-2 px-2 text-sm font-semibold text-text">
            <ClosedCaptionRounded fontSize="small" className="text-primary" aria-hidden /> Subtitles
          </legend>
          {(Object.keys(TRACKS) as Lang[]).map((l) => (
            <label
              key={l}
              className={`flex cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-sm ${
                l === lang
                  ? 'bg-primary-soft font-semibold text-primary'
                  : 'text-text hover:bg-primary-soft/60'
              }`}
            >
              <span>{l}</span>
              <input
                type="radio"
                name="caption-lang"
                className="accent-[var(--primary)]"
                checked={l === lang}
                onChange={() => setLang(l)}
              />
            </label>
          ))}
          <p className="mt-2 px-2 text-xs text-text-muted">
            English generated with AI captions; others uploaded as WebVTT.
          </p>
        </fieldset>
      </div>
    </MockWindow>
  );
}
