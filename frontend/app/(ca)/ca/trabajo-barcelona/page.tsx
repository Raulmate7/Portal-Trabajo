import CityLandingPage from "@/components/CityLandingPage";
import { Metadata } from "next";
import { BASE_URL } from "@/lib/constants";

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

const CITY_SLUG = "barcelona";
const CITY_NAME = "Barcelona";

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const resolvedSearchParams = await searchParams;
  const page = typeof resolvedSearchParams.page === 'string' ? parseInt(resolvedSearchParams.page, 10) : 1;
  const isPaged = !isNaN(page) && page > 1;

  const currentYear = new Date().getFullYear();
  const title = `Feina d'Informàtica i Programació a Barcelona${isPaged ? ` - Pàgina ${page}` : ''} [${currentYear}]`;

  const description = `Troba les millors ofertes de feina d'informàtica i desenvolupament de programari a Barcelona. Oportunitats en React, Java, Python, DevOps i més.${isPaged ? ` (Pàgina ${page})` : ''}`;

  const metadata: Metadata = {
    title: { absolute: `${title} | Portal Treball IT` },
    description,
    alternates: {
      canonical: `${BASE_URL}/ca/trabajo-barcelona`,
      ...(isPaged
        ? {}
        : {
            languages: {
              'es-ES': `${BASE_URL}/trabajo-barcelona`,
              ca: `${BASE_URL}/ca/trabajo-barcelona`,
              'x-default': `${BASE_URL}/trabajo-barcelona`,
            },
          }),
    },
    openGraph: {
      title: `Ofertes de Feina IT a Barcelona — Hub Tecnològic`,
      description,
      url: `${BASE_URL}/ca/trabajo-barcelona`,
      images: [
        {
          url: `${BASE_URL}/og-image.png`,
          width: 1200,
          height: 630,
          alt: 'Ofertes de Feina IT a Barcelona — Portal Treball IT',
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: `Ofertes de Feina IT a Barcelona — Hub Tecnològic`,
      description,
      images: [`${BASE_URL}/og-image.png`],
    },
  };

  if (isPaged) {
    metadata.robots = { index: false, follow: true };
  }

  return metadata;
}

export default async function Page({ searchParams }: Props) {
  const resolvedSearchParams = await searchParams;
  return (
    <CityLandingPage 
      citySlug={CITY_SLUG} 
      cityName={CITY_NAME} 
      searchParams={resolvedSearchParams}
      locale="ca"
    />
  );
}
