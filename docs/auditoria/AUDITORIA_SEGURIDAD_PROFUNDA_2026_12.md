# Auditoría de Seguridad Profunda e Integral — Portal Trabajo IT (`portalempleoit.com`)

- **Fecha:** 2026-12-04
- **Estado:** Solo documentación y plan de remediación (cero cambios aplicados en código o servidor)
- **Alcance auditado:**
  1. **Servidor de producción en vivo (`ecosierraserver`):** red y puertos (`ss -tulpn`), firewall (`UFW`/`iptables`), `sshd`, `sudoers`, `crontab` de `root`, Nginx (`/etc/nginx/sites-available/proyecto_empleo` y `/etc/nginx/nginx.conf`), `cloudflared`, `PM2`, unidades `systemd`, `MySQL 8` (permisos/grants y variables), `Redis 7`, permisos de archivos/logs y presencia de variables de entorno (sin exponer valores secretos).
  2. **Frontend Next.js 15:** `frontend/middleware.ts`, `frontend/next.config.ts`, `frontend/app/layout.tsx`, `frontend/public/sw.js`, las 39 rutas API bajo `frontend/app/api/**`, `frontend/app/actions.ts`, páginas administrativas `/admin/*`, y librerías/componentes bajo `frontend/lib/**` y `frontend/components/**`.
  3. **Backend Python, Oficina Autónoma de Agentes 24/7, Scripts, Legado y CI/CD:** `backend/agents/**`, `backend/logic/**`, `backend/scrapers/**`, `scripts/**`, `db_proxy.php` y `.github/workflows/**`.

---

## Resumen Ejecutivo por Severidad y Bloque

| Bloque | Ámbito | Críticas | Altas | Medias | Bajas / Endurecimiento | Total |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **A** | Infraestructura, Red, SSH, Sudoers, Systemd, Nginx, BD y Permisos (`ecosierraserver`) | 3 | 5 | 4 | 3 | **15** |
| **B** | Secretos, Autenticación Admin/2FA, Sesiones de Usuario y Rate Limiting | 1 | 5 | 7 | 2 | **15** |
| **C** | Endpoints API, Server Actions, Webhooks Financieros, IDOR, Lógica de Negocio y RGPD | 1 | 4 | 8 | 4 | **17** |
| **D** | XSS, Sanitización HTML/JSON-LD/SVG, CSRF, Open Redirect, SSRF Frontend y CSP | 0 | 4 | 6 | 3 | **13** |
| **E** | Oficina Autónoma de Agentes 24/7, Sandbox IA, Scrapers, Secretos y CI/CD | 1 | 4 | 6 | 1 | **12** |
| **Total** | **Superficie completa (`ecosierraserver` + repo)** | **6** | **22** | **31** | **13** | **72** |

---

## BLOQUE A — Infraestructura, Red, SSH, Sudoers, Systemd, Nginx, Base de Datos y Permisos en `ecosierraserver`

### SEC-2026-001 — Escalada directa a `root` sin contraseña desde el usuario de aplicación (`ecosierra`)
- **Severidad:** Crítica
- **Componente / Ubicación:** `/etc/sudoers.d/ecosierra` (`ecosierra ALL=(ALL) NOPASSWD:ALL`), compartido con PM2 (`portal-trabajo`) y `portal-agents.service` (`User=ecosierra`).
- **Descripción técnica e impacto:** Tanto el servidor web Next.js como el orquestador Python 24/7 (que procesa entradas externas, respuestas de LLMs y ejecuta parches en scrapers) corren bajo el usuario `ecosierra`, el cual posee privilegios `sudo` totales sin contraseña. Cualquier ejecución de código arbitrario en la web o en los agentes equivale instantáneamente a compromiso `root` completo del servidor.
- **Cómo solucionarlo (paso a paso):**
  1. Crear usuarios de sistema dedicados sin login interactivo ni privilegios `sudo`, separados por dominio de confianza: `portal-web` (para PM2/Next.js) y `portal-agents` (para `portal-agents.service`), dejando `ecosierra` únicamente para administración humana y despliegue.
  2. Ajustar propietarios y ACLs para que cada servicio solo pueda leer su propio `.env` (`frontend/.env.local` legible por `portal-web`; `backend/.env` y `/etc/proyecto_empleo/agents_db.env` legibles por `portal-agents`).
  3. Restringir `/etc/sudoers.d/ecosierra` exclusivamente a los comandos exactos requeridos por `.github/workflows/deploy_server.yml` (`/usr/bin/systemctl restart portal-agents.service`, `/usr/bin/systemctl status portal-agents.service`), validando la sintaxis con `visudo -cf` antes de retirar `NOPASSWD:ALL`.

### SEC-2026-002 — `crontab` de `root` ejecutando un script propiedad de `ecosierra`
- **Severidad:** Crítica
- **Componente / Ubicación:** `crontab` de `root` (`0 3 * * * /var/www/proyecto_empleo/scripts/backup_mysql.sh >> /var/log/backup_mysql.log 2>&1`) y `/var/www/proyecto_empleo/scripts/backup_mysql.sh` (`-rwxr-xr-x ecosierra:ecosierra`).
- **Descripción técnica e impacto:** Incluso tras retirar `NOPASSWD:ALL` en `sudoers`, cualquier proceso ejecutándose como `ecosierra` puede modificar `/var/www/proyecto_empleo/scripts/backup_mysql.sh` (o sustituir cualquier directorio padre bajo `/var/www/proyecto_empleo/scripts`) y obtener ejecución como `root` a las 03:00 AM en la siguiente ejecución programada.
- **Cómo solucionarlo (paso a paso):**
  1. Instalar el script de copias de seguridad en `/usr/local/sbin/portal-backup-mysql.sh` con propietario `root:root` y permisos `0700` (sincronizado explícitamente en despliegues revisados cuando proceda).
  2. Asegurar que `/etc/proyecto_empleo/backup.env`, `backup.my.cnf` y `rclone.conf` tengan propietario `root:root` y permisos `0600`.
  3. Actualizar el `crontab` de `root` (o sustituirlo por un `systemd timer` endurecido) para invocar exclusivamente `/usr/local/sbin/portal-backup-mysql.sh`.

### SEC-2026-003 — Exposición directa de puertos `*:3000`, `80/tcp` y `443/tcp` en `UFW` evadiendo Cloudflare
- **Severidad:** Crítica
- **Componente / Ubicación:** `ss -tulpn` (`next-server` escuchando en `*:3000`, Nginx en `0.0.0.0:80` y `[::]:80`) y reglas `UFW` (`3000/tcp ALLOW IN Anywhere`, `80/tcp ALLOW IN Anywhere`, `443/tcp ALLOW IN Anywhere` tanto en IPv4 como en IPv6).
- **Descripción técnica e impacto:** El tráfico legítimo público entra por `cloudflared.service` hacia loopback (`127.0.0.1`). Exponer `3000/tcp` y `80/tcp` en todas las interfaces permite a cualquier atacante en la red local o desde Internet (si el router redirige puertos o ante cualquier regla de NAT) conectarse directamente a Next.js o Nginx saltándose Cloudflare WAF/DDoS/Turnstile y falsificando cabeceras `CF-Connecting-IP`, `X-Forwarded-For` y `Host`.
- **Cómo solucionarlo (paso a paso):**
  1. Configurar PM2 (`portal-trabajo`) para que Next.js escuche exclusivamente en loopback (`HOSTNAME=127.0.0.1 next start -H 127.0.0.1 -p 3000`).
  2. Configurar Nginx (`/etc/nginx/sites-available/proyecto_empleo`) para que escuche únicamente en `127.0.0.1:80` (y opcionalmente en la interfaz privada Tailscale `100.121.196.18:80` si se requiere inspección administrativa privada).
  3. Eliminar en `UFW` las reglas abiertas `3000/tcp ALLOW IN Anywhere`, `80/tcp ALLOW IN Anywhere` y `443/tcp ALLOW IN Anywhere` (IPv4 e IPv6), manteniendo el acceso público exclusivamente mediante el túnel saliente de `cloudflared`.

### SEC-2026-004 — SSH expuesto en `0.0.0.0:22` con autenticación por contraseña activa y `fail2ban` inactivo
- **Severidad:** Alta
- **Componente / Ubicación:** `/etc/ssh/sshd_config` (`port 22`, `passwordauthentication yes`, `x11forwarding yes`, `maxauthtries 6`), `UFW` (`22/tcp ALLOW IN Anywhere`) y servicio `fail2ban` (`inactive`).
- **Descripción técnica e impacto:** Permite intentos ilimitados de fuerza bruta por contraseña contra cuentas del sistema sin bloqueo dinámico de IPs (`fail2ban` apagado) y expone superficie SSH innecesaria en `0.0.0.0:22` existiendo ya conectividad administrativa cifrada por Tailscale (`tailscale0`).
- **Cómo solucionarlo (paso a paso):**
  1. Verificar previamente el acceso por clave pública SSH o Tailscale SSH en una segunda sesión activa antes de aplicar cambios (para evitar pérdida de acceso).
  2. Crear `/etc/ssh/sshd_config.d/99-hardening.conf` con `PasswordAuthentication no`, `KbdInteractiveAuthentication no`, `PermitRootLogin no`, `X11Forwarding no`, `MaxAuthTries 3` y `AllowUsers ecosierra`.
  3. Restringir SSH en `UFW` exclusivamente a la interfaz `tailscale0` (y opcionalmente la subred LAN local de emergencia si fuera necesario), eliminando `22/tcp ALLOW IN Anywhere`.
  4. Configurar y habilitar `fail2ban` (`systemctl enable --now fail2ban`) con jail `sshd` activa.

### SEC-2026-005 — Desconfiguración de IP real, `Host` comodín y `X-Forwarded-Proto` en Nginx
- **Severidad:** Alta
- **Componente / Ubicación:** `/etc/nginx/sites-available/proyecto_empleo` (`server_name portalempleoit.com www.portalempleoit.com _;`, `proxy_set_header Host $host;`, `proxy_set_header X-Forwarded-Proto $scheme;`, sin `real_ip_header`).
- **Descripción técnica e impacto:**
  1. Sin `set_real_ip_from 127.0.0.1` + `real_ip_header CF-Connecting-IP`, Nginx registra `127.0.0.1` como `$remote_addr` para todas las visitas en `/var/log/nginx/access.log` (impidiendo auditoría forense y degradando el cálculo de visitantes únicos en `metrics_rollup.py`) y pasa a Next.js un `X-Real-IP` no verificado si entra tráfico fuera de `cloudflared`.
  2. `server_name ... _;` acepta y reenvía cabeceras `Host` arbitrarias a Next.js (superficie de *Host Header Injection* / envenenamiento de enlaces de redirección).
  3. `$scheme` vale `http` en el tramo local entre `cloudflared` y Nginx, sobrescribiendo el `X-Forwarded-Proto: https` original de Cloudflare.
- **Cómo solucionarlo (paso a paso):**
  1. Añadir un bloque `server` por defecto que rechace cualquier `Host` distinto de `portalempleoit.com` y `www.portalempleoit.com` con `return 444;`.
  2. Vincular el bloque principal solo a `127.0.0.1:80` y configurar `set_real_ip_from 127.0.0.1; real_ip_header CF-Connecting-IP; real_ip_recursive on;`.
  3. Reenviar `proxy_set_header Host $host;` (ya validado por `server_name` exacto) y preservar `proxy_set_header X-Forwarded-Proto https;` (o el valor verificado de `$http_x_forwarded_proto` con fallback `https`).

