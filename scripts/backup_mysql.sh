#!/bin/bash
# ==============================================================================
# SCRIPT DE COPIA DE SEGURIDAD AUTOMÁTICA DE MYSQL (PORTAL TRABAJO IT)
# ==============================================================================
# Realiza un volcado comprimido de la base de datos 'portal_empleo', lo cifra
# con age, genera manifiesto SHA-256, replica externamente con rclone (Cloudflare R2)
# y elimina automáticamente respaldos locales con más de 30 días de antigüedad.
#
# Para programar ejecución diaria a las 03:00 AM en el servidor:
# crontab -e
# 0 3 * * * /var/www/proyecto_empleo/scripts/backup_mysql.sh >> /var/log/portal_empleo/backup_mysql.log 2>&1
# ==============================================================================

set -euo pipefail
umask 077

# 0. Cargar entorno dedicado de backups si existe (/etc/proyecto_empleo/backup.env)
BACKUP_ENV_FILE="${BACKUP_ENV_FILE:-/etc/proyecto_empleo/backup.env}"
if [ -f "$BACKUP_ENV_FILE" ]; then
    set -a
    # shellcheck disable=SC1090
    source "$BACKUP_ENV_FILE"
    set +a
fi

# 1. Configuración de Base de Datos y Rutas (SEC-041: priorizar /etc/proyecto_empleo/backup.my.cnf)
DEDICATED_CNF="/etc/proyecto_empleo/backup.my.cnf"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"
ENV_FILE="${ENV_FILE:-${SCRIPT_DIR}/../frontend/.env.local}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"

if [ -f "$DEDICATED_CNF" ]; then
    MYSQL_CNF_TEMP="$DEDICATED_CNF"
    DB_NAME="${DB_NAME:-portal_empleo}"
    cleanup() { :; }
    trap cleanup EXIT
else
    read_env_var() {
        local var_name="$1"
        if [ -f "$ENV_FILE" ]; then
            grep -E "^${var_name}=" "$ENV_FILE" | head -n 1 | cut -d '=' -f2- | sed -e 's/^["'\'']//' -e 's/["'\'']$//' || true
        fi
    }

    DB_NAME="${DB_NAME:-$(read_env_var MYSQL_DATABASE)}"
    DB_NAME="${DB_NAME:-portal_empleo}"
    DB_USER="${DB_USER:-$(read_env_var MYSQL_USER)}"
    DB_HOST="${DB_HOST:-$(read_env_var MYSQL_HOST)}"
    DB_HOST="${DB_HOST:-localhost}"
    DB_PASS="${DB_PASS:-$(read_env_var MYSQL_PASSWORD)}"

    : "${DB_USER:?Error crítico: DB_USER/MYSQL_USER no configurado.}"
    : "${DB_PASS:?Error crítico: DB_PASS/MYSQL_PASSWORD no configurado (se prohíben credenciales fallback).}"

    MYSQL_CNF_TEMP="$(mktemp)"
    chmod 600 "$MYSQL_CNF_TEMP"
    cleanup() {
        rm -f "$MYSQL_CNF_TEMP"
    }
    trap cleanup EXIT

    cat > "$MYSQL_CNF_TEMP" <<EOF
[client]
host=${DB_HOST}
user=${DB_USER}
password=${DB_PASS}
EOF
fi

BACKUP_DIR="${BACKUP_DIR:-/var/backups/proyecto_empleo/mysql}"
TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
RAW_ARCHIVE="${BACKUP_DIR}/${DB_NAME}_${TIMESTAMP}.sql.gz"
FINAL_BACKUP="$RAW_ARCHIVE"

# 2. Asegurar que el directorio de copias existe y tiene permisos estrictos (0700)
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

echo "=========================================================="
echo "🕒 [$(date)] Iniciando copia de seguridad de '${DB_NAME}'..."

# 3. Ejecutar mysqldump con --defaults-extra-file y comprimir en streaming
mysqldump --defaults-extra-file="$MYSQL_CNF_TEMP" \
    --single-transaction \
    --no-tablespaces \
    --quick \
    --routines \
    --triggers \
    "$DB_NAME" | gzip -9 > "$RAW_ARCHIVE"

chmod 600 "$RAW_ARCHIVE"

# Verificar integridad del stream gzip antes de continuar
gzip -t "$RAW_ARCHIVE"

