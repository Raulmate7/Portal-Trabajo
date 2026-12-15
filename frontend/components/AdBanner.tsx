'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { usePathname } from 'next/navigation';
import { sendSafeGAEvent as sendGAEvent, trackPortalMetric } from '@/lib/analytics';
import {
  getAmazonBookUrl,
  getCourseraUrl,
  getDomestikaUrl,
  getLinkedinLearningUrl,
  getUdemyUrl,
} from '@/lib/affiliates';

interface DirectDisplaySponsor {
  id: number;
  companyName: string;
  headline: string;
  description: string;
  ctaText: string;
  targetUrl: string;
  slotType: string;
}

let cachedDirectSponsorsPromise: Promise<DirectDisplaySponsor[]> | null = null;
function fetchActiveDirectSponsors(): Promise<DirectDisplaySponsor[]> {
  if (typeof window === 'undefined') return Promise.resolve([]);
  if (!cachedDirectSponsorsPromise) {
    cachedDirectSponsorsPromise = fetch('/api/ads/active-sponsors', { cache: 'default' })
      .then((r) => (r.ok ? r.json() : { sponsors: [] }))
      .then((d) => (Array.isArray(d?.sponsors) ? d.sponsors : []))
      .catch(() => []);
  }
  return cachedDirectSponsorsPromise;
}

// ─── Singleton de actividad del usuario ──────────────────────────────────────
// En lugar de registrar 5 event listeners por cada instancia de AdBanner,
// mantenemos un único listener global y usamos ref-counting para liberarlo
// cuando ya no haya ningún banner montado en el DOM.
let lastActivityTimestamp = Date.now();
let activityListenerCount = 0;

const handleGlobalActivity = () => { lastActivityTimestamp = Date.now(); };

function subscribeActivityTracker(): () => void {
  if (typeof window === 'undefined') return () => {};
  activityListenerCount++;
  if (activityListenerCount === 1) {
    // Solo registramos los listeners la primera vez
    window.addEventListener('scroll', handleGlobalActivity, { passive: true });
    window.addEventListener('click', handleGlobalActivity, { passive: true });
    window.addEventListener('mousemove', handleGlobalActivity, { passive: true });
    window.addEventListener('keydown', handleGlobalActivity, { passive: true });
    window.addEventListener('touchstart', handleGlobalActivity, { passive: true });
  }
  return () => {
    activityListenerCount--;
    if (activityListenerCount === 0) {
      // Solo eliminamos cuando el último banner se desmonta
      window.removeEventListener('scroll', handleGlobalActivity);
      window.removeEventListener('click', handleGlobalActivity);
      window.removeEventListener('mousemove', handleGlobalActivity);
      window.removeEventListener('keydown', handleGlobalActivity);
      window.removeEventListener('touchstart', handleGlobalActivity);
    }
  };
}
// ─────────────────────────────────────────────────────────────────────────────


// Banners de afiliado internos (no AdSense) — rápidos, sin JS externo, sin ad-blockers.
const BOOKS = [
  {
    title: 'Libro: Código Limpio (Clean Code)',
    desc: 'El manual clásico de Robert C. Martin para escribir software limpio, legible y fácil de mantener.',
    href: getAmazonBookUrl('8441532109'),
  },
  {
    title: 'Libro: El Programador Pragmático',
    desc: 'La guía fundamental para perfeccionar tu oficio como desarrollador y crear software de alta calidad.',
    href: getAmazonBookUrl('8441542694'),
  },
  {
    title: 'Libro: Designing Data-Intensive Applications',
    desc: 'La biblia de Martin Kleppmann para comprender la arquitectura de datos, escalabilidad y sistemas distribuidos.',
    href: getAmazonBookUrl('1449373321'),
  }
];

