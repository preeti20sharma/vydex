import { SimpleHero } from '@/components/sections/Blocks';
import { legalPages, type LegalPageId } from '@/content/legal';

export function LegalPage({ id }: { id: LegalPageId }) {
  const { meta, Body } = legalPages[id];
  return (
    <>
      <SimpleHero
        title={meta.title}
        lede={`Last updated ${meta.updated}`}
        crumbs={[{ name: meta.title, path: `/legal/${id}/` }]}
      />
      <div className="content-width section-pad">
        <article className="prose-site max-w-[70ch]">
          <Body />
        </article>
      </div>
    </>
  );
}
