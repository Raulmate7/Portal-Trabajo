import re

FX_RATE_DATE = '2026-12-30'

FX_TO_EUR = {
    'EUR': 1.0,
    'USD': 0.92,
    'GBP': 1.17,
    'CHF': 1.05,
    'CAD': 0.67,
    'AUD': 0.60,
    'PLN': 0.23,
    'SEK': 0.088,
}

ANNUAL_EUR_MIN_BOUND = 12000
ANNUAL_EUR_MAX_BOUND = 300000


def _normalize_numeric_tokens(raw: str) -> list:
    """Normaliza formatos europeos ('3.200,50', '45,5k', '45k') a enteros."""
    s = raw.lower().strip()
    # Convertir separador decimal europeo seguido de 2 dígitos (,50) a punto o descartar céntimos cuando no lleva 'k'
    s = re.sub(r'(\d+)[.,](\d{1,2})\s*k\b', lambda m: str(int(float(f"{m.group(1)}.{m.group(2)}") * 1000)), s)
    s = re.sub(r'(\d+)\s*k\b', r'\g<1>000', s)
    # Quitar céntimos decimales (,50 / .50 al final de un número)
    s = re.sub(r'(?<=\d)[.,]\d{2}(?!\d)', '', s)
    # Quitar separadores de miles (. o , entre bloques de 3 dígitos)
    s = re.sub(r'(?<=\d)[.,](?=\d{3}\b)', '', s)
    return [int(n) for n in re.findall(r'\d+', s)]


def parse_salary(salary_str: str):
    """
    Parsea una cadena de texto de salario y extrae:
    (salary_min, salary_max, salary_currency)
    Si no detecta números o no puede parsearlo, devuelve (None, None, 'EUR')
    """
    if not salary_str or not salary_str.strip() or salary_str.lower().strip() in ['consultar', 'sin especificar']:
        return None, None, 'EUR'

    try:
        clean_str = salary_str.lower()
        # Quitar menciones a número de pagas ("en 14 pagas", "12 pagas") antes de extraer importes numéricos
        clean_for_nums = re.sub(r'\b(?:en\s+)?(?:12|14|15|16)\s*(?:pagas|pagos|mensualidades)\b', '', clean_str, flags=re.IGNORECASE)

        # Propagar sufijo 'k' cuando solo aparece en el extremo superior ("50 - 70k" -> "50k - 70k", sin tocar "45.000 - 60k")
        expanded_for_ranges = re.sub(
            r'\b(\d{1,3}(?:[.,]\d{1,2}(?!\d))?)\s*(-|–|—|\ba\b|\bto\b)\s*(\d{1,3}(?:[.,]\d{1,2}(?!\d))?\s*k\b)',
            r'\1k \2 \3',
            clean_for_nums,
            flags=re.IGNORECASE,
        )

        # Detectar moneda con límites de palabra (evita falsos positivos como 'cad' en 'mercado' o 'aud' en 'auditoría')
        currency = 'EUR'
        if re.search(r'(?:\bchf\b|\bsfr\b|swiss\s+franc)', clean_str, re.IGNORECASE):
            currency = 'CHF'
        elif re.search(r'(?:\bcad\b|\bc\$|\bca\$)', clean_str, re.IGNORECASE):
            currency = 'CAD'
        elif re.search(r'(?:\baud\b|\ba\$|\bau\$)', clean_str, re.IGNORECASE):
            currency = 'AUD'
        elif re.search(r'(?:\bpln\b|zł|\bzloty\b)', clean_str, re.IGNORECASE):
            currency = 'PLN'
        elif re.search(r'(?:\bsek\b|\bkronor\b)', clean_str, re.IGNORECASE):
            currency = 'SEK'
        elif re.search(r'(?:£|\bgbp\b|\blibras?\b|\bpounds?\b)', clean_str, re.IGNORECASE):
            currency = 'GBP'
        elif re.search(r'(?:€|\beur\b|\beuros?\b)', clean_str, re.IGNORECASE):
            currency = 'EUR'
        elif re.search(r'(?:\$|\busd\b|\bdólares?\b|\bdolares?\b|\bdollars?\b)', clean_str, re.IGNORECASE):
            currency = 'USD'

        numbers = _normalize_numeric_tokens(expanded_for_ranges)
        if not numbers:
            return None, None, currency

        has_k_suffix = bool(re.search(r'\d\s*k\b', expanded_for_ranges))
        is_hourly = any(x in clean_str for x in ['/h', 'por hora', 'per hour', 'hourly', '/hora'])
        is_daily = (not is_hourly) and any(
            x in clean_str for x in ['/día', '/dia', '/day', 'daily', 'por día', 'por dia', 'al día', 'al dia']
        )
        is_weekly = (not is_hourly) and (not is_daily) and any(
            x in clean_str for x in ['/week', 'per week', 'weekly', 'semanal', '/semana', 'a week']
        )
        is_monthly = (not is_hourly) and (not is_daily) and (not is_weekly) and (not has_k_suffix) and (
            any(x in clean_str for x in ['mes', 'mensual', 'month', 'monthly', '/m'])
            or (numbers[-1] >= 400 and numbers[-1] < 6000)
        )

        if is_hourly:
            multiplier = 1760
        elif is_daily:
            multiplier = 220
        elif is_weekly:
            multiplier = 52
        elif is_monthly:
            multiplier = 12
        elif not has_k_suffix and 18 <= numbers[-1] <= 250 and len(numbers) >= 1 and all(18 <= n <= 250 for n in numbers[:2]):
            # Ej: "45 - 60 EUR" (k implícita)
            multiplier = 1000
        else:
            multiplier = 1

        # Si hay rango explícito "X - Y" / "X a Y", priorizarlo antes que capturar bonos secundarios (BUG-064)
        range_match = re.search(
            r'(\d[\d.,]*\s*k?)\s*(?:-|–|—|\ba\b|\bto\b)\s*(\d[\d.,]*\s*k?)',
            expanded_for_ranges,
            re.IGNORECASE,
        )
        if range_match:
            range_nums = _normalize_numeric_tokens(f"{range_match.group(1)} {range_match.group(2)}")
            if len(range_nums) >= 2:
                val_min = min(range_nums[0], range_nums[1]) * multiplier
                val_max = max(range_nums[0], range_nums[1]) * multiplier
            else:
                val_min = numbers[0] * multiplier
                val_max = val_min
        elif '+' in clean_str and len(numbers) >= 2 and numbers[1] < numbers[0] * 0.5:
            # Ej: "2.400 €/mes + 300 € ticket restaurante": usar el salario base principal
            val_min = numbers[0] * multiplier
            val_max = val_min
        elif len(numbers) >= 2:
            val_min = min(numbers[0], numbers[1]) * multiplier
            val_max = max(numbers[0], numbers[1]) * multiplier
        else:
            val_min = numbers[0] * multiplier
            val_max = val_min

        if val_min is not None and (val_min < 5000 or val_min > 500000):
            val_min = None
        if val_max is not None and (val_max < 5000 or val_max > 500000):
            val_max = None

        return val_min, val_max, currency

    except Exception as e:
        print(f"⚠️ Error parsing salary '{salary_str}': {e}")
        return None, None, 'EUR'


