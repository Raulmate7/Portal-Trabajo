import { decodeHtmlEntities } from './htmlEntities';

export function slugify(text: string): string {
  return decodeHtmlEntities(text)
    .toString()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // Elimina acentos
    .toLowerCase()
    .trim()
    .replace(/c\+\+/g, 'cpp')
    .replace(/c#/g, 'csharp')
    .replace(/f#/g, 'fsharp')
    .replace(/\.net/g, 'dotnet')
    .replace(/node\.js/g, 'nodejs')
    .replace(/[/&|+]+/g, '-')        // Separadores compuestos -> guión (M07-024)
    .replace(/\s+/g, '-')           // Reemplaza espacios con -
    .replace(/[^a-z0-9\-]+/g, '')   // Elimina caracteres especiales (alineado con Python)
    .replace(/\-\-+/g, '-')         // Evita guiones dobles
    .replace(/^-+/, '')             // Quita guión inicial
    .replace(/-+$/, '');            // Quita guión final
}

const SLUG_SPANISH_CITIES = [
  'madrid',
  'barcelona',
  'valencia',
  'sevilla',
  'malaga',
  'bilbao',
  'zaragoza',
];

function truncateSlugPrefix(slug: string, maxLen: number = 70): string {
  if (slug.length <= maxLen) return slug;
  const slice = slug.slice(0, maxLen);
  const lastDash = slice.lastIndexOf('-');
  const trimmed = (lastDash > 0 ? slice.slice(0, lastDash) : slice).replace(/-+$/, '');
  return trimmed || slice.replace(/-+$/, '');
}

export function compactLocationForSlug(location?: string | null): string {
  if (!location) return '';
  const low = decodeHtmlEntities(location)
    .toString()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  if (!low) return '';
  if (/remoto|remote|teletrabajo|worldwide|anywhere|work\s*from\s*home|telecommute/.test(low)) {
    const matchedCity = SLUG_SPANISH_CITIES.find((c) => new RegExp(`\\b${c}\\b`).test(low));
    if (matchedCity) return `remoto-${matchedCity}`;
    if (/\b(?:espana|spain)\b/.test(low)) return 'remoto-espana';
    return 'remoto';
  }
  const firstSegment = location.split(/[,(/]/)[0]?.trim() || '';
  return truncateSlugPrefix(slugify(firstSegment), 25);
}

const REMOTE_TITLE_RE = /remoto|remote|teletrabajo|worldwide|anywhere|work\s*from\s*home|telecommute/i;
const GENERIC_REMOTE_CITY_RE = /^(?:remoto|remote|teletrabajo|worldwide|anywhere|global|international|internacional|mundial)(?:\s+in\s+the\s+world)?$/i;

export function formatJobLocationForTitle(
  location?: string | null,
  workMode?: string | null,
  titleText?: string | null,
  isEnglish: boolean = false
): { isRemote: boolean; modality: string; cleanCity: string; locationPhrase: string } {
  const rawLoc = decodeHtmlEntities(location || '').trim();
  const modeLower = String(workMode || '').trim().toLowerCase();
  const hay = `${rawLoc} ${titleText || ''}`.toLowerCase();
  const isRemote = modeLower === 'remote' || REMOTE_TITLE_RE.test(hay);
  const isHybrid = !isRemote && (modeLower === 'hybrid' || /h[ií]brido|hybrid/.test(hay));
  const modality = isEnglish
    ? (isRemote ? 'Remote' : isHybrid ? 'Hybrid' : 'On-site')
    : (isRemote ? 'Remoto' : isHybrid ? 'Híbrido' : 'Presencial');

  // Limpiar listas multi-país y paréntesis cerrados o sin cerrar ("Remoto (Anguilla, Antigua...)" -> "Remoto")
  const baseSegment = rawLoc
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\([^)]*$/, '')
    .split(',')[0]
    .replace(/\s+/g, ' ')
    .trim();

  const isGenericRemote = !baseSegment || GENERIC_REMOTE_CITY_RE.test(baseSegment);
  const defaultCountry = isEnglish ? 'Spain' : 'España';
  const cleanCity = isGenericRemote
    ? (isRemote ? (isEnglish ? 'Remote' : 'Remoto') : defaultCountry)
    : baseSegment.slice(0, 32).trim();

  const prep = isEnglish ? 'in' : 'en';
  const locationPhrase = isRemote && isGenericRemote
    ? modality
    : `${modality} ${prep} ${cleanCity}`;

  return { isRemote, modality, cleanCity, locationPhrase };
}

export function getJobSlug(job: {
  id: string | number;
  title: string;
  title_es?: string | null;
  company?: string | null;
  location?: string | null;
}): string {
  const titlePart = truncateSlugPrefix(slugify(job.title_es || job.title || ''), 40);
  const locationPart = compactLocationForSlug(job.location);
  const companyPart =
    job.company && job.company !== 'Desconocida'
      ? truncateSlugPrefix(slugify(job.company), 20)
      : '';

  const slugParts = truncateSlugPrefix([titlePart, locationPart, companyPart].filter(Boolean).join('-'), 70);
  return slugParts ? `${slugParts}-${job.id}` : String(job.id);
}

export function getNumericId(idParam: string): string {
  // 0. Si ya es un UUID completo sin slug delante (evita que -(\d+)$ trunque el último segmento si es solo dígitos)
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idParam)) {
    return idParam;
  }

  // 1. Intentar emparejar UUID al final del slug (ej: nombre-empresa-6c11124d-1428-4ef3-9dbd-f6cd879097b0)
  const uuidMatch = idParam.match(/-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i);
  if (uuidMatch) return uuidMatch[1];
  
  // 2. Intentar emparejar ID numérico al final del slug (ej: nombre-empresa-123)
  const numericMatch = idParam.match(/-(\d+)$/);
  if (numericMatch) return numericMatch[1];
  
  return idParam;
}
