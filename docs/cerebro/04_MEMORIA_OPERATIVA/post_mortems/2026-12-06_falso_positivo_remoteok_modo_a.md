---
title: Post-Mortem Falso Positivo RemoteOK (Modo A)
tags: [postmortem, sre, remoteok, legal, autofix]
updated: 2026-12-06
status: resuelto
---

# Post-Mortem: Falso positivo `scraper_failing_2x` y apertura de PR Modo A en `RemoteOK`

- **Fecha / Hora:** 2026-12-06 01:55 (Europe/Madrid)
- **Componente / Agente afectado:** `RemoteOK` (`backend/scrapers/remoteok.py`), `scout` (`backend/agents/scout.py`), `watchdog_maintainer` (`backend/agents/maintainer.py`)
- **Severidad:** `P2`
- **Síntoma observable:** Alertas encadenadas `scraper_failing_2x` (*Scraper RemoteOK falló 2 veces seguidas (0_items_returned)*), `mode_a_postmortem_ready` y `mode_a_pr_opened` generadas automáticamente por `watchdog_maintainer`.
- **Causa raíz:** La API de RemoteOK (`https://remoteok.com/api`) respondía `HTTP 200` con 99 ofertas activas, pero `backend/scrapers/remoteok.py` filtra estrictamente ofertas ubicadas en España. Al no coincidir ninguna de las 99 ofertas con España en dos ciclos consecutivos de `scout`, el scraper devolvía `[]` y `detect_failing_scrapers()` interpretaba `source_counts["RemoteOK"] == 0` como avería del scraper (`0_items_returned`), disparando Modo B y posteriormente Modo A (PR automática en GitHub).
- **Fix aplicado:**
  1. **Mantenimiento del alcance legal estricto en España (`remoteok.py`):** Se mantiene el filtro geográfico exclusivo para España (`_SPAIN_LOCATION_RE`), añadiendo `get_remoteok_jobs_report()` / `pop_last_remoteok_report()` para distinguir feed sano sin coincidencias locales (`ok_filtered_empty`, `raw_count > 0`) o bloqueo TDM (`blocked_tdm`) de errores reales (`empty_or_invalid_feed` / HTTP / red).
  2. **Alineación legal RemoteOK (`remoteok.py`, `sources_registry.py`, `SOURCES_REGISTRY.md`, `frontend/app/job/[id]/page.tsx`):**
     - Prefijo obligatorio `[Fuente: Remote OK]` en `description_snippet` (<= 280 chars) con saneamiento de correos accidentales (RGPD Art. 5.1.c).
     - Enlace directo *follow* (`rel="noopener"` sin `nofollow`, `referrerPolicy="strict-origin-when-cross-origin"`) desde la ficha de oferta hacia `url_source` cumpliendo los *API Terms of Service* de Remote OK (sin usar su logotipo registrado).
  3. **Corrección del detector (`scout.py` y `maintainer.py`):** `scout` registra `source_statuses` y `source_raw_counts` en `metrics_json` y resuelve eventos pendientes cuando el estado es `ok_filtered_empty` o `blocked_tdm`; `detect_failing_scrapers()` deja de marcar racha fallida cuando `raw_count > 0` o el estado es `ok_filtered_empty` / `blocked_tdm`.
  4. **Verificación:** Dry-run real contra `https://remoteok.com/api` confirmó `raw_count: 99`, `filtered_count: 0`, `status: ok_filtered_empty`, `error: None`.
- **Prevención / Test añadido:**
  - `backend/tests/test_scrapers.py`: `test_get_remoteok_jobs` valida filtro estricto España, atribución `[Fuente: Remote OK]`, redacción de emails, `ok_filtered_empty`, `empty_or_invalid_feed` y `blocked_tdm`.
  - `backend/tests/test_phase4_maintainer.py`: `test_detect_failing_scrapers_ignores_healthy_filtered_empty_and_tdm_block` verifica que no se dispara falso positivo con `ok_filtered_empty` ni `blocked_tdm`, manteniendo alerta ante fallos reales.
  - `backend/tests/test_phase2_agents.py`: `test_scout_records_remoteok_healthy_filtered_empty_without_failing` verifica métricas del `scout` y resolución de alertas previas.