### SEC-2026-006 — Sobreprivilegio del usuario MySQL de la web (`portal_user@localhost`)
- **Severidad:** Alta
- **Componente / Ubicación:** MySQL (`SHOW GRANTS FOR 'portal_user'@'localhost'` -> `GRANT PROCESS ON *.*` y `GRANT ALL PRIVILEGES ON portal_empleo.*`) y [least_privilege_users.sql](file:///home/raul/proyecto_empleo/backend/sql/least_privilege_users.sql).
- **Descripción técnica e impacto:** En producción, Next.js no realiza migraciones de esquema (`consolidate_production_schema.py` corre aparte en despliegue), pero `portal_user` posee privilegios destructivos (`DROP`, `TRUNCATE`, `ALTER`, `CREATE`) sobre toda la base de datos y permiso de `DELETE`/`UPDATE` sobre registros de auditoría inmutables (`consent_audit_log`, `admin_audit_logs`, `payments_ledger`), además de `PROCESS` global (que permite inspeccionar consultas activas de otros usuarios MySQL).
- **Cómo solucionarlo (paso a paso):**
  1. Crear un usuario dedicado `portal_migrator@localhost` para ejecutar exclusivamente `consolidate_production_schema.py` durante los despliegues.
  2. Consolidar los `CREATE TABLE IF NOT EXISTS` en caliente de `adminAuth.ts`, `userAuth.ts` y `actions.ts` dentro de `backend/consolidate_production_schema.py` para que el runtime web no necesite privilegios DDL.
  3. Reemplazar `ALL PRIVILEGES ON portal_empleo.*` de `portal_user` por privilegios DML por tabla (`SELECT, INSERT, UPDATE, DELETE` en tablas operativas y **solo `SELECT, INSERT`** —modo append-only sin `UPDATE` ni `DELETE`— sobre `consent_audit_log`, `admin_audit_logs` y `payments_ledger`), revocando `PROCESS ON *.*`.

### SEC-2026-007 — Exposición de credenciales `portal_user` en `backend/.env` accesible por `portal-agents.service`
- **Severidad:** Alta
- **Componente / Ubicación:** `/var/www/proyecto_empleo/backend/.env` (`MYSQL_USER`, `MYSQL_PASSWORD`, `DATABASE_URL` de `portal_user`) y [db.py](file:///home/raul/proyecto_empleo/backend/agents/db.py#L17-L19).
- **Descripción técnica e impacto:** Aunque los agentes se conectan usando el usuario restringido `portal_agents` mediante `/etc/proyecto_empleo/agents_db.env`, `load_agent_environment()` carga primero `backend/.env` en `os.environ`. Como resultado, la contraseña y URI de conexión de `portal_user` (con `ALL PRIVILEGES`) quedan cargadas en el entorno del proceso de agentes y expuestas a sus subprocesos hijos (como los scripts de canales y el sandbox Modo B).
- **Cómo solucionarlo (paso a paso):**
  1. Retirar `MYSQL_USER`, `MYSQL_PASSWORD` y `DATABASE_URL` pertenecientes a `portal_user` de `/var/www/proyecto_empleo/backend/.env`.
  2. Almacenar las credenciales de migración (`portal_migrator`) en un fichero separado `/etc/proyecto_empleo/migrator_db.env` (`0600`) legible solo por el usuario de despliegue/migración.
  3. Asegurar que `portal-agents.service` únicamente pueda leer `/etc/proyecto_empleo/agents_db.env` y las claves necesarias para su operación autónoma.

### SEC-2026-008 — Redis en loopback sin contraseña (`requirepass`) ni desactivación de comandos peligrosos
- **Severidad:** Media
- **Componente / Ubicación:** `/etc/redis/redis.conf` (`bind 127.0.0.1 -::1`, sin `requirepass` ni reglas ACL).
- **Descripción técnica e impacto:** Cualquier proceso local en el servidor (incluidos subprocesos de scrapers o un eventual SSRF capaz de hablar protocolo de texto hacia `127.0.0.1:6379`) puede leer o eliminar contadores `ratelimit:*` y retos `admin:2fa:*` mediante `FLUSHALL`/`DEL`, o abusar de `CONFIG SET`.
- **Cómo solucionarlo (paso a paso):**
  1. Generar una contraseña aleatoria de 64 caracteres y configurarla en `/etc/redis/redis.conf` mediante `requirepass` (o configurar una ACL Redis 7 específica para la web restringida a `+@string +@hash +@connection -@admin -@dangerous`).
  2. Renombrar o deshabilitar explícitamente comandos administrativos peligrosos (`FLUSHALL`, `FLUSHDB`, `CONFIG`, `DEBUG`, `REPLICAOF`, `SAVE`, `BGSAVE`).
  3. Actualizar `REDIS_URL=redis://:<password>@127.0.0.1:6379` en `/var/www/proyecto_empleo/frontend/.env.local` y reiniciar Redis y PM2.

### SEC-2026-009 — Ausencia de sandboxing `systemd` en `portal-agents.service` y ejecución como `root` de `cloudflared.service`
- **Severidad:** Media
- **Componente / Ubicación:** `/etc/systemd/system/portal-agents.service` (`scripts/systemd/portal-agents.service`) y `/etc/systemd/system/cloudflared.service`.
- **Descripción técnica e impacto:** Ninguna de las dos unidades aplica directivas de confinamiento de kernel de `systemd`. Si un agente autónomo o el demonio `cloudflared` sufre una vulnerabilidad de ejecución o lectura arbitraria, tiene visibilidad innecesaria de `/home`, `/etc`, `/proc` y el sistema de archivos raíz.
- **Cómo solucionarlo (paso a paso):**
  1. Añadir en `portal-agents.service`: `NoNewPrivileges=true`, `PrivateTmp=true`, `ProtectSystem=strict`, `ProtectHome=true`, `ProtectKernelTunables=true`, `ProtectControlGroups=true`, `RestrictSUIDSGID=true`, `UMask=0077` y `ReadWritePaths=/var/lib/portal_empleo/runtime /var/log/portal_empleo /var/www/proyecto_empleo/backend/scrapers`.
  2. Crear usuario sin privilegios `cloudflared`, asignar `/etc/cloudflared/token` con `chown cloudflared:cloudflared` y modo `0400`, y configurar `User=cloudflared`, `Group=cloudflared` y `NoNewPrivileges=true` en `cloudflared.service`.

### SEC-2026-010 — Permisos `0755`/`0644` legibles globalmente en `runtime/` y logs sin `logrotate`
- **Severidad:** Media
- **Componente / Ubicación:** `/var/lib/portal_empleo/runtime/{forensics,metrics,marketing,press_releases}` (`drwxr-xr-x`), `/var/log/portal_empleo/portal-agents.log` (`-rw-r--r--`) y `/var/log/backup_mysql.log` (`-rw-r--r--`).
- **Descripción técnica e impacto:** Cualquier usuario o proceso local en el host puede leer volcados forenses, snapshots financieros (`latest_summary.json` con ingresos netos) y logs de agentes o copias de seguridad; adicionalmente, la ausencia de rotación automática de logs para `portal-agents.log` y `backup_mysql.log` puede saturar el almacenamiento NVMe a largo plazo.
- **Cómo solucionarlo (paso a paso):**
  1. Aplicar permisos restrictivos: `chmod 750 /var/lib/portal_empleo /var/lib/portal_empleo/runtime /var/log/portal_empleo` y `chmod -R u=rwX,g=rX,o= /var/lib/portal_empleo/runtime`.
  2. Mover `/var/log/backup_mysql.log` a `/var/log/portal_empleo/backup_mysql.log` con permisos `0600` y fijar `UMask=0077` en `portal-agents.service`.
  3. Crear `/etc/logrotate.d/portal_empleo` con rotación semanal, compresión (`compress`), retención de 8 semanas y `create 0640`.

### SEC-2026-011 — `client_max_body_size 10M` y ausencia de timeouts HTTP en Nginx
- **Severidad:** Media
- **Componente / Ubicación:** `/etc/nginx/sites-available/proyecto_empleo:6`.
- **Descripción técnica e impacto:** Ningún endpoint público del portal recibe subida de ficheros binarios (todos consumen JSON o formularios de texto < 128 KB). Permitir cuerpos de 10 MB sin límites temporales (`client_body_timeout`, `client_header_timeout`, `proxy_read_timeout`) facilita ataques *Slowloris* o de agotamiento de RAM sobre el `i3-7100`.
- **Cómo solucionarlo (paso a paso):**
  1. Reducir `client_max_body_size 256k;` (manteniendo `1m` solo en un `location = /api/webhooks/stripe` específico si la carga útil de Stripe creciera).
  2. Configurar timeouts explícitos en el bloque `server`: `client_body_timeout 10s;`, `client_header_timeout 10s;`, `keepalive_timeout 30s;`, `send_timeout 15s;`, `proxy_connect_timeout 5s;`, `proxy_read_timeout 30s;`.

### SEC-2026-012 — Divulgación de versión y compilación de Nginx (`server_tokens build`)
- **Severidad:** Baja / Endurecimiento
- **Componente / Ubicación:** `/etc/nginx/nginx.conf:22`.
- **Descripción técnica e impacto:** Expone la versión exacta de paquete Ubuntu y Nginx en la cabecera HTTP `Server` y en páginas de error HTML predeterminadas, facilitando la correlación con CVEs en escaneos automatizados.
- **Cómo solucionarlo (paso a paso):**
  1. Cambiar `server_tokens build;` por `server_tokens off;` en `/etc/nginx/nginx.conf`.
  2. Validar con `nginx -t` y recargar el servicio.

### SEC-2026-013 — Servicios innecesarios `xrdp` (`*:3389`) y `avahi-daemon` (`*:5353`) activos en servidor de producción
- **Severidad:** Baja / Endurecimiento
- **Componente / Ubicación:** `ss -tulpn` (`xrdp` en `*:3389` permitido en `UFW` desde `192.168.1.164`, y `avahi-daemon` en `0.0.0.0:5353` / `[::]:5353`).
- **Descripción técnica e impacto:** Amplían la superficie de ataque en la red local (exposición mDNS/DNS-SD de hostnames y servicios vía Avahi y riesgo de vulnerabilidades en sesión remota RDP si alguien comparte la subred LAN).
- **Cómo solucionarlo (paso a paso):**
  1. Si no son estrictamente necesarios para la administración física/local del servidor, detener y deshabilitar ambos servicios (`systemctl disable --now xrdp avahi-daemon.socket avahi-daemon.service`) y eliminar la regla `3389/tcp` en `UFW`.
  2. En caso de requerir escritorio remoto puntualmente, vincular `xrdp` únicamente a `127.0.0.1` o a la IP Tailscale mediante túnel SSH/Tailscale.

### SEC-2026-014 — `DB_SSL_REJECT_UNAUTHORIZED=false` en producción
- **Severidad:** Baja / Endurecimiento
- **Componente / Ubicación:** `/var/www/proyecto_empleo/frontend/.env.local`, `/var/www/proyecto_empleo/backend/.env` y [db.ts](file:///home/raul/proyecto_empleo/frontend/lib/db.ts#L89-L91).
- **Descripción técnica e impacto:** En `localhost`/`127.0.0.1` el tráfico no sale a la red, pero deshabilita la verificación de autenticidad del certificado TLS de MySQL si en algún momento se apuntase a un host remoto.
- **Cómo solucionarlo (paso a paso):**
  1. Usar socket Unix local (`/var/run/mysqld/mysqld.sock`) para las conexiones locales cuando no haya salto de red, o configurar el certificado CA local de MySQL (`/var/lib/mysql/ca.pem`) y activar `DB_SSL_REJECT_UNAUTHORIZED=true`.

### SEC-2026-063 — Hosting legado PHP activo, exposición DNS de IP origen, DMARC en `quarantine` y `RESEND_API_KEY` ausente en frontend
- **Severidad:** Alta
- **Componente / Ubicación:** DNS público (`portalempleoit.com`, `mail.portalempleoit.com`, `_dc-mx.44faa468d355.portalempleoit.com`), endpoint legado `https://mail.portalempleoit.com/db_proxy.php`, registro TXT `_dmarc` y `frontend/.env.local`.
- **Descripción técnica e impacto:**
  1. El subdominio `mail.portalempleoit.com` sigue sirviendo `db_proxy.php` en hosting compartido legado (`HTTP 403`, cabecera `x-powered-by: PHP/8.1.34`), mientras el registro `_dc-mx.44faa468d355.portalempleoit.com` expone la IP del antiguo servidor Raiola.
  2. La política DMARC está en `p=quarantine; sp=quarantine`, por lo que correos suplantados aún pueden entregarse en spam en vez de rechazarse en origen.
  3. En `frontend/.env.local` falta `RESEND_API_KEY`, lo que provoca fallos silenciosos (`200 OK` sin envío real de email) en [forgot-password/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/forgot-password/route.ts), [unsubscribe/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/unsubscribe/route.ts), [subscribe/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/subscribe/route.ts), [webhooks/stripe/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/webhooks/stripe/route.ts) y [actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts).
- **Cómo solucionarlo (paso a paso):**
  1. Retirar `db_proxy.php` y deshabilitar cualquier servicio PHP legado en el hosting antiguo, además de limpiar registros DNS residuales (`_dc-mx.*` u otros apuntando a infraestructura retirada).
  2. Endurecer DMARC a `p=reject; sp=reject` tras confirmar alineamiento SPF/DKIM de remitentes legítimos.
  3. Configurar `RESEND_API_KEY` válida en `frontend/.env.local` y hacer que los flujos críticos registren error/alerta en lugar de devolver un falso éxito si falta configuración de envío.

---

## BLOQUE B — Secretos en Producción, Autenticación Admin/2FA, Sesiones de Usuario y Rate Limiting

### SEC-2026-015 — `TURNSTILE_SECRET_KEY` ausente en producción con comportamiento *Fail-Open* en `verifyTurnstileToken`
- **Severidad:** Crítica
- **Componente / Ubicación:** `/var/www/proyecto_empleo/frontend/.env.local` (variable ausente) y [turnstile.ts](file:///home/raul/proyecto_empleo/frontend/lib/turnstile.ts#L5-L9).
- **Descripción técnica e impacto:** Cuando `TURNSTILE_SECRET_KEY` no está definida en el entorno, `verifyTurnstileToken()` devuelve `true` de forma silenciosa (*fail-open*). En producción hoy **el 100 % de las comprobaciones anti-bot Turnstile están inactivas**, dejando sin defensa CAPTCHA el registro de usuarios (`/api/auth/register`), altas de newsletter (`/api/subscribe`, `subscribeUser`), leads (`submitPremiumLead`), reseñas públicas y reportes (`submitCompanyReview`, `reportCompanyReview`) y checkouts (`/api/checkout/*`).
- **Cómo solucionarlo (paso a paso):**
  1. Dar de alta un widget Cloudflare Turnstile para `portalempleoit.com` en el panel de Cloudflare y añadir `NEXT_PUBLIC_TURNSTILE_SITE_KEY` y `TURNSTILE_SECRET_KEY` en `frontend/.env.local`.
  2. Cambiar `frontend/lib/turnstile.ts` a **Fail-Closed estricto en producción**: si `process.env.NODE_ENV === 'production'` y falta `TURNSTILE_SECRET_KEY`, registrar evento `SECURITY_CRITICAL` y devolver `false` (reservando el bypass únicamente para desarrollo/tests cuando `NODE_ENV !== 'production'` o `TURNSTILE_BYPASS_DEV=true`).

### SEC-2026-016 — Contraseña administrativa corta (8 caracteres) y comparación con hash rápido `SHA-256` sin KDF
- **Severidad:** Alta
- **Componente / Ubicación:** `ADMIN_PASSWORD` en `/var/www/proyecto_empleo/frontend/.env.local` (`len=8`), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/auth/route.ts#L191-L193), [adminAuth.ts](file:///home/raul/proyecto_empleo/frontend/lib/adminAuth.ts#L15) y [middleware.ts](file:///home/raul/proyecto_empleo/frontend/middleware.ts#L54).
- **Descripción técnica e impacto:** Una contraseña de 8 caracteres ofrece baja entropía ante fuerza bruta offline/online o compromiso parcial de backups/variables, y se valida mediante un único `SHA-256` sin sal ni KDF con coste de memoria (`scrypt`/`Argon2id`). Adicionalmente, `adminAuth.ts:15` y `middleware.ts:54` permiten usar `ADMIN_PASSWORD` como clave HMAC de firma de sesiones si faltase `ADMIN_SESSION_SECRET`.
- **Cómo solucionarlo (paso a paso):**
  1. Sustituir la contraseña administrativa por una frase o clave aleatoria de al menos 24–32 caracteres almacenada como gestor en Apple Passwords.
  2. Almacenar en `frontend/.env.local` únicamente `ADMIN_PASSWORD_HASH` en formato `scrypt:{salt}:{hash}` (`N=32768, r=8, p=1`), en lugar de la contraseña en texto claro, manteniendo el tag de época en `admin2fa.ts` derivado del hash actual.
  3. Eliminar el fallback `|| process.env.ADMIN_PASSWORD` en `adminAuth.ts` y `middleware.ts`, exigiendo siempre `ADMIN_SESSION_SECRET` propio de >= 32 bytes.

### SEC-2026-017 — Fuerza bruta distribuida contra `POST /api/admin/auth` (contraseña y 2FA de 6 dígitos) e inundación de Telegram
- **Severidad:** Alta
- **Componente / Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/auth/route.ts#L41-L45) y [admin2fa.ts](file:///home/raul/proyecto_empleo/frontend/lib/admin2fa.ts#L165-L193).
- **Descripción técnica e impacto:** `adminAuthLimiter` limita únicamente por `clientIp` (5 intentos / 15 min). Un atacante con rotación de IPs (proxies residenciales o IP spoofing previo) puede: (a) lanzar fuerza bruta paralela contra la contraseña; (b) una vez superado el paso 1, generar múltiples `challengeToken`s independientes (cada uno permite 3 intentos contra códigos de 6 dígitos) y saturar el bot de Telegram mediante envíos repetidos de `sendTelegramAdmin2faCode`. Además, el `challengeToken` no está vinculado a la IP ni al `User-Agent` que inició el paso 1.
- **Cómo solucionarlo (paso a paso):**
  1. Añadir un **limitador global independiente de IP** sobre fallos de contraseña y de 2FA en `POST /api/admin/auth` (por ejemplo, máx. 12 fallos globales / 15 min) con alerta inmediata `SECURITY_CRITICAL` a Telegram.
  2. Añadir un **limitador global de emisión de retos 2FA / envíos Telegram** (máx. 3 códigos enviados cada 5 min).
  3. Vincular criptográficamente el `challengeToken` en su firma HMAC a `hashClientIp(clientIp)` y hash de `User-Agent`, rechazando su verificación desde otra red/navegador.
  4. Exigir también Cloudflare Turnstile en `/admin` tras el primer intento fallido.

### SEC-2026-018 — Spoofing de IP en `getClientIp` / `getActionClientIp` y ausencia de `RATE_LIMIT_FAIL_CLOSED=true` en producción
- **Severidad:** Alta
- **Componente / Ubicación:** [rate-limit.ts](file:///home/raul/proyecto_empleo/frontend/lib/rate-limit.ts#L184) y [rate-limit.ts](file:///home/raul/proyecto_empleo/frontend/lib/rate-limit.ts#L335-L355); [actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L18-L34); `frontend/.env.local`.
- **Descripción técnica e impacto:**
  1. `getClientIp` y `getActionClientIp` confían incondicionalmente en `cf-connecting-ip`, `x-real-ip` y `x-forwarded-for`. Mientras existan puertos directos accesibles sin `cloudflared` (`SEC-2026-003`) o cabeceras no filtradas por Nginx (`SEC-2026-005`), cualquier cliente puede rotar `CF-Connecting-IP` en cada petición y anular todos los `RateLimiter`, listas de bloqueo por IP y hashing de visitantes.
  2. `RATE_LIMIT_FAIL_CLOSED` no figura en `frontend/.env.local`, por lo que la guarda `if (this.failClosed && process.env.RATE_LIMIT_FAIL_CLOSED === 'true')` nunca entra en vigor en producción ante un fallo de Redis.
- **Cómo solucionarlo (paso a paso):**
  1. Cerrar `:3000` y `:80` al exterior (`SEC-2026-003`) y hacer que Nginx fije una cabecera interna limpia sobrescribiendo cualquier cabecera previa del cliente (`proxy_set_header X-Verified-Client-IP $remote_addr;`).
  2. Priorizar esa cabecera verificada en `getClientIp` y `getActionClientIp` cuando provenga del proxy local.
  3. Invertir la lógica en `rate-limit.ts` para que `failClosed = true` aplique **por defecto en producción** (`process.env.RATE_LIMIT_FAIL_CLOSED !== 'false'`) y añadir explícitamente `RATE_LIMIT_FAIL_CLOSED=true` en `frontend/.env.local`.

### SEC-2026-019 — Colisión de secretos criptográficos, fallo latente de `REPORT_TOKEN_SECRET` y sales estáticas por variables ausentes en `frontend/.env.local`
- **Severidad:** Alta
- **Componente / Ubicación:** `frontend/.env.local`, [userAuth.ts](file:///home/raul/proyecto_empleo/frontend/lib/userAuth.ts#L89-L93) (`L257`), [emailSync.ts](file:///home/raul/proyecto_empleo/frontend/lib/emailSync.ts#L23), [reportToken.ts](file:///home/raul/proyecto_empleo/frontend/lib/reportToken.ts#L6-L10), [trackingAuth.ts](file:///home/raul/proyecto_empleo/frontend/lib/trackingAuth.ts#L11-L15) y [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/streak/route.ts#L14-L20).
- **Descripción técnica e impacto:** La inspección del `.env.local` real de producción revela que faltan `USER_SESSION_SECRET`, `APP_SECRET`, `MAGIC_LINK_SECRET`, `REPORT_TOKEN_SECRET`, `TRACKING_HMAC_SECRET`, `HEALTH_CHECK_SECRET` e `IP_HASH_SECRET`. Esto provoca múltiples fallos graves:
  1. **Reutilización de claves entre dominios:** `user_session`, `unsubscribe`, `double_opt_in` y `email_tracking` están compartiendo `UNSUBSCRIBE_SECRET`; mientras que `magic_links`, `referral`, `index-job`, `revalidate` y `health/deep` comparten `CRON_SECRET` (`len=31`).
  2. **Fallo latente en entregas de pago:** `reportToken.ts` exige `REPORT_TOKEN_SECRET` / `MAGIC_LINK_SECRET` (>= 32 chars) en producción y lanza excepción al generar o verificar enlaces de descarga de informes pagados (`SEC` rotura funcional y pérdida de entrega).
  3. **Firma cruzada:** `streak/route.ts` firma cookies anónimas públicas (`portal_streak_sig`) utilizando `ADMIN_SESSION_SECRET`.
  4. **Sales hardcodeadas públicas:** `userAuth.ts:257` y `emailSync.ts:23` caen a las cadenas literales `'user_session_ip'` y `'consent_salt_v1'` al faltar `APP_SECRET`, permitiendo ataques de diccionario/rainbow sobre `ip_hash` almacenados en `user_sessions` y `consent_audit_log`.
- **Cómo solucionarlo (paso a paso):**
  1. Generar secretos criptográficos independientes de 64 caracteres hexadecimales (`openssl rand -hex 32`) en `frontend/.env.local` para: `USER_SESSION_SECRET`, `APP_SECRET`, `MAGIC_LINK_SECRET`, `REPORT_TOKEN_SECRET`, `TRACKING_HMAC_SECRET`, `HEALTH_CHECK_SECRET`, `IP_HASH_SECRET` y `STREAK_COOKIE_SECRET`.
  2. Eliminar las cadenas de fallback cruzadas entre secretos distintos y suprimir todas las sales literales en `userAuth.ts`, `emailSync.ts` y `streak/route.ts`, exigiendo fail-closed en producción.

### SEC-2026-020 — Sesiones de usuario eliminadas de BD siguen siendo válidas por `LEFT JOIN user_sessions`
- **Severidad:** Alta
- **Componente / Ubicación:** [userAuth.ts](file:///home/raul/proyecto_empleo/frontend/lib/userAuth.ts#L263-L271) y [userAuth.ts](file:///home/raul/proyecto_empleo/frontend/lib/userAuth.ts#L300-L319).
- **Descripción técnica e impacto:** `getCurrentUser()` realiza `LEFT JOIN user_sessions s ON s.jti = $1 AND s.user_id = u.id`. Si la fila correspondiente en `user_sessions` no existe (por limpieza de sesiones expiradas/sospechosas, por purga de `cleanup_retention.py`, o si el `INSERT` inicial falló silenciosamente dentro del bloque `try/catch` de `createAndPersistUserSession`), `s.revoked` y `s.expires_at` devuelven `NULL` y la cookie sigue considerándose autenticada hasta 30 días.
- **Cómo solucionarlo (paso a paso):**
  1. Sustituir `LEFT JOIN user_sessions` por **`INNER JOIN user_sessions`** en `getCurrentUser()`.
  2. Exigir en la cláusula SQL `WHERE s.revoked = FALSE AND s.expires_at > $3`.
  3. En `createAndPersistUserSession`, propagar el error (fail-closed) si falla el `INSERT INTO user_sessions`, sin emitir nunca una cookie cuya sesión no esté persistida en BD.

### SEC-2026-021 — Tokens `admin_session` legacy de 3 partes sin comprobación de `session_version` y validación parcial en Edge
- **Severidad:** Media
- **Componente / Ubicación:** [adminAuth.ts](file:///home/raul/proyecto_empleo/frontend/lib/adminAuth.ts#L207) (`L243-L250`) y [middleware.ts](file:///home/raul/proyecto_empleo/frontend/middleware.ts#L52-L90).
- **Descripción técnica e impacto:** El soporte retrocompatible para tokens de 3 partes (`{ts}.{jti}.{sig}`) en `verifyAdminSessionToken` omite la verificación contra `currentSessionVersion`. Adicionalmente, `verifyAdminSessionEdge` en `middleware.ts` valida solo firma HMAC y TTL (no `session_version` ni `revoked_admin_sessions`), aunque los endpoints `/api/admin/*` y Server Components sí revalidan posteriormente con `verifyAdminSessionTokenAsync`.
- **Cómo solucionarlo (paso a paso):**
  1. Eliminar por completo el soporte de tokens legacy de 3 partes en `adminAuth.ts` y `middleware.ts`, exigiendo únicamente el formato versionado de 4 partes `{timestamp}.{version}.{jti}.{signature}`.
  2. Asegurar que todos los endpoints futuros bajo `/api/admin/*` y páginas `/admin/*` utilicen un helper común `requireAdminSession()` que invoque siempre `verifyAdminSessionTokenAsync`.

### SEC-2026-022 — Dispositivos confiables 2FA (`admin_trusted_device` 30d) sin registro revocable en BD ni botón de cierre global
- **Severidad:** Media
- **Componente / Ubicación:** [admin2fa.ts](file:///home/raul/proyecto_empleo/frontend/lib/admin2fa.ts#L419-L477) y [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/auth/route.ts#L286-L304).
- **Descripción técnica e impacto:** El token de dispositivo de confianza de 30 días no se persiste individualmente en MySQL ni se asocia a metadatos del navegador/dispositivo; `DELETE /api/admin/auth` no ofrece opción para revocar o borrar la cookie `admin_trusted_device` al cerrar sesión; y el panel `/admin` carece de botón para ejecutar `revokeAllAdminSessionsAsync()` en caso de pérdida/robo de un móvil o portátil.
- **Cómo solucionarlo (paso a paso):**
  1. Añadir tabla `admin_trusted_devices (device_id PRIMARY KEY, label, ua_family, ip_hash, created_at, last_used_at, expires_at, revoked)` en `backend/consolidate_production_schema.py`.
  2. Registrar cada `deviceId` al emitir la cookie y verificar en `verifyAdminTrustedDeviceTokenAsync` que exista en BD con `revoked = FALSE` y actualizar `last_used_at`.
  3. Añadir en el UI de `/admin` acciones diferenciadas: "Cerrar sesión", "Olvidar este dispositivo" y "Revocar todas las sesiones y dispositivos confiables" (invocando `revokeAllAdminSessionsAsync()` y limpiando la tabla).

### SEC-2026-023 — Ausencia de rate limiting en cambio de contraseña y borrado de cuenta (`PATCH`/`DELETE /api/auth/me`)
- **Severidad:** Media
- **Componente / Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/me/route.ts#L115-L156) y [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/me/route.ts#L245-L273).
- **Descripción técnica e impacto:** Un atacante que robe una cookie `user_session` o aproveche un equipo desatendido puede lanzar fuerza bruta sin límite de tasa contra `currentPassword` para apropiarse de la cuenta (cambiando la contraseña en `PATCH /api/auth/me`) o destruir los datos del usuario (`DELETE /api/auth/me`).
- **Cómo solucionarlo (paso a paso):**
  1. Aplicar `userLoginLimiter.limitKeyAsync(\`me_pwd:${user.id}:${clientIp}\`)` (máx. 5 intentos / 15 min) antes de invocar `verifyPassword` en `PATCH` y `DELETE /api/auth/me`.
  2. Ante superación del umbral, devolver `429` y opcionalmente revocar la sesión actual para forzar reautenticación limpia.

### SEC-2026-024 — Enumeración de usuarios/suscriptores (`409 Conflict` y canal lateral de tiempo en `forgot-password`)
- **Severidad:** Media
- **Componente / Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/register/route.ts#L75-L82), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/premium-candidate/route.ts#L49-L53) y [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/forgot-password/route.ts#L52-L98).
- **Descripción técnica e impacto:** Permite confirmar si un email concreto posee cuenta (`409 Conflict` explícito en `/api/auth/register`), si es suscriptor Candidato Premium activo (`409` en `/api/checkout/premium-candidate`), o deducir existencia en `/api/auth/forgot-password` midiendo la diferencia de latencia entre la rama existente (que espera al `fetch` síncrono de Resend, ~200–500 ms) y la rama inexistente (~2 ms), endpoint que además no valida Turnstile.
- **Cómo solucionarlo (paso a paso):**
  1. Exigir `verifyTurnstileToken` en `POST /api/auth/forgot-password` y desacoplar el envío a Resend o normalizar la latencia de respuesta (`>= 350 ms` con jitter) entre cuentas existentes e inexistentes.
  2. Tras implantar verificación de correo obligatoria en registro (`SEC-2026-026`), devolver en `/api/auth/register` una respuesta uniforme `200/202` notificando por correo al titular real si ya existía cuenta.
  3. En `/api/checkout/premium-candidate`, requerir sesión verificada o portal de cliente Stripe en lugar de exponer `409` por email sin autenticar.

### SEC-2026-025 — Condición de carrera TOCTOU en `POST /api/auth/reset-password`
- **Severidad:** Media
- **Componente / Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/reset-password/route.ts#L47-L76).
- **Descripción técnica e impacto:** Ejecuta primero un `SELECT` y después tres `UPDATE` secuenciales sin `START TRANSACTION` y sin filtrar `AND used_at IS NULL` en el `UPDATE` del token, permitiendo que dos peticiones simultáneas reutilicen el mismo enlace de recuperación dentro de la ventana de carrera.
- **Cómo solucionarlo (paso a paso):**
  1. Envolver toda la operación en `START TRANSACTION` / `COMMIT` (`ROLLBACK` en error).
  2. Consumir el token atómicamente primero mediante `UPDATE user_password_resets SET used_at = NOW() WHERE token_hash = $1 AND used_at IS NULL AND expires_at >= $2`, comprobando `rowCount === 1` antes de actualizar `users.password_hash` y revocar sesiones y otros resets activos del usuario.

### SEC-2026-026 — Registro de cuentas sin verificación de correo electrónico (*Account Squatting*)
- **Severidad:** Media
- **Componente / Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/register/route.ts#L90-L132) y [adminAuth.ts](file:///home/raul/proyecto_empleo/frontend/lib/adminAuth.ts#L311-L344).
- **Descripción técnica e impacto:** Cualquier persona puede registrar una cuenta inmediatamente activa (`is_active = TRUE`, cookie `user_session` emitida en el acto) con el email de un tercero sin demostrar control del buzón, bloqueando futuras altas del propietario legítimo o alterando su estado de notificaciones. Además, `isUserAdminAccount` en `adminAuth.ts` compara `user.email === ADMIN_EMAIL` sin exigir `emailVerified === true` (aunque actualmente no concede acceso a `/admin` sin `admin_session`, sí activaría `showAdminShortcut`).
- **Cómo solucionarlo (paso a paso):**
  1. Enviar un enlace de verificación de un solo uso al registrarse manteniendo funciones sensibles (recepción de alertas, cambio de preferencias compartidas en `subscribers` y `showAdminShortcut`) bloqueadas hasta `email_verified = TRUE`.
  2. Exigir `emailVerified === true` dentro de `isUserAdminAccount` / `hasAdminShortcutAccessAsync`.
  3. Purgar periódicamente cuentas con `email_verified = FALSE` tras 48 horas desde su creación.

### SEC-2026-027 — Cookies sensibles sin prefijo `__Host-` en producción
- **Severidad:** Baja / Endurecimiento
- **Componente / Ubicación:** `admin_session`, `admin_trusted_device` ([route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/auth/route.ts#L29) / `L174`) y `user_session` ([userAuth.ts](file:///home/raul/proyecto_empleo/frontend/lib/userAuth.ts#L5)).
- **Descripción técnica e impacto:** Sin el prefijo `__Host-`, si en el futuro algún subdominio `*.portalempleoit.com` apuntase a un servicio externo o comprometido, podría fijar cookies con `Domain=.portalempleoit.com` sobre el origen principal (*Cookie Tossing* / fijación de sesión).
- **Cómo solucionarlo (paso a paso):**
  1. En `NODE_ENV === 'production'`, utilizar los nombres `__Host-admin_session`, `__Host-admin_trusted_device` y `__Host-user_session` (con `Secure: true`, `Path: '/'` y sin atributo `Domain`).
  2. Mantener lectura transitoria de respaldo del nombre antiguo durante 30 días para no invalidar de golpe las sesiones vigentes en el despliegue del cambio.

### SEC-2026-028 — Conexiones TCP efímeras sin pool ni atomicidad Lua en cliente Redis local
- **Severidad:** Baja / Endurecimiento
- **Componente / Ubicación:** [rate-limit.ts](file:///home/raul/proyecto_empleo/frontend/lib/rate-limit.ts#L46-L99) y [rate-limit.ts](file:///home/raul/proyecto_empleo/frontend/lib/rate-limit.ts#L165-L174).
- **Descripción técnica e impacto:** Cada invocación a `limitKeyAsync` abre 1 o 2 sockets TCP efímeros nuevos hacia `127.0.0.1:6379` y separa `INCR` de `PEXPIRE`. Bajo ráfagas altas puede agotar descriptores/puertos efímeros (`TIME_WAIT`) y degradar el rate-limiter al fallback en memoria o fallo cerrado.
- **Cómo solucionarlo (paso a paso):**
  1. Mantener un cliente Redis persistente en `globalThis` (con cola de comandos y reconexión automática) o usar un cliente estándar como `ioredis` limitado a loopback.
  2. Agrupar la ventana en una sola operación atómica (`MULTI` / `INCR` / `PEXPIRE key ms NX` / `PTTL` / `EXEC` o script `EVALSHA`) para eliminar fugas de TTL sin expiración.

### SEC-2026-066 — `recruiter_session` almacenado en `sessionStorage` en lugar de cookies `HttpOnly`
- **Severidad:** Media
- **Componente / Ubicación:** [empresa-dashboard/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresa-dashboard/page.tsx#L92) y `frontend/app/afiliados-empresa/page.tsx`.
- **Descripción técnica e impacto:** La sesión de reclutador (`recruiter_session`) se persiste y lee desde `window.sessionStorage` en cliente en lugar de gestionarse mediante cookies firmadas emitidas por el servidor con flags `HttpOnly`, `Secure` y `SameSite=Lax`. Cualquier script inyectado (XSS o tercero comprometido) puede leer y exfiltrar directamente el token de sesión, y el backend no puede revocarla centralmente.
- **Cómo solucionarlo (paso a paso):**
  1. Migrar la sesión de reclutador a una cookie firmada `HttpOnly; Secure; SameSite=Lax` emitida y validada exclusivamente en servidor.
  2. Eliminar toda lectura/escritura de `recruiter_session` en `sessionStorage` en ambos componentes y consultar el estado autenticado vía endpoint servidor.

---

## BLOQUE C — Lógica de Negocio, Endpoints API, Server Actions, Webhooks Financieros, IDOR y RGPD

### SEC-2026-029 — Bypass de validación de importe mínimo cuando `session.amount_total === 0` en el Webhook de Stripe y discrepancia de precio
- **Severidad:** Crítica
- **Componente / Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/webhooks/stripe/route.ts#L113) (`L151`, `L229-L232`, `L302`) y [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/report/route.ts#L46).
- **Descripción técnica e impacto:** Las 4 validaciones financieras del webhook utilizan `if (session.amount_total && session.amount_total < expectedAmount)`. En JavaScript `0` y `null` son *falsy*: si una sesión de Stripe llega con `amount_total: 0` (por cupón 100 %, sesión alterada o error de integración) o `null`, la condición evalúa a `false` y **activa gratuitamente patrocinios de newsletter, suscripciones Candidato Premium, informes de mercado y ofertas destacadas**. Adicionalmente, `checkout/report/route.ts:46` cobra `999` céntimos (9,99 €), mientras `webhooks/stripe/route.ts:229` valida `990` céntimos.
- **Cómo solucionarlo (paso a paso):**
  1. Reemplazar las 4 comprobaciones por `if (typeof session.amount_total !== 'number' || session.amount_total < expectedAmount)`.
  2. Centralizar todos los importes mínimos en `frontend/lib/pricingPlans.ts` (fuente única de verdad compartida entre checkouts y webhook, unificando `market_report` full en `999`).
  3. Registrar `await logSecurityEvent('SECURITY_CRITICAL', 'stripe_underpaid_session', ...)` ante cualquier rechazo de importe.

### SEC-2026-030 — IDOR en analíticas B2B de ofertas de terceros mediante `getRecruiterJobs` + `submitSponsoredJob`
- **Severidad:** Alta
- **Componente / Ubicación:** [actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L660-L675), [actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L1046-L1058) y [actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L1117-L1139).
- **Descripción técnica e impacto:** Cualquier visitante anónimo puede enviar `submitSponsoredJob` indicando su propio email y pegando como `job_url` la `url_source` pública de cualquier oferta activa de otra empresa (quedando registrada en `sponsored_jobs` con `status = 'pendiente'`). A continuación solicita un magic link en `generateRecruiterLoginLink` (que cuenta filas en `sponsored_jobs` sin filtrar `status = 'aprobado'`) y consulta `getRecruiterJobs`, cuyo `INNER JOIN sponsored_jobs s ON j.url_source = s.job_url WHERE s.company_email = $1` tampoco comprueba `s.status = 'aprobado'`, exponiendo métricas internas (`impressions_count`, `clicks_count`) de ofertas de terceros.
- **Cómo solucionarlo (paso a paso):**
  1. Añadir de forma aditiva una columna `job_id VARCHAR(255) NULL` (con índice) en `sponsored_jobs` dentro de `backend/consolidate_production_schema.py`, vinculando cada solicitud aprobada/pagada por `job_id` exacto en lugar de solo `url_source`.
  2. Exigir obligatoriamente `AND s.status = 'aprobado'` tanto en `generateRecruiterLoginLink` como en las consultas `INNER JOIN` de `getRecruiterJobs`, combinando preferentemente `j.id = s.job_id`.

### SEC-2026-031 — Borrado no autorizado de `email_suppression_list` (incluidas bajas `gdpr_erasure`) y suscripción sin Double Opt-In
- **Severidad:** Alta
- **Componente / Ubicación:** [emailSync.ts](file:///home/raul/proyecto_empleo/frontend/lib/emailSync.ts#L35-L37), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/register/route.ts#L106-L116), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/subscribe/route.ts#L82-L95) y [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/subscribe/confirm/route.ts#L27-L30).
- **Descripción técnica e impacto:**
  1. Si un usuario ejerció su derecho de supresión (Art. 17 RGPD, quedando registrado con `reason = 'gdpr_erasure'` en `email_suppression_list`), cualquier tercero puede llamar a `POST /api/auth/register` con ese correo y `wantsEmails: true` (sin verificar propiedad del email) y `emailSync.ts:36` ejecuta `DELETE FROM email_suppression_list WHERE email_hash = $1`, reactivando correos hacia una persona legalmente suprimida.
  2. `/api/subscribe` no comprueba `email_suppression_list` antes de insertar, y `DOUBLE_OPT_IN_REQUIRED` no está activado en `frontend/.env.local`.
- **Cómo solucionarlo (paso a paso):**
  1. Prohibir que `syncEmailNotificationPreference` elimine registros de `email_suppression_list` con `reason = 'gdpr_erasure'` si la cuenta no tiene `email_verified = TRUE` y consentimiento explícito autenticado del propio titular.
  2. Comprobar `email_suppression_list` tanto en `POST /api/subscribe` como en `/api/subscribe/confirm` antes de activar una suscripción.
  3. Habilitar `DOUBLE_OPT_IN_REQUIRED=true` en `/var/www/proyecto_empleo/frontend/.env.local`.

### SEC-2026-032 — Funciones internas expuestas como Server Actions públicas en `frontend/app/actions.ts`
- **Severidad:** Alta
- **Componente / Ubicación:** [actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L1) (`'use server'`), `revokeSecureToken` (`L143`), `getReferralLink` (`L304`) y `validateCandidateToken` (`L1257`).
- **Descripción técnica e impacto:** Como la directiva `'use server'` al principio del fichero exporta todas las `export async function` como endpoints HTTP POST públicos invocables desde el exterior: (a) `getReferralLink(email)` actúa como oráculo de cifrado AES-256-GCM para cualquier email sin autenticación ni rate-limit; (b) `revokeSecureToken(token)` permite insertar filas arbitrarias en `revoked_magic_tokens` sin CSRF ni rate-limit (inflado de tabla); (c) `validateCandidateToken(email, token)` consulta la existencia en `subscribers` sin consumir el token.
- **Cómo solucionarlo (paso a paso):**
  1. Mover `revokeSecureToken` y `validateCandidateToken` a un archivo separado sin `'use server'` (p. ej. `frontend/lib/magicTokens.ts` protegido con `import 'server-only'`).
  2. En `getReferralLink`, exigir que exista una sesión autenticada válida (`getCurrentUser()` o `verifySecureToken`) y que el correo solicitado coincida con el del solicitante, aplicando `verifyCsrfOrigin()` y rate-limit.

### SEC-2026-033 — Error `500` que bloquea la baja de suscripción (`RGPD Art. 21`) si el correo ya estuvo antes en `email_suppression_list`
- **Severidad:** Alta
- **Componente / Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/unsubscribe/route.ts#L245-L253).
- **Descripción técnica e impacto:** La consulta `INSERT INTO email_suppression_list (email_hash, reason, created_at) VALUES ($1, 'unsubscribe', NOW())` choca contra la `PRIMARY KEY (email_hash)` si la persona ya figuraba en `email_suppression_list` por una baja anterior o doble envío. Al capturar la excepción `ER_DUP_ENTRY`, el handler ejecuta `ROLLBACK` y retorna HTTP `500`, anulando la actualización `is_active = FALSE` en `subscribers` e impidiendo completar la baja legal.
- **Cómo solucionarlo (paso a paso):**
  1. Reemplazar el `INSERT` simple por `INSERT INTO email_suppression_list (email_hash, reason, created_at) VALUES ($1, 'unsubscribe', NOW()) ON DUPLICATE KEY UPDATE reason = IF(reason = 'gdpr_erasure', 'gdpr_erasure', 'unsubscribe'), created_at = NOW()`.
  2. Añadir un test unitario/integración que cubra una doble invocación idempotente a `POST /api/unsubscribe`.

### SEC-2026-034 — Envío de correos a direcciones arbitrarias no registradas en `/api/unsubscribe` (`request_link`) y `registerRecruiterAffiliate`
- **Severidad:** Media
- **Componente / Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/unsubscribe/route.ts#L164-L200) y [actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L1182-L1190).
- **Descripción técnica e impacto:** `POST /api/unsubscribe` con `action: 'request_link'` despacha un correo electrónico mediante Resend hacia cualquier email enviado aunque nunca se haya suscrito al portal. Análogamente, `registerRecruiterAffiliate` envía un enlace mágico a cualquier email nuevo sin exigir Turnstile. Un atacante puede utilizar ambas rutas para quemar la cuota mensual de Resend o enviar correo no solicitado desde `portalempleoit.com`.
- **Cómo solucionarlo (paso a paso):**
  1. En `POST /api/unsubscribe` (`action: 'request_link'`), comprobar previamente si el correo existe y está activo en `subscribers`, `users` o `premium_leads`; enviar el correo **solo si existe**, devolviendo idéntico mensaje JSON y latencia uniforme.
  2. Exigir `verifyTurnstileToken` obligatorio en `registerRecruiterAffiliate`, `generateRecruiterLoginLink` y `generateCandidateLoginLink`.

### SEC-2026-035 — Turnstile opcional en los 4 endpoints `/api/checkout/*` y ausente en `submitSponsoredJob`
- **Severidad:** Media
- **Componente / Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/route.ts#L27), [checkout/newsletter/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/newsletter/route.ts#L24), [checkout/premium-candidate/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/premium-candidate/route.ts#L23), [checkout/report/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/report/route.ts#L22) y [actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L581-L741).
- **Descripción técnica e impacto:** Los 4 endpoints de checkout ejecutan `if (body.turnstileToken || process.env.TURNSTILE_ENFORCE_CHECKOUT === 'true')`, por lo que al omitir el token el cliente evita cualquier verificación anti-bot, permitiendo creación masiva de borradores en `jobs`/`newsletter_sponsors` y sesiones Stripe. Por su parte, `submitSponsoredJob` no exige Turnstile y dispara un mensaje Telegram inmediato al administrador por cada envío (`L726-L734`).
- **Cómo solucionarlo (paso a paso):**
  1. Integrar el widget Turnstile en los formularios de checkout y publicación de ofertas, y validar `await verifyTurnstileToken(...)` de forma incondicional en las 5 rutas tras activar `TURNSTILE_SECRET_KEY` (`SEC-2026-015`).
  2. Limitar las alertas inmediatas de `submitSponsoredJob` en Telegram por IP/ventana o encolarlas en `agent_events` para entrega en ventana horaria (salvo ofertas destacadas pagadas).

### SEC-2026-036 — Falta de rate limiting en `GET /api/checkout/report/verify` y validación débil de identidad en rama PayPal PDT
- **Severidad:** Media
- **Componente / Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/report/verify/route.ts#L14-L191).
- **Descripción técnica e impacto:**
  1. Carece de `RateLimiter`, permitiendo enumerar IDs de sesión `cs_*` o `tx` de PayPal contra APIs externas sin freno.
  2. En la rama PayPal PDT (`L23-L129`): genera el `downloadToken` usando `paypalEmail` leído de la query string del cliente en vez del `payer_email` verificado por PayPal; no registra consumo único de `paypalTx` contra compras pasadas de menor valor ni verifica `PAYPAL_BUSINESS_EMAIL` de forma fail-closed (`L109` solo lo comprueba si está definida).
- **Cómo solucionarlo (paso a paso):**
  1. Añadir `checkoutLimiter.limitAsync(\`report_verify:${getClientIp(request)}\`)` al inicio del handler.
  2. Exigir `PAYPAL_BUSINESS_EMAIL` configurado en producción (fail-closed), usar `pdtFields.get('payer_email')` confirmado por PayPal para emitir el token y comprobar marca temporal/producto exacto de la transacción `paypalTx`.

### SEC-2026-037 — Manipulación sin rate-limit de métricas editoriales en `POST /api/metrics/content`
- **Severidad:** Media
- **Componente / Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/metrics/content/route.ts#L8-L54).
- **Descripción técnica e impacto:** A diferencia de `/api/metrics/collect`, este endpoint no aplica `RateLimiter`, no filtra bots (`isLikelyBotUserAgent`), no excluye sesiones admin y permite insertar filas en `blog_post_metrics_daily` para cualquier slug que cumpla el regex aunque no exista en `blog_posts`. Esto permite ensuciar métricas diarias o falsear vistas/CTAs que alimentan la poda SEO automática de `blog_pruner.py`.
- **Cómo solucionarlo (paso a paso):**
  1. Aplicar `metricsCollectLimiter`, `isLikelyBotUserAgent(ua)` y exclusión de cookies `admin_session`/`admin_trusted_device`.
  2. Ejecutar primero el `UPDATE blog_posts ... WHERE slug = $1` y solo insertar en `blog_post_metrics_daily` cuando `rowCount === 1` (slug real existente).

### SEC-2026-038 — Cobertura incompleta de tablas con PII en exportación ARSOLP y borrado RGPD
- **Severidad:** Media
- **Componente / Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/gdpr/route.ts#L48-L53) (`L96-L110`) y [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/me/route.ts#L278-L294).
- **Descripción técnica e impacto:** La exportación ARSOLP (`GET /api/admin/gdpr`) omite `users`, `user_saved_jobs`, `premium_leads`, `streak_reminders`, `subscriber_job_notifications`, `sponsored_jobs` (`company_email`), `newsletter_sponsors` (`company_email`), `recruiter_affiliates` (`recruiter_email`) y `report_downloads` (`email`). Lo mismo ocurre parcialmente en `POST /api/admin/gdpr` (`erase`) y `DELETE /api/auth/me`, dejando correos residuales tras ejercer el derecho de supresión (Art. 17 RGPD).
- **Cómo solucionarlo (paso a paso):**
  1. Centralizar una librería `frontend/lib/gdprSubject.ts` invocada por ambos endpoints que consulte/exporte todas las tablas asociadas al correo del titular.
  2. Al suprimir (`erase`), eliminar datos personales de tablas no sujetas a retención mercantil (`premium_leads`, `streak_reminders`, `subscriber_job_notifications`, `user_*`, `email_tracking`, `saved_jobs_reminders`) y anonimizar con pseudónimo irreversible las referencias en tablas ligadas a facturación/fiscalidad o auditoría legal cuando aplique obligación de conservación.

### SEC-2026-039 — Confirmación Double Opt-In por `GET` vulnerable a prefetch de escáneres de correo y token sin caducidad
- **Severidad:** Media
- **Componente / Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/subscribe/confirm/route.ts#L10-L47).
- **Descripción técnica e impacto:** Los clientes y proxies corporativos de seguridad (Microsoft SafeLinks, Proofpoint, etc.) pre-visitan URLs por `GET` en los correos entrantes, confirmando involuntariamente suscripciones de terceros antes de que el usuario haga clic. Además, el HMAC `confirm:${email}` no incluye marca temporal de caducidad ni `RateLimiter`.
- **Cómo solucionarlo (paso a paso):**
  1. Incorporar `exp` (48h) en el token firmado (`confirm:${email}:${exp}`).
  2. Hacer que `GET /api/subscribe/confirm` muestre una página intermedia de confirmación (siguiendo el mismo patrón seguro de `/darse-de-baja`) que envíe un `POST` al hacer clic el usuario, con `subscribeLimiter`.

### SEC-2026-040 — Parámetros no confiables en moderación `/api/admin/jobs` y falta de guarda de estado en `/api/admin/oficina/action`
- **Severidad:** Media
- **Componente / Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/jobs/route.ts#L124-L145) y [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/oficina/action/route.ts#L82-L125).
- **Descripción técnica e impacto:** `POST /api/admin/jobs` utiliza `body.title` y `body.company` enviados desde la petición HTTP en lugar de leer los valores reales de `jobs` en BD para sincronizar `sponsored_jobs`. Por otro lado, `/api/admin/oficina/action` acepta cualquier `jobId` no vacío sin validar formato ni exigir `AND moderation_status IN ('pending_ai', 'flagged_ai')` al aprobar o rechazar ofertas en cuarentena.
- **Cómo solucionarlo (paso a paso):**
  1. En `/api/admin/jobs`, consultar `title, company, url_source` dentro de la transacción (`SELECT ... FROM jobs WHERE id = $1 FOR UPDATE`) y utilizar esos datos autoritativos de BD.
  2. En `/api/admin/oficina/action`, validar `jobId` con `/^[a-zA-Z0-9_-]{1,255}$/` y añadir la guarda `AND moderation_status IN ('pending_ai', 'flagged_ai')` en las consultas `UPDATE`.

### SEC-2026-041 — Fuga de `error.message` SQL en `reactToJob`, `revalidatePath` sin validar en `subscribeUser` y bucle secuencial sin rate-limit en `saved-jobs`
- **Severidad:** Baja / Endurecimiento
- **Componente / Ubicación:** [actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L437), [actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L790) y [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/saved-jobs/route.ts#L63-L68).
- **Descripción técnica e impacto:** (a) `reactToJob` devuelve `error.message` crudo al cliente en caso de error SQL; (b) `subscribeUser` pasa `formData.get('pathname')` a `revalidatePath` sin validar que sea una ruta relativa limpia; (c) `POST /api/auth/saved-jobs` no tiene rate-limiter y ejecuta hasta 100 `INSERT IGNORE` secuenciales por llamada.
- **Cómo solucionarlo (paso a paso):**
  1. Devolver mensaje genérico en `reactToJob` registrando el detalle solo en servidor.
  2. Validar `pathname` con `/^\/[a-zA-Z0-9/_-]{0,180}$/` (fallback `'/'`) antes de `revalidatePath`.
  3. Añadir `actionsRateLimiter` y un `INSERT IGNORE` multi-fila por lote en `/api/auth/saved-jobs`.

### SEC-2026-042 — Exposición de correos en texto plano en log de webhook Stripe e interpolación sin escapar en email HTML
- **Severidad:** Baja / Endurecimiento
- **Componente / Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/webhooks/stripe/route.ts#L277) y [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/webhooks/stripe/route.ts#L430).
- **Descripción técnica e impacto:** La línea 430 escribe `${recruiterEmail}` y `${payerEmail}` sin `maskEmail(...)` en los logs de PM2 (contradiciendo la política RGPD de minimización de logs del propio fichero), y la línea 277 interpola `${customerEmail}` sin escapar entidades HTML en la plantilla de correo de entrega del informe.
- **Cómo solucionarlo (paso a paso):**
  1. Usar `maskEmail(recruiterEmail)` y `maskEmail(payerEmail)` en la línea 430.
  2. Escapar `customerEmail` con `escapeHtml` en la plantilla HTML de la línea 277.

### SEC-2026-043 — Feeds XML dinámicos sin caché/rate-limit e inflación de contadores en `/redirect/[id]`, `/job/[id]` y `/api/track-open`
- **Severidad:** Baja / Endurecimiento
- **Componente / Ubicación:** [jooble/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/feeds/jooble/route.ts#L5), [talent/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/feeds/talent/route.ts#L5), [redirect/[id]/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/redirect/%5Bid%5D/page.tsx#L37) y [track-open/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/track-open/route.ts#L59-L65).
- **Descripción técnica e impacto:** `/api/feeds/jooble` y `/api/feeds/talent` usan `force-dynamic` sin caché en servidor ni rate-limit, exponiendo consultas de 500 filas en BD a saturación por polling agresivo. Además, `/redirect/[id]` incrementa `clicks_count` sin filtrar bots y `/api/track-open` no deduplica aperturas repetidas del mismo correo en segundos.
- **Cómo solucionarlo (paso a paso):**
  1. Añadir caché en memoria TTL (10–15 min) + rate-limit en `/api/feeds/jooble` y `/api/feeds/talent`.
  2. Filtrar `isLikelyBotUserAgent` antes de incrementar `clicks_count` / `impressions_count`, y aplicar deduplicación temporal `(email, campaign)` en `/api/track-open` idéntica a la de `/api/track-click`.

### SEC-2026-068 — Comodines SQL `LIKE` sin escapar, cálculo salarial sobre ofertas no activas y `feed.xml` sin límites
- **Severidad:** Media
- **Componente / Ubicación:** [jobs.ts](file:///home/raul/proyecto_empleo/frontend/lib/jobs.ts#L48-L58), [salarios.ts](file:///home/raul/proyecto_empleo/frontend/lib/salarios.ts#L100-L120), [admin/jobs/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/jobs/route.ts#L35) y [feed.xml/route.ts](file:///home/raul/proyecto_empleo/frontend/app/feed.xml/route.ts#L25-L57).
- **Descripción técnica e impacto:**
  1. Las búsquedas `LIKE` en `jobs.ts`, `salarios.ts` y `admin/jobs/route.ts` pasan entradas de usuario sin escapar comodines `%`, `_` y `\`, facilitando patrones costosos o escaneos amplios de registros.
  2. `calculateSalaryStats` en `salarios.ts:100-107` no filtra `is_active = TRUE`, permitiendo que ofertas en cuarentena, borrador o spam distorsionen informes salariales de pago.
  3. `/feed.xml` (`force-dynamic`) carece de rate limiting y de cotas de longitud sobre los parámetros `q`, `category` y `location`.
- **Cómo solucionarlo (paso a paso):**
  1. Implementar un helper compartido `escapeLikePattern(term)` (escapando `\`, `%` y `_` con `ESCAPE '\\'`) y aplicarlo en `jobs.ts`, `salarios.ts` y `admin/jobs/route.ts`.
  2. Añadir `AND is_active = TRUE` (y excluir estados no aprobados) en `calculateSalaryStats`.
  3. Imponer longitudes máximas (`<= 100` caracteres) y rate limiting por IP en `feed.xml/route.ts`.

### SEC-2026-072 — Ausencia de cabecera explícita `Cache-Control: private, no-store` en endpoints autenticados y RGPD
- **Severidad:** Baja / Endurecimiento
- **Componente / Ubicación:** [admin/oficina/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/oficina/route.ts), [admin/jobs/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/jobs/route.ts), [admin/gdpr/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/gdpr/route.ts), [admin/metricas/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/metricas/route.ts) y [auth/saved-jobs/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/saved-jobs/route.ts).
- **Descripción técnica e impacto:** Las respuestas JSON de rutas administrativas, operaciones RGPD y ofertas guardadas de usuario omiten una cabecera explícita `Cache-Control: private, no-store`, aumentando el riesgo de almacenamiento accidental en cachés intermedias o de navegador en equipos compartidos.
- **Cómo solucionarlo (paso a paso):**
  1. Devolver explícitamente `Cache-Control: private, no-store, max-age=0` y `Pragma: no-cache` en todas las respuestas `/api/admin/*` y `/api/auth/*` desde un helper o middleware común.

---

## BLOQUE D — XSS, Sanitización HTML/JSON-LD/SVG, CSRF, Open Redirect, SSRF Frontend y Cabeceras CSP

### SEC-2026-044 — Ruptura de `<script type="application/ld+json">` (Inyección HTML / XSS) en `Breadcrumbs.tsx` y `AuthorBox.tsx`
- **Severidad:** Alta
- **Componente / Ubicación:** [Breadcrumbs.tsx](file:///home/raul/proyecto_empleo/frontend/components/Breadcrumbs.tsx#L27-L30) y [AuthorBox.tsx](file:///home/raul/proyecto_empleo/frontend/components/AuthorBox.tsx#L67).
- **Descripción técnica e impacto:** A diferencia del resto de páginas que usan `safeJsonLdString(...)`, `Breadcrumbs.tsx` y `AuthorBox.tsx` pasan `JSON.stringify(...)` directamente a `dangerouslySetInnerHTML`. En particular, en `/job/[id]/page.tsx:746`, `Breadcrumbs` recibe `displayTitle` (dato externo procedente de scrapers o formularios de empresas). Si un título incluye una secuencia de cierre `</script>` seguida de HTML o estilos (con `style-src 'unsafe-inline'` habilitado en la CSP pública), `JSON.stringify` no escapa `<` ni `>`, rompiendo el bloque JSON-LD e inyectando marcado en la página.
- **Cómo solucionarlo (paso a paso):**
  1. Importar y aplicar `safeJsonLdString(...)` (de `frontend/lib/constants.ts`) en `Breadcrumbs.tsx:29` y `AuthorBox.tsx:67`.
  2. Añadir un check automático en CI/tests de frontend que prohíba `JSON.stringify(` dentro de `dangerouslySetInnerHTML`.

### SEC-2026-045 — Evasión de `middleware.ts` (CSRF, CSP nonce y cabeceras) mediante sufijos de imagen en rutas dinámicas
- **Severidad:** Alta
- **Componente / Ubicación:** [middleware.ts](file:///home/raul/proyecto_empleo/frontend/middleware.ts#L318-L325).
- **Descripción técnica e impacto:** El `matcher` del middleware excluye `'/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'`. Cualquier petición `GET` o `POST` (incluidas invocaciones a Server Actions con cabecera `Next-Action`) dirigida a una ruta dinámica cuyo segmento final termine en `.png`, `.svg`, `.jpg`, etc. (por ejemplo `/trabajos/react.png` o `/blog/guia.svg`), llega al servidor Next.js **saltándose por completo `middleware.ts`**: se omiten el control de origen CSRF del middleware, la generación de `nonce` CSP, `Content-Security-Policy` y `X-Robots-Tag`.
- **Cómo solucionarlo (paso a paso):**
  1. Cambiar el `matcher` de `middleware.ts` para que nunca omita peticiones mutantes ni con cabecera `next-action` (usando cláusula `missing` en el matcher de Next.js si aplica o filtrando exclusivamente archivos estáticos reales conocidos `/_next/static`, `/_next/image`, `/favicon.ico`, `/icon-*.png`, `/apple-touch-icon.png`, `/og-image.png`, `/robots.txt`, `/manifest.json`, `/sw.js`), garantizando que todas las rutas dinámicas y `/api/*` pasen siempre por el middleware.

### SEC-2026-046 — Proxy de imágenes `/api/company-logo` sirve `image/svg+xml` externo en el mismo origen sin `sandbox`
- **Severidad:** Alta
- **Componente / Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/company-logo/route.ts#L64-L81).
- **Descripción técnica e impacto:** El proxy descarga logos desde `logo.clearbit.com/<dominio>` y valida solo `contentType.startsWith('image/')`. Si un dominio controlado por un tercero retorna un SVG malicioso (`Content-Type: image/svg+xml`), este se sirve desde el propio origen `https://portalempleoit.com/api/company-logo?domain=...` sin cabecera `Content-Security-Policy: sandbox` ni desinfección SVG. Si un usuario abre la URL directamente en el navegador, el SVG puede ejecutar estilos, `foreignObject` o contenido interactivo bajo el origen legítimo del portal.
- **Cómo solucionarlo (paso a paso):**
  1. Restringir la lista de tipos MIME aceptados del upstream exclusivamente a formatos raster seguros (`image/png`, `image/jpeg`, `image/webp`, `image/gif`, `image/x-icon`), rechazando `image/svg+xml` externos (y sirviendo en su lugar el monograma determinista propio).
  2. Añadir `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox` en todas las respuestas de `/api/company-logo` (incluyendo los monogramas SVG generados localmente).

### SEC-2026-047 — Enlace externo `href={job.url_source}` sin sanitizar y redirección `tomb.redirect_path` sin validar en `/job/[id]`
- **Severidad:** Media
- **Componente / Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/%5Bid%5D/page.tsx#L525-L527) y [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/%5Bid%5D/page.tsx#L1037-L1044).
- **Descripción técnica e impacto:** En la línea 1038 ("Ver original →"), `job.url_source` se coloca directamente en `<a href={job.url_source}>` sin validarlo con `getSafeRedirectUrl` (si existiera un registro con esquema `javascript:` o `data:`, el navegador lo ejecutaría al pulsar). Asimismo, en la línea 526, `permanentRedirect(tomb.redirect_path)` asume que `redirect_path` es siempre una ruta relativa segura sin validarlo.
- **Cómo solucionarlo (paso a paso):**
  1. Sustituir `href={job.url_source}` por `href={getSafeRedirectUrl(job.url_source, '#')}` (o apuntar a `/redirect/${job.id}`).
  2. Validar que `tomb.redirect_path` cumpla `/^\/(?!\/)[a-zA-Z0-9/_-]{1,200}$/` antes de llamar a `permanentRedirect`.

### SEC-2026-048 — Evasión IPv6/CGNAT en `urlSafetyServer.ts` y ausencia de validación DNS en `/api/checkout`
- **Severidad:** Media
- **Componente / Ubicación:** [urlSafetyServer.ts](file:///home/raul/proyecto_empleo/frontend/lib/urlSafetyServer.ts#L21-L35) y [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/route.ts#L60).
- **Descripción técnica e impacto:** `isPrivateOrReservedIp` en `urlSafetyServer.ts` solo filtra prefijos textuales IPv4-mapped básicos (`::ffff:127.`, `10.`, `192.168.`, `169.254.`), omitiendo `::ffff:172.16.0.0/12`, `::ffff:100.64.0.0/10` (donde reside la red Tailscale `100.121.196.18` de `ecosierraserver`), formas hexadecimales `::ffff:7f00:1`, multicast `ff00::/8` y NAT64 `64:ff9b::/96`. Además, `/api/checkout/route.ts` valida `url_source` solo con `isSafePublicUrl` sin comprobar DNS (`isSafePublicUrlWithDns`), permitiendo registrar dominios que resuelven a IPs internas antes de que `quality_gate` los inspeccione.
- **Cómo solucionarlo (paso a paso):**
  1. Normalizar cualquier dirección IPv4 embebida en IPv6 (`::ffff:...` en formato decimal o hex y `64:ff9b::/96`) en `urlSafetyServer.ts` para aplicarle las mismas reglas IPv4 completas (incluyendo `100.64.0.0/10` y `172.16.0.0/12`) y bloquear `ff00::/8`.
  2. Usar `await isSafePublicUrlWithDns(cleanUrlSource)` en `/api/checkout/route.ts`.

### SEC-2026-049 — Orígenes `localhost` / `127.0.0.1` permitidos en producción y redirecciones basadas en `request.nextUrl.origin`
- **Severidad:** Media
- **Componente / Ubicación:** [middleware.ts](file:///home/raul/proyecto_empleo/frontend/middleware.ts#L24) (`L235`, `L248`, `L256`), [actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L47), [urlSafety.ts](file:///home/raul/proyecto_empleo/frontend/lib/urlSafety.ts#L227), [next.config.ts](file:///home/raul/proyecto_empleo/frontend/next.config.ts#L14) y [track-click/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/track-click/route.ts#L74-L75).
- **Descripción técnica e impacto:** En `NODE_ENV === 'production'`, `localhost` y `127.0.0.1` siguen en la lista blanca de orígenes CSRF permitidos, `allowedOrigins` de Server Actions y redirecciones de `track-click`. Si el navegador del administrador visita un servicio local de desarrollo en `localhost:3000`, ese sitio tendría origen autorizado para lanzar peticiones `POST`/Server Actions con cookies hacia `portalempleoit.com`. Asimismo, `middleware.ts` construye varias redirecciones usando `request.nextUrl.origin` en lugar de `BASE_URL`.
- **Cómo solucionarlo (paso a paso):**
  1. Incluir `localhost` y `127.0.0.1` en las listas blancas de CSRF, `allowedOrigins` y `track-click` **solo cuando `process.env.NODE_ENV !== 'production'`**.
  2. Utilizar siempre `BASE_URL` (`https://portalempleoit.com`) para construir redirecciones absolutas en `middleware.ts` en producción.

### SEC-2026-050 — Scripts de terceros (GA, AdSense, OneSignal) activos en memoria al navegar por SPA hacia `/admin/*`
- **Severidad:** Media
- **Componente / Ubicación:** [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L265-L361), `frontend/components/Header.tsx` y `frontend/app/mi-perfil/page.tsx`.
- **Descripción técnica e impacto:** El loader `third-party-lazy-load` de `RootLayout` no excluye `/admin`, y los nuevos accesos directos al panel admin en `Header.tsx` y `mi-perfil/page.tsx` usan navegación cliente SPA (`<Link href="/admin">`). Si el administrador aceptó cookies en una página pública del portal y navega vía `<Link>` a `/admin/metricas` o `/admin/oficina`, los scripts de terceros cargados en `window` (Google Analytics, AdSense o OneSignal) siguen ejecutándose en el mismo contexto DOM mientras se renderizan métricas privadas e ingresos.
- **Cómo solucionarlo (paso a paso):**
  1. En `layout.tsx`, excluir de raíz la inyección de `google-consent-mode-init` y `third-party-lazy-load` cuando la ruta actual empiece por `/admin`, y añadir `if (window.location.pathname.startsWith('/admin')) return;` dentro de `loadGA`, `loadAdSense` y `loadOneSignal`.
  2. Cambiar los enlaces hacia `/admin` en `Header.tsx` y `mi-perfil/page.tsx` de `<Link>` a etiquetas `<a href="/admin">` para forzar recarga limpia del documento bajo la CSP estricta de administración (`buildAdminCsp`).

### SEC-2026-051 — Admisión de URLs protocol-relative (`//evil.com`) y falta de `rel="nofollow ugc"` en `markdown.tsx`
- **Severidad:** Baja / Endurecimiento
- **Componente / Ubicación:** [markdown.tsx](file:///home/raul/proyecto_empleo/frontend/lib/markdown.tsx#L25) (`L41-L44`).
- **Descripción técnica e impacto:** La expresión regular `/^(?:(?:https?|mailto|tel):|[/#])/i` permite cadenas que comiencen por `//` (protocol-relative hacia un host externo arbitrario) sin aplicarles `target="_blank"` ni atributos `nofollow ugc`.
- **Cómo solucionarlo (paso a paso):**
  1. Sustituir el regex por `/^(?:(?:https?|mailto|tel):|\/(?!\/)|#)/i` en `ALLOWED_URI_REGEXP` y `parseInline`.
  2. Añadir `rel="nofollow ugc noopener noreferrer"` en enlaces Markdown externos.

### SEC-2026-052 — Falta de validación Zod de longitudes y URL `linkedin` en `submitPremiumLead`
- **Severidad:** Baja / Endurecimiento
- **Componente / Ubicación:** [actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L452-L457).
- **Descripción técnica e impacto:** A diferencia de `submitSponsoredJob`, `submitPremiumLead` no valida tipos/longitudes con Zod ni verifica que el campo opcional `linkedin` use `https://` seguro de `linkedin.com`, permitiendo almacenar esquemas arbitrarios o textos excesivamente largos.
- **Cómo solucionarlo (paso a paso):**
  1. Validar `submitPremiumLead` con un esquema Zod (`name` máx. 120, `stack` máx. 300, `experience` máx. 50, `linkedin` opcional validado con `isSafePublicUrl` y hostname `linkedin.com`).

### SEC-2026-053 — `isLoopbackRequest` basado solo en cabeceras HTTP en `/api/internal/revalidate`
- **Severidad:** Baja / Endurecimiento
- **Componente / Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/internal/revalidate/route.ts#L14-L28).
- **Descripción técnica e impacto:** Aunque exige `CRON_SECRET` en tiempo constante, `isLoopbackRequest` inspecciona únicamente cabeceras modificables (`Host`, `CF-Connecting-IP`, `X-Forwarded-For`). Si `:3000` quedara expuesto, cualquier atacante podría enviar `Host: 127.0.0.1:3000` sin `CF-Connecting-IP` para superar la guarda de origen local.
- **Cómo solucionarlo (paso a paso):**
  1. Bloquear explícitamente `/api/internal/*` en Nginx (`location ^~ /api/internal/ { return 403; }`) además de cerrar `3000/tcp` al exterior (`SEC-2026-003`), de forma que ninguna petición que entre por `cloudflared` pueda alcanzar nunca `/api/internal/revalidate`.

### SEC-2026-064 — Fuga de emails PII y tokens en URLs hacia Google Analytics antes de la hidratación React
- **Severidad:** Alta
- **Componente / Ubicación:** [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L273-L278), [mi-perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L137-L142) y [empresa-dashboard/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresa-dashboard/page.tsx#L55-L60).
- **Descripción técnica e impacto:** En `layout.tsx`, `third-party-lazy-load` ejecuta `loadGA()` en `<head>` antes de que React hidrate `mi-perfil/page.tsx` y `empresa-dashboard/page.tsx`, donde `history.replaceState` intenta limpiar `?email=...&token=...`. Además, fijar únicamente `page_path` en GA4 no borra el parámetro `dl` (`page_location`), que continúa enviando `window.location.href` completo con emails PII y tokens activos a servidores externos de Google Analytics.
- **Cómo solucionarlo (paso a paso):**
  1. Sustituir enlaces mágicos con `?email=&token=` por un intercambio exclusivamente en servidor que establezca cookie `HttpOnly` y responda con redirección `302` a una URL limpia sin querystring sensible.
  2. Sanitizar explícitamente tanto `page_path` como `page_location` en la inicialización de GA4 en `layout.tsx` (o suprimir la carga de GA4 en rutas privadas/con parámetros sensibles).

### SEC-2026-067 — Enlaces externos sin validación `getSafeRedirectUrl` ni `referrerPolicy="no-referrer"` en paneles admin
- **Severidad:** Media
- **Componente / Ubicación:** [PendingJobsModeration.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/PendingJobsModeration.tsx#L165-L172) y [OficinaClient.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/oficina/OficinaClient.tsx#L360-L368).
- **Descripción técnica e impacto:** Ambos componentes de administración renderizan `<a href={...}>` directamente con URLs potencialmente no confiables (`job.url_source` capturada por scrapers o `ev.details.pr_url`) sin filtrarlas con `getSafeRedirectUrl` ni declarar `referrerPolicy="no-referrer"`. Esto expone al navegador del administrador a esquemas no seguros y filtra la cabecera `Referer` administrativa al inspeccionar dominios en cuarentena.
- **Cómo solucionarlo (paso a paso):**
  1. Validar todo `href` saliente con `getSafeRedirectUrl` (restringiendo a `https:` / `http:`) antes de renderizarlo.
  2. Añadir `rel="noopener noreferrer"` y `referrerPolicy="no-referrer"` en cada enlace externo dentro de `/admin/*`.

### SEC-2026-070 — `opengraph-image` apuntando a `db_proxy.php` legado sin HMAC y 13 rutas OG sin rate limit
- **Severidad:** Media
- **Componente / Ubicación:** [job/[id]/opengraph-image.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/%5Bid%5D/opengraph-image.tsx#L6-L55) y las restantes rutas dinámicas `opengraph-image.tsx` (13 rutas en total).
- **Descripción técnica e impacto:** `job/[id]/opengraph-image.tsx` corre en runtime `edge` consultando el endpoint legado `https://mail.portalempleoit.com/db_proxy.php` sin firma HMAC. Asimismo, ninguna de las 13 rutas `opengraph-image.tsx` dispone de rate limiting frente a peticiones masivas de rasterización PNG con Satori/Resvg.
- **Cómo solucionarlo (paso a paso):**
  1. Migrar `job/[id]/opengraph-image.tsx` a runtime Node.js consultando directamente MySQL local (con caché acotada) y eliminar cualquier referencia a `db_proxy.php`.
  2. Aplicar caché HTTP/ISR prolongada y rate limiting específico en Nginx/middleware sobre las rutas `opengraph-image` para evitar agotamiento de CPU.

---

## BLOQUE E — Oficina Autónoma de Agentes 24/7, Sandbox IA, Scrapers, Secretos y CI/CD

### SEC-2026-054 — Prompt Injection Indirecto → Evasión de Sandbox AST → Ejecución de Código Arbitrario y Persistencia en Producción (Modo B `maintainer.py`)
- **Severidad:** Crítica
- **Componente / Ubicación:** [maintainer.py](file:///home/raul/proyecto_empleo/backend/agents/maintainer.py#L74-L99), `L184-L240` y `L368-L386`.
- **Descripción técnica e impacto:** Cuando un scraper externo devuelve 0 resultados dos veces seguidas, `_capture_scraper_sample` descarga hasta 4.500 caracteres de la página o API externa y los inyecta en el prompt del LLM pidiendo generar el código Python completo de `backend/scrapers/*.py` (`patched_code`):
  1. Si la web externa contiene una inyección de prompt indirecta, la validación estática `_validate_patched_python` usa una **lista negra trivial** (`subprocess`, `os`, `ctypes`, `shutil`, `socket`, `eval`, `exec`, `compile`, `__import__`), fácilmente evadible en Python vía `import importlib`, `import builtins`, `getattr`, `import pathlib`, `open(...)`, introspección de subclases/dunders o exfiltración HTTP con `requests`/`httpx`.
  2. `run_sandbox_dryrun_and_tests` ejecuta el código resultante directamente bajo `User=ecosierra` pasándole todo `os.environ` salvo `DATABASE_URL` (**exponiendo en el subproceso `GITHUB_AUTOFIX_PAT`, `TELEGRAM_TOKEN`, `AGENTS_MYSQL_PASSWORD`, `MYSQL_PASSWORD`, `GEMINI_API_KEY`, `GROQ_API_KEY` y `OPENROUTER_API_KEY`**).
  3. Si el código devuelve al menos 1 diccionario con `title` y `url_source`, `target_path.write_text(...)` sobrescribe automáticamente el archivo real del scraper en `/var/www/proyecto_empleo/backend/scrapers/`.
- **Cómo solucionarlo (paso a paso):**
  1. Sustituir la lista negra de `_validate_patched_python` por una **lista blanca estricta de imports** (`json`, `re`, `datetime`, `typing`, `urllib.parse`, `bs4`, `defusedxml.ElementTree`, `logic.scraper_http`, `logic.tdm`, `logic.salary_parser`) y rechazar mediante AST cualquier acceso a atributos dunder (`attr.startswith('__')`), llamadas `getattr`/`setattr`/`delattr`/`open`/`globals`/`locals`/`vars`/`breakpoint`/`input`/`type` y nodos fuera de un subconjunto seguro.
  2. Ejecutar `--dry-run` con un `env` **limpio y vacío de secretos** (`{"PATH": "/usr/bin:/bin", "PYTHONPATH": str(tmp_backend), "LANG": "C.UTF-8"}`) y aislar el proceso dentro de `bubblewrap` (`bwrap`) sin acceso a red salvo los endpoints permitidos ni acceso de lectura a `/etc/proyecto_empleo`, `.env` o `/home`.
  3. Cambiar el flujo de Modo B para que **no aplique ni persista automáticamente parches Python generados por LLM en producción** sin validación humana (enviando propuesta en rama `autofix/*` / aprobación en 1 clic desde `/admin/oficina` o Telegram), o limitar el auto-parcheo exclusivamente a selectores declarativos JSON/CSS sin ejecución de código nuevo.

### SEC-2026-055 — SSRF por redirección HTTP (`follow_redirects=True`) en `quality_gate.py`, `freshness.py` y `seo_writer.py`
- **Severidad:** Alta
- **Componente / Ubicación:** [quality_gate.py](file:///home/raul/proyecto_empleo/backend/agents/quality_gate.py#L114-L116), [freshness.py](file:///home/raul/proyecto_empleo/backend/agents/freshness.py#L80) y [seo_writer.py](file:///home/raul/proyecto_empleo/backend/agents/seo_writer.py#L56).
- **Descripción técnica e impacto:** Los tres agentes validan la URL inicial con `is_safe_public_url(..., resolve_dns=True)`, pero acto seguido realizan la petición HTTP con `httpx` habilitando `follow_redirects=True` sin utilizar `safe_http_get`/`safe_http_head` ni fijar IPs por salto. En concreto, `quality_gate.py` verifica URLs introducidas por usuarios anónimos en ofertas gratuitas (`url_source`): un servidor externo malicioso pasa la validación inicial y responde con `302 Location: http://127.0.0.1:20241/metrics` (métricas de `cloudflared`), `http://127.0.0.1:3000/...` o cualquier host interno/Tailscale, filtrando además códigos HTTP o mensajes en `moderation_notes`.
- **Cómo solucionarlo (paso a paso):**
  1. Reemplazar `httpx.head(..., follow_redirects=True)` y `httpx.get(..., follow_redirects=True)` en `quality_gate.py` y `seo_writer.py` por `safe_http_head` y `safe_http_get` de `backend/logic/ssrf.py`.
  2. Implementar un helper asíncrono `async_safe_http_head` en `backend/logic/ssrf.py` con `follow_redirects=False` que valide sintaxis, resuelva DNS y verifique IP pública en **cada salto de redirección** (hasta 3 saltos) para `freshness.py`.

### SEC-2026-056 — Filtración de `TELEGRAM_TOKEN`, claves API y PII residual en trazas de error, logs y prompts LLM
- **Severidad:** Alta
- **Componente / Ubicación:** [privacy.py](file:///home/raul/proyecto_empleo/backend/logic/privacy.py#L16-L24), [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L90-L95) y [telegram_bot.py](file:///home/raul/proyecto_empleo/backend/telegram_bot.py#L67).
- **Descripción técnica e impacto:** Cuando falla una petición `requests`/`httpx` contra la API de Telegram, la excepción incluye la URL completa `https://api.telegram.org/bot<TELEGRAM_TOKEN>/...`. `redact_secrets()` no incluye patrones para tokens de bot Telegram, PATs de GitHub (`ghp_`, `github_pat_`), claves Stripe (`sk_live_`, `whsec_`), Groq (`gsk_`), Gemini (`AIza...`) ni Resend (`re_...`). Esas trazas de error terminan guardadas en `agent_runs.last_error_message`, escritas en `portal-agents.log` y, en Modo A (`maintainer.py`), enviadas a LLMs externos e incluidas en el cuerpo de Pull Requests en GitHub. Además, `sanitize_pii_for_llm` solo redacta IPv4 y omite IPv6, teléfonos y DNI/NIE.
- **Cómo solucionarlo (paso a paso):**
  1. Ampliar `redact_secrets()` en `backend/logic/privacy.py` con expresiones regulares para: `/bot\d+:[A-Za-z0-9_-]+`, `(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]+`, `github_pat_[A-Za-z0-9_]+`, `(?:sk|rk)_(?:live|test)_[A-Za-z0-9]+`, `whsec_[A-Za-z0-9]+`, `gsk_[A-Za-z0-9]+`, `AIza[0-9A-Za-z_-]{30,}` y `re_[A-Za-z0-9_]{16,}`.
  2. Ampliar `sanitize_pii_for_llm` con redacción de direcciones IPv6, teléfonos españoles (`+34`/`6xx-9xx`) y DNI/NIE, aplicando `redact_secrets` en todas las excepciones de `telegram_bot.py`, `BaseAgentRunner` y `maintainer.py`.

### SEC-2026-057 — Exposición de `GITHUB_AUTOFIX_PAT` en argumentos de proceso (`/proc/<pid>/cmdline`) en Modo A
- **Severidad:** Alta
- **Componente / Ubicación:** [maintainer.py](file:///home/raul/proyecto_empleo/backend/agents/maintainer.py#L417-L424).
- **Descripción técnica e impacto:** Clonar el repositorio con `git clone https://x-access-token:{pat}@github.com/...` coloca el token `GITHUB_AUTOFIX_PAT` en claro dentro de los argumentos de línea de comandos visibles vía `ps aux` / `/proc/<pid>/cmdline` y lo deja escrito dentro de `.git/config` del worktree temporal.
- **Cómo solucionarlo (paso a paso):**
  1. Clonar la URL limpia `https://github.com/{repo_slug}.git` sin credenciales embebidas.
  2. Inyectar la autorización únicamente en variables de entorno transitorias de `subprocess.run` (`GIT_CONFIG_COUNT=1`, `GIT_CONFIG_KEY_0=http.https://github.com/.extraheader`, `GIT_CONFIG_VALUE_0="AUTHORIZATION: basic <base64(x-access-token:pat)>"` y `GIT_TERMINAL_PROMPT=0`), evitando toda exposición en `cmdline` o en disco.

### SEC-2026-058 — Parseo XML inseguro (`xml.etree.ElementTree`) expuesto a *Billion Laughs* DoS en feeds externos
- **Severidad:** Media
- **Componente / Ubicación:** [seo_writer.py](file:///home/raul/proyecto_empleo/backend/agents/seo_writer.py#L10) (`L59`), [wwr.py](file:///home/raul/proyecto_empleo/backend/scrapers/wwr.py#L17) y [pythonorg.py](file:///home/raul/proyecto_empleo/backend/scrapers/pythonorg.py#L15).
- **Descripción técnica e impacto:** `xml.etree.ElementTree` de la librería estándar de Python es vulnerable a expansión exponencial de entidades XML y referencias externas DTD (*Billion Laughs* DoS), pudiendo agotar el límite `MemoryMax=1G` de `portal-agents.service` a partir de un feed RSS manipulado, a pesar de que `defusedxml==0.7.1` ya está listado en `backend/requirements.txt`.
- **Cómo solucionarlo (paso a paso):**
  1. Reemplazar `import xml.etree.ElementTree as ET` por `from defusedxml import ElementTree as ET` en `seo_writer.py`, `scrapers/wwr.py` y `scrapers/pythonorg.py`.
  2. Añadir un test estático en `backend/tests/test_phase1_infrastructure.py` que falle si algún módulo del backend importa `xml.etree`.

### SEC-2026-059 — Evasión de validación SSRF para direcciones IPv6 mapeadas a IPv4 (`::ffff:100.64.x.x`) en `backend/logic/ssrf.py`
- **Severidad:** Media
- **Componente / Ubicación:** [ssrf.py](file:///home/raul/proyecto_empleo/backend/logic/ssrf.py#L18-L35).
- **Descripción técnica e impacto:** En Python, `ipaddress.ip_address("::ffff:100.121.196.18")` devuelve un objeto `IPv6Address` cuya propiedad `.is_private` en `100.64.0.0/10` (CGNAT / Tailscale) es `False` y que salta la comprobación `isinstance(ip_obj, ipaddress.IPv4Address) and ip_obj in _CGNAT_NET`. Un registro DNS `AAAA` apuntando a `::ffff:100.121.196.18` supera `_is_public_ip()` como `True`.
- **Cómo solucionarlo (paso a paso):**
  1. Al principio de `_is_public_ip(ip_str)`, comprobar `if isinstance(ip_obj, ipaddress.IPv6Address) and ip_obj.ipv4_mapped is not None: ip_obj = ip_obj.ipv4_mapped` antes de evaluar las reglas IPv4 (incluido `_CGNAT_NET`), y bloquear adicionalmente el prefijo NAT64 `64:ff9b::/96`.

### SEC-2026-060 — Falta de validación de confinamiento de ruta (`backup_path`) en auto-rollback de Modo B
- **Severidad:** Media
- **Componente / Ubicación:** [maintainer.py](file:///home/raul/proyecto_empleo/backend/agents/maintainer.py#L299-L306).
- **Descripción técnica e impacto:** `_rollback_failed_mode_b_if_needed` toma `backup_path` desde `agent_events.details_json` y sobrescribe `backend/scrapers/*.py` comprobando únicamente `backup_file.is_file()`, sin verificar que `backup_path` no sea un symlink y pertenezca estrictamente al directorio `_forensics_dir()`.
- **Cómo solucionarlo (paso a paso):**
  1. Verificar `not backup_file.is_symlink()` y `backup_file.resolve().is_relative_to(_forensics_dir().resolve())` antes de leer el respaldo.
  2. Validar el contenido restaurado mediante `_validate_patched_python` antes de escribirlo en `backend/scrapers/`.

### SEC-2026-061 — Código legado `db_proxy.php` y workflows retirados aún invocables por `workflow_dispatch` en GitHub Actions
- **Severidad:** Media
- **Componente / Ubicación:** [db_proxy.php](file:///home/raul/proyecto_empleo/db_proxy.php) y `.github/workflows/{deploy_cpanel.yml,scrape_cron.yml,generate_news.yml,weekly_email.yml}`.
- **Descripción técnica e impacto:** Mantiene en el repositorio un proxy SQL HTTP legado y workflows obsoletos con `workflow_dispatch` (incluyendo envío de código y rutas por FTP en `deploy_cpanel.yml`) junto con referencias a decenas de secretos heredados en GitHub Actions, incrementando la superficie ante un compromiso de permisos de repositorio o ejecución accidental.
- **Cómo solucionarlo (paso a paso):**
  1. Eliminar `db_proxy.php` y los workflows retirados (`deploy_cpanel.yml`, `scrape_cron.yml`, `generate_news.yml`, `weekly_email.yml`) del árbol activo.
  2. Auditar y eliminar en GitHub (`Settings -> Secrets and variables -> Actions`) los secretos antiguos que ya no utilicen `ci.yml` o `deploy_server.yml` (como `FTP_*`, `DATABASE_URL` remoto, etc.).

### SEC-2026-062 — Endurecimiento Supply Chain en CI/CD (`@tag` mutables, `accept-new` SSH, falta de `pip-audit` y rango de `next` en `package.json`)
- **Severidad:** Baja / Endurecimiento
- **Componente / Ubicación:** [.github/workflows/deploy_server.yml](file:///home/raul/proyecto_empleo/.github/workflows/deploy_server.yml#L39) (`L63`), [.github/workflows/ci.yml](file:///home/raul/proyecto_empleo/.github/workflows/ci.yml#L17) y [package.json](file:///home/raul/proyecto_empleo/frontend/package.json#L19).
- **Descripción técnica e impacto:**
  1. Las GitHub Actions de terceros (`tailscale/github-action@v4`, `actions/checkout@v7`) están fijadas por etiqueta mutable en lugar de SHA completo de commit, exponiendo el pipeline a compromiso de etiquetas upstream.
  2. `deploy_server.yml` utiliza `StrictHostKeyChecking=accept-new` (TOFU en cada runner efímero) en vez de validar la clave pública SSH exacta de `ecosierraserver`.
  3. `ci.yml` audita paquetes npm con `npm audit` pero no ejecuta auditoría de vulnerabilidades Python (`pip-audit`) sobre `backend/requirements.txt` (y continúa si hay advisories `high` con `|| true`).
  4. `frontend/package.json` declara `"next": "^15.1.6"` aunque `package-lock.json` fija `15.5.29` (una reinstalación sin lockfile podría descargar una compilación vulnerable si fallase la caché).
- **Cómo solucionarlo (paso a paso):**
  1. Fijar todas las `uses:` en `.github/workflows/*.yml` por su commit SHA completo de 40 caracteres, manteniendo actualizaciones automatizadas vía `.github/dependabot.yml`.
  2. Guardar la clave pública SSH real de `ecosierraserver` en el secret `SSH_KNOWN_HOSTS` y cambiar la conexión de despliegue a `StrictHostKeyChecking=yes` con `UserKnownHostsFile`.
  3. Incorporar `pip-audit -r backend/requirements.txt` en `ci.yml` y elevar la puerta mínima de `npm audit` tras resolver dependencias vulnerables.
  4. Alinear `"next": "^15.5.29"` (o versión exacta parcheada vigente) en `frontend/package.json`.

### SEC-2026-065 — Vulnerabilidades activas en `npm audit --omit=dev` (`dompurify` mXSS / `postcss`) ocultas por `|| true` en CI
- **Severidad:** Alta
- **Componente / Ubicación:** Dependencias de producción en `ecosierraserver` (`npm audit --omit=dev`), [package.json](file:///home/raul/proyecto_empleo/frontend/package.json#L1-L37) y `.github/workflows/ci.yml:34`.
- **Descripción técnica e impacto:** La auditoría en vivo `npm audit --omit=dev` en `ecosierraserver` reporta 2 vulnerabilidades HIGH y 2 MODERATE: `dompurify < 3.5.0` (`GHSA-hrxw-jjj6-2g2j`, bypass mXSS) y `postcss <= 8.5.22` (`GHSA-6g55-p6wh-862q`, `GHSA-r28c-9q8g-f849`, `GHSA-qx2v-qp2m-jg93`, lectura arbitraria de `.map` y XSS). En `.github/workflows/ci.yml:34`, la instrucción `npm audit --audit-level=high || true` silencia los fallos e impide que bloqueen el pipeline.
- **Cómo solucionarlo (paso a paso):**
  1. Actualizar `isomorphic-dompurify` / `dompurify` (`>= 3.5.0`) y `postcss` a versiones parcheadas en `frontend/package.json` y regenerar `package-lock.json`.
  2. Eliminar `|| true` de `npm audit --audit-level=high` en `.github/workflows/ci.yml` para que nuevas vulnerabilidades altas o críticas detengan la integración.

### SEC-2026-069 — Purga de retención RGPD (`cleanup_retention.py`) bloqueada por falta de permiso `DELETE` y tokens revocados sin purga
- **Severidad:** Media
- **Componente / Ubicación:** [cleanup_retention.py](file:///home/raul/proyecto_empleo/backend/cleanup_retention.py#L45-L70), [freshness.py](file:///home/raul/proyecto_empleo/backend/agents/freshness.py) y tablas `subscribers`, `revoked_admin_sessions`, `revoked_magic_tokens`.
- **Descripción técnica e impacto:** `cleanup_retention.py` (invocado los domingos por `freshness.py` usando la cuenta MySQL `portal_agents`) intenta eliminar registros de `subscribers` no confirmados con más de 30 días, pero `portal_agents` carece de permiso `DELETE` sobre `subscribers`, haciendo fallar silenciosamente la purga RGPD. Además, `revoked_admin_sessions` y `revoked_magic_tokens` no tienen tarea programada de limpieza tras expirar su TTL.
- **Cómo solucionarlo (paso a paso):**
  1. Ejecutar la purga de retención bajo una cuenta de mantenimiento con privilegio `DELETE` acotado a registros expirados (sin silenciar errores en logs/alertas).
  2. Incorporar en `cleanup_retention.py` el borrado periódico de filas vencidas (`expires_at < NOW()`) en `revoked_admin_sessions` y `revoked_magic_tokens`.

### SEC-2026-071 — Scrapers (`job_spider.py` / `pipelines.py`) insertando URLs sin `is_safe_public_url` ni `DOWNLOAD_MAXSIZE`
- **Severidad:** Media
- **Componente / Ubicación:** [job_spider.py](file:///home/raul/proyecto_empleo/backend/job_aggregator/spiders/job_spider.py) y [pipelines.py](file:///home/raul/proyecto_empleo/backend/job_aggregator/pipelines.py).
- **Descripción técnica e impacto:** El flujo de scraping inserta ofertas directamente con `is_active = TRUE` sin validar sus URLs con `is_safe_public_url` (`backend/logic/ssrf.py`) y sin definir `DOWNLOAD_MAXSIZE`, permitiendo guardar enlaces inseguros o agotar memoria/disco ante respuestas HTTP sobredimensionadas.
- **Cómo solucionarlo (paso a paso):**
  1. Validar toda URL extraída mediante `is_safe_public_url` (`ssrf.py`) en `pipelines.py` antes de persistir o activar la oferta.
  2. Configurar un límite estricto `DOWNLOAD_MAXSIZE` (por ejemplo, `5 * 1024 * 1024` bytes) y timeouts acotados en `job_spider.py` / configuración de Scrapy.

---

## Plan Maestro de Remediación Priorizado por Fases (Para Ejecutar Tras Aprobación)

### Fase S1 — Blindaje Crítico Inmediato de Servidor, Red y Secretos (1–2 horas · sin cambiar UX)
- **Objetivo:** Cerrar todos los vectores de escalada a `root`, bypass de Cloudflare/WAF, bypass de Turnstile, bypass financiero de `amount_total === 0` y ejecución arbitraria desde Modo B.
- **Hallazgos incluidos:** `SEC-2026-001`, `SEC-2026-002`, `SEC-2026-003`, `SEC-2026-004`, `SEC-2026-005`, `SEC-2026-015`, `SEC-2026-016`, `SEC-2026-018`, `SEC-2026-019`, `SEC-2026-029`, `SEC-2026-054`.

### Fase S2 — Blindaje Alto de Autenticación, Sesiones, IDOR, RGPD, XSS, Fugas GA y Supply Chain (2–3 horas)
- **Objetivo:** Proteger identidad de usuarios/admin, cerrar acceso IDOR B2B, blindar supresión RGPD, sellar fugas de XSS/mXSS/SVG/GA4/middleware bypass, retirar restos PHP legados y asegurar dependencias.
- **Hallazgos incluidos:** `SEC-2026-006`, `SEC-2026-007`, `SEC-2026-017`, `SEC-2026-020`, `SEC-2026-030`, `SEC-2026-031`, `SEC-2026-032`, `SEC-2026-033`, `SEC-2026-044`, `SEC-2026-045`, `SEC-2026-046`, `SEC-2026-055`, `SEC-2026-056`, `SEC-2026-057`, `SEC-2026-063`, `SEC-2026-064`, `SEC-2026-065`.

### Fase S3 — Endurecimiento Medio de Infraestructura, APIs, Sesiones, Feeds/OG, CSP/SPA y Agentes/Scrapers (2–3 horas)
- **Objetivo:** Asegurar Redis, systemd, Nginx, flujo 2FA revocable, sesión reclutador `HttpOnly`, carreras en reset-password, Turnstile en checkouts, consultas `LIKE`, rutas OG/feeds, retención RGPD y scrapers/parsers XML/IPv6.
- **Hallazgos incluidos:** `SEC-2026-008`, `SEC-2026-009`, `SEC-2026-010`, `SEC-2026-011`, `SEC-2026-021`, `SEC-2026-022`, `SEC-2026-023`, `SEC-2026-024`, `SEC-2026-025`, `SEC-2026-026`, `SEC-2026-034`, `SEC-2026-035`, `SEC-2026-036`, `SEC-2026-037`, `SEC-2026-038`, `SEC-2026-039`, `SEC-2026-040`, `SEC-2026-047`, `SEC-2026-048`, `SEC-2026-049`, `SEC-2026-050`, `SEC-2026-058`, `SEC-2026-059`, `SEC-2026-060`, `SEC-2026-061`, `SEC-2026-066`, `SEC-2026-067`, `SEC-2026-068`, `SEC-2026-069`, `SEC-2026-070`, `SEC-2026-071`.

### Fase S4 — Higiene Final, Cache Headers, Supply Chain CI/CD y Suite de Tests de Regresión de Seguridad (1–2 horas)
- **Objetivo:** Consolidar defensa en profundidad, endurecer cabeceras `Cache-Control`, reducir superficie residual y blindar que ninguna futura actualización reintroduzca vulnerabilidades cubiertas.
- **Hallazgos incluidos:** `SEC-2026-012`, `SEC-2026-013`, `SEC-2026-014`, `SEC-2026-027`, `SEC-2026-028`, `SEC-2026-041`, `SEC-2026-042`, `SEC-2026-043`, `SEC-2026-051`, `SEC-2026-052`, `SEC-2026-053`, `SEC-2026-062`, `SEC-2026-072`.
