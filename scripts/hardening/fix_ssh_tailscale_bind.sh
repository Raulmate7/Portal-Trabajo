#!/usr/bin/env bash
set -euo pipefail

# Restringe OpenSSH (ssh.socket / sshd) exclusivamente a Tailscale y loopback (127.0.0.1)
# para eliminar exposición en 0.0.0.0:22 / [::]:22 (sec_perimeter · listening_port_exposed).
# Idempotente: ejecutar en ecosierraserver con:
#   sudo bash /var/www/proyecto_empleo/scripts/hardening/fix_ssh_tailscale_bind.sh

if [ "${EUID:-$(id -u)}" -ne 0 ]; then
  echo "Ejecuta con sudo: sudo bash $0" >&2
  exit 1
fi

[ -s /home/ecosierra/.ssh/authorized_keys ] || {
  echo "Error: /home/ecosierra/.ssh/authorized_keys vacío; abortando para no bloquear acceso." >&2
  exit 1
}

if ! command -v tailscale >/dev/null 2>&1; then
  echo "Error: tailscale CLI no encontrado; abortando para no perder acceso SSH." >&2
  exit 1
fi

TS_IP4="$(tailscale ip -4 2>/dev/null | head -n 1 | tr -d '[:space:]')"
TS_IP6="$(tailscale ip -6 2>/dev/null | head -n 1 | tr -d '[:space:]' || true)"

if ! printf '%s' "$TS_IP4" | grep -qE '^100\.[0-9]+\.[0-9]+\.[0-9]+$'; then
  echo "Error: IP Tailscale IPv4 inválida ('${TS_IP4}'); abortando." >&2
  exit 1
fi

{
  cat <<'CONF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
X11Forwarding no
MaxAuthTries 3
LoginGraceTime 30
AllowUsers ecosierra
ListenAddress 127.0.0.1
CONF
  printf 'ListenAddress %s\n' "$TS_IP4"
  if printf '%s' "$TS_IP6" | grep -qE '^fd7a:[0-9a-fA-F:]+$'; then
    printf 'ListenAddress %s\n' "$TS_IP6"
  fi
} > /etc/ssh/sshd_config.d/99-hardening.conf
chmod 0644 /etc/ssh/sshd_config.d/99-hardening.conf

sshd -t

if systemctl list-unit-files ssh.socket >/dev/null 2>&1; then
  mkdir -p /etc/systemd/system/ssh.socket.d
  chmod 0755 /etc/systemd/system/ssh.socket.d
  {
    cat <<EOF
[Socket]
ListenStream=
ListenStream=127.0.0.1:22
ListenStream=${TS_IP4}:22
EOF
    if printf '%s' "$TS_IP6" | grep -qE '^fd7a:[0-9a-fA-F:]+$'; then
      printf 'ListenStream=[%s]:22\n' "$TS_IP6"
    fi
    printf 'FreeBind=yes\n'
  } > /etc/systemd/system/ssh.socket.d/listen-tailscale.conf
  chmod 0644 /etc/systemd/system/ssh.socket.d/listen-tailscale.conf

  systemctl daemon-reload
  if systemctl is-enabled --quiet ssh.socket 2>/dev/null || systemctl is-active --quiet ssh.socket 2>/dev/null; then
    systemctl restart ssh.socket
  fi
fi

systemctl reload ssh 2>/dev/null || systemctl restart ssh

echo "Sockets TCP :22 activos tras hardening:"
ss -H -tln sport = :22
