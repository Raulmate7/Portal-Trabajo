import { permanentRedirect } from 'next/navigation';

type Props = {
  params: Promise<{ tech: string }>;
};

export default async function EnInterviewTechRedirect({ params }: Props) {
  const { tech } = await params;
  permanentRedirect(`/entrevistas/${encodeURIComponent(tech)}`);
}
