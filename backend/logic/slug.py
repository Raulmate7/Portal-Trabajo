import re
import unicodedata

def slugify(text):
    if not text:
        return ''
    text = unicodedata.normalize('NFD', str(text).strip().lower())
    text = re.sub(r'[\u0300-\u036f]', '', text) # Elimina acentos igual que frontend
    text = text.replace('c++', 'cpp').replace('c#', 'csharp').replace('f#', 'fsharp').replace('.net', 'dotnet').replace('node.js', 'nodejs')
    text = re.sub(r'[/&|+]+', '-', text)
    text = re.sub(r'\s+', '-', text)
    text = re.sub(r'[^a-z0-9\-]', '', text)
    text = re.sub(r'-{2,}', '-', text)
    return text.strip('-')


def _truncate_slug_prefix(slug: str, max_len: int = 120) -> str:
    if len(slug) <= max_len:
        return slug
    cut = slug[:max_len]
    if '-' in cut:
        cut = cut.rsplit('-', 1)[0]
    return cut.strip('-') or slug[:max_len].strip('-')


def get_job_slug(job_id, title, location=None, company=None, title_es=None):
    title_to_use = title_es or title
    parts = [
        slugify(title_to_use),
        slugify(location) if location else '',
        slugify(company) if company and company != 'Desconocida' else ''
    ]
    slug = _truncate_slug_prefix('-'.join([p for p in parts if p]), 120)
    return f"{slug}-{job_id}" if slug else str(job_id)

