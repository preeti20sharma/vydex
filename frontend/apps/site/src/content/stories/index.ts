import ArclineSports, { meta as arclineSportsMeta } from './arcline-sports.mdx';
import BrightpathTutors, { meta as brightpathTutorsMeta } from './brightpath-tutors.mdx';
import NorthgateMedical, { meta as northgateMedicalMeta } from './northgate-medical.mdx';

/** Customer stories, newest first. `meta` is validated against `storyMetaSchema` elsewhere. */
export const stories = [
  { meta: arclineSportsMeta, Body: ArclineSports },
  { meta: northgateMedicalMeta, Body: NorthgateMedical },
  { meta: brightpathTutorsMeta, Body: BrightpathTutors },
];
