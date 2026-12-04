/**
 * Support: open a ticket (stored, and emailed to the support team), follow the organization's
 * tickets, troubleshooting guides for playback and uploads, the tutorial library (docs site) and
 * "book a demo". `?ticket=<id>` opens a ticket, as linked from the emails.
 */
import { zodResolver } from '@hookform/resolvers/zod';
import CalendarMonthRounded from '@mui/icons-material/CalendarMonthRounded';
import MailOutlineRounded from '@mui/icons-material/MailOutlineRounded';
import MenuBookRounded from '@mui/icons-material/MenuBookRounded';
import SupportAgentRounded from '@mui/icons-material/SupportAgentRounded';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import {
  Accordion,
  Badge,
  Button,
  Card,
  CardHeader,
  DataTable,
  Drawer,
  ErrorState,
  SkeletonText,
  useToast,
  type Column,
} from '@vaultstream/ui';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router';
import { z } from 'zod';

import { FormAlert } from '../../components/FormAlert';
import { ExternalButton } from '../../components/ExternalButton';
import { PageHeader } from '../../components/PageHeader';
import { ApiError } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { docsUrl } from '../../lib/links';
import {
  TICKET_STATUS,
  useOpenTicket,
  useReply,
  useResolve,
  useSupportInfo,
  useTicket,
  useTickets,
  type NewTicket,
  type SupportInfo,
  type Ticket,
} from '../../lib/support';
import { PLAYBACK_GUIDES, TUTORIALS, UPLOAD_GUIDES, type Guide } from './content';

const CATEGORIES = ['playback', 'upload', 'live', 'billing', 'api', 'account', 'other'] as const;
const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;

const ticketSchema = z.object({
  subject: z.string().trim().min(4, 'Use at least 4 characters.').max(200),
  category: z.enum(CATEGORIES),
  priority: z.enum(PRIORITIES),
  message: z.string().trim().min(10, 'Tell us a little more (at least 10 characters).').max(10000),
  video_id: z.string().trim().max(64),
});
type TicketInput = z.infer<typeof ticketSchema>;

function TicketForm({ info, onCreated }: { info?: SupportInfo; onCreated: (id: number) => void }) {
  const toast = useToast();
  const open = useOpenTicket();
  const form = useForm<TicketInput>({
    resolver: zodResolver(ticketSchema),
    mode: 'onTouched',
    defaultValues: {
      subject: '',
      category: 'playback',
      priority: 'normal',
      message: '',
      video_id: '',
    },
  });
  const { errors } = form.formState;
  const general =
    open.error instanceof ApiError && !Object.keys(open.error.fieldErrors()).length
      ? [open.error.message]
      : [];
  const label = (list: SupportInfo['categories'] | undefined, value: string) =>
    list?.find((c) => c.value === value)?.label ?? value.charAt(0).toUpperCase() + value.slice(1);

  return (
    <Card>
      <CardHeader
        title="Open a ticket"
        description="Our team replies by email and here. You get a copy of your request."
      />
      <form
        noValidate
        className="grid gap-4"
        onSubmit={form.handleSubmit((values) =>
          open.mutate(values as NewTicket, {
            onSuccess: (ticket) => {
              toast.success(`Ticket #${ticket.id} opened. We emailed you a copy.`);
              form.reset();
              onCreated(ticket.id);
            },
            onError: (error) => {
              if (error instanceof ApiError)
                for (const [field, message] of Object.entries(error.fieldErrors()))
                  form.setError(field as keyof TicketInput, { message });
            },
          }),
        )}
      >
        <FormAlert messages={general} />
        <TextField
          label="Subject"
          {...form.register('subject')}
          error={!!errors.subject}
          helperText={errors.subject?.message}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Controller
            control={form.control}
            name="category"
            render={({ field }) => (
              <TextField select label="Topic" {...field}>
                {CATEGORIES.map((c) => (
                  <MenuItem key={c} value={c}>
                    {label(info?.categories, c)}
                  </MenuItem>
                ))}
              </TextField>
            )}
          />
          <Controller
            control={form.control}
            name="priority"
            render={({ field }) => (
              <TextField select label="Priority" {...field}>
                {PRIORITIES.map((p) => (
                  <MenuItem key={p} value={p}>
                    {label(info?.priorities, p)}
                  </MenuItem>
                ))}
              </TextField>
            )}
          />
        </div>
        <TextField
          label="What happened?"
          multiline
          minRows={4}
          {...form.register('message')}
          error={!!errors.message}
          helperText={
            errors.message?.message ??
            'Steps to reproduce, the browser or device, and what you expected.'
          }
        />
        <TextField
          label="Video ID (optional)"
          {...form.register('video_id')}
          error={!!errors.video_id}
          helperText={errors.video_id?.message}
        />
        <div>
          <Button type="submit" loading={open.isPending} startIcon={<SupportAgentRounded />}>
            Send to support
          </Button>
        </div>
      </form>
    </Card>
  );
}

