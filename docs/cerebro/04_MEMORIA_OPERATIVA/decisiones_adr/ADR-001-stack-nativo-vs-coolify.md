---
title: ADR-001 Stack Nativo vs Coolify/PaaS en ecosierraserver
tags: [adr, arquitectura, ecosierraserver]
updated: 2026-12-25
status: aceptada
---

# ADR-001: Mantener Stack Nativo (`systemd` + `Nginx` + `cloudflared`) frente a Coolify

- **Fecha:** 2026-12-01 (actualizado 2026-12-25: Next.js migrado de PM2 a `portal-web.service` systemd endurecido)
- **Estado:** Aceptada
- **Contexto:** `ecosierraserver` cuenta con un Intel Core i3-7100 (2 núcleos / 4 hilos, 16 GB RAM). La web pública opera de forma estable de forma nativa (~360 MB RSS en `portal-web.service`, MySQL 8 y Redis 7 locales).
- **Alternativas consideradas:**
  1. Instalar Coolify + Docker Compose para gestionar despliegues. *Contra:* consume ~2 GB de RAM y ciclos continuos de CPU en demonios auxiliares sobre 2 núcleos físicos.
  2. Mantener stack nativo y automatizar despliegues vía GitHub Actions + Tailscale SSH con Auto-Rollback. *Pro:* 0 overhead, máxima latencia baja y simplicidad operativa.
- **Decisión:** Mantener y potenciar el stack nativo (`systemd` `portal-web.service` / `portal-agents.service` + `Nginx` + `cloudflared`). *(PM2 `portal-trabajo` queda solo como fallback legado.)*
- **Consecuencias:** Código de agentes desacoplado por CLI y MySQL para poder portarse a contenedores en el futuro si se cambia de servidor.
