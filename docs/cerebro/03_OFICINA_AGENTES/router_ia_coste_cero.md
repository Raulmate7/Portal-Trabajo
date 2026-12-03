---
title: Router IA a Coste 0,00 € (FreeLLMRouter)
tags: [agentes, llm, gemini, groq, costes]
updated: 2026-12-01
status: planificado-fase-3
---

# 🧠 Estrategia de IA 100 % Gratuita (`FreeLLMRouter`)

Volver a [[00_INDICE]].

## 1. Higiene de Modelos y SDKs
- **Prohibido en todo el repositorio:** Modelos deprecados (`gemini-2.5-flash`, `gemini-2.0-*`, `gemini-1.5-*`) y paquete legado `google-generativeai`.
- **SDK Python estándar:** `google-genai >= 3.5.0` usando `Interactions API` (`client.interactions.create`) y `Decisions API` (`client.decisions.create` en `v1beta`), más cliente OpenAI-compatible (`httpx` / `openai`) para Groq y OpenRouter.

## 2. Perfiles Lógicos y Cadena de Failover (`0,00 €/mes`)
| Perfil | Uso | Primario | Respaldo 1 | Respaldo 2 |
| :--- | :--- | :--- | :--- | :--- |
| `FAST_STRUCTURED` | `enricher` (lotes JSON de 5) | Groq (`llama-3.3-70b-versatile` / `qwen/qwen3-32b`) | Google AI Studio (`gemini-3.5-flash-lite` / `gemini-3.8-flash`) | `gemma-4-31b-it` / OpenRouter `:free` |
| `EDITORIAL_AND_FORENSICS` | `seo_writer` y `watchdog_maintainer` | Google AI Studio (`gemini-4-hydrogen` + Search Grounding) | Google AI Studio (`gemini-3.8-flash`) | Groq (`llama-3.3-70b-versatile`) / OpenRouter `:free` |
| `CALIBRATED_JUDGE` | `quality_gate` | Google AI Studio (`gemini-decision-1`, `Decisions API`, 0 tokens salida) | Groq (`qwen/qwen3-32b`) | Retención preventiva `pending_ai` / `pending_judge` |

## 3. Guardarraíles Anti-Gasto, Anti-Bucle y Seguridad
- Validación previa obligatoria contra `agent_daily_budgets` (`used_requests < max_requests` y `used_tokens < max_tokens`).
- **Defensa contra Prompt Injection Indirecto:** Todo texto externo entra delimitado en `<untrusted_input>...</untrusted_input>` sin herramientas; salida validada deterministamente (Pydantic, rangos salariales `12.000–300.000 €`, `url_source` inmutable, `bleach`).
- **Cero PII:** Nunca enviar emails personales, IPs ni tokens a LLMs externos.
