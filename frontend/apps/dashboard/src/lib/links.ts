/** Where the marketing site and docs live (set at build time; defaults suit local dev). */
export const SITE_URL =
  (import.meta.env.VITE_SITE_URL as string | undefined) ?? 'http://localhost:3000';
export const DOCS_URL =
  (import.meta.env.VITE_DOCS_URL as string | undefined) ?? 'http://localhost:3001';
