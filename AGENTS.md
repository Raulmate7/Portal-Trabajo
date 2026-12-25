# Instrucciones de Workspace para Antigravity y Agentes

Al iniciar cualquier tarea en este repositorio:

1. **Fuente única de verdad:** Lee [`docs/cerebro/00_INDICE.md`](docs/cerebro/00_INDICE.md) y los archivos recientes de [`docs/cerebro/04_MEMORIA_OPERATIVA/post_mortems/`](docs/cerebro/04_MEMORIA_OPERATIVA/post_mortems/) antes de proponer cambios de arquitectura, SQL o despliegue.
2. **Carga económica:** Lee únicamente las notas de `docs/cerebro/` pertinentes para la tarea actual.
3. **Verdad de producción:** El portal corre de forma nativa en `ecosierraserver` (`cloudflared` → `nginx` (`deploy/nginx/proyecto_empleo.conf`) → `portal-web.service` (systemd, `portal-web`, `umask 0002`, `g+s`, Next.js 15 en `127.0.0.1:3000`) ↔ MySQL 8 + Redis 7 + `portal-agents.service`). Vercel y `deploy_cpanel.yml` están retirados. *(Revisión trimestral de paridad con `docs/cerebro/00_INDICE.md`.)*
4. **Reglas innegociables:**
   - Todo cambio de esquema MySQL debe ser aditivo e idempotente en `backend/consolidate_production_schema.py`.
   - Cero envío de PII (emails, IPs, tokens) a LLMs externos o Telegram; respetar siempre `ssrf.py`, `tdm.py` (fail-closed) y filtros RGPD de email.
   - Prohibido usar modelos Gemini deprecados (`gemini-2.5-flash`, `gemini-2.0-*`, `gemini-1.5-*`) o el SDK antiguo `google-generativeai`.
   - Salidas generadas en ejecución van a `/var/lib/portal_empleo/runtime/` (o `PORTAL_RUNTIME_DIR`), nunca ensuciando el árbol Git de `/var/www/proyecto_empleo`.
