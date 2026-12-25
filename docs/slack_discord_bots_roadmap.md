# Hoja de Ruta de Integración: Bots de Slack y Discord (`portal-agents` + `SocialChannelAdapter`)

Esta documentación técnica describe la arquitectura vigente para añadir en el futuro difusión opcional a Slack y Discord dentro de `ecosierraserver`, respetando las reglas innegociables de `AGENTS.md` (coste `0,00 €`, cero PII, anti-SSRF/TDM fail-closed, exclusión de `Remotive` y estado inicial apagado).

---

## 1. Arquitectura Real en Producción (`ecosierraserver`)

Las integraciones sociales opcionales **no** se ejecutan mediante cPanel ni scripts sueltos en `backend/run_all.py`. Viven como adaptadores desacoplados dentro de [`backend/agents/messenger.py`](../backend/agents/messenger.py) (`OPTIONAL_SOCIAL_ADAPTERS`), disparados por `AgentOrchestrator` bajo **`portal-agents.service`**.

```mermaid
graph TD
    Orch[AgentOrchestrator - portal-agents.service] -->|Schedule / evento scout| Msg[MessengerAgent - backend/agents/messenger.py]
    Msg -->|Lee ofertas elegibles MySQL 8| DB[(MySQL 8 - jobs)]
    Msg -->|Excluye Remotive/WorkingNomads + sin PII| Filter[Filtro Legal y Editorial]
    Filter --> Registry[OPTIONAL_SOCIAL_ADAPTERS]
    Registry -->|is_enabled=False por defecto| Slack[SocialChannelAdapter 'slack']
    Registry -->|is_enabled=False por defecto| Discord[SocialChannelAdapter 'discord']
    Slack -->|is_safe_public_url + redact_secrets| SlackAPI[Slack Incoming Webhook]
    Discord -->|is_safe_public_url + redact_secrets| DiscordAPI[Discord Channel Webhook]
```

---

## 2. Requisitos Obligatorios Antes de Activar

1. **Estado inicial apagado (`is_enabled=False`):**
   - Registrar ambos canales como `SocialChannelAdapter("slack", ..., is_enabled=False)` y `SocialChannelAdapter("discord", ..., is_enabled=False)` en `OPTIONAL_SOCIAL_ADAPTERS` (`backend/agents/messenger.py`).
   - Solo habilitar cuando existan webhooks válidos en `/etc/proyecto_empleo_agents.env` y flag explícito de entorno.
2. **Cumplimiento legal y de fuentes:**
   - **Excluir `Remotive`** de cualquier envío a canales externos (política legal `5335770`).
   - **Excluir `WorkingNomads`** (ingesta retirada `687e031`).
   - Filtrar exclusivamente `is_active = 1 AND moderation_status IN ('auto_scraper', 'auto_approved_ai', 'auto_paid', 'manual_admin')`.
3. **Seguridad de red y secretos:**
   - Validar toda URL de webhook con `logic.ssrf.is_safe_public_url()` (y `safe_http_post` / `follow_redirects=False`).
   - Aplicar `logic.privacy.redact_secrets()` en cualquier log o evento de error para nunca exponer el token del webhook ni en `agent_events` ni en Telegram Admin.
4. **Cero PII y runtime limpio:**
   - Cero envío de emails, IPs, IDs de usuario o tokens.
   - Cualquier estado/caché de idempotencia debe vivir en MySQL/Redis o `PORTAL_RUNTIME_DIR` (`/var/lib/portal_empleo/runtime/`), nunca en `/var/www/proyecto_empleo`.

---

## 3. Payloads Recomendados (Block Kit y Rich Embed)

### Slack (`Block Kit`)
```json
{
  "blocks": [
    {
      "type": "section",
      "text": {
        "type": "mrkdwn",
        "text": "*Senior Backend Developer (Go / Kubernetes)* en *Acme Corp*\nRemoto (España) | 60.000€ - 75.000€"
      }
    },
    {
      "type": "actions",
      "elements": [
        {
          "type": "button",
          "text": { "type": "plain_text", "text": "Ver oferta" },
          "url": "https://portalempleoit.com/job/senior-backend-developer?utm_source=slack&utm_medium=social"
        }
      ]
    }
  ]
}
```

### Discord (`Rich Embeds`, máx. 10 por POST)
```json
{
  "username": "Portal Empleo IT",
  "embeds": [
    {
      "title": "React Frontend Developer (Remoto)",
      "url": "https://portalempleoit.com/job/react-frontend-developer?utm_source=discord&utm_medium=social",
      "color": 5198940,
      "fields": [
        { "name": "Empresa", "value": "Acme Corp", "inline": true },
        { "name": "Ubicación", "value": "Remoto (España)", "inline": true },
        { "name": "Salario", "value": "35.000€ - 42.000€", "inline": true }
      ]
    }
  ]
}
```

---

## 4. Pasos de Implementación Futura

1. Añadir `SLACK_WEBHOOK_GENERAL` y `DISCORD_WEBHOOK_GENERAL` en `/etc/proyecto_empleo_agents.env` (nunca en el repositorio).
2. Implementar los handlers `send_slack_digest` y `send_discord_digest` reusando `logic.ssrf`, `logic.privacy.redact_secrets` y el filtro de fuentes (`source_key NOT IN ('remotive', 'workingnomads')`).
3. Conectarlos a `OPTIONAL_SOCIAL_ADAPTERS` en `backend/agents/messenger.py` manteniendo `is_enabled=False` hasta validación manual en staging/producción.
4. Añadir tests unitarios que verifiquen: exclusión de `Remotive`, bloqueo SSRF, redacción de webhook token en excepciones y comportamiento no-op cuando `is_enabled=False`.
