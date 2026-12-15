#!/bin/bash
# ==============================================================================
# SIMULACRO AUTOMATIZADO DE RESTAURACIÓN MYSQL (PORTAL EMPLEO IT) — M10-042
# ==============================================================================
# Descarga el último respaldo cifrado (.age) desde Cloudflare R2 (o toma el
# último local si no hay destino remoto), valida SHA-256, descifra, comprueba
# gzip, restaura sobre la base temporal 'portal_backup_verify', verifica conteos
# básicos y elimina la base temporal al finalizar.
# ==============================================================================

set -euo pipefail
umask 077

BACKUP_ENV_FILE="${BACKUP_ENV_FILE:-/etc/proyecto_empleo/backup.env}"
if [ -f "$BACKUP_ENV_FILE" ]; then
    set -a
    # shellcheck disable=SC1090
    source "$BACKUP_ENV_FILE"
    set +a
fi

DEDICATED_CNF="/etc/proyecto_empleo/backup.my.cnf"
VERIFY_DB="${VERIFY_DB:-portal_backup_verify}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/proyecto_empleo/mysql}"
RCLONE_CONF="${RCLONE_CONFIG:-/etc/proyecto_empleo/rclone.conf}"
TMP_DIR="$(mktemp -d)"
MYSQL_CNF_USE="$DEDICATED_CNF"

cleanup() {
    if [ -f "$MYSQL_CNF_USE" ]; then
        mysql --defaults-extra-file="$MYSQL_CNF_USE" -e "DROP DATABASE IF EXISTS \`${VERIFY_DB}\`;" >/dev/null 2>&1 || true
    fi
    rm -rf "$TMP_DIR"
}
trap cleanup EXIT

if [ ! -f "$MYSQL_CNF_USE" ]; then
    : "${DB_USER:?Se requiere DB_USER o /etc/proyecto_empleo/backup.my.cnf}"
    : "${DB_PASS:?Se requiere DB_PASS o /etc/proyecto_empleo/backup.my.cnf}"
    DB_HOST="${DB_HOST:-localhost}"
    MYSQL_CNF_USE="${TMP_DIR}/verify.my.cnf"
    cat > "$MYSQL_CNF_USE" <<EOF
[client]
host=${DB_HOST}
user=${DB_USER}
password=${DB_PASS}
EOF
    chmod 600 "$MYSQL_CNF_USE"
fi

TARGET_FILE=""
if [ -n "${BACKUP_REMOTE_DEST:-}" ] && command -v rclone >/dev/null 2>&1; then
    LATEST_REMOTE="$(rclone lsf --config "$RCLONE_CONF" "$BACKUP_REMOTE_DEST" --files-only | grep -E '\.sql\.gz(\.age)?$' | sort | tail -n 1 || true)"
    : "${LATEST_REMOTE:?No se encontraron backups en ${BACKUP_REMOTE_DEST}}"
    rclone copy --config "$RCLONE_CONF" "${BACKUP_REMOTE_DEST}/${LATEST_REMOTE}" "$TMP_DIR"
    rclone copy --config "$RCLONE_CONF" "${BACKUP_REMOTE_DEST}/${LATEST_REMOTE}.sha256" "$TMP_DIR" || true
    TARGET_FILE="${TMP_DIR}/${LATEST_REMOTE}"
else
    LATEST_LOCAL="$(find "$BACKUP_DIR" -maxdepth 1 -type f \( -name '*.sql.gz.age' -o -name '*.sql.gz' \) | sort | tail -n 1 || true)"
    : "${LATEST_LOCAL:?No se encontraron backups locales en ${BACKUP_DIR}}"
    cp "$LATEST_LOCAL" "$TMP_DIR/"
    [ -f "${LATEST_LOCAL}.sha256" ] && cp "${LATEST_LOCAL}.sha256" "$TMP_DIR/"
    TARGET_FILE="${TMP_DIR}/$(basename "$LATEST_LOCAL")"
fi

if [ -f "${TARGET_FILE}.sha256" ]; then
    (cd "$TMP_DIR" && sha256sum -c "$(basename "$TARGET_FILE").sha256")
fi

PLAIN_GZ="${TMP_DIR}/restore.sql.gz"
case "$TARGET_FILE" in
    *.age)
        : "${BACKUP_AGE_IDENTITY:?Se requiere BACKUP_AGE_IDENTITY para descifrar backups .age}"
        age -d -i "$BACKUP_AGE_IDENTITY" -o "$PLAIN_GZ" "$TARGET_FILE"
        ;;
    *.gz)
        cp "$TARGET_FILE" "$PLAIN_GZ"
        ;;
    *)
        echo "❌ Formato no soportado en simulacro: $TARGET_FILE"
        exit 1
        ;;
esac

gzip -t "$PLAIN_GZ"
mysql --defaults-extra-file="$MYSQL_CNF_USE" -e "DROP DATABASE IF EXISTS \`${VERIFY_DB}\`; CREATE DATABASE \`${VERIFY_DB}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
gunzip -c "$PLAIN_GZ" | mysql --defaults-extra-file="$MYSQL_CNF_USE" "$VERIFY_DB"

JOBS_CNT="$(mysql --defaults-extra-file="$MYSQL_CNF_USE" -Nse "SELECT COUNT(*) FROM jobs;" "$VERIFY_DB")"
USERS_CNT="$(mysql --defaults-extra-file="$MYSQL_CNF_USE" -Nse "SELECT COUNT(*) FROM users;" "$VERIFY_DB")"
echo "✅ Simulacro de restauración verificado en '${VERIFY_DB}': jobs=${JOBS_CNT}, users=${USERS_CNT} (origen: $(basename "$TARGET_FILE"))."
