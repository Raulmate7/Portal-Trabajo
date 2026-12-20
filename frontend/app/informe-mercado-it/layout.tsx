import type { Metadata } from 'next';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';
import { MARKET_REPORT_PLANS } from '@/lib/pricingPlans';

export const metadata: Metadata = {
  title: 'Informe del Mercado Laboral IT en España',
  description: 'Análisis de salarios, tecnologías más demandadas y tendencias del empleo tecnológico en España.',
  alternates: {
    canonical: `${BASE_URL}/informe-mercado-it`,
  },
};

const digitalShippingDetails = {
  '@type': 'OfferShippingDetails',
  shippingRate: {
    '@type': 'MonetaryAmount',
    value: '0.00',
    currency: 'EUR',
  },
  shippingDestination: {
    '@type': 'DefinedRegion',
    addressCountry: 'ES',
  },
  deliveryTime: {
    '@type': 'ShippingDeliveryTime',
    handlingTime: {
      '@type': 'QuantitativeValue',
      minValue: 0,
      maxValue: 0,
      unitCode: 'DAY',
    },
    transitTime: {
      '@type': 'QuantitativeValue',
      minValue: 0,
      maxValue: 0,
      unitCode: 'DAY',
    },
  },
};

const digitalReturnPolicy = {
  '@type': 'MerchantReturnPolicy',
  applicableCountry: 'ES',
  returnPolicyCategory: 'https://schema.org/MerchantReturnNotPermitted',
};

const reportJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Product',
  name: 'Informe del Mercado Laboral IT en España',
  description:
    'Dossier estadístico con percentiles salariales, tecnologías demandadas y evolución del mercado tecnológico español.',
  image: [`${BASE_URL}/og-image.png`],
  sku: 'INFORME-IT-2026',
  brand: {
    '@type': 'Brand',
    name: 'Portal Trabajo IT',
  },
  url: `${BASE_URL}/informe-mercado-it`,
  offers: [
    {
      '@type': 'Offer',
      name: 'Resumen Ejecutivo Gratuito',
      price: '0.00',
      priceCurrency: 'EUR',
      availability: 'https://schema.org/InStock',
      url: `${BASE_URL}/informe-mercado-it`,
      shippingDetails: digitalShippingDetails,
      hasMerchantReturnPolicy: digitalReturnPolicy,
    },
    {
      '@type': 'Offer',
      name: 'Informe Completo (PDF + JSON)',
      price: (MARKET_REPORT_PLANS.full.unitAmountCents / 100).toFixed(2),
      priceCurrency: 'EUR',
      availability: 'https://schema.org/InStock',
      url: `${BASE_URL}/informe-mercado-it`,
      shippingDetails: digitalShippingDetails,
      hasMerchantReturnPolicy: digitalReturnPolicy,
    },
    {
      '@type': 'Offer',
      name: 'Informe Enterprise (PDF + JSON + Dataset CSV 12 meses)',
      price: (MARKET_REPORT_PLANS.enterprise.unitAmountCents / 100).toFixed(2),
      priceCurrency: 'EUR',
      availability: 'https://schema.org/InStock',
      url: `${BASE_URL}/informe-mercado-it?plan=enterprise`,
      shippingDetails: digitalShippingDetails,
      hasMerchantReturnPolicy: digitalReturnPolicy,
    },
  ],
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(reportJsonLd) }}
      />
      {children}
    </>
  );
}
