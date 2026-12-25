import type { Metadata } from 'next';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';
import { JOB_PACK_PLANS, JOB_PRICING_PLANS, PREMIUM_CANDIDATE_PLANS } from '@/lib/pricingPlans';

export const metadata: Metadata = {
  title: 'Planes y Precios para Empresas y Reclutadores',
  description: 'Publica ofertas de empleo IT destacadas y conecta con desarrolladores en España.',
  alternates: {
    canonical: `${BASE_URL}/precios`,
  },
};

const digitalShippingDetails = {
  '@type': 'OfferShippingDetails',
  shippingRate: { '@type': 'MonetaryAmount', value: '0', currency: 'EUR' },
  shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'ES' },
  deliveryTime: {
    '@type': 'ShippingDeliveryTime',
    handlingTime: { '@type': 'QuantitativeValue', minValue: 0, maxValue: 0, unitCode: 'DAY' },
    transitTime: { '@type': 'QuantitativeValue', minValue: 0, maxValue: 0, unitCode: 'DAY' },
  },
};

const digitalReturnPolicy = {
  '@type': 'MerchantReturnPolicy',
  applicableCountry: 'ES',
  returnPolicyCategory: 'https://schema.org/MerchantReturnNotPermitted',
};

const productImage = `${BASE_URL}/og-image.png`;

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
        image: productImage,
        offers: {
          '@type': 'Offer',
          price: (plan.unitAmountCents / 100).toFixed(2),
          priceCurrency: 'EUR',
          availability: 'https://schema.org/InStock',
          url: `${BASE_URL}/publicar-oferta?plan=${encodeURIComponent(plan.id)}`,
          shippingDetails: digitalShippingDetails,
          hasMerchantReturnPolicy: digitalReturnPolicy,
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
        image: productImage,
        offers: {
          '@type': 'Offer',
          price: (pack.unitAmountCents / 100).toFixed(2),
          priceCurrency: 'EUR',
          availability: 'https://schema.org/InStock',
          url: `${BASE_URL}/precios#packs-b2b`,
          shippingDetails: digitalShippingDetails,
          hasMerchantReturnPolicy: digitalReturnPolicy,
        },
      },
    })),
    {
      '@type': 'ListItem',
      position: Object.values(JOB_PRICING_PLANS).length + Object.values(JOB_PACK_PLANS).length + 1,
      item: {
        '@type': 'Product',
        name: 'Candidato Premium (Mensual)',
        description: 'Alertas diarias prioritarias de empleo IT y herramientas para candidatos.',
        image: productImage,
        offers: {
          '@type': 'Offer',
          price: (PREMIUM_CANDIDATE_PLANS.monthly.unitAmountCents / 100).toFixed(2),
          priceCurrency: 'EUR',
          availability: 'https://schema.org/InStock',
          url: `${BASE_URL}/precios#candidato-premium`,
          shippingDetails: digitalShippingDetails,
          hasMerchantReturnPolicy: digitalReturnPolicy,
        },
      },
    },
    {
      '@type': 'ListItem',
      position: Object.values(JOB_PRICING_PLANS).length + Object.values(JOB_PACK_PLANS).length + 2,
      item: {
        '@type': 'Product',
        name: 'Candidato Premium (Anual)',
        description: 'Suscripción anual con descuento a alertas diarias prioritarias de empleo IT.',
        image: productImage,
        offers: {
          '@type': 'Offer',
          price: (PREMIUM_CANDIDATE_PLANS.yearly.unitAmountCents / 100).toFixed(2),
          priceCurrency: 'EUR',
          availability: 'https://schema.org/InStock',
          url: `${BASE_URL}/precios#candidato-premium`,
          shippingDetails: digitalShippingDetails,
          hasMerchantReturnPolicy: digitalReturnPolicy,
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
