import json
import re

_NON_IT_TITLE_BLACKLIST_RE = re.compile(
    r"\b("
    r"child\s*care|childcare|babysitter|nanny|nurse|nursing|physician|doctor|therapist|"
    r"teacher|tutor|professor|social\s*worker|policy\s*specialist|case\s*manager|"
    r"accountant|bookkeeper|payroll|tax\s*advisor|legal\s*counsel|attorney|lawyer|paralegal|"
    r"recruiter|talent\s*acquisition|hr\s*generalist|people\s*partner|"
    r"sales\s*representative|account\s*executive|business\s*development|sdr|bdr|cashier|barista|"
    r"warehouse|forklift|driver|delivery|janitor|cleaner|chef|waiter|receptionist|"
    r"office\s*manager|executive\s*assistant|marketing\s*coordinator|copywriter|"
    r"farmacovigilancia|pharmacovigilance|editor\s+de\s+v[ií]deo|video\s+editor|"
    r"profesor(?:\s+particular)?|docente|atenci[oó]n\s+al\s+cliente|"
    r"consultor\s+de\s+soporte\s+al\s+cliente|customer\s+support\s+(?:specialist|representative|agent)"
    r")\b",
    re.IGNORECASE,
)

_ACADEMY_OR_BOOTCAMP_SPAM_RE = re.compile(
    r"\b("
    r"bootcamp|curso\s+(?:intensivo|gratuito|bonificado|online|de\s+programaci[oó]n)|"
    r"academia\s+(?:it|tech|de\s+programaci[oó]n|de\s+c[oó]digo)|"
    r"f[oó]rmate\s+como|m[aá]ster\s+(?:universitario|oficial|profesional|en\s+)|"
    r"aprende\s+(?:a\s+programar|desde\s+cero)|plazas\s+limitadas|"
    r"programa\s+formativo\s+de\s+pago|escuela\s+tech\s+busca\s+alumnos"
    r")\b",
    re.IGNORECASE,
)

_STRONG_IT_TITLE_RE = re.compile(
    r"\b("
    r"developer|desarrollador|programador|software|frontend|front-end|backend|back-end|"
    r"fullstack|full-stack|devops|devsecops|sre|platform\s*engineer|cloud\s*engineer|"
    r"sysadmin|administrador\s+de\s+sistemas|data\s+engineer|data\s+scientist|data\s+analyst|"
    r"ingeniero\s+de\s+(?:software|datos|sistemas)|arquitecto\s+software|solutions\s+architect|"
    r"qa\s+engineer|qa\s+automation|sdet|tech\s+lead|staff\s+engineer|principal\s+engineer|"
    r"engineering\s+manager|dba|database\s+administrator|scrum\s+master|"
    r"ux/ui\s+designer|ui/ux\s+designer|product\s+designer|salesforce|sap\s+abap|"
    r"mobile\s+engineer|ios\s+developer|android\s+developer|machine\s+learning|ml\s+engineer|"
    r"ai\s+engineer|ciberseguridad|cybersecurity|security\s+analyst|pentester|"
    r"react|angular|vue|python|java|typescript|golang|rust|kubernetes|terraform"
    r")\b",
    re.IGNORECASE,
)

_US_RESTRICT_IN_DESC_RE = re.compile(
    r"\b("
    r"us\s*only|us-only|u\.s\.\s*only|usa\s*only|united\s+states\s+only|"
    r"must\s+be\s+(?:located|based|residing)\s+in\s+(?:the\s+)?(?:us|u\.s\.|usa|united\s+states)|"
    r"us\s+work\s+authorization|no\s+visa\s+sponsorship\s+outside\s+(?:the\s+)?us|"
    r"north\s+america\s+only|na\s+only|canada\s+only|us\s*/\s*canada|"
    r"us\s+resident|u\.s\.\s+resident|us\s+citizen|citizenship:\s*us|"
    r"(?:authorized|eligible)\s+to\s+work\s+in\s+the\s+u\.?s\.?(?:a\.?)?|"
    r"latam\s+only|apac\s+only|americas\s+(?:timezone\s+)?only"
    r")\b",
    re.IGNORECASE,
)

