---
title: Router IA a Coste 0,00 € (FreeLLMRouter)
tags: [agentes, llm, gemini, groq, costes]
updated: 2026-12-14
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
| `FAST_STRUCTURED` | `enricher`, `seclegal` | Groq (`qwen/qwen3.8-27b`, `openai/gpt-oss-20b`) | Cloudflare Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`), NVIDIA NIM (`nvidia/nemotron-3.5-lightning-30b-a3b`), OpenRouter (`openrouter/free`) | Google AI Studio (`gemini-3.5-flash-lite` / `3.8-flash` / `gemma-4-31b-it`) |
| `EDITORIAL_AND_FORENSICS` | `seo_writer` y `watchdog_maintainer` | Groq (`openai/gpt-oss-120b`, `qwen/qwen3.8-27b`) | Cloudflare (`@cf/openai/gpt-oss-120b`, `@cf/meta/llama-3.3-70b-instruct-fp8-fast`), NVIDIA NIM (`mistralai/mistral-large-4-1t-a52b`), OpenRouter (`openrouter/free`) | Google AI Studio (`gemini-4-hydrogen` / `3.8-flash`) |
| `CALIBRATED_JUDGE` | `quality_gate` | Google `gemini-decision-1` (si hay Free Tier) / Groq (`qwen/qwen3.8-27b`) | Groq (`openai/gpt-oss-120b`), Cloudflare Workers AI, NVIDIA NIM, OpenRouter | Retención preventiva `pending_ai` / `pending_judge` |

- Ante `HTTP 402` (prepago agotado), `FreeLLMRouter._mark_provider_exhausted_today()` deshabilita el proveedor 7 días para el hash de esa clave en `runtime/llm/disabled_providers.json` sin inflar `agent_daily_budgets`.

## 3. Guardarraíles Anti-Gasto, Anti-Bucle y Seguridad
- Validación previa obligatoria contra `agent_daily_budgets` (`used_requests < max_requests` y `used_tokens < max_tokens`).
- **Defensa contra Prompt Injection Indirecto:** Todo texto externo entra delimitado en `<untrusted_input>...</untrusted_input>` sin herramientas; salida validada deterministamente (Pydantic, rangos salariales `12.000–300.000 €`, `url_source` inmutable, `bleach`).
- **Cero PII:** Nunca enviar emails personales, IPs ni tokens a LLMs externos.

## 4. Pendiente Operativo en `ecosierraserver` (recordar al usuario)
- [ ] Crear token gratuito sin tarjeta en **Cloudflare Workers AI** (`CLOUDFLARE_ACCOUNT_ID` + `CLOUDFLARE_API_TOKEN`, 10.000 neurons/día gratis en cuenta Cloudflare ya existente) y/o clave gratuita en **NVIDIA NIM** (`NVIDIA_API_KEY` vía `build.nvidia.com`, sin tarjeta).
- [ ] Añadir las claves a `/var/www/proyecto_empleo/backend/.env` (`0600`) en `ecosierraserver` y ejecutar `sudo systemctl restart portal-agents`.
