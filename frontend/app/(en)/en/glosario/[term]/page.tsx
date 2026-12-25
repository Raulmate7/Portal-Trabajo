import { permanentRedirect } from 'next/navigation';

type Props = {
  params: Promise<{ term: string }>;
};

export default async function EnGlossaryDetailRedirect({ params }: Props) {
  const { term } = await params;
  permanentRedirect(`/glosario/${encodeURIComponent(term)}`);
}
