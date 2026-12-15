# 🛡️ Arquitectura de Seguridad y Zonas de Confianza (`ecosierraserver`)

> **Proyecto:** Portal Trabajo IT (`portalempleoit.com`)  
> **Topología real de producción:** Nodo único dedicado **`ecosierraserver`** detrás de **Cloudflare Edge + `cloudflared` (Zero Trust Tunnel) → `nginx` (TLS/Headers/Rate-limit local) → `PM2` (`portal-web`, Next.js 15 App Router) ↔ MySQL 8 local (`127.0.0.1:3306`) + Redis 7 local (`127.0.0.1:6379`)**, junto con **`portal-agents.service`** (`systemd` Python 3) ↔ **`FreeLLMRouter`** (Gemini, Groq, NVIDIA NIM, OpenRouter) y respaldos cifrados en **Cloudflare R2**.  
> *(Nota histórica: Vercel Serverless, cPanel Raiola, `db_proxy.php` HTTP y `.htaccess` quedaron retirados.)*

---

## 1. Diagrama de Zonas y Límites de Confianza (Trust Boundaries)

```mermaid
flowchart TD
    subgraph Internet ["🌐 ZONA 0: Internet Público & Orígenes Externos (Untrusted)"]
        Users["Usuarios / Candidatos / Empresas"]
        StripeCloud["Stripe / PayPal Webhooks"]
        JobPortals["Fuentes Externas (Remotive, WWR, Himalayas, Remote OK, RSS)"]
        ExternalAPIs["APIs Externas (Gemini, Groq, NVIDIA NIM, OpenRouter, Resend, Telegram, R2)"]
        SearchEngines["Crawlers & Feeds (Google, Jooble, Talent, IndexNow)"]
    end

    subgraph Edge ["☁️ TRUST BOUNDARY A: Cloudflare Edge & Túnel"]
        CF["Cloudflare WAF / Turnstile / DNS"]
        CFD["cloudflared (Túnel cifrado hacia 127.0.0.1)"]
    end

    subgraph Server ["🖥️ TRUST BOUNDARY B: ecosierraserver (Linux Host)"]
        NGX["nginx (Reverse proxy local, timeouts y cabeceras)"]
        subgraph Web ["⚡ PM2: portal-web (Next.js 15)"]
            MW["middleware.ts (CSP Nonce, headers seguridad, bloqueo /admin sin sesión)"]
            Z3["🔐 Admin & Gobernanza (/admin, /api/admin/*, adminAuth.ts, admin2fa.ts)"]
            Z2["💳 Monetización Stripe/PayPal (/api/checkout/*, /api/webhooks/stripe)"]
            Z4["🌍 APIs Públicas & Server Actions (actions.ts, /api/jobs, /api/track-*)"]
            Z5["🖥️ SSR/ISR & Feeds (/job/*, /sitemap*.xml, /feed.xml, /api/feeds/*)"]
        end
        subgraph Data ["🗄️ Persistencia Local"]
            MySQL[("MySQL 8 (127.0.0.1:3306)\nUsuarios least_privilege:\nportal_user / portal_scraper / portal_agents / portal_analyst")]
            Redis[("Redis 7 (127.0.0.1:6379)\nRate limiters, caché L2, TOTP replay, sec_state")]
        end
        subgraph Agents ["🤖 systemd: portal-agents.service (Python 3)"]
            Orch["Orchestrator & 16 Agentes IA (Oficina + Seguridad/Legal)"]
            Scrapers["Ingesta & NLP (ssrf.py, tdm.py, privacy.py, FreeLLMRouter)"]
            Schema["backend/consolidate_production_schema.py (Fuente única DDL MySQL 8)"]
            Runtime["/var/lib/portal_empleo/runtime/ (Estado operativo fuera de Git)"]
        end
    end

    Users ==> CF ==> CFD ==> NGX ==> MW
    StripeCloud ==> CF
    SearchEngines ==> CF
    MW --> Z3 & Z2 & Z4 & Z5
    Z3 & Z2 & Z4 & Z5 --> MySQL
    Z3 & Z4 & Z5 --> Redis
    Scrapers <-->|"ssrf.py + tdm.py"| JobPortals
    Orch <-->|"Cero PII (privacy.py)"| ExternalAPIs
    Orch --> MySQL
    Orch --> Redis
    Orch --> Runtime
```