_STRONG_NON_IT_VETO_RE = re.compile(
    r"\b("
    r"recruiter|talent\s*acquisition|hr\s*generalist|people\s*partner|"
    r"sales\s*representative|account\s*executive|business\s*development|sdr|bdr|"
    r"customer\s+support\s+(?:specialist|representative|agent)|atenci[oó]n\s+al\s+cliente"
    r")\b",
    re.IGNORECASE,
)

_OTHER_SINGLE_COUNTRY_ONLY_RE = re.compile(
    r"\b(?:uk|united\s+kingdom|germany|deutschland|france|poland|australia|ireland|netherlands|switzerland|italy|portugal|canada|india|brazil|mexico)\s+only\b"
    r"|\bmust\s+(?:reside|be\s+(?:located|based))\s+in\s+(?:the\s+)?(?:uk|united\s+kingdom|us|usa|canada|australia)\b"
    r"|\b(?:est|pst|cst|mst)(?:\s*/\s*(?:est|pst|cst|mst))?\s+(?:hours\s+)?only\b",
    re.IGNORECASE,
)

_SPAIN_EXPLICIT_RE = re.compile(r"\b(?:spain|españa|espana|madrid|barcelona|valencia|sevilla|m[aá]laga|bilbao)\b", re.IGNORECASE)

_GERMAN_CITY_DE_RE = re.compile(
    r"\b(?:berlin|berl[ií]n|munich|m[uü]nchen|hamburg|frankfurt|cologne|k[oö]ln|stuttgart|d[uü]sseldorf|leipzig|dortmund|essen|bremen|dresden|hannover|nuremberg|n[uü]rnberg)\s*,\s*de\b",
    re.IGNORECASE,
)

_EU_ISO_CODE_RE = re.compile(
    r",\s*(?:fr|nl|ie|pt|it|pl|se|dk|fi|be|at|ch|es)\b",
    re.IGNORECASE,
)

_US_CITY_STATE_RE = re.compile(
    r",\s*(?:al|ak|az|ar|ca|co|ct|de|fl|ga|hi|id|il|in|ia|ks|ky|la|me|md|ma|mi|mn|ms|mo|mt|ne|nv|nh|nj|nm|ny|nc|nd|oh|ok|or|pa|ri|sc|sd|tn|tx|ut|vt|va|wa|wv|wi|wy)(?:\s*,?\s*(?:usa|us|united states))?\b",
    re.IGNORECASE,
)

_EXPLICIT_EU_SPAIN_RE = re.compile(
    r"\b(?:spain|españa|espana|madrid|barcelona|valencia|sevilla|m[aá]laga|bilbao|zaragoza|europe|europa|eu\b|emea)\b",
    re.IGNORECASE,
)

_EU_SPAIN_ALLOW_RE = re.compile(
    r"\b("
    r"spain|españa|espana|madrid|barcelona|valencia|sevilla|m[aá]laga|bilbao|zaragoza|"
    r"europe|europa|eu\b|emea|worldwide|anywhere|global|remote\s*\(mundial\)"
    r")\b",
    re.IGNORECASE,
)


_EXCLUDED_LOC_TOKEN_RE = re.compile(
    r"\b(united\s+states|usa|us|canada|north\s+america|latam|apac|americas)\b",
    re.IGNORECASE,
)


def is_eligible_eu_location(location: str, title: str = "", description: str = "") -> bool:
    """
    Rechaza ofertas restringidas a EE.UU./Canadá/APAC/LATAM o países únicos no-ES (R3-M07-006),
    protegiendo ciudades europeas como 'Berlin, DE' y evitando que 'Worldwide' salte vetos US-only.
    """
    loc = (location or "").strip()
    title_s = (title or "").strip()
    desc_s = (description or "").strip()
    loc_explicit_eu = bool(_EXPLICIT_EU_SPAIN_RE.search(loc)) or bool(_GERMAN_CITY_DE_RE.search(loc)) or bool(_EU_ISO_CODE_RE.search(loc))
    loc_allow_eu = bool(_EU_SPAIN_ALLOW_RE.search(loc)) or loc_explicit_eu
    loc_is_spain = bool(_SPAIN_EXPLICIT_RE.search(loc))

    if _US_RESTRICT_IN_DESC_RE.search(f"{loc}\n{title_s}"):
        return False
    # "Worldwide"/"Anywhere" NO anulan restricciones explícitas US-only en la descripción
    if _US_RESTRICT_IN_DESC_RE.search(desc_s) and not loc_explicit_eu:
        return False

    if _OTHER_SINGLE_COUNTRY_ONLY_RE.search(f"{loc}\n{title_s}\n{desc_s}") and not loc_is_spain:
        return False

    if loc and _US_CITY_STATE_RE.search(loc) and not loc_allow_eu:
        return False
    if loc and _EXCLUDED_LOC_TOKEN_RE.search(loc):
        cleaned_loc = _EXCLUDED_LOC_TOKEN_RE.sub("", loc)
        if not _EU_SPAIN_ALLOW_RE.search(cleaned_loc):
            return False
    return True


