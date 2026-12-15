---
name: revisar-servidor
description: Revisa el estado del servidor ecosierraserver, errores recientes en logs, servicios, RAM/disco y rutas críticas en modo solo lectura mediante server_doctor. Úsala cuando el usuario pida revisar errores, fallos o salud del servidor.
---

# Skill: Revisar Servidor (`ecosierraserver`)

Usa esta skill cuando el usuario pregunte si hay errores en el servidor, si algo se ha caído, o pida revisar la salud de producción.

## 1. Ejecución en Solo Lectura (vía Tailscale SSH)

Ejecuta el diagnóstico remoto sin modificar archivos ni reiniciar servicios:

```bash
ssh ecosierra@100.121.196.18 'cd /var/www/proyecto_empleo/backend && venv/bin/python -m agents.server_doctor --since 60m --format md'
```

Si necesitas salida estructurada para cruzar datos o ampliar la ventana a 24 horas:

```bash
ssh ecosierra@100.121.196.18 'cd /var/www/proyecto_empleo/backend && venv/bin/python -m agents.server_doctor --since 24h --format json'
```

### Códigos de salida de `server_doctor`
- `0`: Todo en verde (`🟢 OK`).
- `1`: Avisos (`🟡 AVISO`), sin errores críticos.
- `2`: Errores o fallos críticos (`🔴 CRÍTICO/ERROR`).

> Nota: si el comando remoto sale con `1` o `2`, el propio comando devuelve por `stdout` el informe completo; lee siempre la salida aunque el exit code sea distinto de 0.

## 2. Cómo Interpretar y Responder

1. **Presenta primero el semáforo por área** (`Web y Túnel`, `Rutas Críticas`, `Servicios`, `Logs y Kernel`, `Recursos`, `MySQL y Redis`, `Disco y Backups R2`).
2. **Si hay errores o avisos:**
   - Indica la causa probable citando las huellas redactadas o códigos exactos devueltos por `server_doctor`.
   - Propón la remediación paso a paso basándote en `docs/cerebro/04_MEMORIA_OPERATIVA/runbooks_emergencia.md`.
   - **Nunca** apliques reinicios (`systemctl restart`, `pm2 restart`) ni edites `.env` o archivos en producción sin pedir confirmación explícita al usuario antes.
3. **Privacidad obligatoria:** `server_doctor` ya redacta PII y secretos, pero nunca copies ni muestres emails, IPs de clientes ni tokens si inspeccionas manualmente un archivo adicional.
