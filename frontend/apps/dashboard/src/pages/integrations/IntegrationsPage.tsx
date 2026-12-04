/**
 * Integrations: the WordPress plugin, Moodle and other LMSs, and the mobile SDK previews. One tab
 * each, kept in `?tab=` so links and reloads land on it. Everything here is instructions: nothing
 * is saved, and the API secret only ever appears as a placeholder.
 */
import Alert from '@mui/material/Alert';
import { Badge, BRAND_NAME, Card, CardHeader, CodeBlock, Tabs, TabPanel } from '@vaultstream/ui';
import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';

import { PageHeader } from '../../components/PageHeader';
import { DocsLink } from '../developers/shared';
import { wordpressCode } from '../videos/embedSnippets';
import {
  flutterCode,
  moodleWatchCode,
  reactNativeCode,
  serverModeCode,
  SHORTCODE_OPTIONS,
  SHORTCODES,
} from './snippets';

const TABS = [
  { value: 'wordpress', label: 'WordPress' },
  { value: 'lms', label: 'Moodle and LMS' },
  { value: 'react-native', label: 'React Native' },
  { value: 'flutter', label: 'Flutter' },
] as const;
type Tab = (typeof TABS)[number]['value'];

const ID = 'integrations';

function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="grid gap-3">
      {items.map((item, i) => (
        <li key={i} className="flex gap-3 text-sm text-text-muted">
          <span
            aria-hidden
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-bold text-primary"
          >
            {i + 1}
          </span>
          <span className="pt-1">{item}</span>
        </li>
      ))}
    </ol>
  );
}

function Code({ children }: { children: ReactNode }) {
  return <code className="rounded bg-bg px-1 py-0.5 font-mono text-xs text-text">{children}</code>;
}

// ----------------------------------------------------------------------------- WordPress