def _score_categories(title: str, description: str) -> dict[str, int]:
    title_lower = (title or "").lower()
    desc_lower = (description or "").lower()

    categories_rules = {
        'Frontend': [
            (r'\bfrontend\b', 10, 3),
            (r'\bfront-end\b', 10, 3),
            (r'\breact\b', 8, 2),
            (r'\bangular\b', 8, 2),
            (r'\bvue\b', 8, 2),
            (r'\bnextjs\b', 8, 2),
            (r'\bnext\.js\b', 8, 2),
            (r'\bnuxt\b', 8, 2),
            (r'\bsvelte\b', 8, 2),
            (r'\bjavascript\b', 6, 2),
            (r'\btypescript\b', 6, 2),
            (r'\btailwind\b', 6, 2),
            (r'\bhtml5?\b', 4, 1),
            (r'\bcss3?\b', 4, 1),
            (r'\bui/ux\b', 6, 2),
            (r'\b(?:product\s+designer|ux\s+designer)\b', 8, 2),
            (r'\bmaquetador\b', 8, 2),
        ],
        'Backend': [
            (r'\bbackend\b', 10, 3),
            (r'\bback-end\b', 10, 3),
            (r'\bnode\b', 8, 2),
            (r'\bnodejs\b', 8, 2),
            (r'\bnode\.js\b', 8, 2),
            (r'\bpython\b', 7, 2),
            (r'\bjava\b(?!script)', 8, 2),
            (r'\bphp\b', 8, 2),
            (r'\bruby\b', 8, 2),
            (r'\brails\b', 8, 2),
            (r'\bgolang\b', 8, 2),
            (r'\bgo\b(?=\s*(?:/|developer|engineer|backend|software|programmer))', 8, 2),
            (r'(?<![\w#])rust(?![\w#])', 8, 2),
            (r'(?<![\w#])c#(?![\w#])', 8, 2),
            (r'(?<![\w+])c\+\+(?![\w+])', 8, 2),
            (r'\bcsharp\b', 8, 2),
            (r'\bspring\s*boot\b', 8, 2),
            (r'\bspringboot\b', 8, 2),
            (r'\bdjango\b', 8, 2),
            (r'\bflask\b', 8, 2),
            (r'\bfastapi\b', 8, 2),
            (r'\blaravel\b', 8, 2),
            (r'\bexpress\.?js\b', 6, 2),
            (r'\bnestjs\b', 8, 2),
            (r'\bnest\.js\b', 8, 2),
            (r'(?<![\w.])\.net\b', 7, 2),
            (r'\bdotnet\b', 8, 2),
            (r'\bmicroservicios\b', 6, 2),
            (r'\bmicroservices\b', 6, 2),
            (r'\b(?:qa\s+(?:engineer|automation)|sdet|automation\s+tester)\b', 8, 2),
            (r'\b(?:salesforce|sap\s+abap|dba|database\s+administrator)\b', 8, 2),
        ],
        'Data & AI': [
            (r'\bdata\s+(?:engineer|scientist|analyst|architect|platform)\b', 10, 4),
            (r'\bbigdata\b', 8, 2),
            (r'\bbig data\b', 8, 2),
            (r'\banálisis de datos\b', 8, 3),
            (r'\banalista de datos\b', 8, 3),
            (r'\bmachine learning\b', 10, 4),
            (r'\bmlops\b', 9, 3),
            (r'\bai\s+(?:engineer|developer|researcher|architect)\b', 10, 4),
            (r'\binteligencia artificial\b', 10, 4),
            (r'\bartificial intelligence\b', 10, 4),
            (r'\bsql\b', 4, 2),
            (r'\bpowerbi\b', 8, 3),
            (r'\bpower bi\b', 8, 3),
            (r'\btableau\b', 8, 3),
            (r'\bspark\b', 8, 2),
            (r'\bhadoop\b', 8, 2),
            (r'\bpandas\b', 6, 2),
            (r'\btensorflow\b', 8, 2),
            (r'\bpytorch\b', 8, 2),
            (r'\bcientífico de datos\b', 10, 4),
            (r'\bingeniero de datos\b', 10, 4),
            (r'\bdeep learning\b', 8, 2),
            (r'\bnlp\b', 6, 2),
        ],
        'Cloud & DevOps': [
            (r'\bcloud\s+(?:engineer|architect|developer|devops)\b', 9, 3),
            (r'\bdevops\b', 10, 3),
            (r'\bdevsecops\b', 10, 3),
            (r'\baws\b', 8, 2),
            (r'\bamazon web services\b', 8, 2),
            (r'\bdocker\b', 6, 2),
            (r'\bkubernetes\b', 8, 2),
            (r'\bk8s\b', 8, 2),
            (r'\bazure\b', 8, 2),
            (r'\bgcp\b', 8, 2),
            (r'\bgoogle cloud\b', 8, 2),
            (r'\bsysadmin\b', 10, 3),
            (r'\blinux\b', 6, 2),
            (r'\badministrador de sistemas\b', 10, 3),
            (r'\bterraform\b', 8, 2),
            (r'\bansible\b', 8, 2),
            (r'\bjenkins\b', 6, 2),
            (r'\bci/cd\b', 6, 2),
            (r'\bcicd\b', 6, 2),
            (r'\bcybersecurity\b', 8, 2),
            (r'\bciberseguridad\b', 8, 2),
            (r'\bsecurity\s+(?:analyst|engineer|architect)\b', 9, 2),
            (r'\bsoc\s+analyst\b', 8, 2),
            (r'\bpentester\b', 8, 2),
        ],
        'Mobile': [
            (r'\bmobile\s+(?:developer|engineer|architect)\b', 9, 3),
            (r'\bdesarrollador\s+(?:móvil|movil)\b', 9, 3),
            (r'\bandroid\b', 10, 3),
            (r'\bios\b', 8, 2),
            (r'\bflutter\b', 10, 3),
            (r'\breact native\b', 10, 3),
            (r'\bkotlin\b', 8, 2),
            (r'\bswift\b', 8, 2),
            (r'\bxamarin\b', 8, 2),
            (r'\bionic\b', 8, 2),
        ],
    }

    scores = {cat: 0 for cat in categories_rules.keys()}
    desc_filtered = re.sub(
        r'(colaborar[áa]s?|trabajar[áa]s?|coordinar[áa]s?|junto\s+al?\s+equipo)\s+(?:de|con)\s+[\w\s,&/-]{3,40}',
        ' ',
        desc_lower,
    )

    for cat, rules in categories_rules.items():
        for pattern, title_weight, desc_weight in rules:
            if re.search(pattern, title_lower):
                scores[cat] += title_weight * 3
            if re.search(pattern, desc_filtered):
                scores[cat] += desc_weight

    if re.search(r'\b(platform engineer|sre|site reliability)\b', title_lower):
        scores['Cloud & DevOps'] += 30
    if re.search(r'\b(ai engineer|llm|genai|mlops)\b', title_lower):
        scores['Data & AI'] += 30
    return scores


