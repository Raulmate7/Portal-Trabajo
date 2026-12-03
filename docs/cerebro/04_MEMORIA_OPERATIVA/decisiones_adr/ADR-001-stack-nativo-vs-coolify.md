---
title: ADR-001 Stack Nativo vs Coolify/PaaS en ecosierraserver
tags: [adr, arquitectura, ecosierraserver]
updated: 2026-12-01
status: aceptada
---

# ADR-001: Mantener Stack Nativo (`systemd` + `PM2` + `Nginx` + `cloudflared`) frente a Coolify

- **Fecha:** 2026-12-01
- **Estado:** Aceptada
- **Contexto:** `ecosierraserver` cuenta con un Intel Core i3-7100 (2 núcleos / 4 hilos, 16 GB RAM). La web pública ya opera de forma estable de forma nativa (~69 MB RAM para Next.js en PM2, MySQL y Redis locales).
- **Alternativas consideradas:**
  1. Instalar Coolify + Docker Compose para gestionar despliegues. *Contra:* consume ~2 GB de RAM y ciclos continuos de CPU en demonios auxiliares sobre 2 núcleos físicos.
  2. Mantener stack nativo y automatizar despliegues vía GitHub Actions + Tailscale SSH con Auto-Rollback. *Pro:* 0 overhead, máxima latencia baja y simplicidad operativa.
- **Decisión:** Mantener y potenciar el stack nativo (`systemd` + `PM2` + `Nginx` + `cloudflared`).
- **Consecuencias:** Código de agentes desacoplado por CLI y MySQL para poder portarse a contenedores en el futuro si se cambia de servidor.
