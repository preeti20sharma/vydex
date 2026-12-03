import type { Me } from './api';

/** Capability names match apps/core/roles.py. */
export type Capability =
  | 'view_content'
  | 'upload'
  | 'edit_content'
  | 'delete_content'
  | 'view_analytics'
  | 'manage_security'
  | 'manage_player'
  | 'manage_live'
  | 'manage_developers'
  | 'manage_team'
  | 'manage_billing'
  | 'manage_org'
  | 'delete_org';

export function can(me: Me | undefined, capability: Capability): boolean {
  return !!me?.active?.capabilities.includes(capability);
}

export const ROLE_SUMMARY: Record<string, string> = {
  owner: 'Everything, including deleting the organization.',
  admin: 'Everything except deleting the organization.',
  uploader: 'Upload and edit videos, run live streams.',
  analyst: 'View videos and analytics.',
  billing: 'Plans, invoices and payment methods.',
};