---

## 2. Reglas de Aislamiento y Controles Transversales

1. **Principio de mínimo privilegio SQL (`backend/sql/least_privilege_users.sql`)**:
   - `portal_user`: DML operativo de Next.js sobre las tablas necesarias; sin permisos `DROP`/`ALTER`/DDL ni acceso a credenciales de administración fuera de scope.
   - `portal_scraper`: solo lectura/escritura sobre tablas de ingesta (`jobs`, `companies`, etc.).
   - `portal_agents`: lectura operativa + escritura acotada a `agent_runs`, `agent_events`, `security_legal_findings`, `seo_category_metrics` y mantenimiento Editorial.
   - `portal_analyst`: solo lectura sobre vistas agregadas sin PII (`v_ai_*`).
2. **Esquema MySQL único e idempotente (`backend/consolidate_production_schema.py`)**:
   - Todos los antiguos scripts de migración individuales fueron consolidados en `consolidate_production_schema.py`.
3. **Secretos y Criptografía (`frontend/lib/secrets.ts`, `adminAuth.ts`, `admin2fa.ts`)**:
   - Separación estricta por dominio (`resolveDomainSecret(..., { minLength: 32 })`), `ADMIN_2FA_ENCRYPTION_KEY` independiente de `ADMIN_SESSION_SECRET`, bloqueo TOTP replay en Redis (`SET NX EX`), `session_version` y `admin_revoked_tokens`.
4. **Protección PII y Salida Externa**:
   - Prohibido enviar emails, IPs en claro, teléfonos o tokens a LLMs externos o Telegram (`backend/logic/privacy.py`, `frontend/lib/securityLogger.ts`, `frontend/app/actions.ts`).
   - Egresos HTTP validados contra SSRF (`backend/logic/ssrf.py`, `frontend/lib/urlSafetyServer.ts`) y reservas `robots.txt` / TDM (`backend/logic/tdm.py`).
5. **Cumplimiento RGPD / LSSI-CE / DSA / EU AI Act**:
   - Banner Consent Mode v2 con revocación real incluyendo `DELETE /api/streak` (`HttpOnly`), primera capa RGPD (`RgpdFirstLayerNotice`), exportación/supresión ARSOLP (`/api/admin/gdpr`), moderación DSA (`review_reports.explanation`) y inventario de terceros (`docs/legal/third_parties.json`) + política de fuentes (`docs/legal/sources_terms.json`, `sources_registry.py`, `sourcePolicy.ts`).

---

## 3. Superficies Clave de Verificación Continua

| Zona | Componentes Críticos | Controles Verificados |
| :--- | :--- | :--- |
| **Perímetro & Headers** | `middleware.ts`, `deploy/nginx/proyecto_empleo.conf`, `cloudflared` | CSP con nonce estricto, `connect-src` acotado, `X-Robots-Tag`, `Cache-Control: private, no-store` en admin/privado |
| **Auth Admin & 2FA** | `adminAuth.ts`, `admin2fa.ts`, `/api/admin/auth` | JWT firmado HMAC-SHA256, rotación/revocación `jti` en Redis+MySQL, TOTP RFC 6238 cifrado AES-256-GCM y anti-replay |
| **Pagos & Webhooks** | `/api/checkout/*`, `/api/webhooks/stripe`, `reportToken.ts` | Firma Stripe `webhooks.constructEvent`, idempotencia `stripe_webhook_events`, validación `z.enum` de planes y importes servidor |
| **Acciones & APIs** | `actions.ts`, `/api/track-open`, `/api/track-click`, `/api/jobs` | Zod estricto, CSRF Origin/Referer, Turnstile fail-closed, LRU+Redis rate limits, deduplicación `trackingAuth.ts` |
| **Agentes IA & Backend** | `backend/agents/*`, `backend/logic/tdm.py`, `ssrf.py`, `llm_router.py` | 16 agentes bajo `portal-agents.service`, estado runtime en `PORTAL_RUNTIME_DIR`, 0 PII en LLM/Telegram |
| **CI/CD & Testing** | `.github/workflows/ci.yml`, `deploy_server.yml`, `pytest`, `node --test` | Gate unitario Python + Next.js, `tsc --noEmit`, `eslint`, build Next.js y paridad esquema/políticas legales |