const ADS = [
  {
    id: 'bootcamp',
    emoji: '🚀',
    title: 'Domina las tecnologías más demandadas',
    desc: 'Cursos de programación con certificado. Aprende a tu ritmo.',
    cta: 'Ver Cursos →',
    href: getUdemyUrl('https://www.udemy.com/course/the-web-developer-bootcamp/', 'bootcamp', 'adbanner-bootcamp'),
  },
  {
    id: 'fullstack',
    emoji: '⚛️',
    title: 'Conviértete en Fullstack Developer',
    desc: 'React, Node.js, bases de datos y despliegue. Todo en un curso.',
    cta: 'Empezar ahora →',
    href: getUdemyUrl('https://www.udemy.com/course/the-complete-web-development-bootcamp/', 'fullstack', 'adbanner-fullstack'),
  },
  {
    id: 'data',
    emoji: '📊',
    title: 'Aprende Data Science y Machine Learning',
    desc: 'El perfil más demandado de 2026. Python, SQL y más.',
    cta: 'Ver formación →',
    href: getUdemyUrl('https://www.udemy.com/course/complete-python-bootcamp/', 'data', 'adbanner-data'),
  },
  {
    id: 'cloud-cert',
    emoji: '☁️',
    title: 'Certificaciones Cloud oficiales (AWS, GCP, Azure)',
    desc: 'Consigue tu certificado en la nube con cursos de Coursera.',
    cta: 'Ver Cursos →',
    href: getCourseraUrl(),
  },
  {
    id: 'react-advanced',
    emoji: '⚛️',
    title: 'Advanced React & Frontend Architecture',
    desc: 'Diseño de sistemas, patrones avanzados, rendimiento y testing en React.',
    cta: 'Ver Certificación →',
    href: getCourseraUrl('react-advanced'),
  },
  {
    id: 'devops-adv',
    emoji: '☸️',
    title: 'GitOps & Kubernetes en Producción',
    desc: 'Escalabilidad, despliegue continuo, Docker y Kubernetes avanzado.',
    cta: 'Ver Certificación →',
    href: getCourseraUrl('devops-adv'),
  },
  {
    id: 'linkedin-learning',
    emoji: '🎓',
    title: 'Aprende habilidades IT en LinkedIn Learning',
    desc: 'Cursos prácticos impartidos por expertos. Primer mes gratis.',
    cta: 'Empezar gratis →',
    href: getLinkedinLearningUrl(),
  },
  {
    id: 'domestika-tech',
    emoji: '🎨',
    title: 'Diseño Web y Frontend en Domestika',
    desc: 'Figma, HTML, CSS y Javascript con profesionales del sector.',
    cta: 'Ver Cursos →',
    href: getDomestikaUrl('domestika-tech'),
  },
  {
    id: 'platzi-tech',
    emoji: '💚',
    title: 'Crece profesionalmente con Platzi',
    desc: 'Cursos online de programación, servidores, base de datos y diseño.',
    cta: 'Ver Planes →',
    href: 'https://platzi.com/r/portalit/',
  },
];

// M03-042: Inyecta UTM dentro de ulp= cuando la URL es un wrapper de afiliados
const getUtmUrl = (url: string, id: string, variant: string): string => {
  try {
    const parsedUrl = new URL(url);
    const innerUlp = parsedUrl.searchParams.get('ulp');
    if (innerUlp) {
      try {
        const inner = new URL(innerUlp);
        inner.searchParams.set('utm_source', 'portalempleoit');
        inner.searchParams.set('utm_medium', 'banner');
        inner.searchParams.set('utm_campaign', id);
        inner.searchParams.set('utm_content', variant);
        parsedUrl.searchParams.set('ulp', inner.toString());
        return parsedUrl.toString();
      } catch {}
    }
    parsedUrl.searchParams.set('utm_source', 'portalempleoit');
    parsedUrl.searchParams.set('utm_medium', 'banner');
    parsedUrl.searchParams.set('utm_campaign', id);
    parsedUrl.searchParams.set('utm_content', variant);
    return parsedUrl.toString();
  } catch {
    const separator = url.includes('?') ? '&' : '?';
    return `${url}${separator}utm_source=portalempleoit&utm_medium=banner&utm_campaign=${id}&utm_content=${variant}`;
  }
};

declare global {
  interface Window {
    adsbygoogle: any[];
  }
}

/**
 * Muestra un banner de Google AdSense o un banner de afiliado de Udemy como fallback.
 * Evita Cumulative Layout Shift (CLS) reservando un espacio mínimo.
 * 
 * @param variant - 'sidebar' muestra formato vertical compacto, 'inline' muestra formato horizontal
 * @param slot - Opcional. ID de slot de anuncio de Google AdSense.
 */
