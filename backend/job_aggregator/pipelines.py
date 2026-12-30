import html
import json
import logging

from dotenv import load_dotenv
from scrapy.exceptions import DropItem

from db_helper import get_db_connection
from logic.classifier import (
    classify_job,
    extract_skills,
    infer_seniority,
    is_it_job,
    normalize_city,
)
from logic.dedup import compute_dedup_hash, normalize_company, token_jaccard_similarity
from logic.job_identity import canonicalize_job_url, infer_work_mode, new_job_id
from logic.job_ingestor import (
    build_prepared_job_record,
    insert_job_record,
    is_duplicate_or_fuzzy_in_db,
    validate_public_job_url,
)
from logic.salary_parser import extract_salary_from_text, parse_salary
from logic.ssrf import is_safe_public_url


def _unescape_text(val: str) -> str:
    text = str(val or "").strip()
    for _ in range(2):
        nxt = html.unescape(text)
        if nxt == text:
            break
        text = nxt
    return text.strip()


_GENERIC_COMPANY_NAMES = {"desconocida", "confidencial", "confidential", "startup", "n/a", "unknown", "empresa", ""}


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
        self._safe_host_cache: dict[str, bool] = {}
        try:
            self.connection = get_db_connection()
            self.connection.autocommit(False)
            self.cur = self.connection.cursor()
            log.info("🔌 Conexión a MySQL establecida en Scrapy Pipeline.")
        except Exception as e:
            log.error(f"❌ Error de conexión inicial a MySQL: {e}")
            raise e

    def _mark_url_seen(self, url_source: str) -> None:
        if not url_source:
            return
        try:
            from logic.scraper_http import _get_shared_redis

            r = _get_shared_redis()
            if r is not None:
                r.sadd("seen:tecnoempleo:urls", url_source)
                r.expire("seen:tecnoempleo:urls", 14 * 86400)
        except Exception:
            pass

    def close_spider(self, spider=None):
        if hasattr(self, "cur") and self.cur:
            self.cur.close()
        if hasattr(self, "connection") and self.connection:
            self.connection.close()
        self._get_logger(spider).info("🔌 Conexión a MySQL cerrada en Scrapy Pipeline.")

    def process_item(self, item, spider=None):
        log = self._get_logger(spider)
        try:
            host_cache = getattr(self, "_safe_host_cache", None)
            if host_cache is None:
                host_cache = {}
                self._safe_host_cache = host_cache

            url_source = canonicalize_job_url(str(item.get("url_source") or "").strip())
            if not validate_public_job_url(url_source, safe_host_cache=host_cache):
                raise DropItem(f"URL descartada por política SSRF: {url_source[:120]}")

            company = _unescape_text(item.get("company") or "Desconocida")[:250]
            title = _unescape_text(item.get("title") or "Sin título")[:250]
            location = _unescape_text(item.get("location") or "España")[:250]
            desc_snippet = _unescape_text(item.get("description_snippet") or "")

            if company.lower() in _GENERIC_COMPANY_NAMES:
                raise DropItem(f"Oferta descartada por empresa genérica ({company!r}): {title[:120]}")

            item_clean = {
                **dict(item),
                "url_source": url_source,
                "company": company,
                "title": title,
                "location": location,
                "description_snippet": desc_snippet,
            }

            rec = build_prepared_job_record(
                item_clean,
                "tecnoempleo",
                default_location="España",
                safe_host_cache=host_cache,
                url_check_fn=lambda u: is_safe_public_url(u, resolve_dns=True),
            )
            if rec is None:
                if not is_it_job(title, desc_snippet):
                    raise DropItem(f"Oferta no-IT descartada: {title[:120]}")
                raise DropItem(f"Oferta descartada en validación: {title[:120]}")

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
                        category = COALESCE(NULLIF(%s, 'Otros'), category),
                        work_mode = COALESCE(work_mode, %s),
                        source_key = COALESCE(source_key, %s),
                        last_seen_at = NOW()
                    WHERE id = %s
                    """,
                    (
                        rec["salary"],
                        rec["salary_min"],
                        rec["salary_max"],
                        rec["salary_currency"],
                        desc_snippet,
                        rec["category"],
                        rec["work_mode"],
                        "tecnoempleo",
                        existing[0],
                    ),
                )
                self.connection.commit()
                self._mark_url_seen(url_source)
                return item

            if is_duplicate_or_fuzzy_in_db(
                self.cur,
                self.connection,
                url_source=rec["url_source"],
                dedup_hash=rec["dedup_hash"],
                title=rec["title"],
                company=rec["company"],
                normalized_comp=rec["normalized_company"] or "",
                work_mode=rec["work_mode"],
                touch_last_seen=True,
                merge_record=rec,
            ):
                self._mark_url_seen(url_source)
                log.info(f"🚫 Oferta duplicada/difusa omitida: {title} - {company}")
                return item

            insert_job_record(self.cur, rec)

            self.connection.commit()
            self._mark_url_seen(url_source)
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