def is_it_job(title: str, description: str = "") -> bool:
    """Puerta de admisión IT: descarta vacantes no tecnológicas y spam de academias/bootcamps (BACK-002 / M07-019)."""
    title_str = (title or "").strip()
    if not title_str:
        return False

    desc_str = description or ""
    if _ACADEMY_OR_BOOTCAMP_SPAM_RE.search(f"{title_str}\n{desc_str[:400]}"):
        return False

    if _STRONG_NON_IT_VETO_RE.search(title_str):
        return False

    has_strong_title = bool(_STRONG_IT_TITLE_RE.search(title_str))
    if _NON_IT_TITLE_BLACKLIST_RE.search(title_str) and not has_strong_title:
        return False

    if has_strong_title or "fullstack" in title_str.lower() or "full-stack" in title_str.lower():
        return True

    scores = _score_categories(title_str, description or "")
    total_score = sum(scores.values())
    max_score = max(scores.values()) if scores else 0
    return max_score >= 6 or total_score >= 10


def classify_job(title: str, description: str) -> str:
    """
    Clasifica una oferta de empleo en base a su título y descripción en una de las categorías:
    'Backend', 'Frontend', 'Data & AI', 'Cloud & DevOps', 'Mobile' o 'Otros'.
    """
    title_lower = (title or "").lower()
    scores = _score_categories(title, description)

    winner = 'Otros'
    max_score = 0
    for cat, score in scores.items():
        if score > max_score:
            max_score = score
            winner = cat

    if 'fullstack' in title_lower or 'full-stack' in title_lower:
        if max_score < 10:
            winner = 'Backend'

    return winner


