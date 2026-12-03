'use client';

import { SiteForm } from './SiteForm';

export function AffiliateForm() {
  return (
    <SiteForm
      endpoint="/api/site/affiliate/"
      submitLabel="Apply to join"
      successTitle="Application received"
      successBody="We review every application by hand and reply within two business days."
      fields={[
        { name: 'name', label: 'Your name', required: true, autoComplete: 'name', half: true },
        {
          name: 'email',
          label: 'Email',
          type: 'email',
          required: true,
          autoComplete: 'email',
          half: true,
        },
        {
          name: 'website',
          label: 'Website or main channel',
          type: 'url',
          required: true,
          autoComplete: 'url',
          half: true,
        },
        {
          name: 'audienceSize',
          label: 'Audience size',
          type: 'select',
          required: true,
          half: true,
          options: [
            { value: 'under-1k', label: 'Under 1,000' },
            { value: '1k-10k', label: '1,000 to 10,000' },
            { value: '10k-100k', label: '10,000 to 100,000' },
            { value: 'over-100k', label: 'Over 100,000' },
          ],
        },
        {
          name: 'promotion',
          label: 'How will you recommend us?',
          type: 'textarea',
          required: true,
          helperText: 'For example: course reviews, client projects, a newsletter.',
        },
      ]}
    />
  );
}
