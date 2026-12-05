---
title: Post-Mortem WeWorkRemotely (2026-12-05)
tags: [postmortem, autofix, sre]
updated: 2026-12-05
status: borrador-autofix
---

# Post-Mortem: Incidencia en `WeWorkRemotely`

- **Fecha / Hora:** 2026-12-05 02:16 (Europe/Madrid)
- **Componente / Agente afectado:** `WeWorkRemotely`
- **Severidad:** `P1`
- **Síntoma observable:** Modo B no pudo validar parche (no_llm_patch): 0_items_returned
- **Causa raíz:** La ausencia de un parche generado por LLM provocó que el pipeline de validación no encontrara artefactos para procesar. El sistema interpretó la falta de salida del modelo como un fallo crítico de integridad, resultando en una lista vacía de validaciones y la interrupción del flujo de despliegue.
- **Fix propuesto / aplicado:** Implementar una lógica de fallback que detecte explícitamente la ausencia de salida del LLM antes de la validación. Si no hay parche, el sistema debe registrar un estado de 'skip' o 'pending' en lugar de un error de validación, y notificar al operador para generar manualmente el parche o reintentar la inferencia.
- **Prevención / Test recomendado:** Crear un test unitario que simule una respuesta vacía o nula del LLM y verifique que el validador de Modo B maneje este caso devolviendo un estado de 'no_action_required' en lugar de un error de validación con 0 items.