def parse_salary_eur(salary_str: str):
    """Devuelve (salary_min_eur, salary_max_eur, source_currency) normalizados a EUR anuales (FUNC-010)."""
    detail = parse_salary_eur_detailed(salary_str)
    return detail['min_eur'], detail['max_eur'], detail['currency']


def parse_salary_eur_detailed(salary_str: str) -> dict:
    """Normaliza salarios a EUR anuales respetando 12 vs 14 pagas y cotas [12.000, 300.000] €/año."""
    val_min, val_max, currency = parse_salary(salary_str)
    raw_lower = (salary_str or '').lower()
    rate = FX_TO_EUR.get(currency, 1.0)

    is_hourly = any(x in raw_lower for x in ['/h', 'por hora', 'per hour', 'hourly', '/hora'])
    is_daily = (not is_hourly) and any(
        x in raw_lower for x in ['/día', '/dia', '/day', 'daily', 'por día', 'por dia', 'al día', 'al dia']
    )
    is_weekly = (not is_hourly) and (not is_daily) and any(
        x in raw_lower for x in ['/week', 'per week', 'weekly', 'semanal', '/semana', 'a week']
    )
    is_monthly = (not is_hourly) and (not is_daily) and (not is_weekly) and (
        any(x in raw_lower for x in ['mes', 'mensual', 'month', 'monthly', '/m'])
    )
    has_14_pagas = bool(re.search(r'\b14\s*(?:pagas|pagos|x|mensualidades)\b', raw_lower))
    pagas = 14 if (is_monthly and has_14_pagas) else (12 if is_monthly else None)

    if pagas == 14:
        if val_min is not None:
            val_min = int(round(val_min * (14.0 / 12.0)))
        if val_max is not None:
            val_max = int(round(val_max * (14.0 / 12.0)))

    min_eur = int(round(val_min * rate)) if val_min is not None else None
    max_eur = int(round(val_max * rate)) if val_max is not None else None

    if min_eur is not None and not (ANNUAL_EUR_MIN_BOUND <= min_eur <= ANNUAL_EUR_MAX_BOUND):
        min_eur = None
    if max_eur is not None and not (ANNUAL_EUR_MIN_BOUND <= max_eur <= ANNUAL_EUR_MAX_BOUND):
        max_eur = None

    period = 'hour' if is_hourly else ('day' if is_daily else ('week' if is_weekly else ('month' if is_monthly else 'year')))
    return {
        'min_eur': min_eur,
        'max_eur': max_eur,
        'currency': currency,
        'fx_rate': rate,
        'fx_rate_date': FX_RATE_DATE if (min_eur is not None or max_eur is not None) else None,
        'period': period,
        'pagas': pagas,
    }