TECH_PATTERNS: dict[str, str] = {
    "react": r"(?<![a-z0-9])react(?:\.js|js)?(?![a-z0-9])",
    "angular": r"\bangular\b",
    "vue": r"\bvue(?:\.js|js)?\b",
    "node": r"\bnode(?:\.js|js)?\b",
    "python": r"\bpython\b",
    "java": r"\bjava\b(?!script)",
    "php": r"\bphp\b",
    "csharp": r"(?:(?<![a-z0-9])c#|c-sharp|csharp|\b\.net\b|\bdotnet\b)",
    "cpp": r"(?:(?<![a-z0-9])c\+\+|cpp\b)",
    "ruby": r"\bruby(?:\s+on\s+rails)?\b",
    "go": r"(?:\bgolang\b|\bgo\s+(?:developer|engineer|backend|software|programmer|lang)\b|(?<=/)go\b)",
    "javascript": r"\bjavascript\b",
    "typescript": r"\btypescript\b",
    "aws": r"\b(?:aws|amazon\s+web\s+services)\b",
    "docker": r"\bdocker\b",
    "kubernetes": r"\b(?:kubernetes|k8s)\b",
    "nextjs": r"\bnext(?:\.js|js)\b",
    "nuxt": r"\bnuxt(?:\.js|js)?\b",
    "svelte": r"\bsvelte\b",
    "tailwind": r"\btailwind(?:\s*css)?\b",
    "flutter": r"\bflutter\b",
    "react-native": r"\breact\s+native\b",
    "android": r"\bandroid\b",
    "ios": r"\bios\b",
    "kotlin": r"\bkotlin\b",
    "swift": r"\bswift\b",
    "sql": r"\bsql\b",
    "postgresql": r"\b(?:postgres|postgresql)\b",
    "mysql": r"\bmysql\b",
    "elasticsearch": r"\belasticsearch\b",
    "rabbitmq": r"\brabbitmq\b",
    "salesforce": r"\bsalesforce\b",
    "cybersecurity": r"\b(?:cybersecurity|ciberseguridad|pentesting|soc)\b",
    "rust": r"(?<![a-z0-9])rust(?![a-z0-9])",
    "scala": r"\bscala\b",
    "elixir": r"\belixir\b",
    "terraform": r"\bterraform\b",
    "graphql": r"\bgraphql\b",
    "redis": r"\bredis\b",
    "mongodb": r"\bmongodb\b",
    "django": r"\bdjango\b",
    "fastapi": r"\bfastapi\b",
    "flask": r"\bflask\b",
    "spring-boot": r"\bspring\s*boot\b",
    "nestjs": r"\bnest(?:\.js|js)\b",
    "express": r"\bexpress(?:\.js|js)\b",
    "laravel": r"\blaravel\b",
    "spark": r"\bspark\b",
    "hadoop": r"\bhadoop\b",
    "pandas": r"\bpandas\b",
    "pytorch": r"\bpytorch\b",
    "tensorflow": r"\btensorflow\b",
    "mlops": r"\bmlops\b",
    "llm": r"\b(?:llm|genai|rag)\b",
    "nlp": r"\bnlp\b",
    "power-bi": r"\bpower\s*bi\b",
    "tableau": r"\btableau\b",
    "kafka": r"\bkafka\b",
    "linux": r"\blinux\b",
    "azure": r"\bazure\b",
    "gcp": r"\b(?:gcp|google\s+cloud)\b",
    "jenkins": r"\bjenkins\b",
    "ansible": r"\bansible\b",
    "git": r"\bgit\b",
    "devops": r"\b(?:devops|devsecops|site\s+reliability|sre)\b",
    "fullstack": r"\b(?:fullstack|full\s*stack|full-stack)\b",
    "qa-engineer": r"\b(?:qa|tester|test\s+engineer|(?:ingeniero|t[eé]cnico|analista|responsable)\s+de\s+calidad|calidad\s+de\s+software)\b",
    "data-analyst": r"\b(?:data\s+analyst|analista\s+de\s+datos)\b",
    "product-manager": r"\bproduct\s+manager\b",
    "scrum-master": r"\bscrum\s+master\b",
    "ux-designer": r"\b(?:ux\s+designer|dise[ñn]ador\s+ux|ui/ux)\b",
}

