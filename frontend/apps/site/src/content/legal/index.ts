import { z } from 'zod';

import Privacy, { meta as privacyMeta } from './privacy.mdx';
import Terms, { meta as termsMeta } from './terms.mdx';

const metaSchema = z.object({
  title: z.string(),
  description: z.string().min(50),
  updated: z.iso.date(),
});

export const legalPages = {
  privacy: { meta: metaSchema.parse(privacyMeta), Body: Privacy },
  terms: { meta: metaSchema.parse(termsMeta), Body: Terms },
};
export type LegalPageId = keyof typeof legalPages;
