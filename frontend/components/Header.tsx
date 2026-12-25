'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams, useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { getSharedAuthState, resetSharedAuthState } from '@/lib/clientAuthState';
import { readLocalSavedJobs } from '@/lib/savedJobsStorage';
import { buildAuthHref, isAuthFlowPath } from '@/lib/urlSafety';
import { toUiLocale, type SupportedDocumentLocale, type UiLocale } from '@/lib/constants';
import { getVisibleFocusables, isElementVisible } from '@/lib/focusTrap';
import ThemeSwitcher from './ThemeSwitcher';

function AdminNavIcon({ kind }: { kind: 'shield' | 'office' | 'chart' }) {
  if (kind === 'shield') {
    return (
      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 3l7 3v5c0 4.5-2.9 8.4-7 9.9C7.9 19.4 5 15.5 5 11V6l7-3z" />
      </svg>
    );
  }
  if (kind === 'office') {
    return (
      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
        <rect x="4" y="4" width="16" height="16" rx="2" />
        <path strokeLinecap="round" d="M8 9h3M13 9h3M8 13h3M13 13h3M9 20v-3h6v3" />
      </svg>
    );
  }
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
      <path strokeLinecap="round" d="M4 20h16M7 16v-5M12 16V7M17 16v-8" />
    </svg>
  );
}

const UserStreak = dynamic(() => import('./UserStreak'), {
  ssr: false,
  loading: () => (
    <div
      className="w-20 h-11 rounded-[var(--r-md)] bg-[var(--bg-subtle)]"
      aria-hidden="true"
    />
  ),
});

