---
title: Oficina de Cumplimiento — 6 Agentes de Seguridad y Legal
tags: [agentes, seguridad, legal, rgpd, ai-act, oficina]
updated: 2026-12-06
status: activo
---

# 🛡️ Oficina de Cumplimiento (Seguridad y Legal 24/7)

Volver a [[00_INDICE]].

## 1. Catálogo y Responsabilidades

| # | `agent_key` | Zona | Motor | Frecuencia | Campos y Checks |
| :-: | :--- | :--- | :--- | :--- | :--- |
| **9** | `sec_perimeter` | `security` | `deterministic` | Horario (`minuto 10`) | `http_headers`, `exposed_paths`, `tls`, `listening_ports`, `env_permissions`, `os_updates` (solo `03h`) |
| **10** | `sec_codeguard` | `security` | `hybrid_llm` | Diario (`03:15`) | `osv_deps` (npm + PyPI + PR Modo A PyPI trivial), `bandit`, `nextjs_rules` |
| **11** | `sec_threatwatch` | `security` | `deterministic` | Horario (`minuto 40`) | `secrets_repo` (árbol + `git log 48h`), `auth_bruteforce` (`admin_audit_logs` / `admin_security_state`), `nginx_signals` |
| **12** | `legal_sources` | `legal` | `hybrid_llm` | Diario (`03:45`); licencias domingos | `sources_compliance` (TDM/`robots.txt`/`SOURCES_REGISTRY`/ToS), `licenses` (npm + PyPI, solo domingos) |
| **13** | `legal_privacy` | `legal` | `hybrid_llm` | Diario (`05:15`) | `retention` (`RETENTION_TASKS` `DELETE->COUNT`), `pii_leaks` (logs/runtime/`agent_events`), `legal_pages` (y cookies sin consentimiento), `third_party_drift` |
| **14** | `legal_content` | `legal` | `hybrid_llm` | Diario (`05:45`); BOE/UE lunes | `ai_act_disclosure` (posts IA Art. 50), `discriminatory_jobs` (26h + regex + LLM), `regulatory_watch` (EUR-Lex + BOE, solo lunes) |

---

## 2. Política de Estados, Alertas y Bootstrap

- **Estados en `security_legal_findings`:** `open`, `resolved`, `accepted_risk`, `false_positive`.
  - Si un hallazgo `resolved` reaparece, pasa automáticamente a `open`.
  - Si un hallazgo está marcado como `accepted_risk` o `false_positive` desde `/admin/seguridad-legal`, **conserva** su estado en ejecuciones futuras y solo se reabre si la severidad detectada supera a la previa.
  - Al finalizar un bloque sin errores, los hallazgos `open` de los `check_id` ejecutados que no se hayan reproducido se cierran automáticamente (`auto: no reproducido`). Si un check falla por red o falta de permisos, sus hallazgos previos permanecen abiertos.
- **Notificaciones Telegram:**
  - `critical` → evento `critical_p0` (`telegram_delivery='queued_window'`, `requires_human_review=TRUE`).
  - `high` → evento `error` (`telegram_delivery='queued_window'`).
  - `medium`/`low`/`info` → resumen único `info` (`not_needed`) por corrida; sin ruido individual.
  - **Bootstrap (`total_runs == 0`):** en la primera ejecución de cada agente se silencian las alertas individuales y se envía un único resumen `warn` con los totales.

---

## 3. Exportación de Hallazgos Complejos (`PENDIENTES_COMPLEJOS.md`)

- Tras cada ejecución, los hallazgos abiertos de complejidad `medium` o `high` se vuelcan de forma atómica a:
  - `/var/lib/portal_empleo/runtime/security_legal/PENDIENTES_COMPLEJOS.md` (en producción, fuera del árbol Git).
- Descarga manual:
  - Botón **Descargar pendientes complejos (.md)** en `/admin/seguridad-legal` (`GET /api/admin/seguridad-legal/export`).
  - O vía SSH/SCP desde `ecosierraserver`: `scp ecosierraserver:/var/lib/portal_empleo/runtime/security_legal/PENDIENTES_COMPLEJOS.md .`

---

## 4. Claves Configurables en `agent_registry.config_json`

- `allowed_public_ports`: lista de puertos TCP permitidos en `0.0.0.0`/`[::]` (ej. `[80, 443]`).
- `allowed_bind_prefixes`: prefijos de interfaz seguros en `ss` (default `["100.", "127.", "::1", "fd7a:"]`).
- `nginx_access_log`: ruta del access log de Nginx (default `/var/log/nginx/access.log`).
- `pii_email_allowlist`: dominios excluidos del detector de fugas de email (default `["portalempleoit.com", "example.com", "users.noreply.github.com"]`).
- `necessary_cookies`: nombres de cookies técnicas permitidas en visita inicial sin consentimiento.
- `public_env_allowlist`: variables `NEXT_PUBLIC_*` permitidas aunque contengan `TOKEN`/`SECRET`.
- `reg_feeds`: lista opcional de feeds RSS normativos adicionales (p. ej. AEPD cuando haya una URL operativa; actualmente solo `EUR-Lex RSS` y el sumario JSON del `BOE` están activos por defecto).
- `max_llm_calls_per_run`: tope por ejecución de llamadas al `FreeLLMRouter` (default `8`).

---

## 5. Privilegios Mínimos en Producción

Aplicar en `ecosierraserver` tras desplegar:

```bash
sudo bash /var/www/proyecto_empleo/scripts/hardening/apply_security_legal_grants.sh
# Opcional para habilitar señales de Nginx:
sudo usermod -aG adm ecosierra
sudo systemctl restart portal-agents
```
