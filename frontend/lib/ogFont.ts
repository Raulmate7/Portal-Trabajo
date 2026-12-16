import fs from 'node:fs';
import path from 'node:path';

let cachedFontBuffer: ArrayBuffer | null = null;

/**
 * Carga una única vez la fuente TTF local incluida con Next.js (@vercel/og) para Satori,
 * evitando dependencias de fuentes del sistema Linux en producción (M06-014).
 */
export function getOgFontData(): ArrayBuffer | null {
  if (cachedFontBuffer) return cachedFontBuffer;
  const candidates = [
    path.join(process.cwd(), 'node_modules/next/dist/compiled/@vercel/og/noto-sans-v27-latin-regular.ttf'),
    path.join(process.cwd(), 'frontend/node_modules/next/dist/compiled/@vercel/og/noto-sans-v27-latin-regular.ttf'),
  ];
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        const buf = fs.readFileSync(candidate);
        cachedFontBuffer = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
        return cachedFontBuffer;
      }
    } catch {
      // Fallback limpio a fuente estándar de Satori si no existe el asset local
    }
  }
  return null;
}

export function buildOgFontsOption() {
  const data = getOgFontData();
  if (!data) return undefined;
  return [
    {
      name: 'Noto Sans',
      data,
      style: 'normal' as const,
      weight: 400 as const,
    },
  ];
}
