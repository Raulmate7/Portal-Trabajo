import logging

from dotenv import load_dotenv
from scrapy.exceptions import DropItem

from db_helper import get_db_connection
from logic.classifier import classify_job, is_it_job
from logic.dedup import compute_dedup_hash, token_jaccard_similarity
from logic.job_identity import infer_work_mode, new_job_id
from logic.salary_parser import extract_salary_from_text, parse_salary
from logic.ssrf import is_safe_public_url


class PostgresPipeline:
    """
    Pipeline que guarda los trabajos scrapeados en MySQL (BACK-012 unificado con main.py).
    Se mantiene el nombre de clase PostgresPipeline para no alterar settings.py.
    """

    @classmethod
    def from_crawler(cls, crawler):
        pipeline = cls()
        pipeline.crawler = crawler
        return pipeline

    def _get_logger(self, spider=None):
        active_spider = spider or getattr(getattr(self, "crawler", None), "spider", None)
        return getattr(active_spider, "logger", None) or logging.getLogger(__name__)

    def open_spider(self, spider=None):
        load_dotenv()
        log = self._get_logger(spider)
        try:
            self.connection = get_db_connection()
            self.connection.autocommit(False)
            self.cur = self.connection.cursor()
            log.info("🔌 Conexión a MySQL establecida en Scrapy Pipeline.")
        except Exception as e:
            log.error(f"❌ Error de conexión inicial a MySQL: {e}")
            raise e

    def close_spider(self, spider=None):
        if hasattr(self, "cur") and self.cur:
            self.cur.close()
        if hasattr(self, "connection") and self.connection:
            self.connection.close()
        self._get_logger(spider).info("🔌 Conexión a MySQL cerrada en Scrapy Pipeline.")

    def process_item(self, item, spider=None):
        log = self._get_logger(spider)
        try:
            url_source = str(item.get("url_source") or "").strip()
            if not url_source or not is_safe_public_url(url_source, resolve_dns=True):
                raise DropItem(f"URL descartada por política SSRF: {url_source[:120]}")

            company = str(item.get("company") or "Desconocida").strip()[:250]
            title = str(item.get("title") or "Sin título").strip()[:250]
            location = str(item.get("location") or "España").strip()[:250]
            desc_snippet = str(item.get("description_snippet") or "").strip()

            if not is_it_job(title, desc_snippet):
                raise DropItem(f"Oferta no-IT descartada: {title[:120]}")

            work_mode = infer_work_mode(title, location, desc_snippet)
            dedup_hash = compute_dedup_hash(company, title, work_mode or "")

            salary_raw = str(item.get("salary") or "Consultar").strip() or "Consultar"
            s_min, s_max, s_curr = parse_salary(salary_raw)
            if s_min is None and s_max is None and desc_snippet:
                s_min_ext, s_max_ext, s_curr_ext, raw_ext = extract_salary_from_text(desc_snippet)
                if s_min_ext is not None or s_max_ext is not None:
                    s_min, s_max, s_curr = s_min_ext, s_max_ext, s_curr_ext
                    salary_raw = f"{raw_ext} (estimado)"

            category = classify_job(title, desc_snippet)

            self.cur.execute("SELECT id FROM jobs WHERE url_source = %s LIMIT 1", (url_source,))
            existing = self.cur.fetchone()

            if existing:
                self.cur.execute(
                    """
                    UPDATE jobs SET
                        salary = COALESCE(NULLIF(%s, 'Consultar'), salary),
                        salary_min = COALESCE(salary_min, %s),
                        salary_max = COALESCE(salary_max, %s),
                        salary_currency = COALESCE(NULLIF(salary_currency, ''), %s),
                        description_snippet = COALESCE(NULLIF(%s, 'Oferta de TecnoEmpleo'), description_snippet),
                        category = COALESCE(NULLIF(%s, 'Otros'), category)
                    WHERE id = %s
                    """,
                    (salary_raw, s_min, s_max, s_curr, desc_snippet, category, existing[0]),
                )
                self.connection.commit()
                return item

            if company != "Desconocida":
                self.cur.execute(
                    """
                    SELECT id FROM jobs
                    WHERE (dedup_hash = %s OR (title = %s AND company = %s))
                      AND created_at > NOW() - INTERVAL 14 DAY
                    LIMIT 1
                    """,
                    (dedup_hash, title, company),
                )
                if self.cur.fetchone():
                    log.info(f"🚫 Oferta duplicada omitida (14d): {title} - {company}")
                    return item

                self.cur.execute(
                    """
                    SELECT title FROM jobs
                    WHERE company = %s AND work_mode = %s AND created_at > NOW() - INTERVAL 14 DAY
                    LIMIT 10
                    """,
                    (company, work_mode or ""),
                )
                if any(token_jaccard_similarity(title, row[0]) >= 0.85 for row in self.cur.fetchall()):
                    log.info(f"🚫 Oferta difusa omitida (Jaccard >= 0.85): {title} - {company}")
                    return item

            self.cur.execute(
                """
                INSERT INTO jobs (
                    id, title, company, location, salary, description_snippet,
                    url_source, created_at, sector_id, category,
                    salary_min, salary_max, salary_currency, dedup_hash, work_mode
                )
                VALUES (
                    %s, %s, %s, %s, %s, %s, %s, %s,
                    (SELECT id FROM sectors WHERE slug = %s LIMIT 1),
                    %s, %s, %s, %s, %s, %s
                )
                """,
                (
                    new_job_id(),
                    title,
                    company,
                    location,
                    salary_raw,
                    desc_snippet,
                    url_source,
                    item["created_at"],
                    item["sector_slug"],
                    category,
                    s_min,
                    s_max,
                    s_curr,
                    dedup_hash,
                    work_mode,
                ),
            )

            self.connection.commit()
            log.info(f"💾 Oferta procesada/guardada: {title}")

        except DropItem:
            try:
                self.connection.rollback()
            except Exception:
                pass
            raise
        except Exception as e:
            log.error(f"❌ Error guardando oferta en MySQL: {e}")
            try:
                self.connection.rollback()
            except Exception:
                pass
            raise DropItem(f"Fallo al guardar oferta: {e}")

        return item