COMPILED_TECHS = {k: re.compile(v, re.IGNORECASE) for k, v in TECH_PATTERNS.items()}

from logic.job_identity import _SPAIN_CITY_ALIASES

CITY_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    (
        name.lower()
        .replace("á", "a").replace("é", "e").replace("í", "i").replace("ó", "o").replace("ú", "u").replace("ñ", "n")
        .replace("a coruna", "coruna")
        .replace(" ", "-"),
        rx,
    )
    for name, rx in _SPAIN_CITY_ALIASES
] + [
    ("remoto", re.compile(r"\b(?:remoto|teletrabajo|remote|worldwide)\b", re.IGNORECASE)),
]

_SENIORITY_LEAD_RE = re.compile(r"\b(?:lead|tech\s+lead|principal|staff|architect|arquitecto|head\s+of|cto)\b", re.IGNORECASE)
_SENIORITY_SENIOR_RE = re.compile(r"\b(?:senior|sr\.?)\b", re.IGNORECASE)
_SENIORITY_JUNIOR_RE = re.compile(r"\b(?:junior|jr\.?|trainee|becario|pr[aá]cticas|intern(?:ship)?|sin\s+experiencia|entry[\s-]level)\b", re.IGNORECASE)


def extract_skills(title: str, description: str = "", category: str | None = None) -> list[str]:
    """Extractor determinista de skills canónicas (coste 0 €) para ingesta y rollups."""
    text = f"{title or ''} {description or ''}"
    found = [slug for slug, rx in COMPILED_TECHS.items() if rx.search(text)]
    if category == "Backend":
        found.append("backend")
    elif category == "Frontend":
        found.append("frontend")
    elif category in ("Data & AI", "Data"):
        found.append("data")
    elif category in ("Cloud & DevOps", "Cloud"):
        found.append("cloud")
    elif category == "Mobile":
        found.append("mobile")
    return list(dict.fromkeys(found))


def normalize_city(location: str | None) -> str | None:
    """Normaliza la ubicación al slug canónico de ciudad española o 'remoto'."""
    if not location:
        return None
    for city_slug, rx in CITY_PATTERNS:
        if rx.search(location):
            return city_slug
    return None


_GLOBAL_REMOTE_MARKERS_RE = re.compile(
    r"\b(?:mundial|internacional|worldwide|anywhere|global|latam|latin\s+america|americas|north\s+america|apac|united\s+states|usa|u\.s\.a\.?|canada)\b",
    re.IGNORECASE,
)
_EU_REMOTE_MARKERS_RE = re.compile(
    r"\b(?:europe|europa|eu\b|ue\b|emea|eea|spain|españa|espana)\b",
    re.IGNORECASE,
)
_REMOTE_LOC_RE = re.compile(r"\b(?:remoto|teletrabajo|remote|worldwide|anywhere|full\s*remote)\b", re.IGNORECASE)
_INTL_SOURCES = frozenset({"remotive", "remoteok", "himalayas", "workingnomads", "wwr", "pythonorg"})


