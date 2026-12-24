import RemoteCountryLandingPage, { generateRemoteCountryMetadata } from "@/components/RemoteCountryLandingPage";
import { Metadata } from "next";

const countryKey = "uk";
const countryName = "Reino Unido (UK)";
const countryNameEn = "United Kingdom (UK)";
const sqlFilter = "LOWER(location) REGEXP $1";
const sqlParams = ["(^|[^a-z])(uk|u\\.k\\.|united kingdom|reino unido|london|londres)([^a-z]|$)"];

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const resolvedSearchParams = await searchParams;
  const page = typeof resolvedSearchParams.page === 'string' ? parseInt(resolvedSearchParams.page, 10) : 1;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  return generateRemoteCountryMetadata(countryKey, countryName, countryNameEn, sqlFilter, sqlParams, page, lang);
}

export default async function RemoteUKPage({ searchParams }: Props) {
  const resolvedSearchParams = await searchParams;
  const page = typeof resolvedSearchParams.page === 'string' ? parseInt(resolvedSearchParams.page, 10) : 1;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';

  return (
    <RemoteCountryLandingPage
      countryKey={countryKey}
      countryName={countryName}
      countryNameEn={countryNameEn}
      sqlFilter={sqlFilter}
      sqlParams={sqlParams}
      page={page}
      lang={lang}
    />
  );
}
