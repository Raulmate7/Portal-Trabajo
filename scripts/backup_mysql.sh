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

# 0a. Lock anti-solapamiento con flock (M10-043)
LOCK_FILE="${BACKUP_LOCK_FILE:-/var/lock/portal_backup_mysql.lock}"
if ! touch "$LOCK_FILE" 2>/dev/null; then
    LOCK_FILE="${TMPDIR:-/tmp}/portal_backup_mysql.lock"
fi
exec 200>"$LOCK_FILE"
if ! flock -n 200; then
    echo "⏭️ Ya existe una ejecución activa de backup_mysql.sh. Saliendo."
    exit 0
fi

STATUS_FILE="${BACKUP_STATUS_FILE:-/var/lib/portal_empleo/backup_status.json}"
notify_backup_error() {
    local line_no="$1"
    if [ -d "$(dirname "$STATUS_FILE")" ]; then
        local err_epoch err_iso tmp_err
        err_epoch=$(date +%s)
        err_iso=$(date -Iseconds)
        tmp_err=$(mktemp "${STATUS_FILE}.XXXXXX") || true
        if [ -n "${tmp_err:-}" ]; then
            printf '{"ts_epoch": %s, "iso": "%s", "status": "error", "line": %s}\n' \
                "$err_epoch" "$err_iso" "$line_no" > "$tmp_err"
            chmod 644 "$tmp_err"
            mv "$tmp_err" "$STATUS_FILE"
        fi
    fi
    local tg_chat_id="${TELEGRAM_ADMIN_GROUP_ID:-${TELEGRAM_ADMIN_ID:-${TELEGRAM_CHAT_ID:-}}}"
    if [ -n "${TELEGRAM_TOKEN:-}" ] && [ -n "$tg_chat_id" ]; then
        local topic_arg=()
        if [ -n "${TELEGRAM_ADMIN_GROUP_ID:-}" ] && [ -n "${TELEGRAM_TOPIC_DEPLOY:-}" ]; then
            topic_arg=(-d "message_thread_id=${TELEGRAM_TOPIC_DEPLOY}")
        fi
        curl -fsS -m 5 "https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendMessage" \
            -d "chat_id=${tg_chat_id}" \
            ${topic_arg[@]+"${topic_arg[@]}"} \
            --data-urlencode "text=⚠️ Fallo en backup MySQL de ecosierraserver (línea ${line_no}). Revisar logs." >/dev/null 2>&1 || true
    fi
}
trap 'notify_backup_error "$LINENO"' ERR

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
    --events \
    --hex-blob \
    "$DB_NAME" | gzip -9 > "$RAW_ARCHIVE"

chmod 600 "$RAW_ARCHIVE"

# Verificar integridad del stream gzip y presencia de tablas core antes de cifrar
gzip -t "$RAW_ARCHIVE"
if ! zgrep -qE 'CREATE TABLE `?jobs`?' "$RAW_ARCHIVE"; then
    echo "❌ Error crítico: el dump SQL comprimido no contiene la tabla core 'jobs'. Abortando."
    rm -f "$RAW_ARCHIVE"
    exit 1
