---
title: Router IA a Coste 0,00 € (FreeLLMRouter)
tags: [agentes, llm, gemini, groq, costes]
updated: 2026-12-12
status: activo
---

# 🧠 Estrategia de IA 100 % Gratuita (`FreeLLMRouter`)

Volver a [[00_INDICE]].

## 1. Higiene de Modelos y SDKs
- **Prohibido en todo el repositorio:** Modelos deprecados (`gemini-2.5-flash`, `gemini-2.0-*`, `gemini-1.5-*`) y paquete legado `google-generativeai`.
- **SDK Python estándar:** `google-genai >= 3.5.0` usando `Interactions API` (`client.interactions.create`) y `Decisions API` (`client.decisions.create` en `v1beta`), más cliente OpenAI-compatible (`httpx` / `openai`) para Groq y OpenRouter.

## 2. Perfiles Lógicos y Cadena de Failover (`0,00 €/mes`)
| Perfil | Uso | Primario | Respaldos gratuitos (`0 €`) | Último fallback |
| :--- | :--- | :--- | :--- | :--- |
| `FAST_STRUCTURED` | `enricher`, `seclegal` | Groq (`qwen/qwen3.8-27b`, `openai/gpt-oss-20b`) | Cerebras (`CEREBRAS_API_KEY`), Mistral (`MISTRAL_API_KEY`), SambaNova (`SAMBANOVA_API_KEY`), OpenRouter (`openrouter/free`) | Google AI Studio (`gemini-3.5-flash-lite` / `3.8-flash` / `gemma-4-31b-it`) |
| `EDITORIAL_AND_FORENSICS` | `seo_writer` y `watchdog_maintainer` | Groq (`openai/gpt-oss-120b`, `qwen/qwen3.8-27b`) | Cerebras (`gpt-oss-120b`, `qwen-3.8-27b`), Mistral (`mistral-small-latest`), SambaNova (`gpt-oss-120b`), OpenRouter (`openrouter/free`) | Google AI Studio (`gemini-4-hydrogen` / `3.8-flash`) |
| `CALIBRATED_JUDGE` | `quality_gate` | Google `gemini-decision-1` (si hay Free Tier) / Groq (`qwen/qwen3.8-27b`) | Groq (`openai/gpt-oss-120b`), Cerebras, Mistral, SambaNova, OpenRouter | Retención preventiva `pending_ai` / `pending_judge` |

- Ante `HTTP 402` (prepago agotado), `FreeLLMRouter._mark_provider_exhausted_today()` bloquea al proveedor durante el resto del día en `agent_daily_budgets` para evitar reintentos fallidos repetidos.

## 3. Guardarraíles Anti-Gasto, Anti-Bucle y Seguridad
- Validación previa obligatoria contra `agent_daily_budgets` (`used_requests < max_requests` y `used_tokens < max_tokens`).
- **Defensa contra Prompt Injection Indirecto:** Todo texto externo entra delimitado en `<untrusted_input>...</untrusted_input>` sin herramientas; salida validada deterministamente (Pydantic, rangos salariales `12.000–300.000 €`, `url_source` inmutable, `bleach`).
- **Cero PII:** Nunca enviar emails personales, IPs ni tokens a LLMs externos.

## 4. Pendiente Operativo en `ecosierraserver` (recordar al usuario)
- [ ] Crear claves gratuitas sin tarjeta en **Cerebras** (`CEREBRAS_API_KEY`), **Mistral** (`MISTRAL_API_KEY`) y/o **SambaNova** (`SAMBANOVA_API_KEY`) para ampliar el respaldo a coste `0,00 €` tras agotarse el saldo prepago de Gemini AI Studio (`HTTP 402`).
- [ ] Añadir las claves a `/etc/portal_empleo/agents.env` (o `backend/.env`) en `ecosierraserver` y ejecutar `sudo systemctl restart portal-agents`.
