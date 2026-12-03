# 🏛️ Plan Maestro de Arquitectura y Evolución Autónoma — Portal Trabajo IT (`portalempleoit.com`)

> **Estado del documento:** Aprobado para ejecución incremental por fases  
> **Fecha de diseño:** Diciembre 2026  
> **Dominio y Producción:** `https://portalempleoit.com` (`ecosierraserver` — Ubuntu Server nativo + Cloudflare Tunnel)  
> **Coste operativo adicional objetivo (IA, Backups Cloud y CI/CD):** **0,00 €/mes** (100 % capas gratuitas sin bloqueo comercial, preparado para escalar a planes de pago por variables de entorno)

---

## 📑 Índice General

1. [Visión Ejecutiva y Principios Innegociables](#1-visión-ejecutiva-y-principios-innegociables)
2. [Radiografía Real Auditada de Producción y Deuda Inicial](#2-radiografía-real-auditada-de-producción-y-deuda-inicial)
3. [Frontera de Responsabilidades, Seguridad y Cumplimiento Legal (UE/España)](#3-frontera-de-responsabilidades-seguridad-y-cumplimiento-legal-ueespaña)
4. [Pilar 1 — El "Cerebro" Compartido (`docs/cerebro/` compatible con Obsidian)](#4-pilar-1--el-cerebro-compartido-docscerebro-compatible-con-obsidian)
5. [Pilar 2 — Arquitectura del Orquestador 24/7 y Catálogo de los 8 Agentes](#5-pilar-2--arquitectura-del-orquestador-247-y-catálogo-de-los-8-agentes)
6. [Pilar 3 — Estrategia de IA 100 % Gratuita (`0,00 €`), Modelos Vigentes y Juez Calibrado](#6-pilar-3--estrategia-de-ia-100--gratuita-000--modelos-vigentes-y-juez-calibrado)
7. [Pilar 4 — Independencia Total del Portátil: CI/CD con Auto-Rollback y Backups 3-2-1 en Cloudflare R2](#7-pilar-4--independencia-total-del-portátil-cicd-con-auto-rollback-y-backups-3-2-1-en-cloudflare-r2)
8. [Pilar 5 — Esquema de Observabilidad, Moderación y Curación SEO en MySQL](#8-pilar-5--esquema-de-observabilidad-moderación-y-curación-seo-en-mysql)
9. [Pilar 6 — Optimización Multi-Dispositivo (iPhone, Android, iPad y Tablets) + Dashboard "La Oficina"](#9-pilar-6--optimización-multi-dispositivo-iphone-android-ipad-y-tablets--dashboard-la-oficina)
10. [Pilar 7 — Roadmap de Implementación Paso a Paso (Fases 1 a 4)](#10-pilar-7--roadmap-de-implementación-paso-a-paso-fases-1-a-4)

---

## 1. Visión Ejecutiva y Principios Innegociables

El objetivo de esta arquitectura es evolucionar `portalempleoit.com` desde un conjunto de scripts secuenciales ejecutados una vez al día (`backend/run_all.py`) hacia una **"Oficina Autónoma de Agentes 24/7"** coordinada, auditable, resiliente y mantenible sin intervención diaria ni dependencia del ordenador portátil del fundador.

### Los 7 Principios de Diseño

1. **Determinismo primero, IA solo donde aporta valor semántico:** Todo lo que puede resolverse con código Python asíncrono, expresiones regulares, SQL analítico o protocolos HTTP gasta **0 tokens**. Los modelos LLM se reservan exclusivamente para extracción semántica ambigua, redacción editorial de alto valor, validación de calidad/antifraude y diagnóstico forense de fallos.
2. **Coste operativo 0,00 € hoy, escalabilidad abierta mañana:** El enrutador de IA (`FreeLLMRouter`) combina cuotas gratuitas oficiales de modelos actuales (Google AI Studio Free Tier con familia Gemini 4 / 3.8 / 3.5 / Decision-1 / Gemma 4 + Groq Cloud Free Tier + OpenRouter `:free`) con control estricto de límites por minuto/día en MySQL. Pasar en el futuro a proveedores de pago requerirá únicamente editar variables `.env`, sin tocar código.
3. **Independencia absoluta del portátil personal:** Toda la ejecución 24/7, la monitorización, la validación de publicaciones, las copias de seguridad y los despliegues viven entre `ecosierraserver` y GitHub Actions. Desde cualquier móvil (Telegram Admin Bot o panel web responsive) se tiene visibilidad y mando completo.
4. **Autonomía con red de seguridad ("Nunca peor el remedio que la enfermedad"):**
   - Las ofertas de scrapers se autopublican directamente (`is_active = TRUE`).
   - Las ofertas gratuitas de empresas y los artículos SEO pasan por un **Agente Validador / Juez IA** antes de autopublicarse; cualquier oferta rechazada nunca se destruye, sino que pasa a cuarentena revisable por si fuera un falso negativo.
   - El **Agente de Mantenimiento** solo puede aplicar parches autónomos en caliente sobre selectores de scrapers tras superar un `--dry-run` aislado y `pytest` con rollback automático; cualquier cambio estructural se propone vía Pull Request en GitHub lista para ser revisada desde Antigravity o aprobada desde el móvil.
5. **SEO de máxima autoridad sin "basura" (*Index Bloat*):** Se incorpora un ciclo editorial cerrado formado por un **Redactor de Actualidad y Datos**, el **Juez Validador IA** y un **Podador Adaptativo conectado a Google Search Console**, que protege el contenido en fase de maduración cuando aún hay poco tráfico y limpia con códigos `301`/`410` lo que realmente lastra el dominio.
6. **Experiencia nativa en cualquier pantalla:** Soporte de primera clase verificado en **iPhone (Safari iOS, Notch / Dynamic Island, PWA)**, **Móvil Android (Chrome, PWA)**, **iPad (vertical y horizontal táctil)**, **Tablets Android** y **Escritorio**.
7. **Memoria institucional única (`docs/cerebro/`):** Ningún bug resuelto ni decisión arquitectónica queda perdido en chats; todo queda versionado en Markdown compatible con Obsidian para que tanto Antigravity como los agentes operen siempre sobre la verdad actual del sistema.

---

## 2. Radiografía Real Auditada de Producción y Deuda Inicial

Antes de diseñar, se auditó en modo lectura tanto el repositorio como el servidor real `ecosierraserver` (`100.121.196.18` vía Tailscale) y los registros DNS públicos.

### 2.1 Hardware y Almacenamiento Real de `ecosierraserver`

| Recurso | Especificación Detectada | Estado Actual | Implicación Arquitectónica |
| :--- | :--- | :--- | :--- |
| **CPU** | Intel Core i3-7100 @ 3.90 GHz (**2 núcleos / 4 hilos**) | Carga base ~1,3 % | Excelente para servicios web y workers asíncronos ligeros; **descarta ejecutar LLMs locales ni plataformas pesadas como Coolify** para no saturar los 2 núcleos físicos. |
| **RAM** | **16 GB** (`15 GiB` útiles + `8 GiB` swap) | ~1,9 GiB usados (~13 GiB libres) | Margen muy holgado para Next.js, MySQL, Redis y subprocesos aislados de agentes. |
| **Disco Principal** | NVMe SSD WD Blue SN570 **1 TB** (`931,5 GB`) | Volumen LVM `/` de `100 GB` (`19 GB` usados, `74 GB` libres) + **`~828 GB` libres sin asignar en LVM (`nvme0n1p3`)** | Capacidad de sobra. Se puede expandir `/` en caliente con `lvextend -r` sin reiniciar cuando se necesite. |
| **Disco Secundario** | HDD Seagate `ST1000DM010` **1 TB** (`sda1`, NTFS) | Conectado, **sin montar** | **Regla de seguridad:** no tocar ni formatear sin revisar antes manualmente con el propietario si contiene datos históricos. |
| **GPU** | NVIDIA GeForce 210 | Solo salida de vídeo básica | Sin soporte CUDA moderno; confirma al 100 % el uso de APIs externas gratuitas para IA. |

### 2.2 Topología Activa Real (Stack Nativo vs. Documentación Antigua)

- **Qué corre realmente hoy en `ecosierraserver`:**
  - **NO existen Docker ni Coolify instalados.** Todo opera de forma nativa, rápida y estable sobre Ubuntu (`systemd`):
    - Tráfico público: **Cloudflare DNS/CDN** → **`cloudflared.service` (Cloudflare Tunnel)** → **`nginx.service`** → **`PM2` (`portal-trabajo`, Next.js 15 en `127.0.0.1:3000`, ~69 MB RAM)**.
    - Persistencia local directa: **`mysql.service`** (`localhost:3306`, sin `db_proxy.php`) + **`redis-server.service`** (`localhost:6379`).
    - Tareas programadas actuales (`crontab` del usuario `ecosierra`):
      - `03:00` → `scripts/backup_mysql.sh` (backups locales `.sql.gz`, ocupando hoy solo `588 KB` en total).
      - `07:00` → `scripts/run_scrapers.sh` (ejecuta el monolito `backend/run_all.py` una única vez al día).
      - `Lunes 08:00` → `scripts/send_weekly_email.sh` (`backend/mailer.py`).
- **Decisión de plataforma:** **Mantenemos y potenciamos el stack nativo actual (`systemd` + `PM2` + `Nginx` + `cloudflared`)**. Instalar Coolify consumiría ~2 GB de RAM y ciclos continuos de CPU en demonios auxiliares sin aportar ventajas frente a un despliegue nativo automatizado, aunque el código de agentes quedará modularizado de forma limpia por si en el futuro se migra a otro servidor con contenedores.
- **Situación verificada de Vercel y Raiola Networks:**
  - **Vercel:** 100 % fuera de servicio.
  - **Raiola Networks:** Se mantiene **únicamente como registrador del dominio** `portalempleoit.com`. Los Nameservers (`NS`) ya apuntan a Cloudflare y el servidor envía correos mediante Gmail SMTP / Resend (`RESEND_API_KEY`).
    - *Nota documental:* Los registros `MX` (`178.211.133.57`) y `SPF` en Cloudflare aún apuntan al servidor de correo de Raiola; si en algún momento solo se conserva el dominio sin plan de correo en Raiola, bastará activar *Cloudflare Email Routing* (gratuito) hacia Gmail.

### 2.3 Hallazgos Críticos e Incidentes Silenciosos a Corregir en Fase 1

1. **Workflow obsoleto activo en GitHub Actions:** `.github/workflows/deploy_cpanel.yml` sigue ejecutándose en cada `push` a `main` subiendo archivos por FTP a Raiola innecesariamente → **se desactivará en Fase 1**.
2. **CI roto y falta de autodespliegue:** `.github/workflows/ci.yml` está fallando en los últimos commits de `main` y no existe pipeline CD hacia `ecosierraserver` → **se reparará CI y se añadirá CD automático con Auto-Rollback**.
3. **Árbol Git sucio en producción (`/var/www/proyecto_empleo`):** Existen cambios sin commitear y ficheros generados en caliente (`backend/press_releases/*.md`, `frontend/package.json`, `.bak`) que bloquearían un `git pull` desatendido → **se separarán los directorios de salida runtime (`/var/lib/portal_empleo/`) del árbol Git**.
4. **Bug latente crítico en `scripts/backup_mysql.sh` (líneas 58–62):** Bloque huérfano `[client] ... EOF` fuera de `cat <<EOF` en el repositorio + ausencia de copia externa fuera del servidor físico → **se reparará el script y se añadirá réplica cifrada diaria a Cloudflare R2**.
5. **Cuatro pasos fallando hoy en silencio en `/var/log/scrapers.log`:**
   - `scrapy crawl job_spider` (Tecnoempleo) muere por timeout (`exit 124`, >600 s).
   - `deactivate_expired_jobs.py` muere por timeout (`exit 124`, >180 s) por comprobar enlaces muertos de forma síncrona uno a uno.
   - `send_reactivation.py` termina con `exit 1`.
   - `generate_news_post.py` termina con `exit 1` (falta clave en `backend/.env` y apunta al modelo deprecado `gemini-2.5-flash`).
6. **Documentación raíz desfasada:** `DEVELOPMENT_CONTEXT.md` y `ARQUITECTURA_SEGURIDAD_TRUST_BOUNDARIES.md` aún describen Vercel + `db_proxy.php` como arquitectura activa → **serán sustituidos por la verdad viva en `docs/cerebro/`**.

---

## 3. Frontera de Responsabilidades, Seguridad y Cumplimiento Legal (UE/España)

### 3.1 Separación Estricta: Antigravity vs. Servidor Autónomo 24/7

```mermaid
flowchart LR
    subgraph Dev ["🛠️ PLANO DE INGENIERÍA (Antigravity + GitHub)"]
        AG["Antigravity (Arquitecto / Ejecutor)"]
        Repo["Repositorio GitHub (main protegida + CI)"]
        Cerebro["docs/cerebro/ (Obsidian + Contexto IA)"]
        AG -->|"Edita código, tests, SQL y Cerebro"| Repo
        Cerebro <-->|"Fuente única de verdad"| AG
    end

    subgraph Prod ["🖥️ PLANO AUTÓNOMO 24/7 (ecosierraserver)"]
        Orch["agent-orchestrator (systemd)"]
        SubP["Subprocesos Aislados (8 Agentes)"]
        DB[("MySQL 8 + Redis 7")]
        Web["Next.js 15 (PM2 + Nginx + Cloudflared)"]
        Orch -->|"Lanza con timeout y límite RAM"| SubP
        SubP <-->|"Usuario MySQL mínimo privilegio"| DB
        Web <-->|"Pool directo localhost"| DB
    end

    subgraph Control ["📱 MANDO REMOTO (Sin Portátil)"]
        TG["Telegram Admin (12:00-20:00)"]
        AdminUI["/admin/oficina (iPhone / iPad / Android / PC)"]
    end

    Repo ==>|"GitHub Actions CI Verde -> Deploy Tailscale + Auto-Rollback"| Prod
    Orch ==>|"Parte diario, alertas P0 y falsos negativos"| TG
    TG ==>|"Comandos firmados por TELEGRAM_ADMIN_ID"| Orch
    Orch -.->|"Modo A: Abre Pull Request autofix/*"| Repo
    AdminUI <-->|"Control visual y aprobación"| DB
```

| Dimensión | Plano Antigravity (Desarrollo y Auditoría) | Plano `ecosierraserver` (Operación Autónoma 24/7) |
| :--- | :--- | :--- |
| **Propósito** | Evolución funcional, refactorizaciones, diseño de arquitectura, migraciones de esquema SQL, revisión de PRs complejas. | Ingesta continua, enriquecimiento, control de caducidad, redacción/validación/poda SEO, vigilancia, backups y difusión. |
| **Autonomía** | Bajo petición del usuario (o revisando PRs abiertas por el Agente de Mantenimiento). | **100 % autónoma 24/7** con el portátil completamente apagado. |
| **Permisos sobre Código** | Lectura/escritura completa en ramas y despliegue vía pipeline CI/CD. | **Prohibido editar código en producción**, con una única excepción acotada (Modo B en `backend/scrapers/*` bajo `--dry-run` + `pytest` + auto-rollback). Todo lo demás abre PR en GitHub (Modo A). |
| **Permisos sobre Base de Datos** | Usuario `portal_migrator` solo durante despliegues controlados (`ALTER`/`CREATE`). | Usuario dedicado `portal_agents` **sin `DROP`, `TRUNCATE` ni escritura en tablas financieras o de sesiones (`stripe_*`, `users`, `user_sessions`)**. |

### 3.2 Salvaguardas de Seguridad y Normativa Vigente (Heredadas y Reforzadas)

Todos los agentes nuevos respetarán de serie las protecciones ya auditadas en `docs/auditoria/` y `docs/legal/`:
- **Anti-SSRF y Respeto Legal de Fuentes (`SEC-044`, `LEG-023`..`LEG-026`):** Todo scraper y verificador de enlaces usará obligatoriamente `backend/logic/ssrf.py` (`is_safe_public_url`), `backend/logic/tdm.py` (respeto estricto **fail-closed** a `robots.txt` / Directiva UE 2019/790 TDM) y los límites de extracto factual de `backend/logic/sources_registry.py`.
- **Protección RGPD y Minimización de PII (`LEG-002`..`LEG-014`, Vector 7):**
  - **Cero envío de PII a LLMs externos ni a Telegram:** Ningún prompt enviado a Gemini/Groq/OpenRouter ni ningún mensaje de Telegram incluirá emails personales de candidatos, IPs ni tokens de sesión.
  - **Respeto absoluto de bajas en Email:** Todo envío seguirá filtrando `is_active = TRUE`, `confirmed_at IS NOT NULL`, exclusión contra `email_suppression_list` y `users.email_notifications_enabled = TRUE`, usando tokens cifrados AES-256-GCM (`v2.` en `tracking.py`).
- **Transparencia IA, Defensa contra Prompt Injection Indirecto y No Discriminación (`LEG-031`..`LEG-033`, Vector 30):**
  - **Mitigación de Prompt Injection Indirecto:** Todo texto procedente de portales externos, formularios públicos o feeds RSS se inyecta aislado en etiquetas `<untrusted_input>...</untrusted_input>` sin capacidad de invocar herramientas; las salidas del LLM pasan siempre por validadores deterministas en Python (rangos salariales lógicos `12.000 €–300.000 €`, prohibición de alterar `url_source` original y sanitización por lista blanca con `bleach`).
  - Todo contenido asistido por IA en `/blog` y `/noticias` incluirá la nota de transparencia del **Art. 50 del Reglamento (UE) 2024/1689 (AI Act)**.
  - El Validador IA de ofertas aplicará el filtro contra cláusulas discriminatorias (**Ley 15/2022 y Art. 17 ET**) y verificará transparencia salarial (**Directiva UE 2023/970**).
- **Retención Legal Automática RGPD (`Art. 5.1.e RGPD`, `cleanup_retention.py`):** La purga periódica de suscriptores no confirmados (>30d), sesiones/tokens caducados (>30d) y anonimización de `email_tracking` (>180d hacia `email_tracking_daily`) queda integrada automáticamente dentro del calendario del orquestador para que nunca dependa de ejecución manual.

---

## 4. Pilar 1 — El "Cerebro" Compartido (`docs/cerebro/` compatible con Obsidian)

Se creará la carpeta versionada `docs/cerebro/` preparada para abrirse directamente como **Vault de Obsidian** (usando propiedades YAML en cabecera, etiquetas `#agente`, `#arquitectura`, `#postmortem` y enlaces internos `[[wikilinks]]`) y optimizada en tamaño para que Antigravity cargue solo los módulos relevantes en cada sesión con mínimo gasto de contexto.

### 4.1 Árbol Exacto de Archivos y Propósito de Cada Documento

```text
docs/cerebro/
├── 00_INDICE.md                           # Mapa maestro (MOC), reglas de lectura rápida para Antigravity y enlaces rápidos
├── 01_ARQUITECTURA/
│   ├── topologia_ecosierraserver.md       # Verdad actual del servidor: hardware, LVM, Nginx, Cloudflared, PM2, systemd y Tailscale
│   ├── modelo_datos_mysql.md              # Diccionario vivo de las 33+ tablas (negocio + observabilidad), índices y usuarios MySQL
│   ├── contratos_endpoints_y_acciones.md  # Inventario completo de rutas /api/*, webhooks Stripe, feeds XML, ISR revalidate y Server Actions
│   ├── cicd_y_backups_r2.md               # Pipeline GitHub Actions -> Tailscale, Auto-Rollback y backups cifrados age -> Cloudflare R2
│   └── compatibilidad_multidispositivo.md # Estándares obligatorios iOS/Safari, Android, iPadOS, PWA, viewports y safe-areas
├── 02_NEGOCIO_Y_SEO/
│   ├── ciclo_vida_ofertas.md              # Reglas de ingesta directa, enriquecimiento, frescura 24h, expiración 45d y tombstones 301/410
│   ├── motor_editorial_y_poda_seo.md      # Estrategia E-E-A-T, interlinking pSEO, rúbrica del Juez IA y etapas del Podador con GSC
│   ├── monetizacion_y_moderacion.md       # Planes Stripe, afiliados B2B, newsletter sponsors y flujo anti-falsos-negativos de ofertas gratis
│   └── canales_difusion.md                # Canales activos (Telegram, Email, OneSignal) y guía para activar conectores sociales futuros
├── 03_OFICINA_AGENTES/
│   ├── arquitectura_orquestador.md        # Contrato BaseAgentRunner, subprocesos, locks, kill-switch, sistema de XP y cola silenciosa
│   ├── catalogo_8_agentes.md              # Ficha técnica de los 8 agentes: horarios, entradas, salidas, timeouts y métricas
│   ├── router_ia_coste_cero.md            # Configuración de modelos vigentes (Gemini 4/3.8/3.5/Decision-1, Groq, OpenRouter) y límites RPD/RPM
│   └── protocolo_mantenimiento_ab.md      # Reglas estrictas del Agente de Mantenimiento: sandbox Modo B (scrapers) vs PR Modo A (resto)
└── 04_MEMORIA_OPERATIVA/
    ├── decisiones_adr/                    # Architecture Decision Records (ej. ADR-001 Stack Nativo vs Coolify, ADR-002 Subprocesos vs Docker)
    │   └── _PLANTILLA_ADR.md
    ├── post_mortems/                      # Registro histórico de fallos resueltos para no repetir jamás un mismo error
    │   └── _PLANTILLA_POSTMORTEM.md       # Síntoma -> Causa raíz -> Fix aplicado -> Test/regla añadida para evitar regresión
    └── runbooks_emergencia.md             # Pasos exactos ante alertas críticas (caída MySQL, disco lleno, rotación de secretos, restauración R2)
```

> **Integración con documentación existente y carga automática en Antigravity:**
> - Los informes históricos de `docs/auditoria/` y la documentación jurídica de `docs/legal/` (`RAT_EIPD_BRECHAS_RGPD.md`, `SOURCES_REGISTRY.md`) se conservan intactos y enlazados desde `00_INDICE.md`.
> - En la raíz, `DEVELOPMENT_CONTEXT.md` pasará a ser un puntero breve hacia `docs/cerebro/00_INDICE.md` y se añadirá `AGENTS.md` / regla de workspace para que **Antigravity lea automáticamente `docs/cerebro/00_INDICE.md` y los últimos *post-mortems* al abrir cualquier conversación futura**, sin que tengas que recordárselo.

---

## 5. Pilar 2 — Arquitectura del Orquestador 24/7 y Catálogo de los 8 Agentes

### 5.1 Por qué "Supervisor Ligero + Subprocesos Aislados" es la Arquitectura Óptima

En lugar de un script monolítico (`run_all.py`) o 6–8 contenedores Docker permanentes compitiendo por los 2 núcleos del `i3-7100`:

- Se despliega un único servicio `systemd` ultraligero (`portal-agents.service`, ~30 MB RAM, con `Restart=always` y `WatchdogSec=60`) ubicado en `backend/agents/orchestrator.py`.
- Cuando el calendario o un evento interno dispara un agente, el orquestador lanza `python -m backend.agents.cli --run <agent_key>` como **subproceso independiente del sistema operativo**:
  1. **Aislamiento total de memoria y fallos:** Si `Scrapy` consume 350 MB durante 3 minutos, en cuanto termina el subproceso muere y devuelve el 100 % de la RAM al sistema operativo. Si un agente sufre una excepción fatal, nunca tumba al orquestador ni al bot de Telegram.
  2. **Control estricto de recursos:** Cada subproceso se lanza con `nice -n 10` (prioridad de CPU inferior a `Nginx`, `MySQL` y `Next.js` para que la web pública vaya siempre instantánea), `timeout` duro por agente y límite máximo de RAM.
  3. **Escalabilidad futura sin reescritura:** Al comunicarse exclusivamente a través de MySQL y tener entrada CLI limpia, si en el futuro se adquiere un segundo VPS, mover cualquier agente a otro servidor o contenedor requerirá cero cambios en su lógica.

### 5.2 Diagrama de Flujo Operativo de los 8 Agentes

```mermaid
flowchart TD
    Orch["🧭 Supervisor 24/7 (portal-agents.service)"]

    subgraph Ingesta ["1. Ciclo de Ofertas IT"]
        A1["🕵️ 1. Rastreo (scout)\nDeterminista · 0 tokens"]
        A2["✨ 2. Enriquecedor (enricher)\nRegex + LLM Lotes"]
        A3["🧹 3. Frescura (freshness)\nHTTP Async · 0 tokens"]
        A1 -->|"Publica directo (is_active=1)\n+ dispara cola nueva"| A2
        A2 -->|"Actualiza skills, modalidad,\nsalario y métricas pSEO"| DB[(MySQL 8)]
        A3 -->|"2 fallos 404/410 -> inactiva\n45d expira -> 301/410 tombstones"| DB
    end

    subgraph Editorial ["2. Ciclo SEO y Moderación Autónoma"]
        A4["✍️ 4. Redactor Actualidad SEO\n(seo_writer) · Datos BD + Grounding"]
        A5["⚖️ 5. Validador / Juez IA\n(quality_gate) · gemini-decision-1"]
        A6["✂️ 6. Podador Adaptativo\n(blog_pruner) · Search Console + BD"]
        Emp["🏢 Oferta Gratis Empresa\n(/publicar-oferta)"]

        A4 -->|"Borrador estructurado"| A5
        Emp -->|"Pendiente validación"| A5
        A5 -->|">=85/100: Autopublica post\nOferta válida: Activa directo"| DB
        A5 -->|"Oferta rechazada/dudosa:\nCuarentena anti-falso-negativo"| A8
        A6 -->|"Etapa 1 (GSC): Refresca con impresiones\n301 o 410 a lo muerto >60d"| DB
    end

    subgraph Resiliencia ["3. Salud, Autoreparación y Mando"]
        A7["🛡️ 7. Vigía + Mantenimiento\n(watchdog_maintainer)"]
        A8["📲 8. Mensajero y Difusión\n(messenger) · Ventana 12:00-20:00"]
        GH["GitHub PR (autofix/*)\nAccesible desde Antigravity"]

        A7 -->|"Cada 15m: Web, BD, R2, Schemas"| DB
        A7 -->|"Fallo menor scraper:\nModo B (--dry-run + pytest)"| A1
        A7 -->|"Fallo complejo:\nModo A (Crea PR + Post-mortem)"| GH
        A7 -->|"Eventos y alertas"| A8
    end

    Orch --> A1 & A3 & A4 & A6 & A7 & A8
```

### 5.3 Matriz Maestra de los 8 Agentes (Frecuencias, Coste en Tokens y Reglas)

| # | Agente (`agent_key`) | Motor | Coste Tokens | Frecuencia Inicial | Responsabilidad Exacta y Guardarraíles |
| :-: | :--- | :--- | :---: | :--- | :--- |
| **1** | **Rastreo** (`scout`) | **100 % Python determinista** | **0** | Cada **4 horas** (`02:00, 06:00, 10:00, 14:00, 18:00, 22:00`) | Ejecuta por separado con timeouts individuales cada fuente (`WWR`, `Remotive`, `RemoteOK`, `Himalayas`, `WorkingNomads`, `JobFluent`, `Python.org`, `Tecnoempleo` acotado por páginas recientes y `Stratos`). Aplica `ssrf.py`, `tdm.py`, deduplicación por `url_source` + `dedup_hash` + Jaccard. **Inserta directamente con `is_active = TRUE`**, notifica a Google Indexing API / IndexNow y encola los IDs nuevos para `enricher`. |
| **2** | **Enriquecedor** (`enricher`) | **Híbrido:** Regex determinista → LLM rápido en lotes de 5 | **Muy bajo** (`0,00 €` Free Tier) | Tras cada `scout` (si hay ofertas nuevas) | Paso 1 (0 tokens): ejecuta `classifier.py`, `salary_parser.py`, `job_identity.py` y diccionario de tecnologías. Paso 2 (LLM): **solo** si faltan `skills_json`, `seniority_level`, `work_mode`, `normalized_city` o traducción limpia, agrupa hasta 5 ofertas en 1 llamada JSON validada con Pydantic. Al terminar actualiza `seo_category_metrics` (`build_seo_metrics.py`). Máximo 50 ofertas/ejecución. |
| **3** | **Frescura** (`freshness`) | **100 % Python asíncrono** (`asyncio` + `httpx`) | **0** | **1 vez/día** (`04:00`) | Sustituye el chequeo síncrono lento actual por lotes concurrentes (máx. 5 conexiones simultáneas y rate-limit por dominio, verificando `250` ofertas activas rotativas/día empezando por las menos verificadas):<br>• **2 fallos consecutivos `404/410`** (o detección clara de vacante cerrada) → `is_active = FALSE` inmediato.<br>• **> 45 días activa** → expira (`is_active = FALSE`, `URL_DELETED` a Google / IndexNow).<br>• **+30 días inactiva** (+40d si está en `user_saved_jobs`) → registra tombstone en `expired_jobs_tombstones` (`301` si tuvo >=500 impresiones o >=50 clics; `410` el resto) y purga la fila antigua. Expiración automática de `is_featured` vencidos y borradores abandonados >48h. |
| **4** | **Redactor Actualidad SEO** (`seo_writer`) | **SQL + RSS + Search Grounding + LLM** (`gemini-4-hydrogen`) | **Bajo** (`0,00 €` Free Tier) | **Etapa 1:** **4 veces/semana** (L-X-V `10:30` Actualidad `/noticias`; Jueves `11:00` Guía/Tendencias `/blog`) | Genera contenido E-E-A-T cruzando actualidad real del sector IT (feeds RSS oficiales de lanzamientos tech/cloud/IA, normativa laboral tech en España y Google Search Grounding) con **estadísticas reales en vivo de tu MySQL** (variación salarial, stacks con más vacantes, ciudades líderes). Inyecta interlinking real verificado hacia `/trabajos/[sector]` y `/salarios`, encabezados con preguntas para `FAQPage` JSON-LD y aviso legal Art. 50 AI Act. Entrega el borrador a `quality_gate`. |
| **5** | **Validador / Juez IA** (`quality_gate`) | **Reglas Python + Juez Calibrado (`gemini-decision-1`)** | **Mínimo** (0 output tokens en Decision-1) | Por evento (al crearse borrador SEO u oferta gratis en `/publicar-oferta`) | **A) Validación de Artículos SEO:** 1) Filtro determinista (`bleach`, extensión mínima, verifica en BD que cada enlace `/trabajos/...` tenga ofertas activas, similitud de título/slug < 0.70 contra posts existentes para evitar canibalización). 2) Juez IA calibrado puntúa rúbrica 0–100 (rigor técnico, utilidad, ausencia de relleno genérico, coherencia de cifras). Si **>= 85/100 → autopublica en `blog_posts`** y lanza IndexNow. Si **65–84** → pide **máximo 1 autocorrección** a `seo_writer`. Si **< 65** → rechaza y archiva en `agent_content_drafts`.<br>**B) Validación de Ofertas Gratuitas (`/publicar-oferta`):** Verifica HTTP 200 de `job_url`, ausencia de acortadores/estafas/cripto-phishing, rol IT real, Ley 15/2022 y salario informado. Si aprueba → **`is_active = TRUE` directo**. **Si rechaza o duda → cuarentena `moderation_status = 'flagged_ai'` (`is_active = FALSE`)** y avisa por Telegram al admin por si es un **falso negativo**. |
| **6** | **Podador Adaptativo del Blog** (`blog_pruner`) | **Search Console API + SQL** (+ LLM solo si toca refrescar) | **Casi 0** | **1 vez/semana** (Domingos `05:00`) | Sincroniza clics, impresiones y posición media de los últimos 28/90 días desde **Google Search Console** + visitas y clics a ofertas medidos en BD. Protege siempre los posts con `is_protected = TRUE` (los ~20 artículos fundacionales).<br>• **Etapa 1 (Actual — poco tráfico global, `< 1.000 clics orgánicos/mes`):** Nunca toca posts con `< 60 días` (noticias) o `< 90 días` (guías). Si un post tiene **impresiones > 0 en Search Console**, **jamás lo borra**: si tiene buen volumen de impresiones pero bajo CTR o posición 11–40, encarga a `seo_writer` optimizar título/extracto/interlinking. Solo elimina con **`410 Gone`** noticias caducadas >60 días con **0 impresiones en Google y 0 lecturas**, o fusiona con **`301 Redirect`** (`blog_tombstones`) si detecta canibalización.<br>• **Aviso de Hitos:** Cuando el blog supere hitos (500 → 1.500 → 5.000 visitas/mes), notifica en Telegram para activar juntos la **Etapa 2** (poda exigente por visitas mínimas/percentil inferior y mayor frecuencia de publicación). |
| **7** | **Vigía y Mantenimiento** (`watchdog_maintainer`) | **Chequeos 0-token cada 15m + LLM Forense solo ante fallos** | **0 en reposo** (LLM solo si algo falla) | Salud cada **15 min**; Auditoría profunda SEO/GSC **1 vez/día** (`06:30`) | **Vigilancia (0 tokens):** Verifica `/api/health/deep` (Next.js, MySQL, Redis, config legal), túnel `cloudflared`, espacio en `/` y LVM, éxito del backup diario en Cloudflare R2, paridad BD vs sitemaps y schemas JSON-LD (`monitor_search_console.py`), y caída brusca de ofertas en algún scraper.<br>**Mantenimiento Modo B (Autoreparación segura solo en `backend/scrapers/*`):** Si un scraper devuelve 0 ofertas o excepción de parseo en 2 corridas seguidas, captura el HTML/JSON real y el traceback, genera fix en directorio temporal aislado, ejecuta `--dry-run` (sin tocar MySQL) + `pytest`. Solo si extrae >0 ofertas válidas reales sin errores aplica el cambio guardando commit de respaldo; si falla en la siguiente ejecución, revierte solo.<br>**Mantenimiento Modo A (Diagnóstico + PR en GitHub):** Para cualquier fallo fuera de un selector de scraper (o si el `--dry-run` del Modo B no pasa al 100 %), crea rama `autofix/<fecha>-<modulo>`, añade borrador en `docs/cerebro/04_MEMORIA_OPERATIVA/post_mortems/`, abre **Pull Request en GitHub** (totalmente accesible desde Antigravity vía `gh pr checkout`) y notifica en Telegram. Máximo 2 intentos de diagnóstico/día por componente (anti-bucle). |
| **8** | **Mensajero y Difusión** (`messenger`) | **100 % Python determinista** | **0** | Cola continua + **Parte Diario a las `13:00`** (dentro de `12:00–20:00`) | **A) Canal Privado Admin (Telegram):** Respeta estrictamente la **ventana activa `12:00 – 20:00` (`Europe/Madrid`)** para enviar el Parte Diario, avisos de mantenimiento, falsos negativos de moderación e hitos SEO. **De `20:00` a `12:00` opera en Modo Silencioso** (encola todo en `agent_events` para el resumen de las `12:00`, **con única excepción de caída total P0 de `portalempleoit.com`**). Acepta comandos interactivos firmados por `TELEGRAM_ADMIN_ID` (`/status`, `/pause`, `/resume`, `/run`, botones de aprobación).<br>**B) Canales de Usuarios Activos Hoy:** Publicación en canales públicos de **Telegram**, envíos de **Email** (alertas diarias/semanales, onboarding, reactivación, rachas, ofertas guardadas, referidos y newsletter de los lunes) y **OneSignal Web Push**.<br>**C) Conectores Futuros Desacoplados:** LinkedIn, Bluesky, Mastodon, Pinterest, Threads, YouTube Shorts y TikTok quedan encapsulados tras una interfaz `SocialChannelAdapter` con `is_enabled = FALSE` en configuración, listos para encenderse en el futuro sin tocar el núcleo. |

### 5.4 Mapa de Transición de los Scripts Actuales de `backend/` (Cero Huérfanos ni Duplicidades)

| Script(s) Actuales en `backend/` | Destino en la Nueva Arquitectura | Estado / Transformación |
| :--- | :--- | :--- |
| `main.py`, `job_aggregator` (Scrapy), `scraper_infoempleo.py`, `index_new_jobs.py` | Absorbidos por **`1. scout`** | Ejecución aislada por fuente con timeouts individuales y revalidación ISR inmediata. |
| `logic/classifier.py`, `salary_parser.py`, `translator.py`, `build_seo_metrics.py` | Absorbidos por **`2. enricher`** | Pre-procesado 0-tokens primero + lotes de 5 hacia LLM para rellenar `skills_json`, `work_mode`, `seniority_level` y `normalized_city`. |
| `deactivate_expired_jobs.py`, `cleanup_retention.py` | Absorbidos por **`3. freshness`** | Migrado a `asyncio`/`httpx` sin timeouts; incluye ciclo semanal de retención legal RGPD (`cleanup_retention.py` con sintaxis nativa MySQL). |
| `generate_news_post.py`, `generate_weekly_article.py`, `generate_trends_post.py`, `generate_market_report.py` | Unificados en **`4. seo_writer`** | Retirado `gemini-2.5-flash`; pasan a usar `gemini-4-hydrogen` + datos SQL + Search Grounding y actualizan también el informe mensual `/informe-mercado-it`. |
| `refresh_old_articles.py` | Absorbido por **`6. blog_pruner`** | Ya no cambia solo la fecha: decide entre refresco real con datos nuevos, fusión `301` o baja `410` según impresiones en Search Console. |
| `monitor_search_console.py`, `check_db.py`, `check_sitemap_stats.py` | Absorbidos por **`7. watchdog_maintainer`** | Integrados en los chequeos automáticos de salud e integridad SEO. |
| `telegram_bot.py`, `telegram_digest.py`, `mailer.py`, `send_*.py` (7 scripts email + push) | Orquestados por **`8. messenger`** | Activos hoy (**Telegram + Email + OneSignal**); se repara el `exit 1` actual de `send_reactivation.py`. |
| `linkedin_bot.py`, `bluesky_bot.py`, `mastodon_bot.py`, `pinterest_bot.py`, `threads_bot.py`, `youtube_shorts_bot.py`, `tiktok_bot.py` | Encapsulados en `SocialChannelAdapter` | **Apagados por defecto (`is_enabled = FALSE`)** sin generar errores ni ruido; activables individualmente en el futuro. |
| `generate_podcast_script.py`, `generate_press_release.py` | Archivados / Bajo demanda (`is_enabled = FALSE`) | Desactivados del ciclo diario para no ensuciar disco ni gastar cuota gratuita hasta que se requieran comercialmente. |

### 5.5 Circuit Breaker Anti-Bucle Global y Revalidación ISR Instantánea

1. **Circuit Breaker para todos los agentes (incluidos los de 0 tokens):** Si cualquier agente acumula `consecutive_failures >= 3` o supera su cuota diaria `max_runs` en `agent_daily_budgets`, el orquestador cambia automáticamente su estado a `paused`, detiene reintentos en bucle y emite un único evento consolidado a `watchdog_maintainer` / `messenger`.
2. **Sincronización instantánea con la caché de Next.js (`revalidatePath`):** Se añadirá un endpoint interno `POST http://127.0.0.1:3000/api/internal/revalidate` (accesible solo desde `localhost` y autenticado con `CRON_SECRET`) para que cuando `scout`, `quality_gate` o `blog_pruner` publiquen ofertas/artículos o apliquen un `301`/`410`, las rutas ISR (`/`, `/blog`, `/noticias`, `/trabajos/*`, `/sitemap*.xml`) se actualicen al instante sin esperar 1–2 horas.

---

## 6. Pilar 3 — Estrategia de IA 100 % Gratuita (`0,00 €`), Modelos Vigentes y Juez Calibrado

### 6.1 Higiene Tecnológica: Retirada Total de Modelos y SDKs Obsoletos

- **Queda prohibido en todo el repositorio** el uso de modelos retirados/deprecados (`gemini-2.5-flash`, `gemini-2.0-*`, `gemini-1.5-*`) y del paquete antiguo `google-generativeai`.
- Se estandariza en Python el SDK oficial vigente **`google-genai >= 3.5.0`** utilizando la **`Interactions API`** (`client.interactions.create`) y la **`Decisions API`** (`client.decisions.create` en `v1beta`), combinado con el cliente ligero OpenAI-compatible (`httpx` / `openai`) para proveedores de pesos abiertos gratuitos.

### 6.2 Arquitectura del `FreeLLMRouter` (Multi-Proveedor a Coste 0,00 €)

El router agrupa las necesidades en **3 perfiles lógicos** con cadena automática de respaldo (*failover*) y contabilidad de cuotas por minuto (`RPM`) y por día (`RPD`) en `agent_daily_budgets`:

| Perfil Lógico | Caso de Uso | Proveedor Primario (0,00 €) | Respaldo Automático 1 (0,00 €) | Respaldo Automático 2 (0,00 €) |
| :--- | :--- | :--- | :--- | :--- |
| **`FAST_STRUCTURED`** | `enricher` (lotes JSON de 5 ofertas) | **Groq Cloud Free Tier** (`llama-3.3-70b-versatile` / `qwen/qwen3-32b`) — velocidad >300 tok/s | **Google AI Studio Free Tier** (`gemini-3.5-flash-lite` o `gemini-3.8-flash`) | **Google AI Studio** (`gemma-4-31b-it`) / **OpenRouter** (`*:free`) |
| **`EDITORIAL_AND_FORENSICS`** | `seo_writer` (artículos y noticias con datos) y `watchdog_maintainer` (diagnóstico de roturas) | **Google AI Studio Free Tier** (`gemini-4-hydrogen` + Google Search Grounding dentro de las 5.000 búsquedas/mes gratuitas) | **Google AI Studio Free Tier** (`gemini-3.8-flash`) | **Groq Free Tier** (`llama-3.3-70b-versatile`) / **OpenRouter** (`*:free`) |
| **`CALIBRATED_JUDGE`** | `quality_gate` (evaluación objetiva de artículos SEO y ofertas gratuitas) | **Google AI Studio (`gemini-decision-1`, `Decisions API`)** — **0 tokens de salida**, probabilidades calibradas por rúbrica | Evaluación estructurada cruzada en **Groq** (`qwen/qwen3-32b`) | Retención preventiva en borrador (`pending_ai`) sin publicar a ciegas |

### 6.3 Mecanismos Anti-Gasto y Anti-Bucle

1. **Sin tarjeta vinculada obligatoria:** Tanto Google AI Studio (Free Tier) como Groq Cloud y OpenRouter `:free` permiten operar en capa gratuita estricta (`0,00 €` de riesgo de factura sorpresa).
2. **Presupuesto diario duro en MySQL (`agent_daily_budgets`):** Antes de cada llamada HTTP a un proveedor, el cliente verifica `used_requests < max_requests` y `used_tokens < max_tokens`. Si un agente entra en un error inesperado e intenta llamar de más, el router lo corta localmente y registra un evento `warn`.
3. **Escalado futuro sin fricción:** Las cadenas de modelos viven en configuración (`LLM_CHAIN_FAST`, `LLM_CHAIN_WRITER`, `LLM_CHAIN_JUDGE`). El día que el portal facture más y se desee añadir saldo prepago (DeepSeek, Gemini Paid Tier, Claude, etc.), bastará añadir la clave en `.env`.

---

## 7. Pilar 4 — Independencia Total del Portátil: CI/CD con Auto-Rollback y Backups 3-2-1 en Cloudflare R2

### 7.1 Pipeline CI/CD Desatendido con Red de Seguridad (GitHub Actions → Tailscale → `ecosierraserver`)

Para que cualquier mejora aprobada en GitHub (desde Antigravity, GitHub Web o la app móvil de GitHub) llegue a producción sin encender el portátil y con **riesgo cero de dejar la web caída**:

```mermaid
sequenceDiagram
    participant GH as GitHub (rama main)
    participant CI as GitHub Actions (Gate Calidad)
    participant Srv as ecosierraserver (vía Tailscale)
    participant TG as Telegram Admin

    GH->>CI: Push o Merge de Pull Request
    CI->>CI: 1. npm ci + lint + tsc --noEmit + next build
    CI->>CI: 2. pytest backend/tests (unitarios + contratos)
    alt Algún test falla
        CI-->>TG: ❌ Despliegue abortado antes de tocar producción
    else Todo en verde
        CI->>Srv: Conexión efímera Tailscale SSH
        Srv->>Srv: 3. Guarda PREV_COMMIT + git fetch/reset limpio
        Srv->>Srv: 4. Ejecuta consolidate_production_schema.py (idempotente)
        Srv->>Srv: 5. Compila frontend + pm2 reload portal-trabajo + restart portal-agents
        Srv->>Srv: 6. Verifica GET http://127.0.0.1:3000/api/health/deep (3 intentos / 15s)
        alt Healthcheck 200 OK
            Srv-->>TG: ✅ Despliegue aplicado con éxito (en ventana 12-20h o silencioso)
        else Fallo en Healthcheck
            Srv->>Srv: 🔄 AUTO-ROLLBACK inmediato a PREV_COMMIT + pm2 reload
            Srv-->>TG: 🚨 Alerta: Despliegue revertido automáticamente. Web sigue online.
        end
    end
```

- **Saneamiento previo del directorio de producción:** Todos los ficheros autogenerados en ejecución (notas de prensa, cachés temporales, snapshots HTML forenses de scrapers, logs) escribirán en `/var/lib/portal_empleo/runtime/` y `/var/log/portal_empleo/`, manteniendo `/var/www/proyecto_empleo` 100 % limpio para Git.

### 7.2 Estrategia de Backups 3-2-1 a Coste `0,00 €` (Local NVMe + Cloudflare R2 Cifrado)

1. **Corrección inmediata del bug de sintaxis en `scripts/backup_mysql.sh`** (eliminación de las líneas huérfanas 58–62).
2. **Cifrado asimétrico obligatorio en reposo (`age`):** Se genera un par de claves `age`; en `ecosierraserver` **solo reside la clave pública** (`BACKUP_AGE_RECIPIENT`), mientras que la clave privada queda guardada de forma segura por el propietario. Aunque alguien accediera al bucket externo, el archivo `.sql.gz.age` es indescifrable.
3. **Doble retención gratuita:**
   - **Copia rápida local (`nvme0n1` de 1 TB):** Retención ampliada de 7 a **30 días** en `/var/backups/proyecto_empleo/mysql/` (ocupa < 5 MB en total).
   - **Copia externa en la nube (Cloudflare R2 Free Tier — 10 GB/mes gratuitos y 0 € por transferencia):** Subida diaria automática a las `03:05` mediante `rclone` al bucket privado `portal-empleo-backups`, reteniendo **90 días diarios + 12 cierres mensuales**.
4. **Verificación activa por el Vigía (`watchdog_maintainer`):** Cada mañana comprueba que existe el archivo `.age` y su `.sha256` de las últimas 24 horas tanto en disco local como en Cloudflare R2, y una vez por semana verifica restaurabilidad en una base de datos temporal de prueba (`portal_backup_verify`).

---

## 8. Pilar 5 — Esquema de Observabilidad, Moderación y Curación SEO en MySQL

Todas las tablas y columnas nuevas se integrarán de forma **100 % aditiva e idempotente** en `backend/consolidate_production_schema.py`, sin romper ninguna consulta actual de Next.js.

### 8.1 Nuevas Tablas del Sistema de Agentes y Curación SEO

```sql
-- 1. Catálogo vivo y estado en tiempo real de los 8 agentes (base de /admin/oficina y Pixel-Art)
CREATE TABLE IF NOT EXISTS agent_registry (
    agent_key VARCHAR(50) PRIMARY KEY,              -- scout, enricher, freshness, seo_writer, quality_gate, blog_pruner, watchdog_maintainer, messenger
    display_name VARCHAR(100) NOT NULL,
    role_title VARCHAR(120) NOT NULL,
    motor_type ENUM('deterministic', 'hybrid_llm', 'calibrated_judge') NOT NULL,
    status ENUM('idle', 'running', 'error', 'paused', 'sleeping') NOT NULL DEFAULT 'idle',
    is_enabled BOOLEAN NOT NULL DEFAULT TRUE,       -- Kill-switch instantáneo desde móvil o panel
    schedule_spec VARCHAR(100) NULL,
    current_task VARCHAR(255) NULL,
    lock_token VARCHAR(64) NULL,
    lock_expires_at TIMESTAMP NULL,
    last_run_at TIMESTAMP NULL,
    last_success_at TIMESTAMP NULL,
    last_error_message TEXT NULL,
    consecutive_failures INT NOT NULL DEFAULT 0,
    total_runs INT NOT NULL DEFAULT 0,
    total_xp BIGINT NOT NULL DEFAULT 0,
    level INT NOT NULL DEFAULT 1,
    desk_zone VARCHAR(40) NOT NULL DEFAULT 'ops',   -- ingesta, editorial, sre, comms (layout Oficina Pixel-Art)
    sprite_key VARCHAR(50) NOT NULL DEFAULT 'bot_default',
    config_json JSON NULL,                          -- Umbrales editables en caliente (ej. etapa del podador, batch_size)
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Historial detallado de ejecuciones, métricas de negocio, tokens y XP
CREATE TABLE IF NOT EXISTS agent_runs (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    agent_key VARCHAR(50) NOT NULL,
    trigger_type ENUM('schedule', 'event', 'manual_telegram', 'manual_admin', 'autofix_dryrun') NOT NULL DEFAULT 'schedule',
    started_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    finished_at TIMESTAMP(3) NULL,
    duration_ms INT NULL,
    status ENUM('running', 'success', 'partial', 'error', 'timeout', 'skipped_budget') NOT NULL DEFAULT 'running',
    items_processed INT NOT NULL DEFAULT 0,
    items_succeeded INT NOT NULL DEFAULT 0,
    items_failed INT NOT NULL DEFAULT 0,
    llm_provider VARCHAR(50) NULL,
    llm_model VARCHAR(100) NULL,
    tokens_in INT NOT NULL DEFAULT 0,
    tokens_out INT NOT NULL DEFAULT 0,
    estimated_cost_usd DECIMAL(10, 6) NOT NULL DEFAULT 0.000000,
    xp_gained INT NOT NULL DEFAULT 0,
    metrics_json JSON NULL,
    error_trace TEXT NULL,
    INDEX idx_agent_runs_key_started (agent_key, started_at DESC),
    INDEX idx_agent_runs_status_started (status, started_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Eventos operativos, auditoría de decisiones y cola de horario silencioso (20:00 - 12:00)
CREATE TABLE IF NOT EXISTS agent_events (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    run_id BIGINT NULL,
    agent_key VARCHAR(50) NOT NULL,
    severity ENUM('info', 'warn', 'error', 'critical_p0') NOT NULL DEFAULT 'info',
    event_type VARCHAR(80) NOT NULL,                -- ej. scraper_timeout, offer_flagged_ai, pr_opened, seo_milestone, backup_verified
    title VARCHAR(255) NOT NULL,
    details_json JSON NULL,
    requires_human_review BOOLEAN NOT NULL DEFAULT FALSE,
    review_status ENUM('not_needed', 'pending', 'approved', 'rejected') NOT NULL DEFAULT 'not_needed',
    telegram_delivery ENUM('not_needed', 'queued_window', 'sent_immediate', 'sent_digest') NOT NULL DEFAULT 'not_needed',
    telegram_sent_at TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_events_delivery (telegram_delivery, severity, created_at),
    INDEX idx_events_review (requires_human_review, review_status, created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Presupuesto diario estricto anti-bucle y control de cuotas gratuitas (RPM / RPD y ejecuciones)
CREATE TABLE IF NOT EXISTS agent_daily_budgets (
    budget_date DATE NOT NULL,
    scope_key VARCHAR(80) NOT NULL,                 -- ej. 'provider:google_ai_studio', 'provider:groq', 'agent:scout'
    max_runs INT NOT NULL DEFAULT 50,
    used_runs INT NOT NULL DEFAULT 0,
    max_requests INT NOT NULL DEFAULT 0,
    used_requests INT NOT NULL DEFAULT 0,
    max_tokens INT NOT NULL DEFAULT 0,
    used_tokens INT NOT NULL DEFAULT 0,
    max_cost_usd DECIMAL(8, 4) NOT NULL DEFAULT 0.0000,
    used_cost_usd DECIMAL(8, 4) NOT NULL DEFAULT 0.0000,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (budget_date, scope_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Trazabilidad editorial y auditoría del Juez IA (quality_gate)
CREATE TABLE IF NOT EXISTS agent_content_drafts (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    content_kind ENUM('news_post', 'evergreen_guide', 'trends_report', 'refresh_rewrite') NOT NULL,
    slug VARCHAR(255) NOT NULL,
    title VARCHAR(500) NOT NULL,
    excerpt TEXT NOT NULL,
    content_md MEDIUMTEXT NOT NULL,
    source_facts_json JSON NULL,                    -- Datos SQL reales y fuentes RSS/Grounding empleadas
    judge_score TINYINT UNSIGNED NULL,              -- 0 a 100 otorgado por quality_gate (gemini-decision-1)
    judge_rubric_json JSON NULL,                    -- Desglose: precisión, originalidad, interlinking, cumplimiento legal
    rewrite_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
    status ENUM('pending_judge', 'rewrite_requested', 'auto_published', 'rejected_quality', 'manual_published') NOT NULL DEFAULT 'pending_judge',
    published_at TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_drafts_status_created (status, created_at DESC),
    INDEX idx_drafts_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Métricas diarias del Blog (Visitas propias sin PII + Google Search Console)
CREATE TABLE IF NOT EXISTS blog_post_metrics_daily (
    slug VARCHAR(255) NOT NULL,
    metric_date DATE NOT NULL,
    internal_views INT NOT NULL DEFAULT 0,
    cta_job_clicks INT NOT NULL DEFAULT 0,          -- Clics desde el post hacia ofertas o /salarios
    gsc_impressions INT NOT NULL DEFAULT 0,
    gsc_clicks INT NOT NULL DEFAULT 0,
    gsc_avg_position DECIMAL(5, 2) NULL,
    PRIMARY KEY (slug, metric_date),
    INDEX idx_blog_metrics_date (metric_date DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Tombstones SEO del Blog para redirecciones 301 y bajas limpias 410 Gone (Podador)
CREATE TABLE IF NOT EXISTS blog_tombstones (
    slug VARCHAR(255) PRIMARY KEY,
    route_prefix ENUM('blog', 'noticias') NOT NULL DEFAULT 'noticias',
    http_action ENUM('301', '410') NOT NULL DEFAULT '410',
    redirect_to VARCHAR(500) NULL,                  -- Obligatorio cuando http_action = '301'
    pruned_reason VARCHAR(255) NOT NULL,
    pruned_stage TINYINT UNSIGNED NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### 8.2 Columnas Aditivas sobre Tablas Existentes (`jobs` y `blog_posts`)

- **Sobre `jobs`:** *(Nota: `work_mode`, `skills_json`, `normalized_city`, `seniority_level` y `expired_at` ya existen en `consolidate_production_schema.py` y se reutilizan directamente)*. Se añaden únicamente:
  - `enriched_at TIMESTAMP NULL` y `enrichment_version TINYINT UNSIGNED NOT NULL DEFAULT 0` (para saber qué ofertas ya procesó `enricher`).
  - `last_link_check_at TIMESTAMP NULL`, `link_fail_count TINYINT UNSIGNED NOT NULL DEFAULT 0` y `archived_reason VARCHAR(80) NULL` (para la regla de 2 fallos consecutivos en `freshness`).
  - `moderation_status ENUM('auto_scraper', 'auto_paid', 'pending_ai', 'auto_approved_ai', 'flagged_ai', 'manual_approved', 'manual_rejected') NOT NULL DEFAULT 'auto_scraper'` y `moderation_notes TEXT NULL` (para autopublicar ofertas gratuitas válidas y retener falsos negativos para revisión).
- **Sobre `blog_posts`:**
  - `post_type ENUM('evergreen', 'news', 'trends') NOT NULL DEFAULT 'evergreen'`
  - `is_protected BOOLEAN NOT NULL DEFAULT FALSE` *(se marcarán `TRUE` los artículos fundacionales para blindarlos)*
  - `views_count INT UNSIGNED NOT NULL DEFAULT 0` y `cta_clicks_count INT UNSIGNED NOT NULL DEFAULT 0`
  - `gsc_impressions_28d INT UNSIGNED NOT NULL DEFAULT 0`, `gsc_clicks_28d INT UNSIGNED NOT NULL DEFAULT 0` y `gsc_position_28d DECIMAL(5,2) NULL`
  - `quality_score TINYINT UNSIGNED NULL` y `last_pruner_eval_at TIMESTAMP NULL`

### 8.3 Matriz Exacta de Privilegios MySQL (`portal_agents`) y Corrección de Consulta en `/admin`

1. **Principio de mínimo privilegio real en `backend/sql/least_privilege_users.sql`:**
   - **Prohibido globalmente para `portal_agents`:** `DROP`, `TRUNCATE`, `ALTER`, `CREATE`, `GRANT`.
   - **Tablas financieras y de identidad blindadas (solo lectura o sin acceso):** cero permisos de escritura sobre `stripe_processed_events`, `report_downloads`, `recruiter_affiliates` y `users` (solo `SELECT` de `email_notifications_enabled` para filtros RGPD de mailing).
   - **Escritura operativa (`SELECT, INSERT, UPDATE`):** `agent_registry`, `agent_runs`, `agent_events`, `agent_daily_budgets`, `agent_content_drafts`, `blog_post_metrics_daily`, `blog_tombstones`, `expired_jobs_tombstones`, `seo_category_metrics`, `jobs`, `blog_posts`, `companies`, `subscribers`, `email_deliveries`, `email_suppression_list`, `email_tracking_daily`, `subscriber_job_notifications`, `saved_jobs_reminders`, `streak_reminders`.
   - **Permiso `DELETE` acotado exclusivamente a tablas con ciclo de purga legal/técnica:** `jobs` (solo inactivas tras periodo de gracia y tombstone registrado), `blog_posts` (solo cuando `blog_pruner` registra previamente su tombstone `301`/`410`), `user_saved_jobs` (huérfanas), `sponsored_jobs` / `newsletter_sponsors` (borradores impagados >48h) y tablas de retención RGPD (`email_tracking` >180d, `user_sessions` caducadas, `user_password_resets` usados/caducados, `review_reports` cerrados >1 año).
2. **Corrección importante detectada en `/admin` (`frontend/app/admin/page.tsx`):**
   - Actualmente `/admin` consulta `WHERE is_active = FALSE` para listar "Ofertas pendientes de revisión", mezclando las ofertas caducadas de scrapers con los envíos reales de empresas. Con la nueva columna `moderation_status`, `/admin` filtrará estrictamente `WHERE moderation_status IN ('pending_ai', 'flagged_ai')`, mostrando únicamente lo que de verdad requiere supervisión por posible falso negativo.

---

## 9. Pilar 6 — Optimización Multi-Dispositivo (iPhone, Android, iPad y Tablets) + Dashboard "La Oficina"

### 9.1 Corrección de los 8 Puntos Críticos Detectados en Móvil y Tablet

| # | Dispositivo Afectado | Archivo(s) Actuales | Problema Auditado | Solución Técnica Exacta a Implementar |
| :-: | :--- | :--- | :--- | :--- |
| **1** | **iPhone (Safari iOS / Notch / Dynamic Island / Horizontal y PWA)** | `frontend/components/Header.tsx`, `frontend/app/globals.css` | `viewportFit: "cover"` está activo, pero el `<header fixed top-0>` no compensa `env(safe-area-inset-top)` ni `left/right`, pisando la barra de estado/notch en modo instalado o apaisado. | Definir `--safe-top: env(safe-area-inset-top, 0px)` en `:root`, ajustar altura total del Header a `calc(var(--nav) + var(--safe-top))` con `padding-top: var(--safe-top)` y `padding-inline: max(var(--gut), env(safe-area-inset-left/right))`. |
| **2** | **iPhone, iPad y Android (Instalación PWA y Modo Sin Conexión)** | `frontend/public/manifest.json`, `frontend/public/sw.js`, `frontend/app/layout.tsx` | `manifest.json` solo incluye `/favicon.ico` (`64x64`), faltan iconos Android/iOS y `sw.js` redirige a `/offline`, ruta inexistente que devuelve `404`. | Generar iconos limpios `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` y `apple-touch-icon.png` (`180x180`), enlazarlos en `manifest.json` y `metadata.icons`, y crear `/app/offline/page.tsx` ligera con acceso a ofertas vistas recientemente en caché local. |
| **3** | **iPad Vertical (`768px–1023px`) e iPad Horizontal / Tablets Táctiles (`1024px–1180px`)** | `frontend/components/Header.tsx` | En `<1024px` el menú móvil oculta 8 de las 12 secciones de "Recursos" (Glosario, Certificaciones, Guías, Test, Informe, Noticias). En `>=1024px` (iPad horizontal táctil) el Mega-Menú depende solo de `onMouseEnter` y no se puede abrir tocando con el dedo. | 1) En `<1024px`: mostrar las **3 categorías y los 12 enlaces completos** de Recursos en un bloque desplegable/acordeón táctil cómodo (`min-h-[48px]`).<br>2) En `>=1024px`: convertir el disparador "Recursos" en soporte híbrido (ratón + toque en pantallas táctiles `pointer: coarse` mediante toggle táctil accesible con `aria-expanded` y cierre al tocar fuera). |
| **4** | **iPhone y iPad (Safari iOS — Scroll encadenado en menús)** | `frontend/components/Header.tsx`, `frontend/app/globals.css` | Al hacer scroll hasta el final del menú desplegado en móvil/tablet, la página trasera se desplaza (rubber-banding encadenado). | Añadir `overscroll-behavior: contain` al contenedor del menú móvil y bloquear limpiamente el `overflow` del `body` mientras `isOpen === true`, restaurando la posición exacta al cerrar. |
| **5** | **Teclados Móviles iOS y Android (Buscador Principal)** | `frontend/components/Search.tsx` | Falta `id="search-q"` (rompiendo el botón de búsqueda rápida del Header), `type="search"`, `enterKeyHint="search"` y botón táctil para vaciar el texto con una mano. | Añadir `id="search-q"`, `type="search"`, `enterKeyHint="search"`, `autoComplete="off"` y botón `✕` de `44x44px` cuando hay texto activo. |
| **6** | **Vistas Densas y `/admin` en Móvil (`360px–430px`) e iPad (`768px–1024px`)** | `frontend/app/admin/page.tsx`, `PendingJobsModeration.tsx` | Las tablas administrativas requieren scroll lateral incómodo en iPhone/Android vertical, y el buscador de `/admin` fuerza `text-[14px]` en un `<input>` (provocando auto-zoom en Safari iOS). | Diseño adaptativo por puntos de ruptura: tarjetas apiladas (*Card-Stack*) con acciones táctiles grandes en `<640px`, rejilla de 2 columnas en iPad (`640px–1023px`), vista expandida en `>=1024px` y revisión global para que ningún `<input>/<select>/<textarea>` baje de `16px` en pantallas táctiles. |
| **7** | **Filtros Táctiles y Modo Oscuro en Móvil/Tablet** | `frontend/components/ScopeTabs.tsx`, `frontend/components/LocationFilter.tsx` | Píldoras de filtro de ciudad con altura `~24px` (`py-1 text-xs`, difícil de acertar con el pulgar) y colores claros fijos (`bg-gray-200`, `bg-gray-100`, `text-gray-900`) que rompen el contraste en Modo Oscuro en iPhone/Android/iPad. | Unificar tokens semánticos `var(--bg-subtle)` / `var(--text-primary)` compatibles con Light/Dark y garantizar área táctil mínima de `44px` en pestañas `España / Global` y chips de ubicación rápida. |
| **8** | **Colisión de Barras Flotantes Inferiores en Móvil** | `StickyMobileAd.tsx`, `CompareFloatingPill.tsx`, `CookieBanner.tsx` | Cuando coinciden el anuncio inferior móvil (`StickyMobileAd`) y la píldora flotante `Comparar ofertas` (`bottom-20`), se pisan el botón `✕` de cierre en pantallas de `375px`. | Coordinar desplazamiento vertical dinámico mediante variable CSS `--bottom-sticky-offset` (y ocultar `StickyMobileAd` mientras `CookieBanner` esté abierto o en vistas de comparación) para que ningún elemento tape controles táctiles. |

### 9.2 Diseño del Panel Privado `/admin/oficina` (Doble Vista Integrada)

Protegido bajo la sesión administrativa existente (`adminAuth.ts`, `robots: noindex, nofollow`) y alimentado en vivo desde MySQL mediante polling ligero / Server-Sent Events cada 5–10 segundos cuando la pestaña está abierta:

1. **Vista 1 — "Mando Operativo" (Predeterminada en iPhone y Móvil Android, disponible en todos):**
   - Cabecera de salud global (semáforo Web + MySQL + Redis + Último Backup R2 + Cuota IA del día `0,00 €`).
   - Tarjetas de los **8 agentes** con estado en vivo (`Trabajando`, `En espera`, `Modo silencioso`, `Pausado`, `Alerta`), nivel/XP, última ejecución y botones táctiles de `44px` (`Pausar/Reanudar`, `Ejecutar ahora`, `Ver últimos logs`).
   - Bandeja de **Cuarentena / Falsos Negativos** (ofertas gratuitas retenidas por `quality_gate` y PRs abiertas por `watchdog_maintainer`) para aprobar o descartar en 1 toque.
   - Resumen SEO del Blog (artículos autopublicados con su nota del Juez IA, impresiones GSC y próximas acciones del Podador).
2. **Vista 2 — "La Oficina Pixel-Art" Gamificada (Optimizada para Escritorio, iPad y Móvil Horizontal):**
   - Escena 2D ligera renderizada con CSS Sprites / HTML5 Canvas (cero motores pesados que penalicen el bundle público de Next.js; cargada con `next/dynamic` solo dentro de `/admin/oficina`).
   - **4 zonas temáticas en la planta de la oficina** (`Sala de Rastreo`, `Redacción SEO y Juez`, `Centro de Control SRE`, `Centralita de Mensajería`), con los **8 agentes pixel-art** sentados en sus escritorios:
     - Si `status = 'running'` → animación tecleando + bocadillo con `current_task` real (ej. *"Enriqueciendo 5 ofertas Python..."*).
     - Si `status = 'idle'` → tomando café / revisando pantallas.
     - En `20:00–12:00` para `messenger` → lámpara tenue de modo silencioso (`💤`).
     - Si `status = 'error'` → luz ámbar/roja parpadeante sobre su mesa.
   - Al tocar o hacer clic sobre cualquier personaje se despliega una hoja lateral (*drawer* táctil en iPad/móvil) con su ficha de nivel, barra de XP, historial `agent_runs` y controles rápidos.

---

## 10. Pilar 7 — Roadmap de Implementación Paso a Paso (Fases 1 a 4)

Cada fase es autocontenida, aporta valor inmediato en producción y tiene criterios estrictos de verificación antes de abrir la siguiente.

```mermaid
flowchart LR
    P1["Fase 1\nCerebro + Cimientos BD\n+ CI/CD + Backups R2"] --> P2["Fase 2\nNúcleo 0-Tokens 24/7\n+ Telegram (12-20h)\n+ Pulido iPhone/iPad/Android"]
    P2 --> P3["Fase 3\nIA 0,00 €: Enriquecedor,\nRedactor SEO, Juez IA\ny Podador Search Console"]
    P3 --> P4["Fase 4\nMantenimiento Modo B/A\n+ Panel /admin/oficina\n(Móvil + Pixel-Art)"]
```

---

### Fase 1: Saneamiento Operativo, Backups 3-2-1, CI/CD Autónomo y "Cerebro"

- **Objetivo:** Dejar la infraestructura limpia, documentada, respaldada fuera del servidor físico, autodesplegable sin portátil y con el modelo de datos listo.
- **Pasos en orden:**
  1. Crear el árbol completo de `docs/cerebro/` con la arquitectura real auditada, reglas de negocio/SEO, plantillas de *post-mortem*/ADR y actualizar `DEVELOPMENT_CONTEXT.md` como índice puente.
  2. Limpiar el estado Git de `/var/www/proyecto_empleo` en `ecosierraserver`, moviendo salidas dinámicas a `/var/lib/portal_empleo/runtime/` y ajustando `.gitignore`.
  3. Desactivar `.github/workflows/deploy_cpanel.yml`, reparar `.github/workflows/ci.yml` y configurar `.github/workflows/deploy_server.yml` con conexión Tailscale efímera, verificación `/api/health/deep` y **Auto-Rollback**.
  4. Reparar el bug de sintaxis en `scripts/backup_mysql.sh`, configurar cifrado `age`, retención local de 30 días en el NVMe de 1 TB y subida diaria automática con `rclone` a **Cloudflare R2** (`0,00 €`).
  5. Añadir en `backend/consolidate_production_schema.py` las 7 tablas nuevas (`agent_registry`, `agent_runs`, `agent_events`, `agent_daily_budgets`, `agent_content_drafts`, `blog_post_metrics_daily`, `blog_tombstones`), las columnas aditivas de `jobs`/`blog_posts` y el usuario MySQL de mínimo privilegio `portal_agents`.
- **Criterio de "Hecho" (Definition of Done):**
  - Un `git push` a `main` pasa CI en verde, se despliega solo en `ecosierraserver` y valida `/api/health/deep`.
  - Backup nocturno `.sql.gz.age` verificado tanto en local como en el bucket de Cloudflare R2.
  - Nuevas tablas creadas en producción sin afectar en nada al tráfico actual.

---

### Fase 2: Núcleo Determinista 24/7 (0 Tokens), Mensajero `12:00–20:00` y Pulido Multi-Dispositivo

- **Objetivo:** Poner en marcha la oficina 24/7 sin gastar un solo token de IA, eliminar los 4 fallos silenciosos actuales del cron y dejar el frontend impecable en iPhone, Android, iPad y tablets.
- **Pasos en orden:**
  1. Construir `backend/agents/` con `BaseAgentRunner` (locks con TTL, kill-switch `is_enabled`, captura de métricas/XP en `agent_runs`) y el demonio `portal-agents.service` en `systemd` (sustituyendo el antiguo cron único de las `07:00` de `run_all.py`).
  2. Migrar e integrar los 4 agentes deterministas (0 tokens):
     - **`scout` (Rastreo):** ejecución cada 4h con subprocesos por fuente, arreglando el timeout de Scrapy Tecnoempleo y publicando ofertas directo (`is_active = TRUE`).
     - **`freshness` (Frescura):** reescritura asíncrona (`httpx`/`asyncio`) eliminando el timeout actual, regla de 2 fallos `404/410` seguidos, expiración 45d y tombstones `301/410`.
     - **`watchdog` (Vigía base):** chequeos cada 15 min de web, BD, Redis, disco, R2 y schemas SEO.
     - **`messenger` (Mensajero):** bot Telegram Admin con **ventana activa `12:00–20:00` y modo silencioso `20:00–12:00`**, Parte Diario a las `13:00`, comandos `/status`, `/pause`, `/resume`, `/run`, y ejecución ordenada de canales activos (**Telegram público + Email reparando `send_reactivation.py` + OneSignal**), dejando los demás bots sociales encapsulados en modo apagado.
  3. Ejecutar el **Sprint Multi-Dispositivo (los 8 puntos de la Sección 9.1)** en `frontend/` + endpoint local `/api/internal/revalidate` y filtro limpio `moderation_status` en `/admin`:
     - Safe-areas de Notch/Dynamic Island en `Header.tsx` y coordinación de barras flotantes inferiores (`StickyMobileAd` + `CompareFloatingPill`).
     - Iconos PWA completos (`192`, `512`, `maskable`, `apple-touch-icon`) + página `/app/offline/page.tsx`.
     - Navegación completa de 12 ítems de Recursos en móvil/iPad vertical + Mega-Menú compatible con toque en iPad horizontal (`>=1024px`).
     - Bloqueo limpio de scroll en Safari iOS, filtros táctiles `>=44px` con soporte Dark Mode (`ScopeTabs`, `LocationFilter`), inputs `>=16px` en `/admin` y mejoras táctiles en `Search.tsx` (`#search-q`, `enterKeyHint`, botón `✕`).
- **Criterio de "Hecho":**
  - Cero timeouts en `scout` y `freshness` durante 72 horas seguidas; recepción puntual del Parte Diario entre las `12:00` y `20:00` y silencio absoluto nocturno.
  - Verificación visual y táctil superada en viewports de iPhone (`375px`/`390px`/`430px` vertical y horizontal), Android (`360px`/`412px`), iPad (`768px`/`820px` vertical y `1024px`/`1180px` horizontal) y PWA instalable sin errores.

---

### Fase 3: Capa de Inteligencia `0,00 €` (Enriquecedor, Redactor SEO, Validador IA y Podador con Search Console)

- **Objetivo:** Multiplicar la calidad de datos de las ofertas, automatizar la moderación con red anti-falsos-negativos y arrancar la maquinaria SEO autónoma guiada por datos reales de Google.
- **Pasos en orden:**
  1. Implementar `FreeLLMRouter` con SDK vigente `google-genai >= 3.5.0` (`gemini-4-hydrogen`, `gemini-3.8-flash` / `gemini-3.5-flash-lite`, `gemini-decision-1`, `gemma-4-31b-it`) + Groq/OpenRouter Free Tier y control duro en `agent_daily_budgets`.
  2. Activar **`enricher` (Enriquecedor)** en lotes de 5 ofertas tras cada `scout` + actualización automática de `seo_category_metrics`.
  3. Añadir contador ligero de lecturas reales y clics a ofertas en `/blog/[slug]` y `/noticias/[slug]` (sin cookies ni PII), soporte de `blog_tombstones` (`301`/`410`) en Next.js y conector de solo lectura con **Google Search Console API**.
  4. Activar **`seo_writer` (Redactor de Actualidad y Guías SEO)** al ritmo óptimo de Etapa 1 (4 piezas/semana con datos reales de BD + Search Grounding).
  5. Activar **`quality_gate` (Validador / Juez IA con `gemini-decision-1`)** para:
     - Autopublicar artículos que obtengan **>= 85/100** tras pasar las reglas deterministas.
     - Autopublicar directamente ofertas gratuitas legítimas de `/publicar-oferta` y desviar las rechazadas/dudosas a `flagged_ai` con aviso en Telegram (botones `[✅ Aprobar igualmente]` / `[🗑️ Descartar]`).
  6. Activar **`blog_pruner` (Podador Adaptativo en Etapa 1)** protegiendo artículos fundacionales y páginas con impresiones en Search Console, podando solo el contenido objetivamente muerto tras su ventana de maduración y vigilando hitos de tráfico para avisar en Telegram.
- **Criterio de "Hecho":**
  - > 95 % de ofertas nuevas con `skills_json`, `work_mode` y `seniority_level` informados; coste acumulado en APIs = `0,00 €`.
  - Primeros artículos autopublicados tras superar `>= 85/100` en `quality_gate`, sincronización de Search Console operativa y flujo de cuarentena de ofertas gratuitas probado de extremo a extremo.

---

### Fase 4: Agente de Mantenimiento Híbrido (Modo B / Modo A) y Panel `/admin/oficina` (Móvil + Pixel-Art)

- **Objetivo:** Cerrar el círculo con capacidad de autoreparación segura, conexión directa de incidencias con Antigravity vía Pull Requests y el panel visual completo para cualquier dispositivo.
- **Pasos en orden:**
  1. Ampliar `watchdog` a **`watchdog_maintainer`**:
     - Implementar el sandbox de **Modo B** (exclusivo para `backend/scrapers/*`, con `--dry-run` sin BD, ejecución de `pytest` y auto-rollback si falla la corrida siguiente).
     - Implementar el generador forense de **Modo A** (creación de rama `autofix/*`, borrador de *post-mortem* en `docs/cerebro/04_MEMORIA_OPERATIVA/post_mortems/` y apertura automática de Pull Request mediante token GitHub Fine-Grained restringido).
  2. Construir `/admin/oficina` en Next.js (100 % responsive para iPhone, Android, iPad y Escritorio) con selector instantáneo entre:
     - **Vista Operativa Táctil** (control en 1 toque de agentes, logs, presupuestos, métricas GSC y bandeja de falsos negativos).
     - **Vista "La Oficina Pixel-Art"** (los 8 agentes animados en tiempo real según su estado en `agent_registry`, zonas de trabajo, bocadillos de tarea activa, niveles y XP).
- **Criterio de "Hecho":**
  - Simulación controlada de fallo en un scraper: verificación de `--dry-run` en Modo B y de creación limpia de Pull Request en Modo A leída desde Antigravity.
  - Panel `/admin/oficina` funcionando con fluidez a 60 fps tanto en iPhone/Android/iPad como en escritorio, sin impactar en un solo kilobyte el peso de las páginas públicas de `portalempleoit.com`.

---

## 📎 Anexo Rápido: Variables Nuevas Requeridas Antes de Iniciar Ejecución (Todas Gratuitas `0,00 €`)

| Variable / Recurso | Dónde se configura | Coste | Propósito |
| :--- | :--- | :---: | :--- |
| `GEMINI_API_KEY` *(AI Studio Free Tier)* | `ecosierraserver` (`backend/.env`) | **0,00 €** | `gemini-4-hydrogen`, `gemini-3.5-flash-lite`, `gemini-decision-1` y Search Grounding. |
| `GROQ_API_KEY` *(Groq Cloud Free Tier)* | `ecosierraserver` (`backend/.env`) | **0,00 €** | Velocidad instantánea en `enricher` (`Llama 3.3 70B` / `Qwen 3 32B`) y respaldo cruzado. |
| `OPENROUTER_API_KEY` *(Opcional, modelos `:free`)* | `ecosierraserver` (`backend/.env`) | **0,00 €** | Tercer escalón de emergencia si se saturan cuotas diarias primarias. |
| Permiso Lectura en **Search Console** | Añadir el `client_email` de tu actual `GOOGLE_INDEXING_CREDENTIALS` en GSC | **0,00 €** | Alimentar `blog_pruner` y `seo_writer` con clics, impresiones y posiciones reales de Google. |
| Bucket **Cloudflare R2** + `BACKUP_AGE_RECIPIENT` | Panel Cloudflare (Free 10 GB) + `ecosierraserver` | **0,00 €** | Copia de seguridad externa diaria cifrada con `age` fuera del SSD físico. |
| `TAILSCALE_OAUTH_*` + `GITHUB_AUTOFIX_PAT` | GitHub Secrets + `ecosierraserver` | **0,00 €** | Autodespliegue con Auto-Rollback sin portátil y apertura de PRs seguras en Modo A. |
