import os
import requests
import re
import unicodedata
from dotenv import load_dotenv
from db_helper import get_db_connection
from logic.privacy import DEFAULT_USER_AGENT
from logic.revalidate import trigger_revalidate
from logic.slug import get_job_slug
from logic.ssrf import safe_http_head, safe_http_get

load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))
load_dotenv()

def deactivate_expired_jobs():
    print("🧹 Iniciando LIMPIEZA, DESINDEXACIÓN y PURGA de ofertas antiguas...")

    # 1. Verificar variables de entorno (BUG-016: sin CRON_SECRET solo se omite la llamada HTTP, no la limpieza BD)
    cron_secret = os.getenv("CRON_SECRET")
    frontend_url = os.getenv("FRONTEND_URL", "https://portalempleoit.com")
    can_notify_indexing = bool(cron_secret)

    if not can_notify_indexing:
        print("⚠️ Aviso: Falta CRON_SECRET en el entorno; se ejecutará la limpieza en BD omitiendo /api/index-job.")

    # 2. Conectar a Base de Datos
    try:
        conn = get_db_connection()
        cur = conn.cursor()
    except Exception as e:
        print(f"❌ Error conectando a la base de datos: {e}")
        return

    # 2.5. Expirar estado destacado de las ofertas cuyo plazo haya vencido
    try:
        print("⭐ Expirando estado destacado de ofertas vencidas...")
        cur.execute("""
            UPDATE jobs
            SET is_featured = 0
            WHERE is_featured = 1 AND featured_expires_at IS NOT NULL AND featured_expires_at < NOW()
        """)
        conn.commit()
        affected = cur.rowcount
        if affected > 0:
            print(f"💾 Base de Datos: Se ha expirado el estado destacado para {affected} ofertas.")
    except Exception as e:
        print(f"❌ Error al expirar estado destacado en base de datos: {e}")
        conn.rollback()

    # 3. Buscar ofertas que llevan activas más de 45 días usando el reloj de MySQL (NOW())
    cur.execute("SELECT NOW() - INTERVAL 45 DAY")
    expiration_limit = cur.fetchone()[0]
    total_expired = 0
    total_mutated = 0
    indexing_budget = 40
    url_list = []

    headers = {
        "Authorization": f"Bearer {cron_secret}",
        "Content-Type": "application/json",
    }
    success_count = 0
    error_count = 0

    for _ in range(25):
        try:
            cur.execute("""
                SELECT id, title, title_es, company, location
                FROM jobs
                WHERE is_active = 1 AND created_at < %s
                ORDER BY created_at ASC
                LIMIT 500
            """, (expiration_limit,))
            expired_jobs = cur.fetchall()
        except Exception as e:
            print(f"❌ Error consultando ofertas expiradas: {e}")
            conn.close()
            return

        if not expired_jobs:
            if total_expired == 0:
                print("💤 No hay ofertas expiradas para procesar.")
            break

        print(f"📦 Lote de {len(expired_jobs)} ofertas expiradas para desactivar y desindexar.")
        expired_ids = [job[0] for job in expired_jobs]
        try:
            for i in range(0, len(expired_ids), 200):
                chunk_ids = expired_ids[i : i + 200]
                placeholders = ', '.join(['%s'] * len(chunk_ids))
                cur.execute(f"""
                    UPDATE jobs
                    SET is_active = 0,
                        expired_at = COALESCE(expired_at, NOW()),
                        archived_reason = COALESCE(archived_reason, 'expired_45d')
                    WHERE id IN ({placeholders})
                """, tuple(chunk_ids))
            conn.commit()
            total_expired += len(expired_ids)
            total_mutated += len(expired_ids)
            print(f"💾 Base de Datos: {len(expired_ids)} ofertas marcadas como is_active = 0 (inactivas).")
        except Exception as e:
            print(f"❌ Error inactivando ofertas en base de datos: {e}")
            conn.rollback()
            break

        for job in expired_jobs:
            job_id = job[0]
            title = job[1]
            title_es = job[2] if len(job) > 2 else None
            company = job[3] if len(job) > 3 else None
            location = job[4] if len(job) > 4 else None
            job_slug = get_job_slug(job_id, title, location=location, company=company, title_es=title_es)
            job_url = f"{frontend_url}/job/{job_slug}"
            url_list.append(job_url)

            if not can_notify_indexing or indexing_budget <= 0:
                continue
            indexing_budget -= 1
            payload = {"url": job_url, "type": "URL_DELETED"}
            try:
                response = requests.post(f"{frontend_url}/api/index-job", json=payload, headers=headers, timeout=6)
                if response.status_code == 200:
                    success_count += 1
                else:
                    error_count += 1
            except Exception:
                error_count += 1

        if len(expired_jobs) < 500:
            break

    if success_count or error_count:
        print(f"📉 Google De-indexing: {success_count} OK, {error_count} fallos.")

    if url_list:
        print(f"\n🚀 Enviando {len(url_list[:1000])} URLs inactivas a IndexNow para de-indexación...")
        from logic.indexnow import submit_urls_to_indexnow
        for i in range(0, len(url_list), 1000):
            submit_urls_to_indexnow(url_list[i : i + 1000], frontend_url, timeout=10)

    # 7. PURGA: Eliminar ofertas inactivas con más de 90 días de antigüedad
    # y ofertas de pago huérfanas/abandonadas en checkout con más de 48 horas (Vulnerabilidad 5).
    # Esto asegura que el almacenamiento total de la BD nunca se sature y se mantenga óptimo.
    try:
        # A. Purga de ofertas de pago abandonadas (creadas por /api/checkout que nunca llegaron a pagarse)
        cur.execute("SELECT NOW() - INTERVAL 48 HOUR, NOW() - INTERVAL 30 DAY, NOW() - INTERVAL 40 DAY")
        abandoned_limit, recirculation_cutoff, grace_recirculation_cutoff = cur.fetchone()
        cur.execute("""
            DELETE FROM jobs
            WHERE is_active = 0 
              AND (is_featured = 0 OR is_featured IS NULL)
              AND plan IS NOT NULL 
              AND plan != 'basico'
              AND created_at < %s
        """, (abandoned_limit,))
        conn.commit()
        abandoned_count = cur.rowcount
        if abandoned_count > 0:
            print(f"🗑️ Purga BD: Se eliminaron {abandoned_count} ofertas de pago huérfanas/abandonadas (>48h).")

        # A.2. SEC-060 / R3-M09-006: Purga de borradores comerciales sin sesión Stripe abierta (>48h)
        for sponsor_tbl in ("sponsored_jobs", "newsletter_sponsors"):
            try:
                cur.execute(
                    f"""DELETE FROM {sponsor_tbl}
                        WHERE status = 'pendiente'
                          AND (stripe_session_id IS NULL OR stripe_session_id = '')
                          AND created_at < %s""",
                    (abandoned_limit,),
                )
                conn.commit()
                if cur.rowcount > 0:
                    print(f"🗑️ Purga BD ({sponsor_tbl}): eliminados {cur.rowcount} borradores sin checkout (>48h).")
            except Exception:
                conn.rollback()

        # A.5. Detector activo de enlaces muertos (dead-link checker, M09-002) sin ORDER BY RAND()
        try:
            cur.execute("""
                SELECT id, url_source, title, title_es, company, location
                FROM jobs
                WHERE is_active = 1
                  AND url_source IS NOT NULL
                  AND url_source LIKE 'http%'
                  AND created_at < NOW() - INTERVAL 7 DAY
                ORDER BY COALESCE(last_link_check_at, '1970-01-01 00:00:00') ASC, created_at ASC
                LIMIT 50
            """)
            sample_rows = cur.fetchall()
            dead_ids = []
            alive_ids = []
            checked_ids = []
            dead_meta = {}
            for row_dl in sample_rows:
                job_id, src_url = row_dl[0], row_dl[1]
                dead_meta[job_id] = row_dl[2:] if len(row_dl) >= 6 else ("", None, None, None)
                checked_ids.append(job_id)
                try:
                    resp = safe_http_head(src_url, headers={"User-Agent": DEFAULT_USER_AGENT}, timeout=(4, 6))
                    if resp.status_code in (403, 405, 501):
                        get_resp = safe_http_get(
                            src_url,
                            headers={"User-Agent": DEFAULT_USER_AGENT},
                            timeout=(4, 6),
                            max_bytes=16384,
                        )
                        if get_resp.status_code in (404, 410):
                            dead_ids.append(job_id)
                        elif 200 <= get_resp.status_code < 400:
                            alive_ids.append(job_id)
                    elif resp.status_code in (404, 410):
                        dead_ids.append(job_id)
                    elif 200 <= resp.status_code < 400:
                        alive_ids.append(job_id)
                except (requests.RequestException, ValueError):
                    pass
            if alive_ids:
                ph_alive = ",".join(["%s"] * len(alive_ids))
                cur.execute(
                    f"UPDATE jobs SET link_fail_count = 0, last_link_check_at = NOW() WHERE id IN ({ph_alive})",
                    tuple(alive_ids),
                )
            other_checked = [jid for jid in checked_ids if jid not in set(alive_ids) and jid not in set(dead_ids)]
            if other_checked:
                ph_chk = ",".join(["%s"] * len(other_checked))
                cur.execute(f"UPDATE jobs SET last_link_check_at = NOW() WHERE id IN ({ph_chk})", tuple(other_checked))
            deactivated_dl_urls = []
            if dead_ids:
                placeholders = ",".join(["%s"] * len(dead_ids))
                cur.execute(
                    f"UPDATE jobs SET link_fail_count = COALESCE(link_fail_count, 0) + 1, last_link_check_at = NOW() WHERE id IN ({placeholders})",
                    tuple(dead_ids),
                )
                cur.execute(
                    f"SELECT id FROM jobs WHERE id IN ({placeholders}) AND is_active = 1 AND link_fail_count >= 2",
                    tuple(dead_ids),
                )
                to_deactivate_dl = [r[0] for r in cur.fetchall()]
                cur.execute(
                    f"UPDATE jobs SET is_active = 0, expired_at = COALESCE(expired_at, NOW()), archived_reason = COALESCE(archived_reason, 'dead_link_404') WHERE id IN ({placeholders}) AND link_fail_count >= 2",
                    tuple(dead_ids),
                )
                deactivated_dl = int(cur.rowcount or 0)
                total_mutated += deactivated_dl
                if deactivated_dl:
                    print(f"🔗 Dead-link checker: desactivadas {deactivated_dl} ofertas tras 2x 404/410 en origen.")
                    for jid in to_deactivate_dl:
                        d_title, d_title_es, d_company, d_location = dead_meta.get(jid, ("", None, None, None))
                        d_slug = get_job_slug(jid, d_title, location=d_location, company=d_company, title_es=d_title_es)
                        d_url = f"{frontend_url}/job/{d_slug}"
                        deactivated_dl_urls.append(d_url)
                        if can_notify_indexing and indexing_budget > 0:
                            indexing_budget -= 1
                            try:
                                requests.post(
                                    f"{frontend_url}/api/index-job",
                                    json={"url": d_url, "type": "URL_DELETED"},
                                    headers=headers,
                                    timeout=6,
                                )
                            except Exception:
                                pass
            conn.commit()
            if deactivated_dl_urls:
                from logic.indexnow import submit_urls_to_indexnow
                submit_urls_to_indexnow(deactivated_dl_urls, frontend_url, timeout=10)
        except Exception as dl_err:
            print(f"⚠️ Dead-link checker omitido: {dl_err}")

        # B. Purga por ciclo de vida (30d inactivas sin guardar / 40d gracia guardadas = 85d totales)
        # (recirculation_cutoff y grace_recirculation_cutoff obtenidos desde MySQL NOW())

        # M09-001: Normalizar expired_at en filas inactivas heredadas sin fecha antes de purgar (predicados sargables)
        for _ in range(10):
            cur.execute("""
                UPDATE jobs
                SET expired_at = created_at
                WHERE is_active = 0
                  AND expired_at IS NULL
                LIMIT 5000
            """)
            updated_legacy = cur.rowcount or 0
            conn.commit()
            if updated_legacy < 5000:
                break

        cur.execute("SHOW TABLES LIKE 'user_saved_jobs'")
        has_saved_table = cur.fetchone() is not None

        def _insert_tombstones_batch(rows_batch: list) -> list:
            tomb_inserts = []
            ids_batch = []
            for j_id, j_cat, j_city, _j_comp, imp_cnt, clk_cnt in rows_batch:
                ids_batch.append(j_id)
                has_equity = (imp_cnt or 0) >= 500 or (clk_cnt or 0) >= 50
                if has_equity:
                    cat_slug = re.sub(r'[^a-z0-9]+', '-', (j_cat or 'informatica-tecnologia').lower()).strip('-') or 'informatica-tecnologia'
                    if j_city == 'remoto':
                        redir = f"/trabajos/{cat_slug}-remoto"
                    elif j_city:
                        redir = f"/trabajos/{cat_slug}-en-{j_city}"
                    else:
                        redir = f"/trabajos/{cat_slug}"
                    tomb_inserts.append((str(j_id), '301', redir))
                else:
                    tomb_inserts.append((str(j_id), '410', None))
            if tomb_inserts:
                cur.executemany("""
                    INSERT IGNORE INTO expired_jobs_tombstones (job_id, action, redirect_path)
                    VALUES (%s, %s, %s)
                """, tomb_inserts)
            return ids_batch

        deleted_unsaved = 0
        deleted_grace = 0
        if has_saved_table:
            for _ in range(25):
                cur.execute("""
                    SELECT j.id, j.category, j.normalized_city, j.company, j.impressions_count, j.clicks_count
                    FROM jobs j
                    WHERE j.is_active = 0
                      AND j.expired_at < %s
                      AND (j.is_featured = 0 OR j.is_featured IS NULL)
                      AND NOT EXISTS (
                          SELECT 1 FROM user_saved_jobs usj
                          WHERE usj.job_id = CAST(j.id AS CHAR)
                      )
                    LIMIT 500
                """, (recirculation_cutoff,))
                batch_rows = cur.fetchall()
                if not batch_rows:
                    break
                del_ids = _insert_tombstones_batch(batch_rows)
                ph = ",".join(["%s"] * len(del_ids))
                cur.execute(f"DELETE FROM jobs WHERE id IN ({ph})", tuple(del_ids))
                deleted_unsaved += int(cur.rowcount or 0)
                conn.commit()
                if len(batch_rows) < 500:
                    break

            for _ in range(25):
                cur.execute("""
                    SELECT id, category, normalized_city, company, impressions_count, clicks_count
                    FROM jobs
                    WHERE is_active = 0
                      AND expired_at < %s
                      AND (is_featured = 0 OR is_featured IS NULL)
                    LIMIT 500
                """, (grace_recirculation_cutoff,))
                batch_grace = cur.fetchall()
                if not batch_grace:
                    break
                del_ids = _insert_tombstones_batch(batch_grace)
                ph = ",".join(["%s"] * len(del_ids))
                cur.execute(f"DELETE FROM jobs WHERE id IN ({ph})", tuple(del_ids))
                deleted_grace += int(cur.rowcount or 0)
                conn.commit()
                if len(batch_grace) < 500:
                    break

            cur.execute("""
                DELETE usj FROM user_saved_jobs usj
                LEFT JOIN jobs j ON CAST(j.id AS CHAR) = usj.job_id
                WHERE j.id IS NULL
            """)
            deleted_refs = cur.rowcount
            conn.commit()
            total_mutated += deleted_unsaved + deleted_grace
            print(f"🗑️ Purga BD: {deleted_unsaved} sin guardar (>30d inactivas), {deleted_grace} fin de gracia (>40d inactivas), {deleted_refs} refs guardadas limpiadas.")
        else:
            for _ in range(25):
                cur.execute("""
                    SELECT id, category, normalized_city, company, impressions_count, clicks_count
                    FROM jobs
                    WHERE is_active = 0
                      AND expired_at < %s
                      AND (is_featured = 0 OR is_featured IS NULL)
                    LIMIT 500
                """, (recirculation_cutoff,))
                batch_rows = cur.fetchall()
                if not batch_rows:
                    break
                del_ids = _insert_tombstones_batch(batch_rows)
                ph = ",".join(["%s"] * len(del_ids))
                cur.execute(f"DELETE FROM jobs WHERE id IN ({ph})", tuple(del_ids))
                deleted_unsaved += int(cur.rowcount or 0)
                conn.commit()
                if len(batch_rows) < 500:
                    break
            total_mutated += deleted_unsaved
            print(f"🗑️ Purga BD: Se eliminaron {deleted_unsaved} ofertas inactivas con más de 30 días de recirculación.")

        # B.2. R3-M09-006: Limpiar huérfanos en job_reactions y subscriber_job_notifications tras purga de jobs
        for orphan_tbl in ("job_reactions", "subscriber_job_notifications"):
            try:
                cur.execute(
                    f"""DELETE t FROM {orphan_tbl} t
                        LEFT JOIN jobs j ON CAST(j.id AS CHAR) = t.job_id
                        WHERE j.id IS NULL"""
                )
                orph_cnt = int(cur.rowcount or 0)
                conn.commit()
                if orph_cnt > 0:
                    print(f"🧹 Huérfanos eliminados en {orphan_tbl}: {orph_cnt}")
            except Exception as orph_err:
                conn.rollback()
                print(f"⚠️ Limpieza huérfanos {orphan_tbl} omitida: {orph_err}")

        # C. Exportar lista compacta de IDs tombstone 410 y 301 (sin PII) en PORTAL_RUNTIME_DIR
        # para servir HTTP 410/301 real desde Nginx sin latencia ni queries en ofertas activas.
        try:
            from logic.runtime_paths import get_runtime_dir

            cur.execute("SELECT job_id FROM expired_jobs_tombstones WHERE action = '410' ORDER BY expired_at DESC LIMIT 20000")
            gone_ids = [str(r[0]).strip() for r in cur.fetchall() if r and re.fullmatch(r"[0-9a-zA-Z-]{1,64}", str(r[0]).strip())]
            seo_runtime = get_runtime_dir("seo")
            map_path = os.path.join(seo_runtime, "gone_jobs.map")
            tmp_path = f"{map_path}.tmp"
            with open(tmp_path, "w", encoding="utf-8") as fh:
                for gid in gone_ids:
                    fh.write(f"{gid} 1;\n")
            os.chmod(tmp_path, 0o644)
            os.replace(tmp_path, map_path)
            print(f"🗺️  Exportados {len(gone_ids)} IDs 410 en {map_path}.")

            cur.execute("SELECT job_id, redirect_path FROM expired_jobs_tombstones WHERE action = '301' AND redirect_path IS NOT NULL ORDER BY expired_at DESC LIMIT 20000")
            redir_rows = [
                (str(r[0]).strip(), str(r[1]).strip())
                for r in cur.fetchall()
                if r and r[0] and r[1] and re.fullmatch(r"[0-9a-zA-Z-]{1,64}", str(r[0]).strip()) and str(r[1]).startswith("/")
            ]
            map_301_path = os.path.join(seo_runtime, "gone_301_jobs.map")
            tmp_301_path = f"{map_301_path}.tmp"
            with open(tmp_301_path, "w", encoding="utf-8") as fh:
                for gid, target in redir_rows:
                    fh.write(f"{gid} {target};\n")
            os.chmod(tmp_301_path, 0o644)
            os.replace(tmp_301_path, map_301_path)
            print(f"🗺️  Exportados {len(redir_rows)} IDs 301 en {map_301_path}.")
        except Exception as map_err:
            print(f"⚠️ Exportación gone_jobs.map omitida: {map_err}")
    except Exception as e:
        print(f"❌ Error purgando ofertas antiguas de la base de datos: {e}")
        conn.rollback()
    finally:
        conn.close()

    if total_mutated > 0:
        trigger_revalidate(
            paths=["/", "/ofertas-hoy", "/sobre-nosotros"],
            tags=["jobs"],
        )

    print("\n🎉 Limpieza y purga completadas.")

if __name__ == "__main__":
    deactivate_expired_jobs()
