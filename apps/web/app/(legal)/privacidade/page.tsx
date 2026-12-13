import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { LegalDocument } from '@/components/legal';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('legal'))('privacy') };
}

export default function Page() {
  return <LegalDocument doc="privacy" />;
}
