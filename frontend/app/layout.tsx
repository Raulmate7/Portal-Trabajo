import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import Footer from "@/components/Footer";
import { BASE_URL } from "@/lib/constants";
import Header from "@/components/Header";
import { Suspense } from "react";
import ClientOnlyWidgets from "@/components/ClientOnlyWidgets";
import { CONSENT_MODE_INIT_SCRIPT, THEME_INITIALIZER_SCRIPT } from "@/lib/headScripts";


const geistSans = Geist({
  subsets: ["latin"],
  display: "swap",
  preload: true,
  adjustFontFallback: true,
  fallback: ["system-ui", "-apple-system", "sans-serif"],
  variable: "--font-geist-sans",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
  preload: false,
  adjustFontFallback: true,
  variable: "--font-geist-mono",
});

export const viewport: Viewport = {
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#eef0f3" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0d14" },
  ],
};

export const metadata: Metadata = {
  manifest: "/manifest.json",
  metadataBase: new URL(BASE_URL),
  appleWebApp: {
    capable: true,
    title: "Trabajo IT",
    statusBarStyle: "default",
  },
  title: {
    default: "Portal Trabajo IT | Ofertas de Empleo Tech en España",
    template: "%s | Portal Trabajo IT",
  },
  description:
    "Agregador de ofertas de empleo para programadores en España. Vacantes de Java, Python, React, Node.js, DevOps, Data Science, AWS y más. Actualizado cada 6 horas.",
  keywords: [
    "ofertas trabajo programación españa",
    "empleo desarrollador",
    "trabajo java españa",
    "trabajo python españa",
    "trabajo react españa",
    "trabajo remoto programacion",
    "trabajo frontend backend madrid barcelona",
    "vacantes IT españa",
    "empleo informatica",
    "empleo programador 2026",
    "trabajo informatica sin experiencia",
    "bolsa empleo tech España",
    "vacantes IT España 2026",
    "salarios programadores españa"
  ],
  authors: [{ name: "Portal Trabajo IT" }],
  creator: "Portal Trabajo IT",
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-image-preview': 'large',
      'max-snippet': -1,
      'max-video-preview': -1,
    },
  },
  openGraph: {
    type: "website",
    locale: "es_ES",
    url: BASE_URL,
    siteName: "Portal Trabajo IT",
    title: "Portal Trabajo IT | Ofertas de Empleo Tech en España",
    description:
      "Las mejores ofertas de trabajo para programadores en España. Java, Python, React, DevOps y más. Actualizado cada 6 horas.",
    images: [
      {
        url: `${BASE_URL}/og-image.png`,
        width: 1200,
        height: 630,
        alt: "Portal Trabajo IT — Ofertas de empleo para desarrolladores en España",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Portal Trabajo IT | Ofertas de Empleo Tech en España",
    description:
      "Las mejores ofertas de trabajo para programadores en España. Actualizado cada 6 horas.",
    images: [`${BASE_URL}/og-image.png`],
  },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
  alternates: {
    types: {
      'application/rss+xml': `${BASE_URL}/feed.xml`,
    },
  },
  other: {
    "impact-site-verification": "2348664d-36c1-45a5-8a74-a2dd472c4343",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // M04-003: Layout raíz estático sin lectura de headers() por petición para desbloquear SSG/ISR en rutas públicas.
  const adsenseClientId = process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID || "";
  const onesignalAppId = process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID || "";
  const gaMeasurementId = process.env.NEXT_PUBLIC_GA_ID || "";

  return (
    <html
      lang="es"
      suppressHydrationWarning
      data-motion="true"
      className={`${geistSans.variable} ${geistMono.variable}`}
    >
      <head>
        {/* Google Consent Mode v2 por defecto denegado */}
        <script
          id="google-consent-mode-init"
          dangerouslySetInnerHTML={{ __html: CONSENT_MODE_INIT_SCRIPT }}
        />
        {/* Inicializador de Tema Oscuro automático según sistema para evitar flash de color */}
        <script
          id="theme-initializer"
          dangerouslySetInnerHTML={{ __html: THEME_INITIALIZER_SCRIPT }}
        />
      </head>
      <body className="font-sans antialiased min-h-dvh flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)] selection:bg-[var(--accent-tint)] selection:text-[var(--accent-primary)]">
        <Suspense fallback={<div className="fixed top-0 inset-x-0 z-40 h-[var(--nav-total)] pt-[var(--safe-top)] bg-[var(--bg-surface)] border-b border-[var(--border-subtle)]" />}>
          <Header defaultLang="es" />
        </Suspense>
        <div id="top" tabIndex={-1} className="flex-grow pt-[var(--nav-total)] outline-none">
          <div id="main-content" tabIndex={-1} className="outline-none">
            {children}
          </div>
        </div>
        <Footer />
        <ClientOnlyWidgets
          adsenseClientId={adsenseClientId}
          onesignalAppId={onesignalAppId}
          gaMeasurementId={gaMeasurementId}
        />
      </body>
    </html>
  );
}