def classify_geo_scope(
    location: str | None,
    work_mode: str | None = None,
    source_key: str | None = None,
    description: str = "",
) -> str:
    """Clasifica en 3 segmentos para evitar contaminar medias salariales de España.

    Retorna: 'spain_onsite_hybrid' | 'spain_eu_remote' | 'global_remote'.
    """
    loc = (location or "").strip()
    src = (source_key or "").strip().lower()
    is_intl_src = src in _INTL_SOURCES
    mode = (work_mode or "").strip().lower()

    has_spain_city = any(rx.search(loc) for slug, rx in CITY_PATTERNS if slug != "remoto")
    has_spain_word = bool(_SPAIN_EXPLICIT_RE.search(loc)) or has_spain_city
    has_global_marker = bool(_GLOBAL_REMOTE_MARKERS_RE.search(loc))
    has_eu_marker = bool(_EU_REMOTE_MARKERS_RE.search(loc))
    is_remote = mode == "remote" or bool(_REMOTE_LOC_RE.search(loc))

    if has_global_marker and not (has_spain_city and "mundial" not in loc.lower() and "worldwide" not in loc.lower() and "anywhere" not in loc.lower()):
        return "global_remote"

    if is_remote:
        # Listas multi-país largas típicas de Himalayas ("Anguilla, Antigua, ..., Spain") no son remoto España exclusivo
        comma_parts = [p.strip() for p in loc.split(",") if p.strip()]
        if len(comma_parts) >= 4:
            return "global_remote"
        if has_spain_word or has_eu_marker:
            return "spain_eu_remote"
        if is_intl_src:
            desc_head = (description or "")[:400]
            if _GLOBAL_REMOTE_MARKERS_RE.search(desc_head) and not _SPAIN_EXPLICIT_RE.search(desc_head):
                return "global_remote"
            return "global_remote"
        return "spain_eu_remote"

    if has_spain_word or (not is_intl_src and not has_global_marker):
        return "spain_onsite_hybrid"
    if has_eu_marker:
        return "spain_eu_remote"
    return "global_remote"


def infer_seniority(title: str, description: str = "") -> str:
    """Infiere seniority ('junior' | 'mid' | 'senior' | 'lead') priorizando siempre el título (R3-M07-005)."""
    title_s = (title or "").strip()
    if title_s:
        if _SENIORITY_LEAD_RE.search(title_s):
            return "lead"
        if _SENIORITY_SENIOR_RE.search(title_s):
            return "senior"
        if _SENIORITY_JUNIOR_RE.search(title_s):
            return "junior"
    desc_head = (description or "")[:240]
    if desc_head:
        if _SENIORITY_LEAD_RE.search(desc_head):
            return "lead"
        if _SENIORITY_SENIOR_RE.search(desc_head):
            return "senior"
        if _SENIORITY_JUNIOR_RE.search(desc_head):
            return "junior"
    return "mid"


_CONTRACT_INTERNSHIP_RE = re.compile(
    r"\b(?:becario|beca\b(?!\s+comedor)|pr[aá]cticas\s+(?:universitarias|curriculares|extracurriculares|empresa|it)?|en\s+pr[aá]cticas|internship|intern\b|trainee)\b",
    re.IGNORECASE,
)
_CONTRACT_FREELANCE_RE = re.compile(
    r"\b(?:freelance|aut[oó]nomo|contractor|contrato\s+b2b|b2b\s+contract|por\s+proyecto|tarifa\s+diaria|day\s+rate)\b",
    re.IGNORECASE,
)
_CONTRACT_PART_TIME_RE = re.compile(
    r"\b(?:part[\s-]?time|media\s+jornada|jornada\s+parcial|tiempo\s+parcial)\b",
    re.IGNORECASE,
)


def infer_contract_type(title: str, description: str = "") -> str:
    """Detecta tipo de contrato ('full_time' | 'freelance' | 'internship' | 'part_time') (M07-019)."""
    text = f"{title or ''} {(description or '')[:450]}"
    if _CONTRACT_INTERNSHIP_RE.search(text):
        return "internship"
    if _CONTRACT_FREELANCE_RE.search(text):
        return "freelance"
    if _CONTRACT_PART_TIME_RE.search(text):
        return "part_time"
    return "full_time"