function WordPressTab() {
  return (
    <div className="grid max-w-4xl gap-6">
      <Card padding="md">
        <CardHeader
          title="Install the plugin"
          description={`The ${BRAND_NAME} Video plugin adds a shortcode and a block. Each page view gets a fresh one-time playback token (OTP) with the signed-in user's name and email as a watermark.`}
          action={<DocsLink page="wordpress">WordPress guide</DocsLink>}
        />
        <Steps
          items={[
            <>
              Get the plugin folder <Code>integrations/wordpress/vaultstream</Code> from your{' '}
              {BRAND_NAME} release, zip it so the zip holds <Code>vaultstream/vaultstream.php</Code>
              , and upload it under <strong>Plugins › Add New › Upload Plugin</strong>. Needs
              WordPress 6.3+ and PHP 8.1+.
            </>,
            <>
              Create an API key with the <strong>OTP creator</strong> permission in{' '}
              <Link className="font-semibold text-primary hover:underline" to="/developers">
                Developers
              </Link>
              .
            </>,
            <>
              In WordPress, open <strong>Settings › {BRAND_NAME}</strong> and paste the key. It is
              stored with autoload off, sent only from your server, and never shown again.
            </>,
            <>
              Add a shortcode to a post or lesson, or insert the <strong>{BRAND_NAME} video</strong>{' '}
              block and paste the video id.
            </>,
          ]}
        />
      </Card>

      <Card padding="md">
        <CardHeader title="Settings" description="What the plugin's settings page controls." />
        <dl className="grid gap-3 text-sm sm:grid-cols-[max-content_1fr] sm:gap-x-6">
          <dt className="font-semibold text-text">Get OTPs from</dt>
          <dd className="text-text-muted">
            The API directly with the stored key, or your own server endpoint if you'd rather keep
            the key off WordPress (sample below).
          </dd>
          <dt className="font-semibold text-text">Play only on this site</dt>
          <dd className="text-text-muted">
            Adds the site's domain to each OTP's whitelist, so a copied embed code doesn't play
            elsewhere.
          </dd>
          <dt className="font-semibold text-text">Watermark</dt>
          <dd className="text-text-muted">
            Shows the WordPress user's details as a moving watermark. Variables:{' '}
            <Code>{'{name}'}</Code> <Code>{'{email}'}</Code> <Code>{'{userId}'}</Code>{' '}
            <Code>{'{ip}'}</Code> <Code>{'{date}'}</Code>.
          </dd>
          <dt className="font-semibold text-text">Default player profile</dt>
          <dd className="text-text-muted">
            A profile id from{' '}
            <Link className="font-semibold text-primary hover:underline" to="/player-studio">
              Player studio
            </Link>
            ; a shortcode's <Code>player</Code> option overrides it.
          </dd>
          <dt className="font-semibold text-text">OTP lifetime</dt>
          <dd className="text-text-muted">
            How long a rendered page can start playback (default 300 seconds).
          </dd>
        </dl>
        <Alert severity="info" className="mt-4">
          OTPs are never cached: the plugin asks page-cache plugins to skip pages with a video. If
          your host caches at the edge, exclude those pages, because a cached OTP fails for every
          viewer after the first.
        </Alert>
      </Card>

      <Card padding="md">
        <CardHeader title="Shortcode examples" />
        <ul className="grid gap-3">
          {SHORTCODES.map((s) => (
            <li key={s.code} className="grid gap-1">
              <Code>{s.code}</Code>
              <span className="text-sm text-text-muted">{s.text}</span>
            </li>
          ))}
        </ul>
        <h4 className="mt-6 mb-2 text-sm font-semibold text-text">Options</h4>
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
          {SHORTCODE_OPTIONS.map((o) => (
            <div key={o.name} className="contents">
              <dt>
                <Code>{o.name}</Code>
              </dt>
              <dd className="text-text-muted">{o.text}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card padding="md">
        <CardHeader
          title="Advanced"
          description="Keep the API secret on your own server, or skip the plugin entirely."
        />
        <CodeBlock
          title="Your OTP endpoint, or a functions.php shortcode without the plugin"
          samples={[
            { label: 'Server mode endpoint', language: 'php', code: serverModeCode() },
            { label: 'functions.php', language: 'php', code: wordpressCode('VIDEO_ID') },
          ]}
        />
      </Card>
    </div>
  );
}

// ----------------------------------------------------------------------------- Moodle and LMS

function LmsTab() {
  return (
    <div className="grid max-w-4xl gap-6">
      <Card padding="md">
        <CardHeader
          title="WordPress-based LMSs"
          description="LearnDash, LifterLMS, Tutor LMS, Sensei and others render shortcodes and blocks in lessons."
          action={<DocsLink page="lms">LMS guide</DocsLink>}
        />
        <p className="text-sm text-text-muted">
          Install the WordPress plugin and add the shortcode or block to each lesson. The watermark
          uses the signed-in learner, and the site restriction keeps lessons from playing anywhere
          else.
        </p>
      </Card>

      <Card padding="md">
        <CardHeader
          title="Moodle"
          description="No Moodle plugin is needed: a URL resource opens a small watch page on your server, which mints the OTP."
        />
        <Steps
          items={[
            <>
              Host the watch page below on your server, with your API secret and a secret phrase in
              its environment.
            </>,
            <>
              In Moodle, open{' '}
              <strong>Site administration › Plugins › Activity modules › URL</strong>, set a{' '}
              <strong>Secret phrase</strong> (the same one), and allow URL variables.
            </>,
            <>
              In a course, add a <strong>URL</strong> resource pointing at{' '}
              <Code>https://your-server.example/watch.php?video=VIDEO_ID</Code>, display{' '}
              <strong>Embed</strong> or <strong>In pop-up</strong>.
            </>,
            <>
              Under <strong>URL variables</strong>, add <Code>uid</Code> = User id,{' '}
              <Code>name</Code> = User full name, <Code>email</Code> = User email and{' '}
              <Code>code</Code> = Encrypted code.
            </>,
          ]}
        />
        <div className="mt-4">
          <CodeBlock
            title="watch.php"
            samples={[{ label: 'PHP', language: 'php', code: moodleWatchCode() }]}
          />
        </div>
        <Alert severity="info" className="mt-4">
          The encrypted code proves the link came from your Moodle for this viewer's IP address, and
          the OTP binds to the first viewer who plays it. Learners behind a changing proxy may need
          to reopen the resource.
        </Alert>
      </Card>

      <Card padding="md">
        <CardHeader title="Other LMSs" />
        <ul className="grid list-disc gap-2 pl-5 text-sm text-text-muted">
          <li>
            <strong className="text-text">Canvas, Blackboard, D2L:</strong> link to a watch page on
            your server behind your single sign-on, built like the Moodle one. LTI support is
            planned.
          </li>
          <li>
            <strong className="text-text">Course platforms that only accept a static embed:</strong>{' '}
            don't paste an OTP iframe, because each OTP expires and binds to its first viewer. Link
            to a watch page on your own site instead.
          </li>
        </ul>
      </Card>
    </div>
  );
}

// ----------------------------------------------------------------------------- mobile SDKs

function SdkTab({
  name,
  install,
  code,
  language,
  folder,
}: {
  name: string;
  install: string;
  code: string;
  language: string;
  folder: string;
}) {
  return (
    <div className="grid max-w-4xl gap-6">
      <Alert severity="warning">
        Preview: the {name} SDK plays videos through the web player in a WebView. The native player
        and offline downloads have typed APIs but are not implemented yet; they report{' '}
        <strong>not implemented</strong>.
      </Alert>
      <Card padding="md">
        <CardHeader
          title={
            <span className="inline-flex items-center gap-2">
              {name} SDK <Badge tone="accent" label="Preview" />
            </span>
          }
          description={`Same OTP flow, player profile, theme, watermark and security checks as a web embed.`}
          action={<DocsLink page="mobileSdks">Mobile SDK guide</DocsLink>}
        />
        <Steps
          items={[
            <>
              Add the package from <Code>{folder}</Code> in your {BRAND_NAME} release: {install}
            </>,
            <>
              Your server mints <Code>otp</Code> and <Code>playbackInfo</Code> exactly as for the
              web. Never ship the API secret in an app.
            </>,
            <>
              Pass a <Code>player</Code> profile id from{' '}
              <Link className="font-semibold text-primary hover:underline" to="/player-studio">
                Player studio
              </Link>{' '}
              so the app matches your web player.
            </>,
            <>
              Optional: send Play Integrity or App Attest verdicts with the integrity hook. They are
              recorded as <strong>unverified</strong> security events until verification is switched
              on.
            </>,
          ]}
        />
        <div className="mt-4">
          <CodeBlock samples={[{ label: name, language, code }]} />
        </div>
      </Card>
      <Card padding="md">
        <CardHeader title="What works in the preview" />
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
          <dt className="font-semibold text-text">WebView player</dt>
          <dd className="text-text-muted">
            Yes: events and commands mirror <Code>player.js</Code>.
          </dd>
          <dt className="font-semibold text-text">Native player</dt>
          <dd className="text-text-muted">Typed API only (not implemented).</dd>
          <dt className="font-semibold text-text">Offline downloads</dt>
          <dd className="text-text-muted">
            Typed API only (not implemented). Offline needs a DRM provider with persistent licenses;
            see the <DocsLink page="drm">DRM guide</DocsLink>.
          </dd>
          <dt className="font-semibold text-text">App integrity</dt>
          <dd className="text-text-muted">Verdicts are recorded, not verified yet.</dd>
        </dl>
      </Card>
    </div>
  );
}

export function IntegrationsPage() {
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const tab: Tab = TABS.some((t) => t.value === requested) ? (requested as Tab) : 'wordpress';

  return (
    <div>
      <PageHeader
        title="Integrations"
        lede={`Put ${BRAND_NAME} videos in WordPress, Moodle and other LMSs, and in mobile apps.`}
      />
      <Tabs
        aria-label="Integrations"
        idPrefix={ID}
        items={TABS.map((t) => ({
          value: t.value,
          label:
            t.value === 'react-native' || t.value === 'flutter' ? (
              <span className="inline-flex items-center gap-1.5">
                {t.label} <Badge tone="accent" label="Preview" />
              </span>
            ) : (
              t.label
            ),
        }))}
        value={tab}
        onChange={(value) => setParams({ tab: value }, { replace: true })}
      />
      <TabPanel idPrefix={ID} value="wordpress" current={tab}>
        <WordPressTab />
      </TabPanel>
      <TabPanel idPrefix={ID} value="lms" current={tab}>
        <LmsTab />
      </TabPanel>
      <TabPanel idPrefix={ID} value="react-native" current={tab}>
        <SdkTab
          name="React Native"
          folder="frontend/packages/mobile-sdk-react-native"
          install="install react-native-webview, then add the package (pnpm pack makes a tarball)."
          language="tsx"
          code={reactNativeCode()}
        />
      </TabPanel>
      <TabPanel idPrefix={ID} value="flutter" current={tab}>
        <SdkTab
          name="Flutter"
          folder="sdks/flutter/vaultstream_player"
          install="add it to pubspec.yaml as a git or path dependency."
          language="dart"
          code={flutterCode()}
        />
      </TabPanel>
    </div>
  );
}
