---
title: Índice Maestro del Cerebro — Portal Empleo IT
tags: [moc, cerebro, arquitectura, indice]
updated: 2026-12-25
status: activo
---

# 🧠 Cerebro Institucional — `portalempleoit.com`

> **Regla de lectura para Antigravity y agentes:** Lee este índice al inicio de cada sesión y carga **únicamente** los módulos necesarios para tu tarea actual, además de los últimos archivos en [[04_MEMORIA_OPERATIVA/post_mortems/]].

## 📍 Verdad Actual de Producción (Resumen 10 segundos)
- **Dominio:** `https://portalempleoit.com`
- **Servidor único:** `ecosierraserver` (`100.121.196.18` vía Tailscale) — Ubuntu Server nativo (`i3-7100`, 2C/4T, 16 GB RAM, NVMe 1 TB).
- **Topología activa:** Cloudflare DNS/CDN → `cloudflared.service` → `nginx.service` (`deploy/nginx/proyecto_empleo.conf`) → `portal-web.service` (systemd, usuario/grupo `portal-web`, `umask 0002`, `g+s` en `.next/{cache,server}`, Next.js 15 en `127.0.0.1:3000`) ↔ MySQL 8 (`localhost:3306`) + Redis 7 (`localhost:6379`). *(Fallback legado PM2: `portal-trabajo`.)*
- **Sin Vercel ni Coolify:** Vercel está retirado. Raiola Networks solo conserva el registro del dominio.

> [!NOTE] **Respaldo LLM gratuito (`0 €`) activo:** `GROQ_API_KEY`, `NVIDIA_API_KEY` (NIM) y `OPENROUTER_API_KEY` activos en producción. Opcional pendiente: añadir **Cloudflare Workers AI** (`CLOUDFLARE_ACCOUNT_ID` + `CLOUDFLARE_API_TOKEN`, 10.000 neurons/día gratis) en `/var/www/proyecto_empleo/backend/.env`. Ver [[03_OFICINA_AGENTES/router_ia_coste_cero]].

---

## 🗺️ Mapa del Vault (Obsidian / Antigravity)

### 1. Arquitectura e Infraestructura
- [[01_ARQUITECTURA/topologia_ecosierraserver|Topología Real de ecosierraserver]] — Hardware, LVM, Nginx, Cloudflared, `portal-web.service`, systemd y Tailscale.
- [[01_ARQUITECTURA/modelo_datos_mysql|Modelo de Datos MySQL]] — Inventario de tablas (negocio, agentes, métricas y seguridad/legal), índices y usuarios de mínimo privilegio.
- [[01_ARQUITECTURA/contratos_endpoints_y_acciones|Contratos Endpoints y Server Actions]] — Rutas `/api/*`, webhooks Stripe, sitemaps XML y acciones en `frontend/app/actions.ts`.
- [[01_ARQUITECTURA/cicd_y_backups_r2|CI/CD y Backups 3-2-1 en R2]] — Pipeline GitHub Actions → Tailscale con Auto-Rollback y backups cifrados con `age` hacia Cloudflare R2.
- [[01_ARQUITECTURA/compatibilidad_multidispositivo|Compatibilidad Multi-Dispositivo]] — Estándares iOS Safari (Notch/Dynamic Island), Android, iPadOS, PWA y `/admin/oficina`.

### 2. Negocio, SEO y Monetización
- [[02_NEGOCIO_Y_SEO/ciclo_vida_ofertas|Ciclo de Vida de Ofertas IT]] — Ingesta, deduplicación, enriquecimiento, frescura 24h, expiración 45d y tombstones `301`/`410`.
- [[02_NEGOCIO_Y_SEO/motor_editorial_y_poda_seo|Motor Editorial y Poda SEO]] — E-E-A-T, interlinking pSEO, rúbrica del Juez IA y podado adaptativo con Search Console.
- [[02_NEGOCIO_Y_SEO/monetizacion_y_moderacion|Monetización y Moderación]] — Planes Stripe, afiliados, sponsors y cuarentena anti-falsos-negativos de ofertas gratuitas.
- [[02_NEGOCIO_Y_SEO/metricas_y_kpis|Métricas Privadas y Libro de Pagos]] — Colector sin cookies, `/admin/metricas`, `payments_ledger` y vistas `v_ai_*` sin PII para IAs.
- [[02_NEGOCIO_Y_SEO/canales_difusion|Canales de Difusión]] — Canales activos (Telegram, Email, OneSignal) y conectores sociales desacoplados (`is_enabled = FALSE`).

### 3. Oficina Autónoma de Agentes (24/7)
- [[03_OFICINA_AGENTES/arquitectura_orquestador|Arquitectura del Orquestador]] — `portal-agents.service`, `BaseAgentRunner`, locks con TTL, circuit breaker y cola silenciosa.
- [[03_OFICINA_AGENTES/catalogo_8_agentes|Catálogo de los 16 Agentes]] — Frecuencias, costes en tokens, entradas/salidas y mapa de transición desde `backend/`.
- [[03_OFICINA_AGENTES/agentes_seguridad_legal|Oficina de Cumplimiento (6 Agentes de Seguridad y Legal)]] — Perímetro, código, amenazas, TDM/licencias, RGPD, AI Act, `/admin/seguridad-legal` y `PENDIENTES_COMPLEJOS.md`.
- [[03_OFICINA_AGENTES/router_ia_coste_cero|Router IA Coste 0,00 €]] — `FreeLLMRouter` (`google-genai >= 3.5.0`, Groq, OpenRouter `:free`) y `agent_daily_budgets`.
- [[03_OFICINA_AGENTES/protocolo_mantenimiento_ab|Protocolo de Mantenimiento Modo A/B]] — Sandbox `--dry-run` + `pytest` (Modo B) vs PR `autofix/*` en GitHub (Modo A).

### 4. Memoria Operativa, ADRs y Auditorías
- [[04_MEMORIA_OPERATIVA/runbooks_emergencia|Runbooks de Emergencia]] — Recuperación ante caída MySQL/`portal-web.service`, disco lleno, rotación de secretos y restauración R2.
- [[04_MEMORIA_OPERATIVA/decisiones_adr/_PLANTILLA_ADR|Plantilla ADR]] · [[04_MEMORIA_OPERATIVA/decisiones_adr/ADR-001-stack-nativo-vs-coolify|ADR-001 Stack Nativo]] · [[04_MEMORIA_OPERATIVA/decisiones_adr/ADR-002-subprocesos-vs-docker|ADR-002 Subprocesos]]
- [[04_MEMORIA_OPERATIVA/post_mortems/_PLANTILLA_POSTMORTEM|Plantilla Post-Mortem]]

### 📚 Documentación Histórica y Legal Conservada
- Auditoría integral vigente (273 hallazgos): [00_INDICE_MAESTRO_AUDITORIA.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/00_INDICE_MAESTRO_AUDITORIA.md)
- Cumplimiento RGPD / RAT / EIPD: [RAT_EIPD_BRECHAS_RGPD.md](file:///home/raul/proyecto_empleo/docs/legal/RAT_EIPD_BRECHAS_RGPD.md)
- Matriz de fuentes TDM / *Sui Generis*: [SOURCES_REGISTRY.md](file:///home/raul/proyecto_empleo/docs/legal/SOURCES_REGISTRY.md)
- Plan maestro por fases: [plan_arquitectura.md](file:///home/raul/proyecto_empleo/plan_arquitectura.md)
