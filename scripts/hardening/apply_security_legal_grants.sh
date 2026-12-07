#!/usr/bin/env bash
set -euo pipefail

# Privilegios mínimos MySQL para los 6 agentes de Seguridad y Legal (Oficina de Cumplimiento)
# y para el panel web /admin/seguridad-legal.
# Idempotente: ejecutar en ecosierraserver con:
#   sudo bash /var/www/proyecto_empleo/scripts/hardening/apply_security_legal_grants.sh

if [ "${EUID:-$(id -u)}" -ne 0 ]; then
  echo "Ejecuta con sudo: sudo bash $0" >&2
  exit 1
fi

MYSQL_CMD=(mysql)
if ! "${MYSQL_CMD[@]}" -e "SELECT 1" >/dev/null 2>&1; then
  if [ -r /etc/mysql/debian.cnf ]; then
    MYSQL_CMD=(mysql --defaults-file=/etc/mysql/debian.cnf)
  fi
fi

if ! "${MYSQL_CMD[@]}" -e "SELECT 1" >/dev/null 2>&1; then
  echo "Error: no se pudo autenticar en MySQL como root ni vía /etc/mysql/debian.cnf." >&2
  exit 1
fi

echo "== Aplicando privilegios mínimos para Oficina de Cumplimiento (portal_agents y portal_user) =="
"${MYSQL_CMD[@]}" <<'SQL'
GRANT SELECT, INSERT, UPDATE ON portal_empleo.security_legal_findings TO 'portal_agents'@'localhost', 'portal_agents'@'127.0.0.1';
GRANT SELECT ON portal_empleo.admin_audit_logs TO 'portal_agents'@'localhost', 'portal_agents'@'127.0.0.1';
GRANT SELECT ON portal_empleo.admin_security_state TO 'portal_agents'@'localhost', 'portal_agents'@'127.0.0.1';
GRANT SELECT (used_at, created_at, expires_at), DELETE ON portal_empleo.user_email_verifications TO 'portal_agents'@'localhost', 'portal_agents'@'127.0.0.1';
GRANT SELECT, DELETE ON portal_empleo.revoked_admin_sessions TO 'portal_agents'@'localhost', 'portal_agents'@'127.0.0.1';
GRANT SELECT, DELETE ON portal_empleo.revoked_magic_tokens TO 'portal_agents'@'localhost', 'portal_agents'@'127.0.0.1';
GRANT SELECT (expires_at, revoked, created_at), DELETE ON portal_empleo.admin_trusted_devices TO 'portal_agents'@'localhost', 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE ON portal_empleo.security_legal_findings TO 'portal_user'@'localhost';
FLUSH PRIVILEGES;
SQL

echo "Privilegios de Seguridad y Legal aplicados correctamente."
