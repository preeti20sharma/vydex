import type { TestimonialEntry } from './schema';

/**
 * Placeholder testimonials. The people and organisations below are fictional and must be replaced
 * with real, approved quotes before launch.
 */
export const testimonials: TestimonialEntry[] = [
  {
    id: 'elearning-1',
    quote:
      'Our exam prep videos used to show up in group chats within a week of release. Now every frame carries the student’s email, and the sharing stopped once people realised it pointed straight back to them.',
    name: 'Priya Raman',
    role: 'Founder',
    company: 'Brightpath Tutors',
  },
  {
    id: 'elearning-2',
    quote:
      'We moved four years of lectures across from a bucket import over a weekend. Students got captions on day one, and our tutors now check per-student watch time before a resit instead of guessing.',
    name: 'Tomás Oliveira',
    role: 'Head of Digital Learning',
    company: 'Northgate Medical School',
  },
  {
    id: 'media-ott-1',
    quote:
      'Our subscribers watch on phones, tablets and laptops. Getting Widevine and FairPlay from one upload meant we could launch the iOS app in the same month as the web player.',
    name: 'Hannah Becker',
    role: 'Head of Product',
    company: 'Lanternlight Films',
  },
  {
    id: 'media-ott-2',
    quote:
      'Offline downloads were the feature our viewers asked for most. The rentals expire on their own, so we finally offered it without worrying about files living on phones forever.',
    name: 'Kwame Asante',
    role: 'Mobile Engineering Lead',
    company: 'Riverbend Streaming',
  },
  {
    id: 'developers-1',
    quote:
      'The integration was one endpoint on our server and a webhook handler. We verify the HMAC signature, wait for video:ready, and the replay button saved us during a deploy that dropped a few events.',
    name: 'Mei Lin Chen',
    role: 'Senior Backend Engineer',
    company: 'Quillstack',
  },
  {
    id: 'enterprise-1',
    quote:
      'Internal town halls and product briefings now stay on our intranet domain. IT set up the roles in an afternoon, and comms can see who watched the compliance update without asking for a spreadsheet.',
    name: 'David Okonkwo',
    role: 'Director of Internal Communications',
    company: 'Halvorsen Logistics Group',
  },
  {
    id: 'healthcare-1',
    quote:
      'Our surgical training films include patient-consented footage, so control matters. Domain locks and a watermark with each trainee’s name gave our ethics board the assurance it needed to approve online access.',
    name: 'Dr. Aisha Rahman',
    role: 'Clinical Education Lead',
    company: 'Westmoor Teaching Hospital',
  },
  {
    id: 'sports-1',
    quote:
      'We stream regional matches over SRT from the ground. When restreams appeared, the piracy tracker showed us the handful of accounts behind them and we blocked them before the second half.',
    name: 'Ciarán Walsh',
    role: 'Broadcast Operations Manager',
    company: 'Coastline Sports Network',
  },
  {
    id: 'finance-1',
    quote:
      'Our analyst briefings are for paying members only. Country restrictions and short-lived playback tokens let us meet our licensing terms, and the CSV exports go straight into our audit file.',
    name: 'Sofia Marchetti',
    role: 'Head of Member Services',
    company: 'Meridian Market Research',
  },
  {
    id: 'anti-piracy-1',
    quote:
      'Login sharing was our biggest leak. Watch-time rules per course flagged accounts streaming far more than one person could, and the session timeline gave support clear evidence when they reached out.',
    name: 'Arjun Mehta',
    role: 'Operations Manager',
    company: 'Summit Skills Academy',
  },
];
