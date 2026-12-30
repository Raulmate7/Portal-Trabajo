import hashlib
import re
import unicodedata

COMPANY_SUFFIXES_RE = re.compile(
    r'\b(s\.?\s*coop\.?|s\.?l\.?l?\.?|s\.?l\.?u\.?|s\.?a\.?|s\.?r\.?l\.?|s\.?a\.?s\.?u?|s\.?p\.?a\.?|b\.?v\.?(?:\s*b\.?a\.?)?|n\.?v\.?|a\.?b\.?|oyj?|pte\.?|ag|kg|gmbh(?:\s*&\s*co\.?\s*kg)?|bvba|aps|a/s|inc\.?|ltd\.?|llc|corp\.?|technologies|technology|tech|consultores|grupo|spain|espa[nñ]a|iberia)\b',
    re.IGNORECASE,
)

_TRAILING_QUALIFIER_RE = re.compile(
    r'\s+[-–|]\s+(?:100%\s*)?(?:remoto|remote|teletrabajo|teletrabajo\s*100%|h[ií]brido|hybrid|presencial|onsite|on-site|madrid|barcelona|valencia|sevilla|bilbao|malaga|zaragoza|espa[nñ]a|spain|europe|europa|eu|emea|latam|worldwide|global)\b.*$',
    re.IGNORECASE,
)
_GENDER_MARKER_RE = re.compile(
    r'\b(?:h\s*/\s*m(?:\s*/\s*[dx])?|m\s*/\s*f(?:\s*/\s*[dx])?|f\s*/\s*m(?:\s*/\s*[dx])?|m\s*/\s*w(?:\s*/\s*d)?|o\s*/\s*a)\b',
    re.IGNORECASE,
)
_STOPWORDS = {'de', 'del', 'la', 'el', 'los', 'las', 'en', 'para', 'con', 'y', 'in', 'for', 'at', 'with', 'and', 'of', 'the', 'a', 'an'}

_SYNONYM_MAP = {
    'desarrollador': 'developer',
    'desarrolladora': 'developer',
    'programador': 'developer',
    'programadora': 'developer',
    'dev': 'developer',
    'ingeniero': 'engineer',
    'ingeniera': 'engineer',
    'arquitecto': 'architect',
    'arquitecta': 'architect',
    'analista': 'analyst',
    'consultor': 'consultant',
    'consultora': 'consultant',
    'tecnico': 'technician',
    'tecnica': 'technician',
    'administrador': 'administrator',
    'administradora': 'administrator',
    'datos': 'data',
    'sistemas': 'systems',
    'seguridad': 'security',
    'ciberseguridad': 'security',
    'movil': 'mobile',
    'nube': 'cloud',
    'sr': 'senior',
    'jr': 'junior',
    'becario': 'intern',
    'practicas': 'intern',
    'trainee': 'junior',
    'javascript': 'js',
    'typescript': 'ts',
}


def _strip_accents(text: str) -> str:
    return ''.join(
        c for c in unicodedata.normalize('NFKD', text or '')
        if not unicodedata.combining(c)
    )


def normalize_company(company: str) -> str:
    s = _strip_accents(company).lower()
    s = COMPANY_SUFFIXES_RE.sub(' ', s)
    s = re.sub(r'[^a-z0-9]+', ' ', s).strip()
    return s


_DISPOSABLE_PARENS_RE = re.compile(
    r'\(\s*(?:[^)]*\b(?:remoto|remote|h[ií]brido|hybrid|presencial|onsite|madrid|barcelona|valencia|sevilla|m[aá]laga|bilbao|zaragoza|espana|españa|spain|h/m|m/f|m/f/d|f/m|100%|all\s+genders|full[\s-]?time|part[\s-]?time|indefinido|temporal)\b[^)]*)\)',
    re.IGNORECASE,
)


def normalize_title_core(title: str) -> str:
    s = _strip_accents(title).lower().strip()
    # Solo eliminar paréntesis descartables (género/ubicación/modalidad), preservando stacks como (Python) vs (Java)
    s = _DISPOSABLE_PARENS_RE.sub(' ', s)
    s = _TRAILING_QUALIFIER_RE.sub('', s)
    s = _GENDER_MARKER_RE.sub(' ', s)
    s = re.sub(r'\bfull[\s-]+stack\b', 'fullstack', s)
    s = re.sub(r'\bback[\s-]+end\b', 'backend', s)
    s = re.sub(r'\bfront[\s-]+end\b', 'frontend', s)
    s = re.sub(r'\bdev[\s-]+ops\b', 'devops', s)
    s = re.sub(r'\bnode\.?\s*js\b', 'node', s)
    s = re.sub(r'\bnext\.?\s*js\b', 'nextjs', s)
    s = re.sub(r'\breact\.?\s*js\b', 'react', s)
    s = re.sub(r'\bvue\.?\s*js\b', 'vue', s)
    s = re.sub(r'[^a-z0-9+#]+', ' ', s).strip()

    tokens: list[str] = []
    for tok in s.split():
        if tok in _STOPWORDS:
            continue
        mapped = _SYNONYM_MAP.get(tok, tok)
        tokens.append(mapped)
    return ' '.join(sorted(set(tokens)))


def compute_dedup_hash(company: str, title: str, work_mode: str = '') -> str:
    """Genera un hash SHA-256 canónico (con tokens ordenados para detectar permutaciones ES/EN)."""
    canon = f"{normalize_company(company)}|{normalize_title_core(title)}|{(work_mode or '').lower().strip()}"
    return hashlib.sha256(canon.encode('utf-8')).hexdigest()


def compute_dedup_hash_loose(company: str, title: str) -> str:
    """Hash canónico independiente de work_mode para fusionar clones entre fuentes con modalidad distinta."""
    canon = f"{normalize_company(company)}|{normalize_title_core(title)}"
    return hashlib.sha256(canon.encode('utf-8')).hexdigest()


def token_jaccard_similarity(a: str, b: str) -> float:
    ta = set(normalize_title_core(a).split())
    tb = set(normalize_title_core(b).split())
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / len(ta | tb)
