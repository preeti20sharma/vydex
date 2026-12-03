import type { Meta, StoryObj } from '@storybook/react';
import { useState } from 'react';

import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { CodeBlock } from '../components/CodeBlock';
import { KpiSparklineCard, Stepper, UsageMeter } from '../components/Dashboard';
import { DataTable } from '../components/DataTable';
import { FileDropzone, formatBytes } from '../components/FileDropzone';
import { SliderNumberInput } from '../components/SliderNumberInput';
import { EmptyState, ErrorState, SkeletonCard, SkeletonText } from '../components/States';

const meta: Meta = { title: 'Components/Data', tags: ['autodocs'] };
export default meta;

const GB = 1024 ** 3;

interface Suspect {
  userId: string;
  blocked: number;
  reason: string;
  score: number;
  priority: 'High' | 'Medium' | 'Low';
}
const suspects: Suspect[] = [
  {
    userId: 'learner-1042',
    blocked: 14,
    reason: 'Concurrent sessions from 4 countries',
    score: 92,
    priority: 'High',
  },
  { userId: 'learner-0381', blocked: 5, reason: 'Headless browser', score: 61, priority: 'Medium' },
  {
    userId: 'learner-2210',
    blocked: 1,
    reason: 'Non-whitelisted domain',
    score: 18,
    priority: 'Low',
  },
];
const tone = { High: 'danger', Medium: 'warning', Low: 'neutral' } as const;

export const Table: StoryObj<{ state: 'populated' | 'loading' | 'empty' | 'error' }> = {
  args: { state: 'populated' },
  argTypes: {
    state: { control: 'inline-radio', options: ['populated', 'loading', 'empty', 'error'] },
  },
  render: ({ state }) => (
    <DataTable
      caption="Users with blocked sessions"
      loading={state === 'loading'}
      error={state === 'error'}
      onRetry={() => {}}
      rows={state === 'empty' ? [] : state === 'loading' ? undefined : suspects}
      getRowId={(r) => r.userId}
      empty={{ title: 'No piracy attempts', description: 'Blocked sessions will show up here.' }}
      columns={[
        {
          key: 'user',
          header: 'User ID',
          render: (r) => <span className="font-mono text-xs">{r.userId}</span>,
        },
        { key: 'blocked', header: 'Blocked sessions', align: 'right', render: (r) => r.blocked },
        { key: 'reason', header: 'Reason', render: (r) => r.reason },
        { key: 'score', header: 'Severity', align: 'right', render: (r) => r.score },
        {
          key: 'priority',
          header: 'Priority',
          render: (r) => <Badge tone={tone[r.priority]} label={r.priority} />,
        },
      ]}
    />
  ),
};

export const States: StoryObj = {
  render: () => (
    <div className="grid gap-6 md:grid-cols-3">
      <EmptyState
        title="No videos yet"
        description="Upload your first video to get an embed code."
        action={<Button>Upload video</Button>}
      />
      <ErrorState onRetry={() => {}} />
      <div className="flex flex-col gap-4">
        <SkeletonCard />
        <SkeletonText />
      </div>
    </div>
  ),
};

export const SliderAndNumber: StoryObj = {
  render: function Render() {
    const [bitrate, setBitrate] = useState(2500);
    const [viewers, setViewers] = useState(1000);
    return (
      <div className="flex max-w-lg flex-col gap-8">
        <SliderNumberInput
          label="Bitrate"
          unit="kbps"
          min={200}
          max={25000}
          step={100}
          value={bitrate}
          onChange={setBitrate}
          helperText="1080p is about 5,000 kbps."
        />
        <SliderNumberInput
          label="Viewers"
          min={1}
          max={100000}
          value={viewers}
          onChange={setViewers}
        />
      </div>
    );
  },
};

export const Dropzone: StoryObj = {
  render: function Render() {
    const [log, setLog] = useState<string[]>([]);
    return (
      <div className="max-w-xl">
        <FileDropzone
          accept={['.srt', '.vtt']}
          maxSize={2 * 1024 * 1024}
          hint="SRT or VTT, up to 2 MB"
          title="Drop subtitle files or click to browse"
          onFiles={(ok, bad) =>
            setLog([
              ...ok.map((f) => `Accepted ${f.name} (${formatBytes(f.size)})`),
              ...bad.map((r) => `Rejected ${r.file.name}: ${r.reason}`),
            ])
          }
        />
        <ul className="mt-3 text-sm text-text-muted">
          {log.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </div>
    );
  },
};

export const Code: StoryObj = {
  render: () => (
    <div className="max-w-2xl">
      <CodeBlock
        title="Request an OTP"
        storageKey="vs-code-lang"
        samples={[
          {
            label: 'cURL',
            language: 'bash',
            code: `curl -X POST https://api.example.com/v1/videos/VIDEO_ID/otp \\
  -H "Authorization: Apisecret $API_SECRET" \\
  -H "Content-Type: application/json" \\
  -d '{"ttl": 300, "userId": "learner-123"}'`,
          },
          {
            label: 'Python',
            language: 'python',
            code: `import os, requests

resp = requests.post(
    "https://api.example.com/v1/videos/VIDEO_ID/otp",
    headers={"Authorization": f"Apisecret {os.environ['API_SECRET']}"},
    json={"ttl": 300, "userId": "learner-123"},
    timeout=10,
)
otp = resp.json()`,
          },
          {
            label: 'Node',
            language: 'javascript',
            code: `const res = await fetch('https://api.example.com/v1/videos/VIDEO_ID/otp', {
  method: 'POST',
  headers: { Authorization: \`Apisecret \${process.env.API_SECRET}\`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ ttl: 300, userId: 'learner-123' }),
});
const { otp, playbackInfo } = await res.json();`,
          },
        ]}
      />
    </div>
  ),
};

export const DashboardWidgets: StoryObj = {
  render: () => (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 md:grid-cols-3">
        <KpiSparklineCard
          label="Views"
          value="12,480"
          delta={8.4}
          series={[3, 4, 3.5, 5, 6, 5.5, 7, 8]}
        />
        <KpiSparklineCard
          label="Piracy attempts blocked"
          value="37"
          delta={12}
          higherIsBetter={false}
          series={[1, 2, 1, 3, 2, 4, 5, 4]}
        />
        <KpiSparklineCard
          label="Watch hours"
          value="1,902"
          delta={-3.2}
          series={[8, 7, 7.5, 6, 6.5, 6, 5.8, 5.5]}
          sample
        />
      </div>
      <div className="grid max-w-xl gap-5">
        <UsageMeter
          label="Bandwidth"
          used={2.1 * GB}
          total={5 * GB}
          format={formatBytes}
          caption="Valid until 2 Jan 2027"
        />
        <UsageMeter label="Storage" used={4.3 * GB} total={5 * GB} format={formatBytes} />
        <UsageMeter label="Live input hours" used={4} total={4} format={(n) => `${n} h`} />
      </div>
      <Stepper
        activeStep={2}
        completed={[0, 1]}
        steps={[
          { label: 'Upload a video' },
          { label: 'Embed it', description: 'Copy the iframe' },
          { label: 'Whitelist your domain' },
          { label: 'Create an API key', description: 'For OTPs from your server' },
        ]}
      />
    </div>
  ),
};