export default function AdBanner({ 
  variant = 'sidebar', 
  slot,
  tech,
  experience,
  enableRefresh = false,
  raw = false
}: { 
  variant?: 'sidebar' | 'inline' | 'multiplex' | 'infeed' | 'leaderboard';
  slot?: string;
  tech?: string;
  experience?: string;
  enableRefresh?: boolean;
  raw?: boolean;
}) {
  const adsenseClientId = process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID;

  // Slot ID por defecto si no se especifica uno personalizado
  const defaultSlot = variant === 'inline'
    ? (process.env.NEXT_PUBLIC_ADSENSE_SLOT_INLINE || '9876543210')
    : variant === 'leaderboard'
    ? (process.env.NEXT_PUBLIC_ADSENSE_SLOT_LEADERBOARD || '2233445566')
    : variant === 'multiplex'
    ? (process.env.NEXT_PUBLIC_ADSENSE_SLOT_MULTIPLEX || '1122334455')
    : variant === 'infeed'
    ? (process.env.NEXT_PUBLIC_ADSENSE_SLOT_INFEED || process.env.NEXT_PUBLIC_ADSENSE_SLOT_INLINE || '9876543210')
    : (process.env.NEXT_PUBLIC_ADSENSE_SLOT_SIDEBAR || '1234567890');

  const adSlot = slot || defaultSlot;

  // Comprobar consentimiento publicitario otorgado (LSSI Art. 22.2 / AEPD)
  const [hasAdConsent, setHasAdConsent] = useState(false);

  useEffect(() => {
    const checkConsent = () => {
      try {
        const saved = localStorage.getItem('cookies_consent');
        if (saved) {
          const parsed = JSON.parse(saved);
          return parsed?.advertising === true;
        }
        return false;
      } catch {
        return false;
      }
    };

    setHasAdConsent(checkConsent());

    const handleConsentUpdate = (event: any) => {
      if (event && event.detail && typeof event.detail.advertising === 'boolean') {
        setHasAdConsent(event.detail.advertising);
      } else {
        setHasAdConsent(checkConsent());
      }
    };

    window.addEventListener('cookie_consent_updated', handleConsentUpdate);
    return () => {
      window.removeEventListener('cookie_consent_updated', handleConsentUpdate);
    };
  }, []);

  // Detección de Slots placeholders y bloqueo previo de cookies de terceros
  const isDummySlot = adSlot === '9876543210' || adSlot === '1122334455' || adSlot === '1234567890' || adSlot === '2233445566' || adSlot === '3344556677';
  const shouldTryAdsense = !!adsenseClientId && !isDummySlot && hasAdConsent;

  const [refreshKey, setRefreshKey] = useState(0);
  const [adError, setAdError] = useState(!shouldTryAdsense);
  const [isLoading, setIsLoading] = useState(shouldTryAdsense);
  const [bookIndex, setBookIndex] = useState(0);

  const [hourAdIndex, setHourAdIndex] = useState(0);
  const [directSponsor, setDirectSponsor] = useState<DirectDisplaySponsor | null>(null);
  const sponsorImpressionTracked = useRef(false);

  useEffect(() => {
    setHourAdIndex(new Date().getHours() % ADS.length);
  }, []);

  // M03-047: Prioridad 1 a patrocinadores Display directos activos (inmune a ad-blockers)
  useEffect(() => {
    let active = true;
    fetchActiveDirectSponsors().then((sponsors) => {
      if (!active || sponsors.length === 0) return;
      const matching = sponsors.filter(
        (s) =>
          s.slotType === 'all' ||
          s.slotType === variant ||
          (variant === 'infeed' && s.slotType === 'inline')
      );
      const pool = matching.length > 0 ? matching : [];
      if (pool.length > 0) {
        const chosen = pool[new Date().getMinutes() % pool.length];
        setDirectSponsor(chosen);
        if (!sponsorImpressionTracked.current) {
          sponsorImpressionTracked.current = true;
          trackPortalMetric({
            eventType: 'cta_click',
            entitySlug: `sponsor_impression:${chosen.id}`,
          });
        }
      }
    });
    return () => {
      active = false;
    };
  }, [variant]);
  
  const insRef = useRef<HTMLModElement>(null);
  const initializedRef = useRef(false);
  const refreshCountRef = useRef(0);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const adTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const mutationObserverRef = useRef<MutationObserver | null>(null);

  // Refs de métricas de visibilidad
  const adViewedTracked = useRef(false);
  const adViewable1sTracked = useRef(false);
  const adViewable5sTracked = useRef(false);
  const viewTimer1s = useRef<NodeJS.Timeout | null>(null);
  const viewTimer5s = useRef<NodeJS.Timeout | null>(null);

  // Suscripción al singleton de actividad global (1 listener en window por todos los banners)
  useEffect(() => subscribeActivityTracker(), []);

  // Reiniciar estado e inicialización cuando cambia refreshKey
  useEffect(() => {
    adViewedTracked.current = false;
    adViewable1sTracked.current = false;
    adViewable5sTracked.current = false;
    setIsLoading(shouldTryAdsense);
    setAdError(!shouldTryAdsense);
    initializedRef.current = false;
  }, [refreshKey, shouldTryAdsense]);

  const trackViewability = useCallback((event: 'ad_viewed' | 'ad_viewable_1s' | 'ad_viewable_5s') => {
    try {
      sendGAEvent({
        event: event,
        value: `${variant}_${adSlot}`
      });
    } catch (e) {
      console.warn("GA tracking failed:", e);
    }
  }, [variant, adSlot]);

  useEffect(() => {
    if (directSponsor || !shouldTryAdsense || adError) return;

    let intersectionObserver: IntersectionObserver | undefined;

    try {
      const initializeAd = () => {
        if (!initializedRef.current && typeof window !== 'undefined') {
          try {
            (window.adsbygoogle = window.adsbygoogle || []).push({});
            initializedRef.current = true;
          } catch (e) {
            console.error("AdSense push error:", e);
          }
        }

        // M03-045: Limpiar observers y timers previos antes de registrar nuevos
        if (mutationObserverRef.current) {
          mutationObserverRef.current.disconnect();
          mutationObserverRef.current = null;
        }
        if (adTimeoutRef.current) {
          clearTimeout(adTimeoutRef.current);
          adTimeoutRef.current = null;
        }

        if (insRef.current) {
          const observer = new MutationObserver((mutations) => {
            mutations.forEach((mutation) => {
              if (mutation.type === 'attributes' && mutation.attributeName === 'data-ad-status') {
                const status = insRef.current?.getAttribute('data-ad-status');
                if (status === 'filled') {
                  setIsLoading(false);
                } else if (status === 'unfilled') {
                  setAdError(true);
                  setIsLoading(false);
                }
              }
            });
          });
          observer.observe(insRef.current, { attributes: true });
          mutationObserverRef.current = observer;
        }

        adTimeoutRef.current = setTimeout(() => {
          if (insRef.current) {
            const hasIframe = insRef.current.getElementsByTagName('iframe').length > 0;
            const status = insRef.current.getAttribute('data-ad-status');

            if (status === 'filled' || hasIframe) {
              setIsLoading(false);
            } else {
              console.warn("⚠️ AdSense no cargó el anuncio. Fallback.");
              setAdError(true);
              setIsLoading(false);
            }
          }
        }, 3500);
      };

      if (insRef.current && typeof IntersectionObserver !== 'undefined') {
        intersectionObserver = new IntersectionObserver((entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              initializeAd();
              
              // Evento: ad_viewed
              if (!adViewedTracked.current) {
                trackViewability('ad_viewed');
                adViewedTracked.current = true;
              }

              // Evento: ad_viewable_1s
              if (!adViewable1sTracked.current) {
                viewTimer1s.current = setTimeout(() => {
                  trackViewability('ad_viewable_1s');
                  adViewable1sTracked.current = true;
                }, 1000);
              }

              // Evento: ad_viewable_5s
              if (!adViewable5sTracked.current) {
                viewTimer5s.current = setTimeout(() => {
                  trackViewability('ad_viewable_5s');
                  adViewable5sTracked.current = true;
                }, 5000);
              }

              // Ad Refresh a los 45s (si está habilitado explícitamente)
              if (enableRefresh && refreshCountRef.current < 5) {
                if (timerRef.current) clearTimeout(timerRef.current);
                timerRef.current = setTimeout(() => {
                  const inactiveTime = Date.now() - lastActivityTimestamp;
                  if (inactiveTime < 45000) {
                    refreshCountRef.current += 1;
                    setRefreshKey(prev => prev + 1);
                  }
                }, 45000);
              }
            } else {
              // Limpiar timers al salir de pantalla
              if (viewTimer1s.current) {
                clearTimeout(viewTimer1s.current);
                viewTimer1s.current = null;
              }
              if (viewTimer5s.current) {
                clearTimeout(viewTimer5s.current);
                viewTimer5s.current = null;
              }
              if (timerRef.current) {
                clearTimeout(timerRef.current);
                timerRef.current = null;
              }
            }
          });
        }, { rootMargin: '200px' });

        intersectionObserver.observe(insRef.current);
      } else {
        initializeAd();
      }

    } catch (err) {
      console.error("⚠️ Error inicializando AdSense:", err);
      setAdError(true);
      setIsLoading(false);
    }

    return () => {
      if (adTimeoutRef.current) {
        clearTimeout(adTimeoutRef.current);
        adTimeoutRef.current = null;
      }
      if (mutationObserverRef.current) {
        mutationObserverRef.current.disconnect();
        mutationObserverRef.current = null;
      }
      if (intersectionObserver) intersectionObserver.disconnect();
      if (viewTimer1s.current) clearTimeout(viewTimer1s.current);
      if (viewTimer5s.current) clearTimeout(viewTimer5s.current);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [directSponsor, shouldTryAdsense, adError, refreshKey, trackViewability, enableRefresh]);

  const pathname = usePathname() || '';

  // Seleccionar un anuncio de afiliados basado en la tecnología, experiencia o ruta
  const resolvedTech = (tech || pathname.split('/').pop() || '').toLowerCase();
  const resolvedExp = (experience || '').toLowerCase();

  let adIndex = 0;
  
  if (resolvedExp.includes('senior') && (resolvedTech.includes('cloud') || resolvedTech.includes('devops') || resolvedTech.includes('aws') || resolvedTech.includes('kubernetes') || resolvedTech.includes('docker'))) {
    adIndex = 5; // devops-adv (Kubernetes y GitOps)
  } else if (resolvedExp.includes('senior') && (resolvedTech.includes('react') || resolvedTech.includes('next') || resolvedTech.includes('frontend'))) {
    adIndex = 4; // react-advanced
  } else if (
    resolvedTech.includes('cloud') ||
    resolvedTech.includes('devops') ||
    resolvedTech.includes('aws') ||
    resolvedTech.includes('docker') ||
    resolvedTech.includes('kubernetes') ||
    resolvedTech.includes('azure') ||
    resolvedTech.includes('gcp') ||
    resolvedTech.includes('system') ||
    resolvedTech.includes('admin')
  ) {
    adIndex = 3; // cloud-cert
  } else if (
    resolvedTech.includes('react') ||
    resolvedTech.includes('javascript') ||
    resolvedTech.includes('typescript') ||
    resolvedTech.includes('nextjs') ||
    resolvedTech.includes('vue') ||
    resolvedTech.includes('angular') ||
    resolvedTech.includes('frontend') ||
    resolvedTech.includes('node') ||
    resolvedTech.includes('backend') ||
    resolvedTech.includes('fullstack') ||
    resolvedTech.includes('web')
  ) {
    adIndex = 1; // fullstack
  } else if (
    resolvedTech.includes('python') ||
    resolvedTech.includes('data') ||
    resolvedTech.includes('science') ||
    resolvedTech.includes('machine') ||
    resolvedTech.includes('learning') ||
    resolvedTech.includes('sql') ||
    resolvedTech.includes('mysql') ||
    resolvedTech.includes('postgres') ||
    resolvedTech.includes('analytics')
  ) {
    adIndex = 2; // data
  } else {
    adIndex = hourAdIndex;
  }

  let ad = ADS[adIndex];

  // Mapeo contextual específico por tecnología para maximizar CTR
  const TECH_COURSE_MAP: Record<string, typeof ad> = {
    'react': {
      id: 'react-advanced',
      emoji: '⚛️',
      title: 'Advanced React & Architecture',
      desc: 'Patrones avanzados, rendimiento y diseño de sistemas en frontend.',
      cta: 'Ver Curso →',
      href: getCourseraUrl('react-advanced'),
    },
    'node': {
      id: 'node-backend',
      emoji: '🟢',
      title: 'Node.js: Backend de Cero a Experto',
      desc: 'Crea APIs robustas, autenticación y despliegue real en producción.',
      cta: 'Ver Curso →',
      href: getUdemyUrl('https://www.udemy.com/course/node-de-cero-a-master/', 'node-backend', 'adbanner-node'),
    },
    'python': {
      id: 'python-bootcamp',
      emoji: '🐍',
      title: 'Masterclass Completa de Python',
      desc: 'Aprende programación, análisis de datos y machine learning con Python.',
      cta: 'Empezar →',
      href: getUdemyUrl('https://www.udemy.com/course/complete-python-bootcamp/', 'python-bootcamp', 'adbanner-python'),
    },
    'java': {
      id: 'java-master',
      emoji: '☕',
      title: 'Java Master Class & Spring Boot',
      desc: 'El lenguaje corporativo más cotizado. De cero a arquitecto de software.',
      cta: 'Ver Curso →',
      href: getUdemyUrl('https://www.udemy.com/course/java-the-complete-reference/', 'java-master', 'adbanner-java'),
    },
    'typescript': {
      id: 'typescript-master',
      emoji: '🟦',
      title: 'TypeScript: Guía Completa de Programación',
      desc: 'Domina tipos, genéricos, clases y diseño de tipos seguros en frontend y backend.',
      cta: 'Ver Curso →',
      href: getUdemyUrl('https://www.udemy.com/course/understanding-typescript/', 'typescript-master', 'adbanner-typescript'),
    },
    'aws': {
      id: 'aws-cert',
      emoji: '☁️',
      title: 'AWS Certified Solutions Architect',
      desc: 'Certifícate oficialmente en la nube con mayor demanda laboral en España.',
      cta: 'Ver Curso →',
      href: getCourseraUrl('aws-cert'),
    },
    'docker': {
      id: 'docker-k8s',
      emoji: '🐳',
      title: 'Docker y Kubernetes de Cero a Héroe',
      desc: 'Automatiza, escala y administra contenedores en producción.',
      cta: 'Ver Curso →',
      href: getUdemyUrl('https://www.udemy.com/course/docker-and-kubernetes-the-complete-guide/', 'docker-k8s', 'adbanner-docker-k8s'),
    },
    'rust': {
      id: 'rust-lang',
      emoji: '🦀',
      title: 'Rust Programming: The Complete Guide',
      desc: 'Domina la gestión de memoria sin recolector y concurrencia segura en Rust.',
      cta: 'Ver Curso →',
      href: getUdemyUrl('https://www.udemy.com/course/rust-programming/', 'rust-lang', 'adbanner-rust'),
    },
    'go': {
      id: 'go-lang',
      emoji: '🐹',
      title: 'Desarrollo Backend con Go (Golang)',
      desc: 'Aprende el lenguaje de Google para crear microservicios ultrarrápidos.',
      cta: 'Ver Curso →',
      href: getUdemyUrl('https://www.udemy.com/course/go-the-complete-developers-guide/', 'go-lang', 'adbanner-go'),
    },
    'php': {
      id: 'php-laravel',
      emoji: '🐘',
      title: 'PHP con Laravel de Principiante a Master',
      desc: 'Crea aplicaciones dinámicas robustas y seguras usando el framework Laravel.',
      cta: 'Ver Curso →',
      href: getUdemyUrl('https://www.udemy.com/course/php-with-laravel-for-beginners/', 'php-laravel', 'adbanner-php'),
    }
  };

  // Intentar emparejar por tecnología para máxima contextualización
  for (const [techKey, techAd] of Object.entries(TECH_COURSE_MAP)) {
    if (resolvedTech.includes(techKey)) {
      ad = techAd;
      break;
    }
  }

  // Prioridad 1 (M03-047): Patrocinador Display Directo nativo (79€/mes) sin ad-blockers
  if (directSponsor) {
    const sponsorHref = getUtmUrl(directSponsor.targetUrl, `sponsor_${directSponsor.id}`, variant);
    const onSponsorClick = () => {
      trackPortalMetric({ eventType: 'cta_click', entitySlug: `sponsor_click:${directSponsor.id}` });
      sendGAEvent({ event: 'click_affiliate', value: `sponsor_${directSponsor.id}` });
    };
    return (
      <div className="relative overflow-hidden ui-card ui-card-interactive rounded-xl border-[var(--border-accent)] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 bg-[var(--accent-primary)]" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 mb-1">
            <span className="font-mono text-[13px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md bg-[var(--accent-tint)] text-[var(--accent-primary)] border border-[var(--border-accent)]">
              Patrocinado · {directSponsor.companyName}
            </span>
          </div>
          <h4 className="font-semibold text-[var(--text-primary)] text-sm sm:text-[15px] leading-snug">{directSponsor.headline}</h4>
          <p className="text-[var(--text-secondary)] text-[13px] mt-0.5 line-clamp-2">{directSponsor.description}</p>
        </div>
        <a
          href={sponsorHref}
          target="_blank"
          rel="noopener noreferrer sponsored"
          className="ui-btn-press shrink-0 px-4 min-h-[44px] inline-flex items-center justify-center text-[13px] font-medium rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white transition-colors text-center"
          onClick={onSponsorClick}
        >
          {directSponsor.ctaText}
        </a>
      </div>
    );
  }

  // Si no está configurada la variable de entorno o hay un error de carga, usar integración editorial nativa
  if (!adsenseClientId || adError) {
    const providerName =
      ad.id.includes('coursera') ||
      ad.id.includes('cloud-cert') ||
      ad.id.includes('aws-cert') ||
      ad.id.includes('react-advanced') ||
      ad.id.includes('devops-adv')
      ? 'Coursera'
      : ad.id.includes('linkedin')
      ? 'LinkedIn'
      : ad.id.includes('domestika')
      ? 'Domestika'
      : ad.id.includes('platzi')
      ? 'Platzi'
      : ad.id.includes('books')
      ? 'Amazon'
      : 'Udemy';

    if (variant === 'inline' || variant === 'leaderboard') {
      if (raw) {
        return (
          <a
            href={getUtmUrl(ad.href, ad.id, variant)}
            target="_blank"
            rel="noopener noreferrer sponsored"
            className="ui-card ui-card-interactive flex items-center justify-between w-full h-[60px] px-4 rounded-xl text-[13px] font-medium overflow-hidden relative"
            onClick={() => {
              trackPortalMetric({ eventType: 'cta_click', entitySlug: `affiliate:banner:${ad.id}`.slice(0, 180) });
              sendGAEvent({ event: 'click_affiliate', value: ad.id });
            }}
          >
            <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 bg-[var(--status-amber)]" />
            <span className="truncate mr-3 font-medium text-[var(--text-primary)]">
              <span className="font-mono text-[13px] uppercase tracking-wider text-[var(--status-amber)] mr-2">[Patrocinado]</span>
              {ad.title}
            </span>
            <span className="shrink-0 px-3 py-1 rounded-md bg-[var(--accent-primary)] text-white text-[13px] font-medium">
              {ad.cta}
            </span>
          </a>
        );
      }
      return (
        <div className="relative overflow-hidden ui-card ui-card-interactive rounded-xl border-[var(--border-featured)] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 bg-[var(--status-amber)]" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 mb-1">
              <span className="font-mono text-[13px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md bg-[var(--status-amber-tint)] text-[var(--status-amber)] border border-[var(--border-featured)]">
                Patrocinado · {providerName}
              </span>
            </div>
            <h4 className="font-semibold text-[var(--text-primary)] text-sm sm:text-[15px] leading-snug">{ad.title}</h4>
            <p className="text-[var(--text-secondary)] text-[13px] mt-0.5 line-clamp-1">{ad.desc}</p>
          </div>
          <a
            href={getUtmUrl(ad.href, ad.id, variant)}
            target="_blank"
            rel="noopener noreferrer sponsored"
            className="ui-btn-press shrink-0 px-4 min-h-[44px] inline-flex items-center justify-center text-[13px] font-medium rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white transition-colors text-center"
            onClick={() => {
              trackPortalMetric({ eventType: 'cta_click', entitySlug: `affiliate:banner:${ad.id}`.slice(0, 180) });
              sendGAEvent({ event: 'click_affiliate', value: ad.id });
            }}
          >
            {ad.cta}
          </a>
        </div>
      );
    }

    if (variant === 'multiplex') {
      return (
        <div className="w-full mt-8 ui-card rounded-xl p-5 sm:p-6">
          <span className="font-mono text-[13px] font-semibold text-[var(--text-muted)] uppercase tracking-widest mb-4 block text-center">
            Recursos Recomendados · Patrocinado
          </span>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {ADS.slice(0, 3).map((adItem) => (
              <div key={adItem.id} className="ui-card ui-card-interactive p-4 rounded-xl flex flex-col justify-between h-full bg-[var(--bg-subtle)]">
                <div>
                  <span className="inline-block font-mono text-[13px] text-[var(--status-amber)] uppercase tracking-wider mb-2">
                    Patrocinado
                  </span>
                  <h4 className="font-semibold text-[var(--text-primary)] text-sm mb-1 leading-snug">{adItem.title}</h4>
                  <p className="text-[var(--text-secondary)] text-[13px] mb-4 leading-relaxed line-clamp-2">{adItem.desc}</p>
                </div>
                <a
                  href={getUtmUrl(adItem.href, adItem.id, variant)}
                  target="_blank"
                  rel="noopener noreferrer sponsored"
                  className="ui-btn-press flex items-center justify-center w-full text-center px-3.5 min-h-[44px] text-[13px] font-medium rounded-lg bg-[var(--bg-surface)] hover:border-[var(--border-accent)] border border-[var(--border-subtle)] text-[var(--text-primary)] transition-colors"
                  onClick={() => {
                    trackPortalMetric({ eventType: 'cta_click', entitySlug: `affiliate:banner:${adItem.id}`.slice(0, 180) });
                    sendGAEvent({ event: 'click_affiliate', value: adItem.id });
                  }}
                >
                  {adItem.cta}
                </a>
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (variant === 'infeed') {
      const isUrgent = ad.id === 'bootcamp' || ad.id === 'linkedin-premium';
      return (
        <article className="relative group ui-card ui-card-interactive rounded-xl border-[var(--border-featured)] p-4 sm:p-5 flex flex-col h-full text-left overflow-hidden">
          <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 bg-[var(--status-amber)]" />
          <div className="flex justify-between items-start gap-3">
            <div className="flex gap-3.5 items-start min-w-0 flex-1">
              <div className="w-10 h-10 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] flex items-center justify-center font-mono text-[13px] font-semibold text-[var(--accent-primary)] shrink-0">
                PRO
              </div>
              <div className="min-w-0 flex-1 flex flex-col gap-1">
                <h3 className="text-[15px] sm:text-base font-semibold tracking-tight text-[var(--text-primary)] leading-snug line-clamp-2">
                  {ad.title}
                </h3>
                <div className="flex flex-wrap items-center gap-x-2 text-[13px] text-[var(--text-secondary)]">
                  <span className="font-medium text-[var(--text-primary)]">{providerName}</span>
                  <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                  <span>Online / Flexible</span>
                </div>
              </div>
            </div>

            <span className="font-mono text-[13px] font-semibold px-2 py-0.5 rounded-md border bg-[var(--status-amber-tint)] text-[var(--status-amber)] border-[var(--border-featured)] uppercase tracking-wider shrink-0">
              Patrocinado
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 mt-3">
            <span className="font-mono text-[13px] font-medium px-2 py-0.5 rounded-md border bg-[var(--accent-tint)] text-[var(--accent-primary)] border-[var(--border-accent)] uppercase tracking-wider">
              Recurso Verificado
            </span>
            {isUrgent && (
              <span className="font-mono text-[13px] font-medium px-2 py-0.5 rounded-md border bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--status-emerald)]/25 uppercase tracking-wider">
                Popular
              </span>
            )}
          </div>

          <p className="text-[13px] text-[var(--text-secondary)] line-clamp-2 mt-2.5 leading-relaxed">
            {ad.desc}
          </p>

          <div className="mt-auto pt-3.5 flex items-center justify-end">
            <a
              href={getUtmUrl(ad.href, ad.id, variant)}
              target="_blank"
              rel="noopener noreferrer sponsored"
              className="ui-btn-press inline-flex items-center gap-1.5 px-4 min-h-[44px] rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium transition-colors"
              onClick={() => {
              trackPortalMetric({ eventType: 'cta_click', entitySlug: `affiliate:banner:${ad.id}`.slice(0, 180) });
              sendGAEvent({ event: 'click_affiliate', value: ad.id });
            }}
            >
              {ad.cta}
            </a>
          </div>
        </article>
      );
    }

    // Sidebar (vertical)
    if (raw) {
      return (
        <a
          href={getUtmUrl(ad.href, ad.id, variant)}
          target="_blank"
          rel="noopener noreferrer sponsored"
          className="ui-card ui-card-interactive block p-3.5 rounded-xl text-[13px] text-center"
          onClick={() => sendGAEvent({ event: 'click_affiliate', value: ad.id })}
        >
          <span className="block font-semibold text-[var(--text-primary)] mb-2">{ad.title}</span>
          <span className="block w-full py-1.5 rounded-md bg-[var(--accent-primary)] text-white text-[13px] font-medium">
            {ad.cta}
          </span>
        </a>
      );
    }
    return (
      <div className="relative overflow-hidden ui-card ui-card-interactive rounded-xl border-[var(--border-featured)] p-5">
        <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 bg-[var(--status-amber)]" />
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <span className="font-mono text-[13px] font-semibold text-[var(--status-amber)] uppercase tracking-wider">
            Patrocinado · {providerName}
          </span>
        </div>
        <h4 className="font-semibold text-[var(--text-primary)] text-sm mb-1.5 leading-snug">{ad.title}</h4>
        <p className="text-[var(--text-secondary)] text-[13px] mb-4 leading-relaxed">{ad.desc}</p>
        <a
          href={getUtmUrl(ad.href, ad.id, variant)}
          target="_blank"
          rel="noopener noreferrer sponsored"
          className="ui-btn-press flex items-center justify-center w-full text-center px-4 min-h-[44px] text-[13px] font-medium rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white transition-colors"
          onClick={() => sendGAEvent({ event: 'click_affiliate', value: ad.id })}
        >
          {ad.cta}
        </a>
      </div>
    );
  }

  // Renderizado de la variante nativa In-feed de AdSense
  if (variant === 'infeed') {
    return (
      <div className="ui-card rounded-xl overflow-hidden flex flex-col h-full p-4 items-center">
        <span className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-widest mb-2 block text-center">Anuncio Patrocinado</span>
        <div
          className={`w-full flex justify-center items-center overflow-hidden relative bg-[var(--bg-subtle)] rounded-lg border border-[var(--border-subtle)] ${
            isLoading ? 'animate-pulse' : ''
          } flex-grow`}
          style={{ minHeight: '250px' }}
        >
          {isLoading && (
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-[var(--text-muted)]">
              <span className="font-mono text-[13px] uppercase tracking-wider">Cargando anuncio...</span>
            </div>
          )}
          <ins
            key={refreshKey}
            ref={insRef}
            className="adsbygoogle relative z-10"
            style={{
              display: 'block',
              width: '100%',
              textAlign: 'center'
            }}
            data-ad-client={adsenseClientId}
            data-ad-slot={adSlot}
            data-ad-format="fluid"
          />
        </div>
      </div>
    );
  }

  // Renderizado del bloque Multiplex de AdSense
  if (variant === 'multiplex') {
    return (
      <div className="w-full overflow-hidden ui-card rounded-xl p-4 mt-8 flex flex-col items-center">
        <span className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-widest mb-2 block text-center">Contenido Patrocinado</span>
        <div
          className={`w-full flex justify-center items-center overflow-hidden relative bg-[var(--bg-subtle)] rounded-lg border border-[var(--border-subtle)] ${isLoading ? 'animate-pulse' : ''}`}
          style={{ minHeight: '250px' }}
        >
          {isLoading && (
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-[var(--text-muted)]">
              <span className="font-mono text-[13px] uppercase tracking-wider">Recomendados para ti</span>
            </div>
          )}
          <ins
            key={refreshKey}
            ref={insRef}
            className="adsbygoogle relative z-10"
            style={{
              display: 'block',
              width: '100%',
              textAlign: 'center'
            }}
            data-ad-client={adsenseClientId}
            data-ad-slot={adSlot}
            data-ad-format="autorelaxed"
            data-matched-content-ui-type="image_card_stacked"
            data-matched-content-rows-num="4,2"
            data-matched-content-columns-num="1,2"
          />
        </div>
      </div>
    );
  }

  // Renderizado del formato Leaderboard de AdSense (M03-045: responsivo sin overflow <768px)
  if (variant === 'leaderboard') {
    return (
      <div className="w-full overflow-hidden ui-card rounded-xl p-4 flex flex-col items-center">
        <span className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-widest mb-2 block text-center">Anuncio</span>
        <div
          className={`w-full flex justify-center items-center overflow-hidden relative bg-[var(--bg-subtle)] rounded-lg border border-[var(--border-subtle)] ${
            isLoading ? 'animate-pulse' : ''
          }`}
          style={{ minHeight: '90px', maxWidth: '728px' }}
        >
          {isLoading && (
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-[var(--text-muted)]">
              <span className="font-mono text-[13px] uppercase tracking-wider">Cargando anuncio...</span>
            </div>
          )}
          <ins
            key={refreshKey}
            ref={insRef}
            className="adsbygoogle relative z-10 w-full max-w-[728px]"
            style={{
              display: 'block',
              width: '100%',
              maxWidth: '728px',
              minHeight: '90px',
              textAlign: 'center'
            }}
            data-ad-client={adsenseClientId}
            data-ad-slot={adSlot}
            data-ad-format="horizontal"
            data-full-width-responsive="true"
          />
        </div>
      </div>
    );
  }

  // Renderizado del banner estándar de Google AdSense (inline / sidebar)
  if (raw) {
    const rawMinHStyle = variant === 'inline'
      ? { minHeight: '90px' }
      : { minHeight: '250px' };
    return (
      <div
        className={`w-full flex justify-center items-center overflow-hidden relative ${isLoading ? 'animate-pulse' : ''}`}
        style={rawMinHStyle}
      >
        {isLoading && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none text-[var(--text-muted)]">
            <span className="font-mono text-[13px] uppercase tracking-wider">Cargando...</span>
          </div>
        )}
        <ins
          key={refreshKey}
          ref={insRef}
          className="adsbygoogle relative z-10"
          style={{
            display: 'block',
            width: '100%',
            textAlign: 'center'
          }}
          data-ad-client={adsenseClientId}
          data-ad-slot={adSlot}
          data-ad-format={variant === 'inline' ? 'horizontal' : 'auto'}
          data-full-width-responsive="true"
        />
      </div>
    );
  }

  const wrapperMinHStyle = variant === 'inline'
    ? { minHeight: '90px' }
    : { minHeight: '250px' };

  return (
    <div className="w-full overflow-hidden ui-card rounded-xl p-4 flex flex-col items-center">
      <span className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-widest mb-2 block text-center">Anuncio</span>
      <div
        className={`w-full flex justify-center items-center overflow-hidden relative bg-[var(--bg-subtle)] rounded-lg border border-[var(--border-subtle)] ${
          isLoading ? 'animate-pulse' : ''
        }`}
        style={wrapperMinHStyle}
      >
        {isLoading && (
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-[var(--text-muted)]">
            <span className="font-mono text-[13px] uppercase tracking-wider">Cargando anuncio...</span>
          </div>
        )}
        <ins
          key={refreshKey}
          ref={insRef}
          className="adsbygoogle relative z-10"
          style={{
            display: 'block',
            width: '100%',
            textAlign: 'center'
          }}
          data-ad-client={adsenseClientId}
          data-ad-slot={adSlot}
          data-ad-format="auto"
          data-full-width-responsive="true"
        />
      </div>
    </div>
  );
}
