import re

_NON_IT_TITLE_BLACKLIST_RE = re.compile(
    r"\b("
    r"child\s*care|childcare|babysitter|nanny|nurse|nursing|physician|doctor|therapist|"
    r"teacher|tutor|professor|social\s*worker|policy\s*specialist|case\s*manager|"
    r"accountant|bookkeeper|payroll|tax\s*advisor|legal\s*counsel|attorney|lawyer|paralegal|"
    r"recruiter|talent\s*acquisition|hr\s*generalist|people\s*partner|"
    r"sales\s*representative|account\s*executive|business\s*development|sdr|bdr|cashier|barista|"
    r"warehouse|forklift|driver|delivery|janitor|cleaner|chef|waiter|receptionist|"
    r"office\s*manager|executive\s*assistant|marketing\s*coordinator|copywriter"
    r")\b",
    re.IGNORECASE,
)

_STRONG_IT_TITLE_RE = re.compile(
    r"\b("
    r"developer|desarrollador|programador|software|frontend|front-end|backend|back-end|"
    r"fullstack|full-stack|devops|devsecops|sre|platform\s*engineer|cloud\s*engineer|"
    r"sysadmin|administrador\s+de\s+sistemas|data\s+engineer|data\s+scientist|data\s+analyst|"
    r"ingeniero\s+de\s+(?:software|datos|sistemas)|arquitecto\s+software|qa\s+engineer|"
    r"mobile\s+engineer|ios\s+developer|android\s+developer|machine\s+learning|ml\s+engineer|"
    r"ai\s+engineer|ciberseguridad|cybersecurity|pentester|react|angular|vue|python|java|"
    r"typescript|golang|rust|kubernetes|terraform"
    r")\b",
    re.IGNORECASE,
)

_US_OR_EXCLUDED_GEO_RE = re.compile(
    r"\b("
    r"us\s*only|us-only|u\.s\.\s*only|usa\s*only|united\s+states(?:\s+only)?|"
    r"north\s+america\s+only|na\s+only|canada\s+only|us\s*/\s*canada|"
    r"us\s+resident|u\.s\.\s+resident|us\s+citizen|citizenship:\s*us|"
    r"(?:authorized|eligible)\s+to\s+work\s+in\s+the\s+u\.?s\.?(?:a\.?)?|"
    r"latam\s+only|apac\s+only|americas\s+only"
    r")\b",
    re.IGNORECASE,
)

_US_CITY_STATE_RE = re.compile(
    r",\s*(?:al|ak|az|ar|ca|co|ct|de|fl|ga|hi|id|il|in|ia|ks|ky|la|me|md|ma|mi|mn|ms|mo|mt|ne|nv|nh|nj|nm|ny|nc|nd|oh|ok|or|pa|ri|sc|sd|tn|tx|ut|vt|va|wa|wv|wi|wy)(?:\s*,?\s*(?:usa|us|united states))?\b",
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
    Rechaza ofertas restringidas a EE.UU./Canadá/APAC-only/LATAM-only (BACK-001 / BACK-003).
    """
    loc = (location or "").strip()
    combined = f"{loc}\n{title or ''}\n{description or ''}"
    if _US_OR_EXCLUDED_GEO_RE.search(combined):
        return False
    if loc and _US_CITY_STATE_RE.search(loc):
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
            (r'\bmaquetador\b', 8, 2),
        ],
        'Backend': [
            (r'\bbackend\b', 10, 3),
            (r'\bback-end\b', 10, 3),
            (r'\bnode\b', 8, 2),
            (r'\bnodejs\b', 8, 2),
            (r'\bnode\.js\b', 8, 2),
            (r'\bpython\b', 7, 2),
            (r'\bjava\b', 8, 2),
            (r'\bphp\b', 8, 2),
            (r'\bruby\b', 8, 2),
            (r'\brails\b', 8, 2),
            (r'\bgolang\b', 8, 2),
            (r'\bgo\s+(?:developer|engineer|backend|software)\b', 8, 2),
            (r'\brust\b', 8, 2),
            (r'\bc#', 8, 2),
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
            (r'\b\.net\b', 7, 2),
            (r'\bdotnet\b', 8, 2),
            (r'\bmicroservicios\b', 6, 2),
            (r'\bmicroservices\b', 6, 2),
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
    """Puerta de admisión IT: descarta vacantes no tecnológicas con señales insuficientes (BACK-002)."""
    title_str = (title or "").strip()
    if not title_str:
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
