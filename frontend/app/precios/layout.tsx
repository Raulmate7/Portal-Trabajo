import type { Metadata } from 'next';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';
import { JOB_PACK_PLANS, JOB_PRICING_PLANS, PREMIUM_CANDIDATE_AMOUNT_CENTS } from '@/lib/pricingPlans';

export const metadata: Metadata = {
  title: 'Planes y Precios para Empresas y Reclutadores',
  description: 'Publica ofertas de empleo IT destacadas y conecta con desarrolladores en España.',
  alternates: {
    canonical: `${BASE_URL}/precios`,
  },
};

const pricingJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'ItemList',
  name: 'Planes de publicación y suscripción Portal Trabajo IT',
  url: `${BASE_URL}/precios`,
  itemListElement: [
    ...Object.values(JOB_PRICING_PLANS).map((plan, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      item: {
        '@type': 'Product',
        name: plan.name,
        description: plan.description,
        offers: {
          '@type': 'Offer',
          price: (plan.unitAmountCents / 100).toFixed(2),
          priceCurrency: 'EUR',
          availability: 'https://schema.org/InStock',
          url: `${BASE_URL}/publicar-oferta?plan=${encodeURIComponent(plan.id)}`,
        },
      },
    })),
    ...Object.values(JOB_PACK_PLANS).map((pack, index) => ({
      '@type': 'ListItem',
      position: Object.values(JOB_PRICING_PLANS).length + index + 1,
      item: {
        '@type': 'Product',
        name: pack.name,
        description: pack.description,
        offers: {
          '@type': 'Offer',
          price: (pack.unitAmountCents / 100).toFixed(2),
          priceCurrency: 'EUR',
          availability: 'https://schema.org/InStock',
          url: `${BASE_URL}/precios#packs-b2b`,
        },
      },
    })),
    {
      '@type': 'ListItem',
      position: Object.values(JOB_PRICING_PLANS).length + Object.values(JOB_PACK_PLANS).length + 1,
      item: {
        '@type': 'Product',
        name: 'Candidato Premium',
        description: 'Alertas diarias prioritarias de empleo IT y herramientas para candidatos.',
        offers: {
          '@type': 'Offer',
          price: (PREMIUM_CANDIDATE_AMOUNT_CENTS / 100).toFixed(2),
          priceCurrency: 'EUR',
          availability: 'https://schema.org/InStock',
          url: `${BASE_URL}/precios#candidato-premium`,
        },
      },
    },
  ],
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(pricingJsonLd) }}
      />
      {children}
    </>
  );
}