export default function Header({ defaultLang = 'es' }: { defaultLang?: SupportedDocumentLocale }) {
  const pathname = usePathname() || '/';
  const searchParams = useSearchParams();
  const router = useRouter();
  const paramLang = searchParams?.get('lang');
  const documentLocale: SupportedDocumentLocale =
    paramLang === 'en' || pathname === '/en' || pathname.startsWith('/en/')
      ? 'en'
      : paramLang === 'es'
      ? 'es'
      : pathname === '/ca' || pathname.startsWith('/ca/')
      ? 'ca'
      : pathname === '/eu' || pathname.startsWith('/eu/')
      ? 'eu'
      : defaultLang;
  const lang: UiLocale = toUiLocale(documentLocale);
  const isEnglish = lang === 'en';

  useEffect(() => {
    if (typeof document !== 'undefined' && document.documentElement.lang !== documentLocale) {
      document.documentElement.lang = documentLocale;
    }
  }, [documentLocale]);

  const [isOpen, setIsOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [megaOpen, setMegaOpen] = useState(false);
  const [mobileGroupOpen, setMobileGroupOpen] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<{
    email: string;
    fullName: string | null;
    emailNotificationsEnabled: boolean;
  } | null>(null);
  const [showAdminShortcut, setShowAdminShortcut] = useState(false);
  const [savedCount, setSavedCount] = useState(0);
  const [viewportSlot, setViewportSlot] = useState<'mobile' | 'tablet' | 'desktop-lg' | 'desktop-xl' | null>(null);

  useEffect(() => {
    const mqXl = window.matchMedia('(min-width: 1280px)');
    const mqLg = window.matchMedia('(min-width: 1024px)');
    const mqSm = window.matchMedia('(min-width: 640px)');
    const syncSlot = () => {
      if (mqXl.matches) setViewportSlot('desktop-xl');
      else if (mqLg.matches) setViewportSlot('desktop-lg');
      else if (mqSm.matches) setViewportSlot('tablet');
      else setViewportSlot('mobile');
    };
    syncSlot();
    mqXl.addEventListener('change', syncSlot);
    mqLg.addEventListener('change', syncSlot);
    mqSm.addEventListener('change', syncSlot);
    return () => {
      mqXl.removeEventListener('change', syncSlot);
      mqLg.removeEventListener('change', syncSlot);
      mqSm.removeEventListener('change', syncSlot);
    };
  }, []);

  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const userMenuRef = useRef<HTMLDivElement | null>(null);
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const mobileDrawerRef = useRef<HTMLDivElement | null>(null);
  const megaTriggerRef = useRef<HTMLButtonElement | null>(null);
  const megaPanelRef = useRef<HTMLDivElement | null>(null);
  const userMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  const userMenuPopoverRef = useRef<HTMLDivElement | null>(null);
  const wasMobileOpenRef = useRef(false);

  const loadAuthState = useCallback(async (force = false) => {
    try {
      const state = await getSharedAuthState(force);
      setShowAdminShortcut(state.showAdminShortcut);
      const localCount = readLocalSavedJobs().length;
      if (state.authenticated && state.user) {
        setAuthUser({
          email: state.user.email,
          fullName: state.user.fullName || null,
          emailNotificationsEnabled: Boolean(state.user.emailNotificationsEnabled),
        });
        setSavedCount(Math.max(state.savedJobIds.size, localCount));
      } else {
        setAuthUser(null);
        setSavedCount(localCount);
      }
    } catch {
      setAuthUser(null);
      setShowAdminShortcut(false);
      setSavedCount(readLocalSavedJobs().length);
    }
  }, []);

  useEffect(() => {
    loadAuthState();
    const handleAuthChange = () => {
      resetSharedAuthState();
      loadAuthState(true);
    };
    const handleSavedChange = () => {
      loadAuthState(false);
    };
    window.addEventListener('auth_state_changed', handleAuthChange);
    window.addEventListener('saved_jobs_changed', handleSavedChange);
    window.addEventListener('storage', handleSavedChange);
    return () => {
      window.removeEventListener('auth_state_changed', handleAuthChange);
      window.removeEventListener('saved_jobs_changed', handleSavedChange);
      window.removeEventListener('storage', handleSavedChange);
    };
  }, [loadAuthState]);

  useEffect(() => {
    setIsOpen(false);
    setMegaOpen(false);
    setUserMenuOpen(false);
    setMobileGroupOpen(null);
  }, [pathname]);

  useEffect(() => {
    if (!isOpen) {
      delete document.documentElement.dataset.mobileMenuOpen;
      if (wasMobileOpenRef.current) {
        wasMobileOpenRef.current = false;
        if (menuTriggerRef.current && menuTriggerRef.current.isConnected) {
          menuTriggerRef.current.focus();
        }
      }
      return;
    }
    document.documentElement.dataset.mobileMenuOpen = 'true';
    wasMobileOpenRef.current = true;
    const savedScrollY = window.scrollY;
    const prevBodyStyle = {
      overflow: document.body.style.overflow,
      position: document.body.style.position,
      top: document.body.style.top,
      width: document.body.style.width,
    };
    document.body.style.overflow = 'hidden';
    document.body.style.position = 'fixed';
    document.body.style.top = `-${savedScrollY}px`;
    document.body.style.width = '100%';

    const inertTargets = [
      document.getElementById('top'),
      document.getElementById('global-footer'),
      document.getElementById('portal-global-overlays'),
    ].filter((el): el is HTMLElement => Boolean(el));
    const prevInert = inertTargets.map((el) => ({ el, hadInert: el.hasAttribute('inert') }));
    for (const el of inertTargets) {
      el.inert = true;
      el.setAttribute('inert', '');
    }

    const focusTimer = window.requestAnimationFrame(() => {
      const drawer = mobileDrawerRef.current;
      if (!drawer) return;
      const focusables = getVisibleFocusables(drawer);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        drawer.focus();
      }
    });

    const handleDrawerKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsOpen(false);
        return;
      }
      if (e.key !== 'Tab') return;
      const drawer = mobileDrawerRef.current;
      if (!drawer) return;
      const drawerFocusables = getVisibleFocusables(drawer);
      const trigger = menuTriggerRef.current;
      const loopEls = trigger && isElementVisible(trigger) ? [trigger, ...drawerFocusables] : drawerFocusables;
      if (loopEls.length === 0) {
        e.preventDefault();
        return;
      }
      const first = loopEls[0];
      const last = loopEls[loopEls.length - 1];
      const active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || !loopEls.includes(active as HTMLElement)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !loopEls.includes(active as HTMLElement)) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleDrawerKeyDown);
    return () => {
      window.cancelAnimationFrame(focusTimer);
      document.removeEventListener('keydown', handleDrawerKeyDown);
      document.body.style.overflow = prevBodyStyle.overflow;
      document.body.style.position = prevBodyStyle.position;
      document.body.style.top = prevBodyStyle.top;
      document.body.style.width = prevBodyStyle.width;
      window.scrollTo(0, savedScrollY);
      for (const { el, hadInert } of prevInert) {
        if (!hadInert) {
          el.inert = false;
          el.removeAttribute('inert');
        }
      }
    };
  }, [isOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        setMegaOpen(false);
        setUserMenuOpen(false);
        return;
      }
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        const active = document.activeElement as HTMLElement | null;
        const tag = active?.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          active?.isContentEditable
        ) {
          return;
        }
        e.preventDefault();
        const input = document.querySelector<HTMLInputElement>(
          'input[name="q"], input[type="search"], #search-q, #search-tech-input'
        );
        if (input) {
          input.focus();
          input.scrollIntoView({ block: 'center', behavior: 'instant' });
        } else {
          router.push(isEnglish ? '/en#search-q' : '/#search-q');
        }
      }
    };
    const handlePointerOutside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (userMenuRef.current && !userMenuRef.current.contains(target)) {
        setUserMenuOpen(false);
      }
      if (headerRef.current && !headerRef.current.contains(target)) {
        setMegaOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerOutside);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerOutside);
    };
  }, [isEnglish, router]);

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {}
    setAuthUser(null);
    setUserMenuOpen(false);
    setIsOpen(false);
    window.dispatchEvent(new Event('auth_state_changed'));
    router.refresh();
  };

  const handleQuickSearch = () => {
    const input = document.querySelector<HTMLInputElement>(
      'input[name="q"], input[type="search"], #search-q, #search-tech-input'
    );
    if (input) {
      input.focus();
      input.scrollIntoView({ block: 'center', behavior: 'instant' });
      return;
    }
    router.push(isEnglish ? '/en#search-q' : '/#search-q');
  };

  const openMegaWithDelay = () => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    hoverTimerRef.current = setTimeout(() => setMegaOpen(true), 150);
  };

  const closeMegaWithDelay = () => {
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    closeTimerRef.current = setTimeout(() => setMegaOpen(false), 120);
  };

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

  const queryParam = '';
  const enPrefix = paramLang === 'en' ? '/en' : '';
  const isHome = pathname === '/' || pathname === '/en';
  const currentSearchStr = searchParams?.toString() || '';
  const currentRelUrl = currentSearchStr ? `${pathname}?${currentSearchStr}` : pathname;
  const loginHref = buildAuthHref('/login', {
    lang,
    next: isAuthFlowPath(pathname) ? searchParams?.get('next') : currentRelUrl,
  });

  const navLinks = [
    {
      label: isEnglish ? 'Jobs' : 'Empleos',
      href: `${enPrefix}/trabajos/informatica-tecnologia`,
      match: ['/trabajos', '/trabajo-', '/trabajo/'],
    },
    {
      label: isEnglish ? 'Remote' : 'Remoto',
      href: `${enPrefix}/trabajo-remoto`,
      match: ['/trabajo-remoto', '/empresas-remotas'],
    },
    {
      label: isEnglish ? 'Salaries' : 'Salarios',
      href: '/salarios',
      match: ['/salarios', '/cuanto-gana'],
    },
    {
      label: isEnglish ? 'Companies' : 'Empresas',
      href: '/empresas',
      match: ['/empresas', '/ranking-empresas-it'],
    },
    {
      label: isEnglish ? 'Resources' : 'Recursos',
      href: '/recursos',
      match: [
        '/recursos',
        '/comparar',
        '/mapa-empleo',
        '/informe-mercado-it',
        '/tendencias',
        '/entrevistas',
        '/test-nivel',
        '/convertirse-en',
        '/certificaciones',
        '/glosario',
        '/blog',
        '/noticias',
      ],
      hasMega: true,
    },
  ];

  const megaColumns = [
    {
      heading: isEnglish ? 'Market Intelligence' : 'Inteligencia de Mercado',
      links: [
        { label: isEnglish ? 'Tech Comparison' : 'Comparador de Tecnologías', href: '/comparar' },
        { label: isEnglish ? 'IT Employment Map' : 'Mapa de Empleo IT', href: '/mapa-empleo' },
        { label: isEnglish ? '2026 Market Report' : 'Informe Mercado IT 2026', href: '/informe-mercado-it' },
        { label: isEnglish ? 'Tech Trends' : 'Tendencias Tech', href: '/tendencias' },
      ],
    },
    {
      heading: isEnglish ? 'Technical Prep' : 'Preparación Técnica',
      links: [
        { label: isEnglish ? 'Interview Questions' : 'Preguntas de Entrevista', href: '/entrevistas' },
        { label: isEnglish ? 'Skill Level Test' : 'Test de Nivel', href: '/test-nivel' },
        { label: isEnglish ? 'Career Guides' : 'Guías de Carrera', href: '/convertirse-en' },
        { label: isEnglish ? 'Certifications' : 'Certificaciones IT', href: '/certificaciones' },
        { label: isEnglish ? 'IT Glossary' : 'Glosario IT', href: '/glosario' },
      ],
    },
    {
      heading: isEnglish ? 'Editorial & Alerts' : 'Actualidad',
      links: [
        { label: isEnglish ? 'Engineering Blog' : 'Blog de Ingeniería', href: '/blog' },
        { label: isEnglish ? 'Tech News' : 'Noticias Tech', href: '/noticias' },
        { label: isEnglish ? 'Weekly Newsletter' : 'Boletín Semanal', href: '/newsletter' },
      ],
    },
  ];

  const isActiveLink = (match: string[]) =>
    match.some((prefix) => pathname.startsWith(prefix));

  return (
    <header
      ref={headerRef}
      className="fixed top-0 inset-x-0 z-40 h-[var(--nav-total)] pt-[var(--safe-top)] bg-[var(--bg-surface)] border-b border-[var(--border-subtle)]"
      onMouseLeave={closeMegaWithDelay}
    >
      <div className="wrap h-full flex items-center justify-between gap-4 relative">
        <a
          className="skip-link"
          href="#main-content"
          onClick={(e) => {
            const mainEl =
              (document.getElementById('main-content') as HTMLElement | null) ||
              (document.querySelector('main') as HTMLElement | null) ||
              (document.getElementById('top') as HTMLElement | null);
            if (mainEl) {
              e.preventDefault();
              if (!mainEl.hasAttribute('tabindex')) mainEl.setAttribute('tabindex', '-1');
              mainEl.focus({ preventScroll: false });
            }
          }}
        >
          {isEnglish ? 'Skip to content' : 'Saltar al contenido'}
        </a>

        {/* Left: Geometric Stack Mark + Wordmark (never crushed below readable width) */}
        <Link
          href={paramLang === 'en' ? '/en' : '/'}
          className="flex items-center gap-2 shrink-0 min-h-[44px] pr-1 sm:pr-2 text-[var(--text-primary)] no-underline"
        >
          <svg
            className="w-6 h-6 shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            data-mark="stack"
          >
            <rect x="2" y="4" width="14" height="3.5" rx="1" fill="var(--accent-primary)" />
            <rect x="6" y="10.25" width="16" height="3.5" rx="1" fill="var(--text-primary)" />
            <rect x="2" y="16.5" width="12" height="3.5" rx="1" fill="var(--text-primary)" />
          </svg>
          <span className="text-[16px] sm:text-[18px] font-medium tracking-[-0.025em] leading-none whitespace-nowrap">
            Portal Trabajo IT
          </span>
        </Link>

        {/* Center: 5 one-word nouns on Desktop (>= 1024px) */}
        <nav
          className="hidden lg:flex items-center gap-1 h-full"
          aria-label={isEnglish ? 'Primary navigation' : 'Navegación principal'}
        >
          {navLinks.map((link) => {
            const active = isActiveLink(link.match);
            return (
              <div
                key={link.href}
                className="relative h-full flex items-center"
                onMouseEnter={link.hasMega ? openMegaWithDelay : undefined}
                onBlur={
                  link.hasMega
                    ? (e) => {
                        const related = e.relatedTarget as Node | null;
                        if (
                          !e.currentTarget.contains(related) &&
                          !megaPanelRef.current?.contains(related)
                        ) {
                          setMegaOpen(false);
                        }
                      }
                    : undefined
                }
              >
                <Link
                  href={link.href}
                  prefetch={false}
                  onPointerEnter={() => {
                    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
                    if (!conn?.saveData) router.prefetch(link.href);
                  }}
                  onFocus={() => {
                    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
                    if (!conn?.saveData) router.prefetch(link.href);
                  }}
                  aria-current={active ? 'page' : undefined}
                  onClick={(e) => {
                    if (
                      link.hasMega &&
                      typeof window !== 'undefined' &&
                      window.matchMedia?.('(hover: none)').matches &&
                      !megaOpen
                    ) {
                      e.preventDefault();
                      setMegaOpen(true);
                    }
                  }}
                  className={`relative h-full inline-flex items-center ${link.hasMega ? 'pl-3 pr-1.5' : 'px-3'} text-[15px] font-medium whitespace-nowrap transition-colors duration-150 ${
                    active
                      ? 'text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span>{link.label}</span>
                  {active && (
                    <span
                      className="absolute bottom-0 inset-x-3 h-[2px] bg-[var(--accent-primary)]"
                      aria-hidden="true"
                    />
                  )}
                </Link>
                {link.hasMega && (
                  <button
                    ref={megaTriggerRef}
                    type="button"
                    aria-expanded={megaOpen}
                    aria-controls="desktop-mega-resources"
                    aria-label={isEnglish ? 'Toggle resources menu' : 'Desplegar herramientas y recursos'}
                    onClick={() => setMegaOpen((prev) => !prev)}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setMegaOpen(true);
                        window.requestAnimationFrame(() => {
                          megaPanelRef.current?.querySelector<HTMLAnchorElement>('a')?.focus();
                        });
                      } else if (e.key === 'Escape' && megaOpen) {
                        e.preventDefault();
                        setMegaOpen(false);
                      }
                    }}
                    className="inline-flex items-center justify-center min-h-[44px] min-w-[36px] -ml-0.5 rounded-[var(--r-sm)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <svg className={`w-3.5 h-3.5 transition-transform ${megaOpen ? 'rotate-180' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
                    </svg>
                  </button>
                )}
              </div>
            );
          })}
        </nav>

        {/* Right: Desktop Actions (>= 1024px) */}
        <div className="hidden lg:flex items-center gap-2 shrink-0">
          {!isHome && (
            <button
              type="button"
              onClick={handleQuickSearch}
              aria-label={isEnglish ? 'Focus search (/)' : 'Buscar ofertas (/)'}
              title={isEnglish ? 'Search (/)' : 'Buscar ofertas (/)'}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] min-w-[44px] px-2.5 xl:px-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] text-[14px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <svg className="w-4 h-4 shrink-0 xl:hidden" fill="none" stroke="currentColor" strokeWidth="1.75" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M10.5 18a7.5 7.5 0 100-15 7.5 7.5 0 000 15z" />
              </svg>
              <span className="hidden xl:inline">{isEnglish ? 'Search' : 'Buscar'}</span>
              <kbd className="hidden xl:inline-block font-mono text-[13px] leading-none px-1.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                /
              </kbd>
            </button>
          )}

          <Link
            href={`/ofertas-guardadas${queryParam}`}
            aria-label={isEnglish ? 'Saved jobs' : 'Ofertas guardadas'}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-2.5 xl:px-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] text-[14px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap"
          >
            <span>{isEnglish ? 'Saved' : 'Guardadas'}</span>
            {savedCount > 0 && (
              <span className="font-mono tabular-nums text-[13px] px-1.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--accent-tint)] text-[var(--accent-primary)]">
                {savedCount}
              </span>
            )}
          </Link>

          <div className="hidden xl:flex items-center">
            {viewportSlot === 'desktop-xl' ? (
              <UserStreak lang={lang} />
            ) : (
              <div className="w-20 h-11 rounded-[var(--r-md)] bg-[var(--bg-subtle)]" aria-hidden="true" />
            )}
          </div>

          {showAdminShortcut && (
            <a
              href="/admin"
              title="Acceso privado a Administración"
              className="hidden xl:inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-[var(--r-md)] border border-[var(--border-accent)] bg-[var(--accent-tint)] text-[14px] font-medium text-[var(--accent-primary)] hover:opacity-90 whitespace-nowrap"
            >
              <AdminNavIcon kind="shield" />
              <span>Admin</span>
            </a>
          )}

          {authUser ? (
            <div className="relative" ref={userMenuRef}>
              <button
                ref={userMenuButtonRef}
                type="button"
                onClick={() => {
                  const next = !userMenuOpen;
                  setUserMenuOpen(next);
                  if (next) {
                    window.requestAnimationFrame(() => {
                      userMenuPopoverRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
                    });
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown' && !userMenuOpen) {
                    e.preventDefault();
                    setUserMenuOpen(true);
                    window.requestAnimationFrame(() => {
                      userMenuPopoverRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
                    });
                  }
                }}
                aria-label={isEnglish ? 'Account menu' : 'Menú de cuenta'}
                aria-haspopup="menu"
                aria-controls="header-user-menu"
                aria-expanded={userMenuOpen}
                className="inline-flex items-center gap-2 min-h-[44px] px-3 rounded-[var(--r-md)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[14px] font-medium text-[var(--text-primary)] cursor-pointer"
              >
                <span className="w-6 h-6 rounded-[var(--r-sm)] bg-[var(--accent-primary)] text-[var(--p-action-ink)] flex items-center justify-center font-mono text-[13px] font-medium uppercase">
                  {(authUser.fullName || authUser.email).charAt(0)}
                </span>
                <span className="max-w-[100px] truncate hidden xl:inline">
                  {authUser.fullName ? authUser.fullName.split(' ')[0] : authUser.email.split('@')[0]}
                </span>
              </button>

              {userMenuOpen && (
                <div
                  ref={userMenuPopoverRef}
                  id="header-user-menu"
                  role="menu"
                  aria-label={isEnglish ? 'Account options' : 'Opciones de cuenta'}
                  onKeyDown={(e) => {
                    const items = Array.from(
                      userMenuPopoverRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') || []
                    );
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setUserMenuOpen(false);
                      userMenuButtonRef.current?.focus();
                      return;
                    }
                    if (items.length === 0) return;
                    const idx = items.indexOf(document.activeElement as HTMLElement);
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      items[(idx + 1) % items.length]?.focus();
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      items[(idx - 1 + items.length) % items.length]?.focus();
                    } else if (e.key === 'Home') {
                      e.preventDefault();
                      items[0]?.focus();
                    } else if (e.key === 'End') {
                      e.preventDefault();
                      items[items.length - 1]?.focus();
                    } else if (e.key === 'Tab') {
                      setUserMenuOpen(false);
                    }
                  }}
                  className="absolute right-0 mt-2 w-64 origin-top-right rounded-[var(--r-md)] bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-[var(--shadow-overlay)] p-1.5 z-50"
                >
                  <div className="px-3 py-2.5 border-b border-[var(--border-subtle)] mb-1">
                    <p className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                      {authUser.fullName || authUser.email}
                    </p>
                    <p className="font-mono text-[13px] text-[var(--text-muted)] truncate mt-0.5">
                      {authUser.emailNotificationsEnabled
                        ? isEnglish
                          ? 'Alerts: Active'
                          : 'Alertas: Activas'
                        : isEnglish
                        ? 'Alerts: Off'
                        : 'Alertas: Desactivadas'}
                    </p>
                  </div>
                  {showAdminShortcut && (
                    <div className="mb-1 pb-1 border-b border-[var(--border-subtle)] space-y-0.5">
                      <a
                        href="/admin"
                        role="menuitem"
                        onClick={() => setUserMenuOpen(false)}
                        className="flex items-center gap-2 min-h-[44px] px-3 rounded-[var(--r-sm)] text-[14px] font-medium text-[var(--accent-primary)] hover:bg-[var(--accent-tint)]"
                      >
                        <AdminNavIcon kind="shield" />
                        <span>Panel Admin</span>
                      </a>
                      <a
                        href="/admin/oficina"
                        role="menuitem"
                        onClick={() => setUserMenuOpen(false)}
                        className="flex items-center gap-2 min-h-[44px] px-3 rounded-[var(--r-sm)] text-[14px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                      >
                        <AdminNavIcon kind="office" />
                        <span>La Oficina 24/7</span>
                      </a>
                      <a
                        href="/admin/metricas"
                        role="menuitem"
                        onClick={() => setUserMenuOpen(false)}
                        className="flex items-center gap-2 min-h-[44px] px-3 rounded-[var(--r-sm)] text-[14px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                      >
                        <AdminNavIcon kind="chart" />
                        <span>Métricas y Pagos</span>
                      </a>
                    </div>
                  )}
                  <Link
                    href={`/mi-perfil${queryParam}`}
                    role="menuitem"
                    onClick={() => setUserMenuOpen(false)}
                    className="flex items-center min-h-[44px] px-3 rounded-[var(--r-sm)] text-[14px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                  >
                    {isEnglish ? 'My profile & alerts' : 'Mi perfil y alertas'}
                  </Link>
                  <Link
                    href={`/ofertas-guardadas${queryParam}`}
                    role="menuitem"
                    onClick={() => setUserMenuOpen(false)}
                    className="flex items-center min-h-[44px] px-3 rounded-[var(--r-sm)] text-[14px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                  >
                    {isEnglish ? 'Saved jobs' : 'Ofertas guardadas'}
                  </Link>
                  <div className="px-3 py-2 border-t border-[var(--border-subtle)] mt-1 flex items-center justify-between gap-2">
                    <span className="font-mono text-[13px] text-[var(--text-muted)]">Tema</span>
                    <ThemeSwitcher />
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleLogout}
                    className="w-full text-left flex items-center min-h-[44px] px-3 rounded-[var(--r-sm)] text-[14px] font-medium text-[var(--status-danger)] hover:bg-[var(--status-danger-tint)] cursor-pointer"
                  >
                    {isEnglish ? 'Sign out' : 'Cerrar sesión'}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <ThemeSwitcher compact={true} />
              <Link
                href={loginHref}
                rel="nofollow"
                className="inline-flex items-center min-h-[44px] px-3 text-[15px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap"
              >
                {isEnglish ? 'Sign in' : 'Acceder'}
              </Link>
            </div>
          )}

          <Link
            href={`/publicar-oferta${queryParam}`}
            className="btn-primary whitespace-nowrap"
          >
            {isEnglish ? 'Post a job' : 'Publicar oferta'}
          </Link>
        </div>

        {/* Tablet (640px-1023px) & Mobile (<640px) Controls */}
        <div className="flex lg:hidden items-center gap-2 shrink-0">
          {showAdminShortcut && (
            <a
              href="/admin"
              aria-label="Panel Administración"
              title="Panel Administración"
              className="w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-[var(--r-md)] bg-[var(--accent-tint)] border border-[var(--border-accent)] text-[var(--accent-primary)] text-[16px]"
            >
              <AdminNavIcon kind="shield" />
            </a>
          )}
          <Link
            href={`/ofertas-guardadas${queryParam}`}
            aria-label={isEnglish ? 'Saved jobs' : 'Ofertas guardadas'}
            className="lg:hidden relative w-11 h-11 flex items-center justify-center rounded-[var(--r-md)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.75" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
            </svg>
            {savedCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[20px] h-[20px] px-1 rounded-full bg-[var(--accent-primary)] text-[var(--accent-ink)] font-mono text-[13px] flex items-center justify-center tabular-nums">
                {savedCount > 99 ? '99+' : savedCount}
              </span>
            )}
          </Link>

          <div className="hidden sm:block">
            {viewportSlot === 'tablet' && <UserStreak lang={lang} />}
          </div>

          <Link
            href={`/publicar-oferta${queryParam}`}
            className="hidden sm:inline-flex btn-primary whitespace-nowrap"
          >
            {isEnglish ? 'Post a job' : 'Publicar oferta'}
          </Link>

          <button
            ref={menuTriggerRef}
            type="button"
            onClick={() => setIsOpen((prev) => !prev)}
            aria-expanded={isOpen}
            aria-controls="mobile-nav-drawer"
            aria-label={
              isOpen
                ? isEnglish
                  ? 'Close navigation menu'
                  : 'Cerrar menú de navegación'
                : isEnglish
                ? 'Open navigation menu'
                : 'Abrir menú de navegación'
            }
            className="btn-icon"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.75" viewBox="0 0 24 24" aria-hidden="true">
              {isOpen ? (
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              ) : (
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16M4 12h16M4 17h16" />
              )}
            </svg>
          </button>
        </div>

        {/* Desktop Flat Mega Panel for "Recursos" */}
        {megaOpen && (
          <div
            ref={megaPanelRef}
            id="desktop-mega-resources"
            className="hidden lg:block absolute top-full inset-x-0 mt-[1px] rounded-b-[var(--r-lg)] bg-[var(--bg-surface)] border border-t-0 border-[var(--border-subtle)] dark:shadow-[var(--shadow-overlay)] p-6 z-50"
            style={{ transformOrigin: 'top center' }}
            onMouseEnter={() => {
              if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
            }}
            onMouseLeave={closeMegaWithDelay}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setMegaOpen(false);
                megaTriggerRef.current?.focus();
                return;
              }
              const items = Array.from(megaPanelRef.current?.querySelectorAll<HTMLAnchorElement>('a[href]') || []);
              if (items.length === 0) return;
              const idx = items.indexOf(document.activeElement as HTMLAnchorElement);
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                items[(idx + 1) % items.length]?.focus();
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                items[(idx - 1 + items.length) % items.length]?.focus();
              } else if (e.key === 'Home') {
                e.preventDefault();
                items[0]?.focus();
              } else if (e.key === 'End') {
                e.preventDefault();
                items[items.length - 1]?.focus();
              }
            }}
            onBlur={(e) => {
              const related = e.relatedTarget as Node | null;
              if (!e.currentTarget.contains(related) && related !== megaTriggerRef.current) {
                setMegaOpen(false);
              }
            }}
          >
            <div className="grid-12 items-start">
              {megaColumns.map((col) => (
                <div key={col.heading} className="col-span-3">
                  <p className="font-mono text-[13px] font-medium text-[var(--text-muted)] mb-3">
                    {col.heading}
                  </p>
                  <ul className="space-y-1">
                    {col.links.map((item) => (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          aria-current={pathname === item.href ? 'page' : undefined}
                          onClick={() => setMegaOpen(false)}
                          className={`block py-1.5 text-[14px] font-medium transition-colors ${
                            pathname === item.href
                              ? 'text-[var(--accent-primary)]'
                              : 'text-[var(--text-secondary)] hover:text-[var(--accent-primary)]'
                          }`}
                        >
                          {item.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              <div className="col-span-3 rounded-[var(--r-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] p-4">
                <p className="font-mono text-[13px] font-medium text-[var(--status-emerald)] mb-1.5">
                  {isEnglish ? 'Live Benchmark' : 'Referencia salarial'}
                </p>
                <p className="text-[15px] font-medium text-[var(--text-primary)] leading-snug mb-2">
                  {isEnglish
                    ? 'Compare Spain IT salaries by stack and seniority.'
                    : 'Consulta percentiles P25–P75 por tecnología y ciudad.'}
                </p>
                <Link
                  href={`/salarios${queryParam}`}
                  onClick={() => setMegaOpen(false)}
                  className="link-arrow text-[14px]"
                >
                  {isEnglish ? 'Open salary calculator →' : 'Abrir calculadora salarial →'}
                </Link>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Mobile & Tablet Full-Screen Sheet (100dvh + overscroll-contain) */}
      {isOpen && (
        <div
          ref={mobileDrawerRef}
          id="mobile-nav-drawer"
          role="dialog"
          aria-modal="true"
          aria-label={isEnglish ? 'Mobile navigation menu' : 'Menú de navegación móvil'}
          tabIndex={-1}
          className="lg:hidden fixed inset-x-0 top-[var(--nav-total)] h-[calc(100dvh-var(--nav-total))] z-50 bg-[var(--bg-surface)] border-t border-[var(--border-subtle)] overflow-y-auto overscroll-y-contain"
        >
          <div className="wrap py-4 flex flex-col min-h-full justify-between pb-[calc(24px+var(--safe-bottom))]">
            <div>
              {!isHome && (
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    handleQuickSearch();
                  }}
                  className="btn-secondary w-full mb-3 flex items-center justify-between text-[15px]"
                >
                  <span>{isEnglish ? 'Search IT jobs' : 'Buscar ofertas'}</span>
                  <kbd className="font-mono text-[13px] px-1.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                    /
                  </kbd>
                </button>
              )}
              <nav aria-label={isEnglish ? 'Mobile navigation' : 'Navegación móvil'}>
                <ul className="divide-y divide-[var(--border-subtle)]">
                  {navLinks.map((link) => {
                    const active = isActiveLink(link.match);
                    return (
                      <li key={link.href}>
                        <Link
                          href={link.href}
                          aria-current={active ? 'page' : undefined}
                          onClick={() => setIsOpen(false)}
                          className={`flex items-center justify-between min-h-[56px] px-2 -mx-2 rounded-[var(--r-sm)] focus-visible:outline-offset-[-2px] text-[16px] font-medium ${
                            active
                              ? 'border-l-2 border-[var(--accent-primary)] pl-3 text-[var(--accent-primary)]'
                              : 'text-[var(--text-primary)]'
                          }`}
                        >
                          <span>{link.label}</span>
                          <span className="font-mono text-[13px] text-[var(--text-muted)]" aria-hidden="true">
                            →
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </nav>

              <div className="mt-6 pt-4 border-t border-[var(--border-subtle)] space-y-2">
                <p className="font-mono text-[13px] font-medium text-[var(--text-muted)] mb-2">
                  {isEnglish ? 'Resources & Tools' : 'Recursos y Herramientas'}
                </p>
                {megaColumns.map((col) => {
                  const groupOpen = mobileGroupOpen === col.heading;
                  return (
                    <div
                      key={col.heading}
                      className="rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] overflow-hidden"
                    >
                      <button
                        type="button"
                        aria-expanded={groupOpen}
                        onClick={() => setMobileGroupOpen(groupOpen ? null : col.heading)}
                        className="w-full min-h-[48px] px-3.5 flex items-center justify-between text-left text-[15px] font-medium text-[var(--text-primary)] cursor-pointer"
                      >
                        <span>{col.heading}</span>
                        <span className="font-mono text-[14px] text-[var(--text-muted)]" aria-hidden="true">
                          {groupOpen ? '−' : '+'}
                        </span>
                      </button>
                      {groupOpen && (
                        <div className="px-2 pb-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5 border-t border-[var(--border-subtle)] pt-2">
                          {col.links.map((item) => (
                            <Link
                              key={item.href}
                              href={item.href}
                              onClick={() => setIsOpen(false)}
                              className="flex items-center min-h-[44px] px-3 rounded-[var(--r-sm)] bg-[var(--bg-surface)] text-[14px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent-primary)]"
                            >
                              {item.label}
                            </Link>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="mt-8 pt-4 border-t border-[var(--border-subtle)] space-y-3">
              {showAdminShortcut && (
                <div className="grid grid-cols-3 gap-2">
                  <a
                    href="/admin"
                    onClick={() => setIsOpen(false)}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-2 rounded-[var(--r-md)] bg-[var(--accent-tint)] border border-[var(--border-accent)] text-[var(--accent-primary)] text-[13px] font-medium"
                  >
                    <AdminNavIcon kind="shield" />
                    <span>Admin</span>
                  </a>
                  <a
                    href="/admin/oficina"
                    onClick={() => setIsOpen(false)}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-2 rounded-[var(--r-md)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[13px] font-medium"
                  >
                    <AdminNavIcon kind="office" />
                    <span>Oficina</span>
                  </a>
                  <a
                    href="/admin/metricas"
                    onClick={() => setIsOpen(false)}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-2 rounded-[var(--r-md)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[13px] font-medium"
                  >
                    <AdminNavIcon kind="chart" />
                    <span>Métricas</span>
                  </a>
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <div className="sm:hidden">
                  {viewportSlot === 'mobile' && <UserStreak lang={lang} />}
                </div>
                <ThemeSwitcher />
              </div>

              <Link
                href={`/ofertas-guardadas${queryParam}`}
                onClick={() => setIsOpen(false)}
                className="btn-secondary w-full flex items-center justify-between"
              >
                <span>{isEnglish ? 'Saved jobs' : 'Ofertas guardadas'}</span>
                {savedCount > 0 && (
                  <span className="font-mono tabular-nums text-[13px] px-2 py-0.5 rounded-[var(--r-sm)] bg-[var(--accent-tint)] text-[var(--accent-primary)]">
                    {savedCount}
                  </span>
                )}
              </Link>

              {authUser ? (
                <div className="grid grid-cols-2 gap-2">
                  <Link
                    href={`/mi-perfil${queryParam}`}
                    onClick={() => setIsOpen(false)}
                    className="btn-secondary w-full"
                  >
                    {isEnglish ? 'Profile' : 'Mi perfil'}
                  </Link>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="min-h-[44px] px-4 rounded-[var(--r-btn)] border border-[var(--status-danger)] text-[var(--status-danger)] text-[15px] font-medium cursor-pointer"
                  >
                    {isEnglish ? 'Sign out' : 'Cerrar sesión'}
                  </button>
                </div>
              ) : (
                <Link
                  href={loginHref}
                  rel="nofollow"
                  onClick={() => setIsOpen(false)}
                  className="btn-secondary w-full"
                >
                  {isEnglish ? 'Sign in' : 'Acceder'}
                </Link>
              )}

              <Link
                href={`/publicar-oferta${queryParam}`}
                onClick={() => setIsOpen(false)}
                className="btn-primary w-full min-h-[48px]"
              >
                {isEnglish ? 'Post a job' : 'Publicar oferta'}
              </Link>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
