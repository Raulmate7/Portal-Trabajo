import html
import re
import unicodedata


def _unescape_html_twice(text: str) -> str:
    out = str(text)
    for _ in range(2):
        nxt = html.unescape(out)
        if nxt == out:
            break
        out = nxt
    return out


def slugify(text):
    if not text:
        return ''
    text = _unescape_html_twice(str(text))
    text = unicodedata.normalize('NFD', text.strip().lower())
    text = re.sub(r'[\u0300-\u036f]', '', text) # Elimina acentos igual que frontend
    text = text.replace('c++', 'cpp').replace('c#', 'csharp').replace('f#', 'fsharp').replace('.net', 'dotnet').replace('node.js', 'nodejs')
    text = re.sub(r'[/&|+]+', '-', text)
    text = re.sub(r'\s+', '-', text)
    text = re.sub(r'[^a-z0-9\-]', '', text)
    text = re.sub(r'-{2,}', '-', text)
    return text.strip('-')


_SLUG_SPANISH_CITIES = (
    "madrid",
    "barcelona",
    "valencia",
    "sevilla",
    "malaga",
    "bilbao",
    "zaragoza",
)


def _truncate_slug_prefix(slug: str, max_len: int = 70) -> str:
    if len(slug) <= max_len:
        return slug
    cut = slug[:max_len]
    if '-' in cut:
        cut = cut.rsplit('-', 1)[0]
    return cut.strip('-') or slug[:max_len].strip('-')


def _compact_location_for_slug(location) -> str:
    if not location:
        return ''
    low = _unescape_html_twice(str(location)).strip().lower()
    low = unicodedata.normalize('NFD', low)
    low = re.sub(r'[\u0300-\u036f]', '', low)
    if not low:
        return ''
    if re.search(r'remoto|remote|teletrabajo|worldwide|anywhere|work\s*from\s*home|telecommute', low):
        for city in _SLUG_SPANISH_CITIES:
            if re.search(rf'\b{city}\b', low):
                return f"remoto-{city}"
        if re.search(r'\b(?:espana|spain)\b', low):
            return 'remoto-espana'
        return 'remoto'
    first_segment = re.split(r'[,(/]', str(location), maxsplit=1)[0].strip()
    return _truncate_slug_prefix(slugify(first_segment), 25)


def get_job_slug(job_id, title, location=None, company=None, title_es=None):
    title_to_use = title_es or title
    parts = [
        _truncate_slug_prefix(slugify(title_to_use), 40),
        _compact_location_for_slug(location),
        _truncate_slug_prefix(slugify(company), 20) if company and company != 'Desconocida' else '',
    ]
    slug = _truncate_slug_prefix('-'.join([p for p in parts if p]), 70)
    return f"{slug}-{job_id}" if slug else str(job_id)


def get_sector_slug(title, category):
    """Devuelve el slug canónico de tecnología/categoría para enlaces sociales (M10-049)."""
    title_lower = (title or "").lower()
    if "react" in title_lower:
        return "react"
    if "node" in title_lower:
        return "node"
    if "python" in title_lower:
        return "python"
    if "java" in title_lower and "javascript" not in title_lower:
        return "java"
    if "devops" in title_lower:
        return "devops"
    if "aws" in title_lower:
        return "aws"
    if "angular" in title_lower:
        return "angular"
    if "vue" in title_lower:
        return "vue"
    if "flutter" in title_lower:
        return "flutter"
    if "kotlin" in title_lower:
        return "kotlin"
    if "swift" in title_lower:
        return "swift"

    cat_map = {
        "Backend": "backend",
        "Frontend": "frontend",
        "Data & AI": "data",
        "Cloud & DevOps": "cloud",
        "Mobile": "mobile",
    }
    return cat_map.get(category, "informatica-tecnologia")

