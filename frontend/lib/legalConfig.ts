/**
 * Configuración legal centralizada del titular del portal (LSSI-CE Art. 10, RGPD Art. 13, TRLGDCU Art. 97).
 * Fuente única de verdad compartida por Aviso Legal, Términos, Política de Privacidad y respuestas legales.
 */
export const LEGAL_CONFIG = {
  brandName: 'Portal Trabajo IT',
  domain: 'portalempleoit.com',
  owner: process.env.NEXT_PUBLIC_LEGAL_OWNER || 'Raúl Mateo (Portal Trabajo IT)',
  nif: process.env.NEXT_PUBLIC_LEGAL_NIF || 'Pendiente de publicación en entorno (solicitar identificador fiscal directo en contacto@portalempleoit.com)',
  address: process.env.NEXT_PUBLIC_LEGAL_ADDRESS || 'Madrid, España (domicilio de notificaciones: contacto@portalempleoit.com)',
  email: process.env.NEXT_PUBLIC_LEGAL_EMAIL || 'contacto@portalempleoit.com',
  registry: process.env.NEXT_PUBLIC_LEGAL_REGISTRY || 'Actividad profesional / servicio digital en España (no sujeta a inscripción obligatoria en Registro Mercantil salvo constitución societaria)',
} as const;

const LEGAL_MASK_KEY = 0x5a;

const SPANISH_TAX_ID_RE = /^(?:\d{8}[A-HJ-NP-TV-Z]|[XYZ]\d{7}[A-HJ-NP-TV-Z]|[ABCDEFGHJKLMNPQRSUVW]\d{7}[0-9A-J])$/i;

export function isValidSpanishTaxId(raw: string | null | undefined): boolean {
  const clean = String(raw || '').replace(/[\s-]/g, '').trim().toUpperCase();
  return SPANISH_TAX_ID_RE.test(clean);
}

export function isLegalConfigComplete(): boolean {
  const lowNif = LEGAL_CONFIG.nif.toLowerCase();
  const lowAddr = LEGAL_CONFIG.address.toLowerCase();
  const hasPlaceholder =
    lowNif.includes('pendiente') ||
    lowNif === '12345678z' ||
    lowAddr.includes('domicilio de notificaciones:') ||
    lowAddr.includes('calle principal 1');
  return !hasPlaceholder && isValidSpanishTaxId(LEGAL_CONFIG.nif) && Boolean(LEGAL_CONFIG.owner && LEGAL_CONFIG.address);
}

/**
 * Codifica de forma reversible NIF y dirección para que no aparezcan en claro en HTML SSR / RSC.
 */
export function encodeLegalValue(raw: string): string {
  const bytes = new TextEncoder().encode(raw || '');
  let out = '';
  for (let i = bytes.length - 1; i >= 0; i--) {
    out += (bytes[i] ^ LEGAL_MASK_KEY).toString(16).padStart(2, '0');
  }
  return out;
}

export function decodeLegalValue(encoded: string): string {
  if (!encoded || encoded.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(encoded)) {
    return '';
  }
  const bytes = new Uint8Array(encoded.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    const byteIdx = bytes.length - 1 - i;
    bytes[byteIdx] = parseInt(encoded.slice(i * 2, i * 2 + 2), 16) ^ LEGAL_MASK_KEY;
  }
  return new TextDecoder().decode(bytes);
}
