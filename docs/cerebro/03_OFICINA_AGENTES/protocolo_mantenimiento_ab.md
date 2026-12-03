---
title: Protocolo de Mantenimiento Híbrido (Modo B / Modo A)
tags: [agentes, sre, mantenimiento, github]
updated: 2026-12-01
status: planificado-fase-4
---

# 🛡️ Protocolo de Mantenimiento Seguro (Modo B vs Modo A)

Volver a [[00_INDICE]].

## 1. Regla de Oro
> El servidor autónomo **nunca** edita lógica de negocio, Next.js, seguridad ni esquema SQL directamente en producción.

## 2. Modo B — Autoreparación Acotada (Solo `backend/scrapers/*`)
Se activa únicamente si un scraper devuelve 0 ofertas o excepción de parseo en **2 ejecuciones seguidas**:
1. Captura HTML/JSON real y traceback en `/var/lib/portal_empleo/runtime/forensics/`.
2. Genera parche en directorio temporal aislado (solo archivos bajo `backend/scrapers/*` o parseadores de fuente).
3. Ejecuta `--dry-run` (sin escribir en MySQL) + `pytest` de contratos.
4. Solo si extrae `> 0` ofertas válidas reales y pasa tests al 100 %, aplica el parche guardando commit de respaldo.
5. Si la siguiente corrida real falla, **auto-rollback inmediato** y escalado a Modo A.

## 3. Modo A — Diagnóstico Forense + Pull Request en GitHub
Para cualquier fallo fuera de un selector de scraper (o cuando Modo B falla):
1. Crea rama `autofix/<fecha>-<modulo>`.
2. Redacta borrador en `docs/cerebro/04_MEMORIA_OPERATIVA/post_mortems/`.
3. Abre Pull Request mediante `GITHUB_AUTOFIX_PAT` (permisos acotados, sin merge automático) y notifica por Telegram para revisión desde Antigravity (`gh pr checkout`).
4. **Límite anti-bucle:** Máximo 2 intentos de diagnóstico por componente y día.
