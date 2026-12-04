# Accessibility

Vaultstream targets **WCAG 2.1 level AA** on the marketing site, the dashboard and the embedded
player. This page records how that is checked, what the last audit found and fixed, and what is
still open.

## How it is checked

| Layer | Tool | Where | Runs in |
| --- | --- | --- | --- |
| Rendered pages, light and dark | axe-core via `@axe-core/playwright`, tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` | `frontend/e2e/tests/a11y.spec.ts` | `pnpm --filter @vaultstream/e2e e2e` (CI job `e2e`) |
| Keyboard operation | Playwright, keyboard only | `frontend/e2e/tests/keyboard.spec.ts`, the demo test in `frontend/e2e/tests/player.spec.ts` | same |
| Components (jsdom) | axe-core; `color-contrast` is off because jsdom does no layout | `apps/dashboard/src/app/a11y.test.tsx` (sign-in, sign-up, password reset), `apps/player/src/ui/Menu.test.tsx` | `pnpm test` |

Each page is checked at desktop size (Desktop Chrome) and phone size (Pixel 7). Dark mode is
checked by emulating `prefers-color-scheme: dark`. The dashboard and site both follow the system
setting by default. A failing axe check attaches the full JSON report (`axe-<page>.json`) to the
Playwright HTML report.

Run them locally (the dev servers start on their own if they are not already up):

```bash
cd frontend
pnpm --filter @vaultstream/e2e exec playwright test a11y keyboard
```

## Results (last audit: 2026-12-04)

✅ means axe reported no WCAG A/AA violations after the fixes below.

| Page | Light, desktop | Light, phone | Dark, desktop | Dark, phone |
| --- | --- | --- | --- | --- |
| Site: home `/` | ✅ | ✅ | ✅ | ✅ |
| Site: pricing `/pricing/` | ✅ | ✅ | ✅ | ✅ |
| Site: tool `/tools/vod-bandwidth-calculator/` | ✅ | ✅ | ✅ | ✅ |
| Dashboard: overview | ✅ | ✅ | ✅ | ✅ |
| Dashboard: videos | ✅ | ✅ | ✅ | ✅ |
| Dashboard: player studio | ✅ | ✅ | ✅ | ✅ |
| Dashboard: billing | ✅ | ✅ | ✅ | ✅ |
| Player: demo, before and while playing | ✅ | ✅ | n/a | n/a |

The player has one built-in dark skin; customers set its colours in Player studio. It is checked
once per screen size.

### Found and fixed

| Page and theme | Rule | Problem | Fix |
| --- | --- | --- | --- |
| Site home, all | `aria-prohibited-attr` | Metric tiles put `aria-label` on a plain `div` | The final figure is in a `sr-only` span and the count-up animation is `aria-hidden` (`packages/ui` `StatTile`) |
| Site home, all | `label-content-name-mismatch` (2.5.3) | The logo link's name did not contain its visible text | Named "Vaultstream home"; the icon-only logo has `role="img"` |
| Site home, all | `label-content-name-mismatch` | The player mock's quality button showed "HD", but its name was "Change quality" | Named "Quality HD (Auto). Change quality" |
| Site home, all | `scrollable-region-focusable` (2.1.1) | The testimonial rail scrolled but could not be reached with the keyboard | Focusable, labelled, with a focus ring |
| Site home, phone | `scrollable-region-focusable` | The score table scrolled sideways without keyboard access | The wrapper is a labelled, focusable region |
| Site home, phone | Reflow (1.4.10), found by the e2e click test | The logo marquee made the page 1660px wide on a 412px screen | The marquee section is `w-full`, so it clips its track |
| Dashboard, all pages | `label-content-name-mismatch` | The sidebar logo link and the account button ("DD") | "Vaultstream overview"; "Account menu, DD". axe drops text in brackets, so a comma is used |
| Dashboard videos, all | `label-content-name-mismatch`, duplicate tab stop | Each card had a poster button and a title button for the same action | The poster is a mouse-only shortcut (`tabIndex=-1`, `aria-hidden`); the title button is the control |
| Dashboard, light | `color-contrast` (1.4.3) | Warning text "85 GB left" (#F59E0B on white, 2.1:1) | New `--color-*-strong` text tokens: success #047857, warning #92400E, danger #BE123C (light); #34D399, #FBBF24, #FB7185 (dark) |
| Dashboard and site, light | `color-contrast` | Soft success, warning and danger badges | Badge text uses the `-strong` tokens |
| Dashboard player studio, light and dark | `color-contrast` | The "Default" primary chip | Text uses `--primary-hover` |
| Dashboard and site, all | `color-contrast` | Other `text-success`, `text-warning` and `text-danger` text in about 20 components (upload panel, analytics, webhooks, polls, sessions, piracy, security, subtitles, site forms and tools) | Moved to the `-strong` tokens |

### Keyboard fixes

- **Dashboard menus** (account menu and every `DropdownMenu`). The non-interactive header row took
  the initial focus. Now the first item takes it, the arrow keys move, and Escape closes the menu and
  returns focus to the trigger. The header row is `MenuHeader` in `packages/ui`.
- **Player menus** (settings, speed, quality, captions) follow the WAI-ARIA menu pattern:
  - Opening a menu focuses the checked row, or the first row if none is checked.
  - Up, Down, Home and End move between rows.
  - Left goes back to the settings menu.
  - Escape closes the menu without also leaving fullscreen.
  - Focus returns to the button that opened the menu.
  - Focused rows show a visible outline.
- **Invoice dialog.** After "Cancel invoice", the button went away and focus fell to the page
  body, so Escape no longer closed the dialog. Focus now moves to the new invoice status, which
  is announced.
- **Shell.** Tested and working:
  - The skip link is the first Tab stop.
  - The phone navigation drawer opens from the keyboard and closes with Escape.
  - Controls show visible focus rings (2.4.7).

## Known issues

- **Meter fills** (bandwidth and storage bars) use the amber warning fill (#F59E0B). On a light
  surface this is under the 3:1 non-text contrast of 1.4.11. The figures next to each bar carry
  the same information as text, so no information is lost. axe does not flag it.
- **Logo marquee** on the home page moves on its own. It pauses on hover and stops under
  `prefers-reduced-motion`, but it has no pause button (2.2.2).
- **jsdom component tests** skip colour contrast. Contrast is checked only by the browser specs.
- **Upload-to-playback flow** (`pipeline.spec.ts`) needs the Docker Compose stack, FFmpeg and Shaka
  Packager. It runs in CI and skips elsewhere.
- **Pages not yet covered by axe:**
  - dashboard: analytics, piracy, live, developers and settings;
  - site: the solutions pages and the other tools.

  They share the same components and tokens, but they need their own audit.
