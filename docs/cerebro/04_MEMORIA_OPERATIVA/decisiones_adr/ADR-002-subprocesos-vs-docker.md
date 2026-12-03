---
title: ADR-002 Orquestador Ligero + Subprocesos Aislados vs Contenedores Permanentes
tags: [adr, agentes, orquestador]
updated: 2026-12-01
status: aceptada
---

# ADR-002: Orquestador `systemd` con Subprocesos Aislados frente a Contenedores Permanentes

- **Fecha:** 2026-12-01
- **Estado:** Aceptada
- **Contexto:** Se necesitan 8 agentes autónomos 24/7 sin competir por CPU/RAM con la web pública ni arriesgar caídas en cascada como ocurría con el monolito `backend/run_all.py`.
- **Alternativas consideradas:**
  1. 6–8 contenedores Docker permanentes. *Contra:* consumo fijo de RAM y mayor complejidad en un host de 2 núcleos.
  2. Script monolítico `run_all.py` secuencial. *Contra:* un timeout bloquea el resto y no hay locks, kill-switch ni trazabilidad por agente.
  3. Un supervisor ligero `systemd` (`portal-agents.service`) que lanza subprocesos `python -m backend.agents.cli --run <agent_key>` con `nice -n 10` y timeout duro.
- **Decisión:** Implementar supervisor ligero + subprocesos aislados comunicados vía MySQL.
- **Consecuencias:** La RAM usada por Scrapy/agentes se libera al 100 % al terminar cada ejecución, y la web pública mantiene prioridad de CPU.