function TicketDrawer({ id, onClose }: { id: number | null; onClose: () => void }) {
  const ticket = useTicket(id);
  const reply = useReply(id ?? 0);
  const resolve = useResolve(id ?? 0);
  const [message, setMessage] = useState('');
  const data = ticket.data;
  return (
    <Drawer
      open={id !== null}
      onClose={() => {
        setMessage('');
        reply.reset();
        onClose();
      }}
      title={data ? `#${data.id} ${data.subject}` : 'Ticket'}
      description={
        data ? `${TICKET_STATUS[data.status].label} · opened by ${data.requester}` : undefined
      }
      width={520}
    >
      {ticket.isPending ? (
        <SkeletonText lines={6} />
      ) : ticket.isError || !data ? (
        <ErrorState onRetry={() => void ticket.refetch()} />
      ) : (
        <div className="grid gap-4">
          <ol className="grid gap-3" aria-label="Conversation">
            {data.messages.map((m) => (
              <li
                key={m.id}
                className={`rounded-xl p-3 text-sm ${m.is_staff ? 'bg-primary-soft' : 'border border-border'}`}
              >
                <p className="mb-1 text-xs text-text-muted">
                  <span className="font-semibold text-text">{m.author}</span> ·{' '}
                  {formatDateTime(m.created_at)}
                </p>
                <p className="whitespace-pre-wrap text-text">{m.body}</p>
              </li>
            ))}
          </ol>
          <FormAlert messages={reply.error instanceof ApiError ? [reply.error.message] : []} />
          <TextField
            label="Reply"
            multiline
            minRows={3}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={!message.trim()}
              loading={reply.isPending}
              onClick={() => reply.mutate(message, { onSuccess: () => setMessage('') })}
            >
              Send reply
            </Button>
            {data.status !== 'resolved' ? (
              <Button variant="ghost" loading={resolve.isPending} onClick={() => resolve.mutate()}>
                Mark resolved
              </Button>
            ) : null}
          </div>
        </div>
      )}
    </Drawer>
  );
}

function GuideList({ guides }: { guides: Guide[] }) {
  return (
    <Accordion
      items={guides.map((g) => ({
        id: g.id,
        title: g.title,
        content: (
          <div className="text-sm text-text">
            <ol className="list-decimal space-y-1 pl-5">
              {g.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            {g.docs ? (
              <a
                href={docsUrl(g.docs)}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-block font-semibold text-primary hover:underline"
              >
                Read the guide
              </a>
            ) : null}
          </div>
        ),
      }))}
    />
  );
}

function DemoCard({ info }: { info?: SupportInfo }) {
  const calendar = info?.demo_calendar_url;
  const href = calendar || (info ? `${info.contact_url}?topic=demo` : undefined);
  return (
    <Card>
      <CardHeader
        title="Book a demo"
        description="A 30-minute walkthrough with our team: security setup, the API and your questions."
      />
      <ExternalButton
        variant="outline"
        startIcon={<CalendarMonthRounded />}
        href={href}
        disabled={!href}
      >
        {calendar ? 'Pick a time' : 'Request a demo'}
      </ExternalButton>
      {info ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-text-muted">
          <MailOutlineRounded fontSize="small" aria-hidden />
          Or email{' '}
          <a className="font-semibold text-primary" href={`mailto:${info.support_email}`}>
            {info.support_email}
          </a>
        </p>
      ) : null}
    </Card>
  );
}

