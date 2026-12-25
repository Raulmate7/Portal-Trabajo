import fs from 'node:fs';
import path from 'node:path';

let cachedFontBuffer: ArrayBuffer | null = null;
let warnedMissing = false;

/**
 * Carga una única vez la fuente TTF local para Satori.
 * R3-M04-030: Prioriza assets propios (`frontend/assets/fonts/Geist-Medium.ttf`)
 * con fallback controlado y aviso único si no está empaquetada.
 */
export function getOgFontData(): ArrayBuffer | null {
  if (cachedFontBuffer) return cachedFontBuffer;
  const candidates = [
    path.join(process.cwd(), 'assets/fonts/Geist-Medium.ttf'),
    path.join(process.cwd(), 'frontend/assets/fonts/Geist-Medium.ttf'),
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
      // Continuar con el siguiente candidato
    }
  }
  if (!warnedMissing) {
    warnedMissing = true;
    console.warn('[ogFont] No local TTF font found for Satori; using built-in default.');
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
