import CityLandingPage from "@/components/CityLandingPage";
import { Metadata } from "next";
import { BASE_URL } from "@/lib/constants";

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

const CITY_SLUG = "bilbao";
const CITY_NAME = "Bilbao";

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const resolvedSearchParams = await searchParams;
  const page = typeof resolvedSearchParams.page === 'string' ? parseInt(resolvedSearchParams.page, 10) : 1;
  const isPaged = !isNaN(page) && page > 1;

  const currentYear = new Date().getFullYear();
  const title = `Informatika eta Programazio Lanak Bilbon${isPaged ? ` - ${page}. orrialdea` : ''} [${currentYear}]`;
  const description = `Aurkitu informatikako eta software garapeneko lan-eskaintza onenak Bilbon. React, Java, Python, DevOps eta gehiago.${isPaged ? ` (${page}. orrialdea)` : ''}`;

  const metadata: Metadata = {
    title: { absolute: `${title} | Lan Ataria IT` },
    description,
    alternates: {
      canonical: `${BASE_URL}/eu/trabajo-bilbao`,
      ...(isPaged
        ? {}
        : {
            languages: {
              'es-ES': `${BASE_URL}/trabajo-bilbao`,
              eu: `${BASE_URL}/eu/trabajo-bilbao`,
              en: `${BASE_URL}/trabajo-bilbao?lang=en`,
              'x-default': `${BASE_URL}/trabajo-bilbao`,
            },
          }),
    },
    openGraph: {
      title: `IT Lan Eskaintzak Bilbon — Euskal Herria Tech`,
      description,
      url: `${BASE_URL}/eu/trabajo-bilbao`,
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
      locale="eu"
    />
  );
}
