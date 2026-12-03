'use client';

import { useSearchParams } from 'next/navigation';

import { contact } from '@/content/pages';

import { SiteForm } from './SiteForm';

/** Contact form; `?topic=demo` (and other topic values) preselects the topic. */
export function ContactForm() {
  const params = useSearchParams();
  const requested = params.get('topic') ?? '';
  const topic = contact.topics.some((t) => t.value === requested) ? requested : 'sales';
  return (
    <SiteForm
      key={topic}
      endpoint="/api/site/contact/"
      initial={{ topic }}
      submitLabel="Send message"
      successTitle="Thanks, your message is on its way"
      successBody="A member of the team will reply within one business day. Check your inbox, including the spam folder."
      fields={[
        { name: 'name', label: 'Your name', required: true, autoComplete: 'name', half: true },
        {
          name: 'email',
          label: 'Work email',
          type: 'email',
          required: true,
          autoComplete: 'email',
          half: true,
        },
        { name: 'company', label: 'Company', autoComplete: 'organization', half: true },
        { name: 'phone', label: 'Phone (optional)', type: 'tel', autoComplete: 'tel', half: true },
        {
          name: 'topic',
          label: 'What can we help with?',
          type: 'select',
          required: true,
          options: contact.topics,
        },
        {
          name: 'message',
          label: 'Message',
          type: 'textarea',
          required: true,
          helperText: 'Roughly how many videos and viewers, and what you use today.',
        },
      ]}
    />
  );
}
