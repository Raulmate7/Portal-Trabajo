import json
import os
import re
import sys
import unicodedata
import psycopg2
from datetime import datetime
from dotenv import load_dotenv

# Añadimos el directorio actual al path para importar el parseador de salarios
sys.path.append(os.path.dirname(os.path.abspath(__file__)))
from logic.salary_parser import parse_salary_eur, FX_TO_EUR
from logic.runtime_paths import get_runtime_dir


def _norm_ascii(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", (text or "").lower())
    return "".join(ch for ch in nfkd if not unicodedata.combining(ch))


_TECH_REGEXES = [
    ("React", "react", re.compile(r"(?<![a-z0-9])react(?:\.?js)?(?![a-z0-9])", re.I)),
    ("Angular", "angular", re.compile(r"\bangular\b", re.I)),
    ("Vue", "vue", re.compile(r"\bvue(?:\.?js)?\b", re.I)),
    ("NodeJS", "node", re.compile(r"\bnode(?:\.?js)?\b", re.I)),
    ("Python", "python", re.compile(r"\bpython\b", re.I)),
    ("Java", "java", re.compile(r"\bjava\b(?!script)", re.I)),
    ("PHP", "php", re.compile(r"\bphp\b", re.I)),
    ("C#", "csharp", re.compile(r"(?<![\w#])(?:c#|csharp|\.net|dotnet)(?![\w#])", re.I)),
    ("Go", "go", re.compile(r"(?<![\w+#])(?:go|golang)(?![\w+#])", re.I)),
    ("JavaScript", "javascript", re.compile(r"\bjavascript\b", re.I)),
    ("TypeScript", "typescript", re.compile(r"\btypescript\b", re.I)),
    ("AWS", "aws", re.compile(r"\b(?:aws|amazon\s+web\s+services)\b", re.I)),
    ("Docker", "docker", re.compile(r"\bdocker\b", re.I)),
    ("Kubernetes", "kubernetes", re.compile(r"\b(?:kubernetes|k8s)\b", re.I)),
    ("Flutter", "flutter", re.compile(r"\bflutter\b", re.I)),
    ("Kotlin", "kotlin", re.compile(r"\bkotlin\b", re.I)),
    ("Swift", "swift", re.compile(r"\bswift\b", re.I)),
    ("SQL", "sql", re.compile(r"\b(?:sql|postgresql|mysql)\b", re.I)),
    ("Rust", "rust", re.compile(r"(?<![\w#])rust(?![\w#])", re.I)),
    ("Scala", "scala", re.compile(r"\bscala\b", re.I)),
    ("Elixir", "elixir", re.compile(r"\belixir\b", re.I)),
    ("Terraform", "terraform", re.compile(r"\bterraform\b", re.I)),
    ("COBOL", "cobol", re.compile(r"\bcobol\b", re.I)),
]


def _job_matches_tech(text: str, skills_raw, slug_key: str, regex: re.Pattern) -> bool:
    if skills_raw:
        try:
            skills_list = json.loads(skills_raw) if isinstance(skills_raw, str) else list(skills_raw)
            if any(str(s).strip().lower() == slug_key for s in skills_list):
                return True
        except Exception:
            pass
    return bool(regex.search(text))

def _fmt_eur(amount: int) -> str:
    return f"{amount:,}".replace(",", ".") + "€"

load_dotenv()

def get_db_connection():
    return psycopg2.connect(os.getenv("DATABASE_URL"))

def main():
    print("🔌 Conectando a la Base de Datos para compilar estadísticas...")
    conn = get_db_connection()
    cur = conn.cursor()

    try:
        # 1. Consulta única de ofertas activas y moderadas (M07-046: elimina 23 COUNT queries + falsos positivos Java/Go)
        cur.execute("""
            SELECT title, description_snippet, salary, salary_min, salary_max, salary_currency, location, skills_json, work_mode
            FROM jobs
            WHERE is_active = TRUE
              AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai', 'flagged_ai', 'manual_rejected'))
        """)
        all_rows = cur.fetchall()
        total_active_jobs = len(all_rows)
        print(f"Total ofertas activas encontradas: {total_active_jobs}")

        # 2 y 3. Ranking y salarios por tecnología con regex con límites de palabra + skills_json
        counts_map = {t_name: 0 for t_name, _, _ in _TECH_REGEXES}
        tech_salaries = {t_name: [] for t_name, _, _ in _TECH_REGEXES}
        jobs_with_salary = []
        remote_cnt = 0
        hybrid_cnt = 0
        onsite_cnt = 0

        for title, snippet, salary_str, s_min, s_max, s_curr, location, skills_raw, work_mode in all_rows:
            text = f"{title or ''} {snippet or ''}"
            for tech_name, slug_key, rx in _TECH_REGEXES:
                if _job_matches_tech(text, skills_raw, slug_key, rx):
                    counts_map[tech_name] += 1

            # Modalidad priorizando work_mode persistido
            if work_mode == "hybrid":
                hybrid_cnt += 1
            elif work_mode == "remote":
                remote_cnt += 1
            elif work_mode == "onsite":
                onsite_cnt += 1
            else:
                loc_norm = _norm_ascii(location)
                snip_norm = _norm_ascii(snippet)
                if any(h in loc_norm or h in snip_norm for h in ("hibrido", "hybrid", "semipresencial", "semi-presencial")):
                    hybrid_cnt += 1
                elif any(r in loc_norm or r in snip_norm for r in ("remoto", "remote", "worldwide", "teletrabajo")):
                    remote_cnt += 1
                else:
                    onsite_cnt += 1

            # Salario normalizado a EUR
            if s_min is not None or (salary_str and salary_str not in ("Consultar", "")):
                val = None
                if s_min is not None and s_max is not None:
                    fx = FX_TO_EUR.get(str(s_curr or "EUR").strip().upper(), 1.0)
                    val = ((float(s_min) + float(s_max)) / 2) * fx
                elif salary_str:
                    p_min, p_max, _ = parse_salary_eur(salary_str)
                    if p_min is not None and p_max is not None:
                        val = (p_min + p_max) / 2
                if val is not None and 15000 <= val <= 150000:
                    jobs_with_salary.append((location, val))
                    for tech_name, slug_key, rx in _TECH_REGEXES:
                        if _job_matches_tech(text, skills_raw, slug_key, rx):
                            tech_salaries[tech_name].append(val)

        tech_counts = sorted(counts_map.items(), key=lambda x: x[1], reverse=True)
        print("Ranking de tecnologías calculado.")

        tech_salary_stats = []
        for tech_name, salaries in tech_salaries.items():
            if len(salaries) >= 3:
                avg_sal = round(sum(salaries) / len(salaries))
                salaries.sort()
                med_sal = round(salaries[len(salaries) // 2])
                min_sal = round(salaries[0])
                max_sal = round(salaries[-1])
                tech_salary_stats.append((tech_name, len(salaries), avg_sal, med_sal, min_sal, max_sal))

        tech_salary_stats.sort(key=lambda x: x[2], reverse=True)
        print("Salarios por tecnología calculados.")

        total_loc = total_active_jobs
        remote_pct = round((remote_cnt / total_loc) * 100, 2) if total_loc > 0 else 0
        hybrid_pct = round((hybrid_cnt / total_loc) * 100, 2) if total_loc > 0 else 0
        onsite_pct = round((onsite_cnt / total_loc) * 100, 2) if total_loc > 0 else 0
        print("Distribución de modalidades calculada.")

        # 5. Salarios por Ciudad con normalización NFD de acentos (Málaga/malaga, M07-046)
        CITIES = [
            ('Madrid', 'madrid'),
            ('Barcelona', 'barcelona'),
            ('Valencia', 'valencia'),
            ('Sevilla', 'sevilla'),
            ('Bilbao', 'bilbao'),
            ('Málaga', 'malaga'),
            ('Remoto', 'remoto'),
        ]

        city_salary_stats = []
        for city_name, city_token in CITIES:
            city_salaries = []
            for location, val in jobs_with_salary:
                loc_norm = _norm_ascii(location)
                if city_token == 'remoto':
                    is_match = any(r in loc_norm for r in ('remoto', 'remote', 'worldwide', 'teletrabajo'))
                else:
                    is_match = city_token in loc_norm
                if is_match:
                    city_salaries.append(val)

            if len(city_salaries) >= 3:
                avg_sal = round(sum(city_salaries) / len(city_salaries))
                city_salaries.sort()
                med_sal = round(city_salaries[len(city_salaries) // 2])
                city_salary_stats.append((city_name, len(city_salaries), avg_sal, med_sal))
        
        city_salary_stats.sort(key=lambda x: x[2], reverse=True)
        print("Salarios por ciudad calculados.")

        # 6. Escribir el informe a Markdown en directorio runtime (fuera del árbol Git)
        marketing_dir = get_runtime_dir('marketing')
        report_path = os.path.join(marketing_dir, 'informe_mercado_it.md')
        meses_es = [
            "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
            "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
        ]
        now = datetime.now()
        periodo_str = f"{meses_es[now.month - 1]} {now.year}"
        
        with open(report_path, 'w', encoding='utf-8') as f:
            f.write(f"# 📊 Informe del Mercado Laboral IT en España — {periodo_str}\n\n")
            f.write(f"*Informe dinámico y automatizado basado en el análisis de **{total_active_jobs}** ofertas de empleo tecnológicas activas.*\n\n")
            f.write("---\n\n")
            
            # 6.1 Ranking
            f.write("## 📈 1. Las Tecnologías más Demandadas\n")
            f.write("A continuación se detallan las tecnologías más requeridas en las ofertas de empleo activas (título o descripción):\n\n")
            f.write("| Puesto / Tecnología | Ofertas Activas | Porcentaje sobre Total |\n")
            f.write("|---|:---:|:---:|\n")
            for idx, (tech, cnt) in enumerate(tech_counts, 1):
                pct = round((cnt / total_active_jobs) * 100, 2) if total_active_jobs > 0 else 0
                f.write(f"| **{idx}. {tech}** | {cnt} | {pct}% |\n")
            f.write("\n")
            
            # 6.2 Salarios Tech
            f.write("## 💰 2. Salarios Medios por Stack Tecnológico\n")
            f.write("Estadísticas de retribución bruta anual estimadas en base a ofertas con rangos salariales transparentes visibles:\n\n")
            f.write("| Tecnología | Muestra de Ofertas | Salario Medio | Mediana Salarial | Rango Mín/Máx Detectado |\n")
            f.write("|---|:---:|:---:|:---:|:---:|\n")
            for tech, cnt, avg_sal, med_sal, min_sal, max_sal in tech_salary_stats:
                f.write(f"| **{tech}** | {cnt} | {_fmt_eur(avg_sal)} | {_fmt_eur(med_sal)} | {_fmt_eur(min_sal)} - {_fmt_eur(max_sal)} |\n")
            f.write("\n")
            
            # 6.3 Modalidades
            f.write("## 🏢 3. Distribución de Modalidades de Trabajo\n")
            f.write("El reparto porcentual del mercado laboral IT actual respecto al teletrabajo, presencialidad e híbrido:\n\n")
            f.write("| Modalidad | Ofertas Activas | Porcentaje |\n")
            f.write("|---|:---:|:---:|\n")
            f.write(f"| 🏠 **Remoto / Teletrabajo** | {remote_cnt} | {remote_pct}% |\n")
            f.write(f"| 🤝 **Híbrido / Semipresencial** | {hybrid_cnt} | {hybrid_pct}% |\n")
            f.write(f"| 🏢 **Presencial (Oficina)** | {onsite_cnt} | {onsite_pct}% |\n")
            f.write("\n")
            
            # 6.4 Salarios Ciudad
            f.write("## 📍 4. Salario Medio por Localidad IT Principal\n")
            f.write("Diferencias de retribución bruta anual estimada según el centro de trabajo principal en España:\n\n")
            f.write("| Localidad / Ciudad | Ofertas con Salario | Salario Medio | Mediana Salarial |\n")
            f.write("|---|:---:|:---:|:---:|\n")
            for city, cnt, avg_sal, med_sal in city_salary_stats:
                f.write(f"| **{city}** | {cnt} | {_fmt_eur(avg_sal)} | {_fmt_eur(med_sal)} |\n")
            f.write("\n")
            
            f.write("---\n")
            f.write("*Informe generado automáticamente a partir de datos en vivo agregados en el Portal de Empleo IT.*\n")
            
        print(f"✨ ¡Informe guardado con éxito en {report_path}!")

    except Exception as e:
        print(f"❌ Error durante el análisis: {e}")
    finally:
        conn.close()

if __name__ == '__main__':
    main()
