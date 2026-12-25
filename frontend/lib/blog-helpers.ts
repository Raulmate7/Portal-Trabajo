export interface EditorialPostLike {
  slug?: string | null;
  postType?: string | null;
  post_type?: string | null;
  author?: string | null;
}

/**
 * R3-M06-009: Única fuente de verdad para clasificar contenido editorial
 * como noticia (`/noticias/<slug>`) vs guía/artículo (`/blog/<slug>`).
 */
export function isNewsPost(post: EditorialPostLike): boolean {
  const slug = String(post.slug || '').trim().toLowerCase();
  const postType = String(post.postType ?? post.post_type ?? '').trim().toLowerCase();
  const author = String(post.author || '').trim().toLowerCase();
  return (
    slug.startsWith('tendencias-') ||
    postType === 'news' ||
    author === 'sistema de tendencias it'
  );
}

export function getEditorialPath(post: EditorialPostLike): string {
  const slug = String(post.slug || '').trim();
  const seg = isNewsPost(post) ? 'noticias' : 'blog';
  return `/${seg}/${slug}`;
}

/**
 * R3-M06-017: Elimina bloques de código cercados (```...```) antes de extraer
 * encabezados H2 para TOC o pasos de HowTo JSON-LD.
 */
export function stripCodeBlocks(md: string): string {
  if (!md) return '';
  return md.replace(/```[\s\S]*?```/g, '');
}

/**
 * R3-M06-022: Convierte una fecha arbitraria a ISO-8601 sin lanzar RangeError.
 */
export function toSafeIsoString(
  val: string | number | Date | null | undefined,
  fallback?: Date | string | null
): string | undefined {
  if (val !== null && val !== undefined && val !== '') {
    const d = val instanceof Date ? val : new Date(val);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString();
    }
  }
  if (fallback !== undefined) {
    if (fallback === null) return undefined;
    const f = fallback instanceof Date ? fallback : new Date(fallback);
    if (!Number.isNaN(f.getTime())) return f.toISOString();
  }
  return undefined;
}

/**
 * R3-M06-022: Formatea una fecha a es-ES sin exponer ISO crudo ni lanzar errores.
 */
export function formatEsDate(
  val: string | number | Date | null | undefined,
  options: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'long', day: 'numeric' }
): string {
  if (!val) return '';
  const d = val instanceof Date ? val : new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleDateString('es-ES', options);
}

/**
 * R3-M06-029: Actualiza años evergreen (placeholder {YEAR}, [202x], o años de edición
 * en contextos de guía/actualidad) sin alterar fechas históricas reales (ej. "en 2021").
 */
export function refreshEvergreenYear(text: string, currentYear: string | number): string {
  if (!text) return '';
  const yearNum = Number(currentYear);
  const yearStr = String(currentYear);
  if (!Number.isFinite(yearNum) || yearNum < 2024) return text;

  return text
    .replace(/\{YEAR\}/gi, yearStr)
    .replace(/\[202[4-9]\]/g, `[${yearStr}]`)
    .replace(
      /\b(a[ñn]o|gu[ií]a|salarios?|mercado|tendencias?|informe|cv|portafolio|empleo|carrera|ranking|edici[oó]n)((?:\s+(?:de|del|en|para|it|tech|espana|españa|programador(?:es)?|desarrollador(?:es)?|software)){0,4})\s+(202[5-9])\b/gi,
      (_match, prefix, mid, _yr) => `${prefix}${mid} ${yearStr}`
    )
    .replace(/\b(202[5-9])\b(?=\s*[:|—–-]\s*|\s*$)/g, yearStr);
}

/**
 * R3-M06-017 / R3-M06-022: Determina si una firma editorial corresponde a una
 * organización colectiva o a una persona física identificable.
 */
export function isOrganizationalAuthor(author: string | null | undefined): boolean {
  const a = String(author || '').trim();
  if (!a) return true;
  // "Equipo Portal Empleo" se mapea en AuthorBox a Raúl M. (creador real) -> Person
  if (/^equipo portal empleo$/i.test(a)) return false;
  return /sistema|equipo|redacci[oó]n|podcast|editorial|portal trabajo/i.test(a);
}