# 4. Cifrado en reposo (obligatorio si se configura destinatario age o gpg)
if [ -n "${BACKUP_AGE_RECIPIENT:-}" ] && command -v age >/dev/null 2>&1; then
    age -r "$BACKUP_AGE_RECIPIENT" -o "${RAW_ARCHIVE}.age" "$RAW_ARCHIVE"
    rm -f "$RAW_ARCHIVE"
    FINAL_BACKUP="${RAW_ARCHIVE}.age"
    chmod 600 "$FINAL_BACKUP"
elif [ -n "${BACKUP_GPG_RECIPIENT:-}" ] && command -v gpg --version >/dev/null 2>&1; then
    gpg --batch --yes --trust-model always --encrypt --recipient "$BACKUP_GPG_RECIPIENT" --output "${RAW_ARCHIVE}.gpg" "$RAW_ARCHIVE"
    rm -f "$RAW_ARCHIVE"
    FINAL_BACKUP="${RAW_ARCHIVE}.gpg"
    chmod 600 "$FINAL_BACKUP"
else
    if [ "${BACKUP_REQUIRE_ENCRYPTION:-true}" = "true" ]; then
        echo "❌ Error crítico (SEC-015): BACKUP_AGE_RECIPIENT / BACKUP_GPG_RECIPIENT no configurado y BACKUP_REQUIRE_ENCRYPTION=true. Abortando para no almacenar/replicar dumps sin cifrar."
        rm -f "$RAW_ARCHIVE"
        exit 1
    fi
    echo "⚠️ Aviso de seguridad: BACKUP_AGE_RECIPIENT / BACKUP_GPG_RECIPIENT no configurado; el backup permanece sin cifrado asimétrico en reposo."
fi

# Generar manifiesto de integridad SHA-256
sha256sum "$FINAL_BACKUP" > "${FINAL_BACKUP}.sha256"
chmod 600 "${FINAL_BACKUP}.sha256"

FILE_SIZE=$(du -h "$FINAL_BACKUP" | cut -f1)
echo "✅ Copia de seguridad completada y verificada: $FINAL_BACKUP ($FILE_SIZE)"

# 5. Replicación externa segura (rclone hacia Cloudflare R2 cifrado)
R2_SYNCED="false"
if [ -n "${BACKUP_REMOTE_DEST:-}" ]; then
    if ! command -v rclone >/dev/null 2>&1; then
        echo "❌ Error: BACKUP_REMOTE_DEST configurado (${BACKUP_REMOTE_DEST}) pero 'rclone' no está instalado."
        exit 1
    fi
    RCLONE_CONF="${RCLONE_CONFIG:-/etc/proyecto_empleo/rclone.conf}"
    rclone copy --config "$RCLONE_CONF" "$FINAL_BACKUP" "$BACKUP_REMOTE_DEST"
    rclone copy --config "$RCLONE_CONF" "${FINAL_BACKUP}.sha256" "$BACKUP_REMOTE_DEST"
    R2_SYNCED="true"
    echo "☁️ Copia replicada en destino externo: $BACKUP_REMOTE_DEST"
fi

# 5b. Sello de estado no secreto para monitorización de solo lectura (SEC-2026-002)
STATUS_FILE="${BACKUP_STATUS_FILE:-/var/lib/portal_empleo/backup_status.json}"
if [ -d "$(dirname "$STATUS_FILE")" ]; then
    NOW_EPOCH=$(date +%s)
    NOW_ISO=$(date -Iseconds)
    TMP_STATUS=$(mktemp "${STATUS_FILE}.XXXXXX")
    printf '{"ts_epoch": %s, "iso": "%s", "file": "%s", "r2_synced": %s}\n' \
        "$NOW_EPOCH" "$NOW_ISO" "$(basename "$FINAL_BACKUP")" "$R2_SYNCED" > "$TMP_STATUS"
    chmod 644 "$TMP_STATUS"
    mv "$TMP_STATUS" "$STATUS_FILE"
fi

# 6. Política de retención local: Eliminar respaldos y manifiestos con más de BACKUP_RETENTION_DAYS días (30 por defecto)
echo "🧹 Limpiando copias de seguridad locales de más de ${BACKUP_RETENTION_DAYS} días..."
find "$BACKUP_DIR" -type f \( -name "${DB_NAME}_*.sql.gz" -o -name "${DB_NAME}_*.sql.gz.age" -o -name "${DB_NAME}_*.sql.gz.gpg" -o -name "${DB_NAME}_*.sha256" \) -mtime "+${BACKUP_RETENTION_DAYS}" -delete

echo "📊 Estado del directorio de backups:"
ls -lh "$BACKUP_DIR"
echo "=========================================================="

