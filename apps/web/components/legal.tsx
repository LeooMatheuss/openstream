import { Logo } from '@openstream/ui';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { LegalFooter } from '@/components/legal-links';
import { operatorInfo } from '@/lib/operator';

type Paragraphs = (string | string[])[];
interface LegalSection {
  title: string;
  body: Paragraphs;
  after?: Paragraphs;
}
interface LegalDoc {
  title: string;
  intro: string;
  sections: LegalSection[];
}

/** Página de política: texto das mensagens com os dados do operador da instância. */
export async function LegalDocument({ doc }: { doc: 'terms' | 'privacy' | 'cookies' }) {
  const t = await getTranslations('legal');
  const content = t.raw(`documents.${doc}`) as LegalDoc;
  const info = operatorInfo(t('notInformed'));
  const fill = (text: string) =>
    text.replace(/\{(\w+)\}/g, (match, key: string) =>
      key in info ? info[key as keyof typeof info] : match,
    );
  const render = (paragraphs: Paragraphs) =>
    paragraphs.map((p, i) =>
      Array.isArray(p) ? (
        <ul key={i} className="list-disc space-y-1 pl-6">
          {p.map((item) => (
            <li key={item}>{fill(item)}</li>
          ))}
        </ul>
      ) : (
        <p key={i}>{fill(p)}</p>
      ),
    );

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto w-full max-w-3xl px-6 py-5">
        <Link href="/" aria-label={(await getTranslations('common'))('homeLink')}>
          <Logo className="text-xl" />
        </Link>
      </header>
      <main id="conteudo" className="mx-auto w-full max-w-3xl flex-1 px-6 pb-16">
        <article className="space-y-6 leading-relaxed">
          <header className="space-y-2">
            <h1 className="text-3xl font-bold">{content.title}</h1>
            <p className="text-sm text-muted">{t('effective')}</p>
            <p>{fill(content.intro)}</p>
          </header>
          {content.sections.map((section) => (
            <section key={section.title} className="space-y-3">
              <h2 className="text-xl font-semibold">{section.title}</h2>
              {render(section.body)}
              {section.after && render(section.after)}
            </section>
          ))}
        </article>
      </main>
      <LegalFooter />
    </div>
  );
}
