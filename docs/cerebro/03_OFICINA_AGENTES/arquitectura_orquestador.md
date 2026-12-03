---
title: Arquitectura del Orquestador 24/7
tags: [agentes, orquestador, systemd, observabilidad]
updated: 2026-12-01
status: planificado-fase-2
---

# 🧭 Arquitectura del Orquestador 24/7 (`portal-agents.service`)

Volver a [[00_INDICE]]. Ver [[04_MEMORIA_OPERATIVA/decisiones_adr/ADR-002-subprocesos-vs-docker|ADR-002]].

## 1. Diseño Supervisor + Subprocesos Aislados
- **Servicio `systemd` único:** `portal-agents.service` ejecutando `backend/agents/orchestrator.py` (~30 MB RAM, `Restart=always`, `WatchdogSec=60`).
- **Ejecución de agentes:** Lanza `python -m backend.agents.cli --run <agent_key>` como subproceso independiente del SO con `nice -n 10`, timeout duro y liberación inmediata de RAM al terminar.
- **Comunicación desacoplada:** Toda coordinación y estado vive en MySQL (`agent_registry`, `agent_runs`, `agent_events`, `agent_daily_budgets`).

## 2. Contrato `BaseAgentRunner`
1. Comprueba `agent_registry.is_enabled = TRUE` (kill-switch) y presupuesto en `agent_daily_budgets`.
2. Adquiere lock atómico con TTL (`lock_token`, `lock_expires_at`).
3. Inserta registro inicial en `agent_runs` (`status = 'running'`).
4. Ejecuta la lógica con captura de métricas (`items_processed`, `items_succeeded`, `items_failed`), tokens y traceback.
5. Calcula `xp_gained` y actualiza `total_xp` / `level` para `/admin/oficina`.

## 3. Circuit Breaker Anti-Bucle
- Si cualquier agente acumula `consecutive_failures >= 3` o alcanza `max_runs` diario en `agent_daily_budgets`, pasa automáticamente a `status = 'paused'` y emite un único evento consolidado hacia `watchdog_maintainer` / `messenger`.
