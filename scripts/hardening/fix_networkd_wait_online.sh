#!/usr/bin/env bash
set -euo pipefail

# Corrige el timeout de systemd-networkd-wait-online.service cuando hay interfaces
# secundarias sin cable (ej. enp3s0 no-carrier junto a enp4s0 routable en ecosierraserver).
# Idempotente: ejecutar en ecosierraserver con:
#   sudo bash /var/www/proyecto_empleo/scripts/hardening/fix_networkd_wait_online.sh

if [ "${EUID:-$(id -u)}" -ne 0 ]; then
  echo "Ejecuta con sudo: sudo bash $0" >&2
  exit 1
fi

DROPIN_DIR="/etc/systemd/system/systemd-networkd-wait-online.service.d"
DROPIN_FILE="${DROPIN_DIR}/99-override.conf"

mkdir -p "$DROPIN_DIR"
chmod 0755 "$DROPIN_DIR"

cat > "$DROPIN_FILE" <<'EOF'
[Service]
ExecStart=
ExecStart=/lib/systemd/systemd-networkd-wait-online --any --dns -o routable --timeout=30
EOF
chmod 0644 "$DROPIN_FILE"

systemctl daemon-reload
systemctl reset-failed systemd-networkd-wait-online.service 2>/dev/null || true
systemctl restart systemd-networkd-wait-online.service

echo "Estado systemd-networkd-wait-online.service: $(systemctl is-active systemd-networkd-wait-online.service || true)"
FAILED_UNITS="$(systemctl --failed --no-legend --plain || true)"
if [ -n "$FAILED_UNITS" ]; then
  echo "Unidades aún en failed:"
  echo "$FAILED_UNITS"
  exit 1
fi

echo "✅ Sin unidades systemd en estado failed."
