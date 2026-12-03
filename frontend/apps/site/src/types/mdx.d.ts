// MDX content files export a `meta` object next to their body; the page that imports one
// validates `meta` with a zod schema, so it is typed as unknown here.
declare module '*.mdx' {
  export const meta: unknown;
}
