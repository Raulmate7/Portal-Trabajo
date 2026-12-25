export interface CcaaStat {
  name: string;
  count: number;
  averageSalary: number | null;
  medianSalary: number | null;
  remotePct: number;
  code: string;
  colorClass?: string;
}

export function pickCcaaColorClass(count: number, maxCount: number): string {
  const ratio = maxCount > 0 ? count / maxCount : 0;
  if (ratio >= 0.45) {
    return 'bg-[var(--accent-tint)] border-[var(--border-accent)] text-[var(--accent-primary)]';
  }
  if (ratio >= 0.15) {
    return 'bg-[var(--status-emerald-tint)] border-[var(--status-emerald)]/25 text-[var(--status-emerald)]';
  }
  return 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-primary)]';
}

export const CCAA_CODES: Record<string, string> = {
  Madrid: 'MD',
  Cataluña: 'CT',
  'Comunidad Valenciana': 'VC',
  Andalucía: 'AN',
  'País Vasco': 'PV',
  Aragón: 'AR',
  Galicia: 'GA',
  Asturias: 'AS',
  Cantabria: 'CB',
  Navarra: 'NC',
  'La Rioja': 'RI',
  Murcia: 'MC',
  'Islas Baleares': 'IB',
  'Islas Canarias': 'CN',
  'Castilla-La Mancha': 'CM',
  'Castilla y León': 'CL',
  Extremadura: 'EX',
  Ceuta: 'CE',
  Melilla: 'ML',
  'Nacional / Multi-sede': 'ES',
  Remoto: 'RM',
  Otros: 'OT',
};

const NON_SPAIN_SALARY_PATTERNS = [
  'united states',
  'usa',
  'united kingdom',
  'london',
  'switzerland',
  'germany',
  'canada',
  'worldwide',
  'san francisco',
  'new york',
];

/**
 * R3-M05-011: Predicado puro equivalente a SPAIN_NATIONAL_SALARY_FILTER para filtrar medianas regionales.
 */
export function isSpainNationalSalaryRow(row: {
  salary_currency?: string | null;
  location?: string | null;
}): boolean {
  const curr = String(row.salary_currency || '').trim().toUpperCase();
  if (curr && curr !== 'EUR' && curr !== '€') return false;
  const loc = String(row.location || '').toLowerCase();
  return !NON_SPAIN_SALARY_PATTERNS.some((p) => loc.includes(p));
}

export function mapLocationToCcaa(location: string): string {
  const loc = (location || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  if (!loc) return 'Otros';

  // R3-M05-011: Detectar ciudad/provincia española ANTES de 'remoto' para que "Madrid (Remoto)" cuente en Madrid
  if (
    loc.includes('madrid') ||
    loc.includes('alcobendas') ||
    loc.includes('las rozas') ||
    loc.includes('pozuelo') ||
    loc.includes('getafe') ||
    loc.includes('tres cantos') ||
    loc.includes('majadahonda') ||
    loc.includes('boadilla')
  ) {
    return 'Madrid';
  }
  if (
    loc.includes('barcelona') ||
    loc.includes('catalun') ||
    loc.includes('girona') ||
    loc.includes('tarragona') ||
    loc.includes('lleida') ||
    loc.includes('sant cugat') ||
    loc.includes('sabadell') ||
    loc.includes('hospitalet') ||
    loc.includes('badalona') ||
    loc.includes('terrassa')
  ) {
    return 'Cataluña';
  }
  if (
    loc.includes('valencia') ||
    loc.includes('alicante') ||
    loc.includes('castellon') ||
    loc.includes('elche') ||
    loc.includes('alacant') ||
    loc.includes('paterna')
  ) {
    return 'Comunidad Valenciana';
  }
  if (
    loc.includes('sevilla') ||
    loc.includes('malaga') ||
    loc.includes('marbella') ||
    loc.includes('granada') ||
    loc.includes('cordoba') ||
    loc.includes('cadiz') ||
    loc.includes('almeria') ||
    loc.includes('huelva') ||
    loc.includes('jaen') ||
    loc.includes('andalu')
  ) {
    return 'Andalucía';
  }
  if (
    loc.includes('bilbao') ||
    loc.includes('barakaldo') ||
    loc.includes('vizcaya') ||
    loc.includes('bizkaia') ||
    loc.includes('san sebastian') ||
    loc.includes('donostia') ||
    loc.includes('gipuzkoa') ||
    loc.includes('vitoria') ||
    loc.includes('alava') ||
    loc.includes('pais vasco') ||
    loc.includes('euskadi')
  ) {
    return 'País Vasco';
  }
  if (loc.includes('zaragoza') || loc.includes('huesca') || loc.includes('teruel') || loc.includes('aragon')) {
    return 'Aragón';
  }
  if (loc.includes('coruna') || loc.includes('vigo') || loc.includes('pontevedra') || loc.includes('santiago de compostela') || loc.includes('ourense') || loc.includes('lugo') || loc.includes('galicia')) {
    return 'Galicia';
  }
  if (loc.includes('oviedo') || loc.includes('gijon') || loc.includes('aviles') || loc.includes('asturias')) {
    return 'Asturias';
  }
  if (loc.includes('santander') || loc.includes('cantabria') || loc.includes('torrelavega')) {
    return 'Cantabria';
  }
  if (loc.includes('pamplona') || loc.includes('navarra') || loc.includes('iruna')) {
    return 'Navarra';
  }
  if (loc.includes('logrono') || loc.includes('rioja')) {
    return 'La Rioja';
  }
  if (loc.includes('murcia') || loc.includes('cartagena')) {
    return 'Murcia';
  }
  if (loc.includes('palma') || loc.includes('mallorca') || loc.includes('baleares') || loc.includes('ibiza') || loc.includes('menorca')) {
    return 'Islas Baleares';
  }
  if (loc.includes('tenerife') || loc.includes('las palmas') || loc.includes('gran canaria') || loc.includes('canarias')) {
    return 'Islas Canarias';
  }
  if (loc.includes('toledo') || loc.includes('albacete') || loc.includes('ciudad real') || loc.includes('cuenca') || loc.includes('guadalajara') || loc.includes('castilla-la mancha') || loc.includes('castilla la mancha')) {
    return 'Castilla-La Mancha';
  }
  if (
    loc.includes('valladolid') ||
    /\bleon\b/.test(loc) ||
    loc.includes('salamanca') ||
    loc.includes('burgos') ||
    loc.includes('zamora') ||
    loc.includes('palencia') ||
    loc.includes('segovia') ||
    loc.includes('avila') ||
    loc.includes('soria') ||
    loc.includes('castilla y leon')
  ) {
    return 'Castilla y León';
  }
  if (loc.includes('badajoz') || loc.includes('caceres') || loc.includes('merida') || loc.includes('extremadura')) {
    return 'Extremadura';
  }
  if (/\bceuta\b/.test(loc)) {
    return 'Ceuta';
  }
  if (/\bmelilla\b/.test(loc)) {
    return 'Melilla';
  }

  if (loc.includes('remoto') || loc.includes('remote') || loc.includes('teletrabajo') || loc.includes('anywhere')) {
    return 'Remoto';
  }

  if (
    loc === 'espana' ||
    loc === 'spain' ||
    loc.includes('toda espana') ||
    loc.includes('todo el pais') ||
    loc.includes('nacional') ||
    loc.includes('multi-sede')
  ) {
    return 'Nacional / Multi-sede';
  }

  return 'Otros';
}
