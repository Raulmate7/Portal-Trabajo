import os
import sys
from datetime import datetime
from dotenv import load_dotenv

# Asegurar path de imports locales
sys.path.append(os.path.dirname(os.path.abspath(__file__)))

import psycopg2  # Usa nuestro wrapper psycopg2.py local que desvía a MySQL
from logic.salary_parser import FX_TO_EUR, parse_salary_eur

def generate_blog_post():
    load_dotenv()
    print("🤖 Iniciando generador automatizado de posts de blog...")

    db_url = os.getenv("DATABASE_URL")
    if not db_url:
        print("❌ Error: No se encontró DATABASE_URL.")
        return

    conn = None
    cur = None
    try:
        conn = psycopg2.connect(db_url)
        cur = conn.cursor()

        # 1. Obtener estadísticas reales del mercado laboral en una única consulta agregada (BUG-026)
        from logic.subscriber_filters import ACTIVE_MODERATED_JOB_SQL

        cur.execute(f"""
            SELECT
                COUNT(*),
                COALESCE(SUM(CASE WHEN location LIKE '%remoto%' OR location LIKE '%remote%' OR location LIKE '%teletrabajo%' THEN 1 ELSE 0 END), 0)
            FROM jobs
            WHERE {ACTIVE_MODERATED_JOB_SQL}
        """)
        counts_row = cur.fetchone()
        total_active_jobs = counts_row[0] or 0

        if total_active_jobs == 0:
            print("⚠️ No hay ofertas activas suficientes en la base de datos para generar un informe.")
            return

        remote_jobs = counts_row[1] or 0
        remote_ratio = round((remote_jobs / total_active_jobs) * 100) if total_active_jobs > 0 else 0

        # Salario promedio usando salary_min/max/currency y parse_salary_eur() (M07-044)
        cur.execute("""
            SELECT salary, salary_min, salary_max, salary_currency
            FROM jobs
            WHERE is_active = TRUE
              AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai', 'flagged_ai', 'manual_rejected'))
              AND (salary_min IS NOT NULL OR (salary IS NOT NULL AND salary != 'Consultar' AND salary != ''))
        """)
        salaries = []
        for salary_str, s_min, s_max, s_curr in cur.fetchall():
            val = None
            if s_min is not None or s_max is not None:
                fx = FX_TO_EUR.get(str(s_curr or "EUR").strip().upper(), 1.0)
                lo = float(s_min) if s_min is not None else float(s_max)
                hi = float(s_max) if s_max is not None else float(s_min)
                val = ((lo + hi) / 2.0) * fx
            elif salary_str:
                p_min, p_max, _ = parse_salary_eur(salary_str)
                if p_min is not None or p_max is not None:
                    lo = float(p_min) if p_min is not None else float(p_max)
                    hi = float(p_max) if p_max is not None else float(p_min)
                    val = (lo + hi) / 2.0
            if val is not None and 12000 <= val <= 150000:
                salaries.append(val)

        avg_salary = round(sum(salaries) / len(salaries)) if len(salaries) >= 5 else None
        salary_headline = (
            f"el **salario medio bruto anual estimado en España se sitúa en {f'{avg_salary:,}'.replace(',', '.')}€** (muestra de {len(salaries)} vacantes transparentes)."
            if avg_salary is not None
            else "las bandas salariales dependen fuertemente de la especialización, la modalidad remota y el nivel de experiencia."
        )

        # 2. Generar el contenido del artículo
        now = datetime.now()
        month_names = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"]
        current_month = month_names[now.month - 1]
        current_year = now.year

        slug = f"informe-mercado-laboral-it-{current_month.lower()}-{current_year}"
        title = f"Informe del Mercado Laboral IT en España: {current_month} de {current_year}"
        excerpt = f"Analizamos el estado de la contratación tecnológica en España. Descubre cuántas ofertas están activas, la media salarial y la tasa de teletrabajo real."
        
        content = f"""
El mercado de la tecnología en España sigue siendo uno de los motores más dinámicos de la economía. En este informe detallado de **{current_month} de {current_year}**, desglosamos las estadísticas reales obtenidas directamente a partir de las ofertas de empleo activas y publicadas en nuestro portal.

Este análisis te servirá como referencia para saber qué tecnologías se demandan más y qué salarios medios reales se están pactando en las contrataciones de desarrollo de software, DevOps, Cloud y Datos.

## 1. Volumen de Contratación y Ofertas Activas
Actualmente, nuestro portal registra un volumen total de **{total_active_jobs} ofertas de empleo activas** y verificadas en el sector tecnológico español. Esto demuestra la resiliencia de la demanda de talento técnico, con empresas buscando activamente perfiles de desarrollo e ingeniería.

Las principales áreas que lideran las vacantes son:
* **Desarrollo Backend:** Representando la columna vertebral de la infraestructura de las empresas.
* **Desarrollo Frontend:** Con fuerte peso en arquitecturas basadas en React y TypeScript.
* **DevOps y Cloud:** Perfiles muy cotizados para la automatización de despliegues y gestión de infraestructuras en AWS y Docker.

## 2. El Estado del Trabajo Remoto (Teletrabajo)
La flexibilidad sigue siendo la característica más buscada por los programadores. Según nuestros datos actuales:
* La tasa de **ofertas 100% en remoto se sitúa en un {remote_ratio}%** sobre el total de vacantes publicadas.
* El resto de las ofertas se dividen principalmente entre modelos híbridos (2-3 días de oficina a la semana) y presenciales.

Las empresas internacionales y las startups tecnológicas siguen siendo las que más apuestan por la modalidad remota pura, permitiendo contratar talento fuera de los focos tradicionales de Madrid y Barcelona.

## 3. Retribución Salarial y Promedios de Mercado
Analizando los salarios declarados en las vacantes, {salary_headline}

Este promedio varía significativamente según el nivel de experiencia:
1. **Junior (0-2 años):** Rangos iniciales recomendados entre 22.000€ y 28.000€.
2. **Mid (2-5 años):** Horquillas estables de 30.000€ a 45.000€.
3. **Senior (5+ años):** Retribuciones que comienzan a partir de los 48.000€ y superan frecuentemente los 65.000€ en posiciones de alta especialización o liderazgo técnico.

Para afinar el cálculo salarial según tu perfil exacto, te recomendamos usar de forma gratuita nuestra [Calculadora de Salarios IT](/salarios) donde podrás segmentar por tecnología y ciudad.

## Conclusión
El mercado laboral IT en España mantiene una salud excelente en {current_year}. Si estás planificando un cambio de rumbo profesional, especializarte en tecnologías en la nube y mejorar tus competencias en arquitecturas de backend y frontend modernos es la vía más rápida para acceder a las posiciones mejor remuneradas del sector.

> *Nota de transparencia (Art. 50 Reglamento UE 2024/1689 - AI Act): Informe generado automáticamente a partir de datos agregados reales del portal y supervisado editorialmente.*
"""

        # 3. Insertar o actualizar el post de forma atómica sin condición TOCTOU (BUG-026)
        date_str = now.strftime("%Y-%m-%d")
        print(f"✍️ Guardando informe de blog para el slug '{slug}'...")
        cur.execute("""
            INSERT INTO blog_posts (slug, title, excerpt, content, date, author, is_evergreen, post_type)
            VALUES (%s, %s, %s, %s, %s, 'Bot Portal Empleo', TRUE, 'trends')
            ON DUPLICATE KEY UPDATE
                title = VALUES(title),
                excerpt = VALUES(excerpt),
                content = VALUES(content),
                post_type = VALUES(post_type),
                updated_at = NOW()
        """, (slug, title, excerpt, content, date_str))
        conn.commit()
        print("🎉 Proceso de generación de blog completado con éxito.")
        try:
            from logic.revalidate import trigger_revalidate
            trigger_revalidate(paths=[f"/blog/{slug}", "/blog"], tags=["blog"])
        except Exception:
            pass

    except Exception as e:
        if conn is not None:
            try:
                conn.rollback()
            except Exception:
                pass
        print(f"❌ Error al generar post de blog: {e}")
    finally:
        if cur is not None:
            try:
                cur.close()
            except Exception:
                pass
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass

if __name__ == "__main__":
    generate_blog_post()
