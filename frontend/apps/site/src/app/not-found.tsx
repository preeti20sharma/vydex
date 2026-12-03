import { ButtonLink } from '@/components/links';

export default function NotFound() {
  return (
    <section className="content-width flex min-h-[60vh] flex-col items-center justify-center gap-5 py-24 text-center">
      <p className="font-mono text-sm text-primary">404</p>
      <h1 className="font-heading text-h1 font-bold text-text">This page is not here</h1>
      <p className="max-w-md text-text-muted">
        The link may be old or mistyped. Try the home page or the features tour.
      </p>
      <div className="flex gap-3">
        <ButtonLink href="/">Go home</ButtonLink>
        <ButtonLink href="/features/" variant="outline">
          Tour features
        </ButtonLink>
      </div>
    </section>
  );
}