export function SupportPage() {
  const info = useSupportInfo();
  const tickets = useTickets();
  const [params, setParams] = useSearchParams();
  const openId = Number(params.get('ticket')) || null;
  const show = (id: number | null) =>
    setParams(id ? { ticket: String(id) } : {}, { replace: true });

  const columns: Column<Ticket>[] = [
    {
      key: 'subject',
      header: 'Ticket',
      render: (t) => (
        <span>
          <span className="font-semibold text-text">
            #{t.id} {t.subject}
          </span>
          <span className="block text-xs text-text-muted">
            {t.requester} · {t.replies} {t.replies === 1 ? 'reply' : 'replies'} from support
          </span>
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      width: 180,
      render: (t) => (
        <Badge tone={TICKET_STATUS[t.status].tone} label={TICKET_STATUS[t.status].label} />
      ),
    },
    {
      key: 'activity',
      header: 'Last activity',
      width: 170,
      render: (t) => formatDateTime(t.last_activity_at ?? t.created_at),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Support"
        lede="Get help from our team, fix common playback and upload problems, and learn the platform."
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="grid gap-6 lg:col-span-2">
          <TicketForm info={info.data} onCreated={show} />
          <Card padding="none" className="overflow-hidden">
            <div className="px-6 pt-5">
              <CardHeader title="Your organization’s tickets" />
            </div>
            <DataTable
              caption="Support tickets"
              columns={columns}
              rows={tickets.data}
              loading={tickets.isPending}
              error={tickets.isError}
              onRetry={() => void tickets.refetch()}
              getRowId={(t) => String(t.id)}
              onRowClick={(t) => show(t.id)}
              empty={{
                title: 'No tickets yet',
                description: 'Tickets you and your teammates open appear here.',
                compact: true,
              }}
            />
          </Card>
        </div>
        <div className="grid content-start gap-6">
          <DemoCard info={info.data} />
          <Card>
            <CardHeader title="Tutorials" description="Step-by-step guides on the docs site." />
            <ul className="grid gap-3">
              {TUTORIALS.map((t) => (
                <li key={t.title}>
                  <a
                    href={docsUrl(t.docs)}
                    target="_blank"
                    rel="noreferrer"
                    className="group flex gap-3 rounded-lg p-1 hover:bg-primary-soft"
                  >
                    <MenuBookRounded fontSize="small" className="mt-0.5 text-primary" aria-hidden />
                    <span>
                      <span className="block text-sm font-semibold text-text group-hover:text-primary">
                        {t.title}
                      </span>
                      <span className="block text-xs text-text-muted">
                        {t.description} · {t.minutes} min
                      </span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>

      <section aria-labelledby="troubleshooting" className="mt-8 grid gap-6 lg:grid-cols-2">
        <h2 id="troubleshooting" className="sr-only">
          Troubleshooting
        </h2>
        <Card>
          <CardHeader title="Playback problems" description="Work through these in order." />
          <GuideList guides={PLAYBACK_GUIDES} />
        </Card>
        <Card>
          <CardHeader title="Upload problems" description="Most upload issues are one of these." />
          <GuideList guides={UPLOAD_GUIDES} />
        </Card>
      </section>

      <TicketDrawer id={openId} onClose={() => show(null)} />
    </div>
  );
}