fi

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
R2_VERIFIED="false"
R2_RETENTION_OK="null"
R2_BYTES="0"
if [ -n "${BACKUP_REMOTE_DEST:-}" ]; then
    if ! command -v rclone >/dev/null 2>&1; then
        echo "❌ Error: BACKUP_REMOTE_DEST configurado (${BACKUP_REMOTE_DEST}) pero 'rclone' no está instalado."
        exit 1
    fi
    RCLONE_CONF="${RCLONE_CONFIG:-/etc/proyecto_empleo/rclone.conf}"
    RCLONE_S3_FLAGS=()
    if [[ "${BACKUP_REMOTE_DEST}" == r2:* ]]; then
        RCLONE_S3_FLAGS+=(--s3-no-check-bucket)
    fi
    rclone copy --config "$RCLONE_CONF" "${RCLONE_S3_FLAGS[@]}" "$FINAL_BACKUP" "$BACKUP_REMOTE_DEST"
    rclone copy --config "$RCLONE_CONF" "${RCLONE_S3_FLAGS[@]}" "${FINAL_BACKUP}.sha256" "$BACKUP_REMOTE_DEST"
    R2_SYNCED="true"
    FINAL_BASENAME="$(basename "$FINAL_BACKUP")"
    if rclone check --config "$RCLONE_CONF" "${RCLONE_S3_FLAGS[@]}" --size-only --one-way \
        --include "$FINAL_BASENAME" --include "${FINAL_BASENAME}.sha256" \
        "$(dirname "$FINAL_BACKUP")" "$BACKUP_REMOTE_DEST"; then
        R2_VERIFIED="true"
    else
        echo "❌ Error: rclone check falló al verificar ${FINAL_BASENAME} en ${BACKUP_REMOTE_DEST}."
        exit 1
    fi
    echo "☁️ Copia replicada y verificada (rclone check) en destino externo: $BACKUP_REMOTE_DEST"

    # Retención remota (>90d por defecto) y vigilancia de cuota gratuita R2 (10 GB)
    R2_RETENTION_DAYS="${R2_RETENTION_DAYS:-90}"
    if rclone delete --config "$RCLONE_CONF" "${RCLONE_S3_FLAGS[@]}" --min-age "${R2_RETENTION_DAYS}d" "$BACKUP_REMOTE_DEST"; then
        R2_RETENTION_OK="true"
    else
        R2_RETENTION_OK="false"
        echo "⚠️ Error ejecutando retención remota rclone delete en ${BACKUP_REMOTE_DEST}."
    fi
    if R2_SIZE_JSON="$(rclone size --config "$RCLONE_CONF" "${RCLONE_S3_FLAGS[@]}" "$BACKUP_REMOTE_DEST" --json)"; then
        R2_BYTES="$(printf '%s' "$R2_SIZE_JSON" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("bytes",0))' 2>/dev/null || echo "0")"
    else
        echo "⚠️ Error consultando cuota rclone size en ${BACKUP_REMOTE_DEST}."
        R2_BYTES="-1"
    fi
    R2_TG_CHAT_ID="${TELEGRAM_ADMIN_GROUP_ID:-${TELEGRAM_ADMIN_ID:-${TELEGRAM_CHAT_ID:-}}}"
    if [ "${R2_BYTES:-0}" -gt 8589934592 ] && [ -n "${TELEGRAM_TOKEN:-}" ] && [ -n "$R2_TG_CHAT_ID" ]; then
        r2_topic_arg=()
        if [ -n "${TELEGRAM_ADMIN_GROUP_ID:-}" ] && [ -n "${TELEGRAM_TOPIC_DEPLOY:-}" ]; then
            r2_topic_arg=(-d "message_thread_id=${TELEGRAM_TOPIC_DEPLOY}")
        fi
        curl -fsS -m 5 "https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendMessage" \
            -d "chat_id=${R2_TG_CHAT_ID}" \
            ${r2_topic_arg[@]+"${r2_topic_arg[@]}"} \
            --data-urlencode "text=⚠️ Bucket Cloudflare R2 de backups supera 8 GB (>80% de la cuota gratuita de 10 GB)." >/dev/null 2>&1 || true
    fi
fi

# 5b. Sello de estado no secreto para monitorización de solo lectura (SEC-2026-002)
if [ -d "$(dirname "$STATUS_FILE")" ]; then
    NOW_EPOCH=$(date +%s)
    NOW_ISO=$(date -Iseconds)
    TMP_STATUS=$(mktemp "${STATUS_FILE}.XXXXXX")
    printf '{"ts_epoch": %s, "iso": "%s", "file": "%s", "r2_synced": %s, "r2_verified": %s, "r2_retention_ok": %s, "r2_bytes": %s}\n' \
        "$NOW_EPOCH" "$NOW_ISO" "$(basename "$FINAL_BACKUP")" "$R2_SYNCED" "$R2_VERIFIED" "$R2_RETENTION_OK" "$R2_BYTES" > "$TMP_STATUS"
    chmod 644 "$TMP_STATUS"
    mv "$TMP_STATUS" "$STATUS_FILE"
fi

# 6. Política de retención local: Eliminar respaldos y manifiestos con más de BACKUP_RETENTION_DAYS días (30 por defecto)
echo "🧹 Limpiando copias de seguridad locales de más de ${BACKUP_RETENTION_DAYS} días..."
find "$BACKUP_DIR" -type f \( -name "${DB_NAME}_*.sql.gz" -o -name "${DB_NAME}_*.sql.gz.age" -o -name "${DB_NAME}_*.sql.gz.gpg" -o -name "${DB_NAME}_*.sha256" \) -mtime "+${BACKUP_RETENTION_DAYS}" -delete

echo "📊 Estado del directorio de backups:"
ls -lh "$BACKUP_DIR"
echo "=========================================================="