def extract_salary_from_text(text: str):
    """
    Intenta extraer rango o valor de salario a partir de un texto (como description_snippet)
    si el salario es 'Consultar' o no está disponible.
    Devuelve (val_min, val_max, currency, salary_raw_extracted) o (None, None, 'EUR', None)
    """
    if not text:
        return None, None, 'EUR', None
        
    # Limpiar saltos de línea y normalizar espacios
    clean_text = text.replace('\n', ' ').replace('\r', ' ')
    
    # Expresiones regulares comunes en español/inglés:
    # 1. Rango de miles con €/dólares/libras: ej. 30.000 - 45.000 €
    # 2. Rango con k: ej. 30k - 45k
    # 3. Salario mensual: ej. 2.500 €/mes
    # 4. Salario anual único: ej. 35.000 €/año
    # 5. Salario anual simple con moneda: 35.000 €
    cur_tok = r'(?:€|eur|euros?|\$|usd|£|gbp|chf|cad|aud|pln|dólares|dolares|dollars|brutos|anuales)'
    explicit_cur_re = re.compile(
        r'(?:€|\$|£|\beur\b|\beuros?\b|\busd\b|\bgbp\b|\bchf\b|\bcad\b|\baud\b|\bpln\b|\bdólares?\b|\bdolares?\b|\bdollars?\b)',
        re.IGNORECASE,
    )
    salary_ctx_re = re.compile(
        r'\b(?:salario|sueldo|brut[oa]s?|retribuci[oó]n|banda\s+salarial|compensation|salary|pay|remuneraci[oó]n)\b',
        re.IGNORECASE,
    )
    sep_tok = r'(?:-|–|—|\ba\b|\bto\b|\by\b|\bhasta\b)'
    patterns = [
        rf'\b\d{{2,3}}[.,]\d{{3}}\s*{cur_tok}?\s*{sep_tok}\s*\d{{2,3}}[.,]\d{{3}}\s*{cur_tok}?',
        rf'\b\d{{2,3}}\s*k\s*{sep_tok}\s*\d{{2,3}}\s*k\s*{cur_tok}?',
        rf'\b\d{{1}}[.,]\d{{3}}\s*{cur_tok}?\s*(?:/|al?|per)\s*(?:mes|mensual|month|monthly)\b',
        rf'\b\d{{2,3}}[.,]\d{{3}}\s*{cur_tok}?\s*(?:/|al?|per)\s*(?:año|anual|year|yearly)\b',
        rf'\b\d{{2,3}}[.,]\d{{3}}\s*{cur_tok}',
        # M07-015: guiones largos con divisa prefijada y números enteros sin separador de miles
        rf'(?:€|\$|£)\s*\d{{2,3}}(?:[.,]\d{{3}}|\s*k)\s*{sep_tok}\s*(?:€|\$|£)?\s*\d{{2,3}}(?:[.,]\d{{3}}|\s*k)',
        rf'\b[1-9]\d{{4,5}}\s*{cur_tok}?\s*{sep_tok}\s*[1-9]\d{{4,5}}\s*(?:€|eur|euros?|\$|usd|£|gbp|chf|cad|aud|pln|brutos|anuales|salary|comp)',
        r'\b[1-9]\d{4,5}\s*(?:€|eur|euros?|\$|usd|£|gbp|chf)(?:\s*(?:brutos|anuales|/\s*año))?',
        r'\b[1-9]\d{3}\s*(?:€|eur|euros?|\$|usd|£|gbp)\s*(?:/|al?|per)\s*(?:mes|mensual|month|monthly)\b',
        rf'(?:€|\$|£)\s*\d{{2,3}}(?:[.,]\d{{3}}|\s*k)\b',
    ]
    
    for pattern in patterns:
        for m in re.finditer(pattern, clean_text, re.IGNORECASE):
            match = m.group(0)
            if re.search(r'\by\b', match, re.IGNORECASE) and not explicit_cur_re.search(match):
                ctx_start = max(0, m.start() - 40)
                ctx_end = min(len(clean_text), m.end() + 40)
                if not salary_ctx_re.search(clean_text[ctx_start:ctx_end]):
                    continue
            val_min, val_max, currency = parse_salary(match)
            if val_min is not None or val_max is not None:
                return val_min, val_max, currency, match.strip()
                
    return None, None, 'EUR', None

if __name__ == '__main__':
    test_cases = [
        "30.000€ - 40.000€",
        "$50k - $70k",
        "45000 EUR",
        "2.500 € al mes",
        "Consultar",
        "35000"
    ]
    for case in test_cases:
        print(f"'{case}' -> {parse_salary(case)}")
