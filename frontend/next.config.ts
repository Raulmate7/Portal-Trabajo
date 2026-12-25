import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  outputFileTracingRoot: path.resolve(__dirname),
  // Permite builds en vivo sin carrera ENOTEMPTY con route-cache (bug t++ en recursiveDelete de Next 15)
  cleanDistDir: process.env.NEXT_CLEAN_DIST_DIR !== '0',
  // Le decimos a Next.js que 'mysql2' es una librería de servidor y no debe empaquetarla
  serverExternalPackages: ['mysql2'],
  // Habilitar compresión gzip/brotli en el servidor Next.js
  compress: true,
  // Vector 32: Deshabilitar cabecera informativa de tecnología para prevenir fingerprinting
  poweredByHeader: false,
  reactStrictMode: true,
  experimental: {
    serverActions: {
      allowedOrigins:
        process.env.NODE_ENV !== 'production'
          ? ['portalempleoit.com', 'www.portalempleoit.com', 'localhost:3000']
          : ['portalempleoit.com', 'www.portalempleoit.com'],
    },
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  images: {
    formats: ['image/avif', 'image/webp'],
    minimumCacheTTL: 604800,
    imageSizes: [32, 40, 48, 56, 64, 96, 128, 256],
    deviceSizes: [320, 640, 768, 1024, 1280, 1440, 1920],
  },
  async headers() {
    return [
      {
        source: '/((?!api/widget$).*)',
        headers: [
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
        ],
      },
      // Cabeceras de Seguridad Globales (Vector 31)
      {
        source: '/(.*)',
        headers: [
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), usb=()',
          },
          {
            key: 'Cross-Origin-Opener-Policy',
            value: 'same-origin-allow-popups',
          },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
        ],
      },
      // Caché de larga duración para assets estáticos de Next.js (hashes en el nombre)
      {
        source: '/_next/static/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      // Caché optimizada para assets estáticos en / (servidos desde frontend/public/)
      {
        source: '/:asset(icon-.*\\.png|apple-touch-icon\\.png|logo\\.png|og-image\\.png|icon\\.svg|favicon\\.ico)',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=604800, stale-while-revalidate=2592000',
          },
        ],
      },
      {
        source: '/manifest.json',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=86400, stale-while-revalidate=604800',
          },
        ],
      },
      {
        source: '/sw.js',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=0, must-revalidate',
          },
          {
            key: 'X-Robots-Tag',
            value: 'noindex, nofollow',
          },
        ],
      },
      {
        source: '/OneSignalSDKWorker.js',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=0, must-revalidate',
          },
          {
            key: 'X-Robots-Tag',
            value: 'noindex, nofollow',
          },
        ],
      },
      // Caché existente para páginas de trabajos
      {
        source: '/trabajos/(.*)',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, s-maxage=300, stale-while-revalidate=600',
          },
        ],
      },
    ];
  },
  async redirects() {
    return [
      {
        source: '/oferta/:id',
        destination: '/job/:id',
        permanent: true,
      },
      {
        source: '/trabajo-remoto/:tech',
        destination: '/trabajos/:tech-remoto',
        permanent: true,
      },
      {
        source: '/trabajo-:ciudad(madrid|barcelona|valencia|malaga|sevilla|bilbao|zaragoza|alicante|murcia|vigo|coruna|granada|valladolid|santander|pamplona|palma|gijon|oviedo|san-sebastian|donostia|las-palmas|cordoba|cadiz|almeria|jaen|leon|castellon)/:tech',
        destination: '/trabajos/:tech-en-:ciudad',
        permanent: true,
      },
      {
        source: '/trabajo/remoto/:tech',
        destination: '/trabajos/:tech-remoto',
        permanent: true,
      },
      {
        source: '/trabajo/:ciudad/:tech',
        destination: '/trabajos/:tech-en-:ciudad',
        permanent: true,
      },
      {
        source: '/empleo-tech/remoto',
        destination: '/trabajo-remoto',
        permanent: true,
      },
      {
        source: '/empleo-tech/:ciudad(madrid|barcelona|valencia|malaga|sevilla|bilbao|zaragoza)',
        destination: '/trabajo-:ciudad',
        permanent: true,
      },
      {
        source: '/empleo-tech/:ciudad',
        destination: '/trabajos/informatica-tecnologia-en-:ciudad',
        permanent: true,
      },
      {
        source: '/trabajos/informatica-tecnologia-en-:ciudad(madrid|barcelona|valencia|malaga|sevilla|bilbao|zaragoza)',
        destination: '/trabajo-:ciudad',
        permanent: true,
      },
      {
        source: '/trabajos/data-ai',
        destination: '/trabajos/data',
        permanent: true,
      },
      {
        source: '/trabajos/data-ai-en-:ciudad',
        destination: '/trabajos/data-en-:ciudad',
        permanent: true,
      },
      {
        source: '/trabajos/data-ai-remoto',
        destination: '/trabajos/data-remoto',
        permanent: true,
      },
      {
        source: '/trabajos/cloud-devops',
        destination: '/trabajos/cloud',
        permanent: true,
      },
      {
        source: '/trabajos/cloud-devops-en-:ciudad',
        destination: '/trabajos/cloud-en-:ciudad',
        permanent: true,
      },
      {
        source: '/trabajos/cloud-devops-remoto',
        destination: '/trabajos/cloud-remoto',
        permanent: true,
      },
      {
        source: '/empleadores/:sector',
        destination: '/trabajos/:sector/empresas',
        permanent: true,
      },
      {
        source: '/en/glosario/:term',
        destination: '/glosario/:term',
        permanent: true,
      },
      {
        source: '/en/entrevistas/:tech',
        destination: '/entrevistas/:tech',
        permanent: true,
      },
      {
        source: '/guardados',
        destination: '/ofertas-guardadas',
        permanent: true,
      },
      {
        source: '/trabajos-en-remoto',
        destination: '/trabajo-remoto',
        permanent: true,
      },
      {
        source: '/empleo-remoto',
        destination: '/trabajo-remoto',
        permanent: true,
      },
      {
        source: '/primer-empleo-it',
        destination: '/trabajos/informatica-tecnologia-junior',
        permanent: true,
      },
      {
        source: '/publicar',
        destination: '/publicar-oferta',
        permanent: true,
      },
      {
        source: '/calculadora-sueldo-neto',
        destination: '/salarios',
        permanent: true,
      },
      {
        source: '/preferencias',
        destination: '/mi-perfil',
        permanent: true,
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: '/cuanto-gana-un-:rol-en-espana',
        destination: '/cuanto-gana/:rol',
      },
      {
        source: '/:key([a-fA-F0-9]{16,64}).txt',
        destination: '/api/indexnow-key?key=:key',
      },
    ];
  },
};

export default nextConfig;