def _keyword_to_regex_fragment(keyword: str) -> str:
    kw = (keyword or "").strip().lower()
    if kw in ("go", "golang"):
        return r"(^|[^a-z0-9_+#])(go|golang)($|[^a-z0-9_+#])"
    if kw == "java":
        return r"(^|[^a-z0-9_+#])java($|[^a-z0-9_+#])"
    if kw in ("c#", "csharp", ".net", "dotnet"):
        return r"(^|[^a-z0-9_+#])(c#|csharp|\.net|dotnet)($|[^a-z0-9_+#])"
    if kw in ("node", "node.js", "nodejs"):
        return r"(^|[^a-z0-9_+#])node(\.js|js)?($|[^a-z0-9_+#])"
    if kw in ("ai", "ia"):
        return r"(^|[^a-z0-9_+#])(ai|ia|artificial intelligence|inteligencia artificial)($|[^a-z0-9_+#])"
    escaped = re.escape(kw)
    return rf"(^|[^a-z0-9_+#]){escaped}($|[^a-z0-9_+#])"


def match_keywords_boundary(
    text: str,
    keywords: list[str] | tuple[str, ...],
    skills: list[str] | str | None = None,
    operator: str = "OR",
) -> bool:
    """Empareja keywords con límites de palabra reales y taxonomía `skills_json`."""
    wildcard_values = {"todas", "all", "cualquiera"}
    clean_kws = [
        k.strip().lower()
        for k in (keywords or [])
        if k and k.strip().lower() not in wildcard_values
    ]
    if not clean_kws:
        return True

    skill_set: set[str] = set()
    if isinstance(skills, str):
        try:
            parsed = json.loads(skills)
            if isinstance(parsed, list):
                skill_set = {str(s).strip().lower() for s in parsed if s}
        except Exception:
            skill_set = set()
    elif isinstance(skills, (list, tuple, set)):
        skill_set = {str(s).strip().lower() for s in skills if s}

    target_text = text or ""
    matches: list[bool] = []
    for kw in clean_kws:
        matched = kw in skill_set
        if not matched and kw in ("c#", ".net", "dotnet") and "csharp" in skill_set:
            matched = True
        elif not matched and kw in ("nodejs", "node.js") and "node" in skill_set:
            matched = True
        elif not matched and kw == "golang" and "go" in skill_set:
            matched = True

        if not matched:
            if kw in ("go", "golang"):
                matched = bool(re.search(r"(?<![A-Za-z0-9_+#])(?:go|golang)(?![A-Za-z0-9_+#])", target_text, re.I))
            elif kw == "java":
                matched = bool(re.search(r"(?<![A-Za-z0-9_+#])java(?![A-Za-z0-9_+#])", target_text, re.I))
            elif kw in ("c#", "csharp", ".net", "dotnet"):
                matched = bool(re.search(r"(?<![A-Za-z0-9_+#])(?:c#|csharp|\.net|dotnet)(?![A-Za-z0-9_+#])", target_text, re.I))
            elif kw in ("ai", "ia"):
                matched = bool(re.search(r"(?<![A-Za-z0-9_+#])(?:ai|ia|artificial\s+intelligence|inteligencia\s+artificial)(?![A-Za-z0-9_+#])", target_text, re.I))
            else:
                matched = bool(
                    re.search(rf"(?<![A-Za-z0-9_+#]){re.escape(kw)}(?![A-Za-z0-9_+#])", target_text, re.I)
                )
        matches.append(matched)

    return all(matches) if str(operator).upper() == "AND" else any(matches)


def build_keyword_sql_filter(
    keywords: list[str] | tuple[str, ...],
    operator: str = "OR",
) -> tuple[str, list[str]]:
    """Genera cláusula SQL segura para MySQL 8 usando límites REGEXP y skills_json."""
    wildcard_values = {"todas", "all", "cualquiera"}
    clean_kws = [
        k.strip().lower()
        for k in (keywords or [])
        if k and k.strip().lower() not in wildcard_values
    ]
    if not clean_kws:
        return "", []

    clauses: list[str] = []
    params: list[str] = []
    for kw in clean_kws:
        rx = _keyword_to_regex_fragment(kw)
        skill_slug = "csharp" if kw in ("c#", ".net", "dotnet") else ("node" if kw in ("nodejs", "node.js") else ("go" if kw == "golang" else kw))
        clauses.append(
            "(LOWER(COALESCE(title, '')) REGEXP %s OR LOWER(COALESCE(title_es, '')) REGEXP %s OR JSON_CONTAINS(LOWER(COALESCE(skills_json, '[]')), JSON_QUOTE(%s)))"
        )
        params.extend([rx, rx, skill_slug])

    join_op = " AND " if str(operator).upper() == "AND" else " OR "
    return f"({join_op.join(clauses)})", params
