---
title: Post-Mortem — Cierre de los 11 hallazgos de seguridad y cumplimiento legal
tags: [post-mortem, seguridad, legal, codeguard, bandit, tos]
date: 2026-12-28
status: resuelto
---

# Post-Mortem: Resolución de incidencias abiertas (2026-12-28)

## Resumen
Remediación completa de los **11 hallazgos abiertos** en `security_legal_findings` (los 9 exportados en `PENDIENTES_COMPLEJOS.md` más los 2 de complejidad baja `source_terms_unreachable` de `remoteok` e `infoempleo`). `server_doctor` (24h) estaba en 🟢 OK y Gemini API ya respondía HTTP 200 (el 402 del 23-12 quedó superado).

## Hallazgos resueltos
1. **`#315`–`#318` `nextjs_sql_interpolation` (`sec_codeguard`, HIGH):**
   - `#317` (`frontend/app/api/recruiter/invoice/route.ts:95`): refactorizado a mapa literal `updateInvoiceSql` sin interpolación.
   - `#315` (`mejores-ofertas-semana/page.tsx:65`): `days: 7 | 14` con intervalo literal (`INTERVAL 7 DAY` / `INTERVAL 14 DAY`) + anotación `// sql-safe: ...`.
   - `#316` (`ofertas-hoy/page.tsx:50`) y `#318` (`frontend/lib/userAuth.ts:228`): falsos positivos (constantes internas / placeholders `$1..$n` con valores parametrizados) anotados con `// sql-safe: <motivo>`.
   - `backend/agents/sec_codeguard.py`: solo omite `nextjs_sql_interpolation` cuando la misma línea o la anterior incluye `// sql-safe:` con motivo no vacío. Añadidos tests positivos y negativos en `test_security_legal_agents.py`.
2. **`#313`–`#314` `bandit_sast` (`sec_codeguard`, MEDIUM):**
   - `backend/scripts/check_seo_parity.py:84` (`B314`): sustituido `xml.etree.ElementTree` por `defusedxml.ElementTree` (`0.7.1`, ya en `requirements.txt` y servidor).
   - `backend/scripts/check_seo_parity.py:136` (`B310`): validación explícita de esquema `http`/`https` y `netloc` antes de `urlopen` (`# nosec B310`, necesario para auditar `127.0.0.1:3000`). Añadidos tests XXE y esquema inválido en `test_seo_parity.py`.
3. **`#319` (`remoteok`) y `#321` (`infoempleo`) `source_terms_unreachable` (`legal_sources`, MEDIUM/LOW):**
   - Actualizadas URLs en `docs/legal/sources_terms.json` y `SOURCES_REGISTRY.md`: `remoteok.com/terms` (404) → `https://remoteok.com/legal` (200), `infoempleo.com/aviso-legal/` (404) → `https://www.infoempleo.com/avisolegal/` (200).
4. **`#108` (`himalayas`) y `#256` (`wwr`) `source_terms_changed` (`legal_sources`, MEDIUM):**
   - Verificada cláusula 113 `(a)-(f)` de `himalayas.app/terms` (sin cambios materiales; el portal ya excluye `JobPosting`, feeds de terceros e Indexing API). Fecha actualizada a `2026-12-28` en `SOURCES_REGISTRY.md`.
   - `wwr`: ya verificado en commit `df9c198` (`2026-12-26`, `affects_scraping: false`). Cerrados tras revisión explícita.
5. **`#347` `regulatory_change_detected` (`legal_content`, MEDIUM/HIGH):**
   - Revisado `BOE-A-2026-26755`: convenio interadministrativo entre SEPE y Generalitat de Cataluña para inspección laboral (sin nuevas obligaciones directas para el portal). Añadida cláusula de comunicación a autoridades competentes bajo obligación legal (Art. 6.1.c RGPD) en `frontend/app/(es)/privacy/page.tsx` y nueva fila en `docs/legal/RAT_EIPD_BRECHAS_RGPD.md`.

## Pendiente manual externo
- **Google Search Console:** solicitar *Validar corrección* manualmente en la consola web si sigue pendiente tras los cambios SEO del 20–21/12.
