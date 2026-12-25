import crypto from 'crypto';

function deriveReferralKey(secret: string): Buffer {
  return crypto.createHash('sha256').update(secret).digest();
}

function getReferralSecret(): Buffer {
  // SEC-2026-019: usar MAGIC_LINK_SECRET dedicado (en desarrollo permite fallback a CRON_SECRET)
  const secret =
    process.env.MAGIC_LINK_SECRET ||
    (process.env.NODE_ENV === 'production' ? '' : process.env.CRON_SECRET || '');
  if (!secret || secret.trim().length < 16) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Configuración de seguridad crítica no inicializada (MAGIC_LINK_SECRET requerido).');
    }
    return deriveReferralKey('dev-only-referral-secret');
  }
  return deriveReferralKey(secret.trim());
}

/**
 * Cifra un correo para generar un enlace de referido opaco y seguro (Vector 8).
 * Evita la exposición pública en texto claro o Base64 del email del recomendador.
 */
export function encryptReferralCode(email: string): string {
  if (!email || !email.includes('@')) return '';
  try {
    const cleanEmail = email.trim().toLowerCase();
    const iv = crypto.randomBytes(12); // 12 bytes IV recomendado para AES-GCM
    const secret = getReferralSecret();
    const cipher = crypto.createCipheriv('aes-256-gcm', secret, iv);
    let encrypted = cipher.update(cleanEmail, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    const tag = cipher.getAuthTag().toString('hex');
    return `ref_${iv.toString('hex')}_${tag}_${encrypted}`;
  } catch (e) {
    console.error('Error cifrando código de referido:', e);
    return '';
  }
}

/**
 * Descifra el código de referido, requiriendo estrictamente el formato cifrado seguro (AES-256-GCM).
 * Se rechaza cualquier entrada en Base64 para prevenir ataques de falsificación y enumeración de correos.
 */
export function decryptReferralCode(code: string): string | null {
  if (!code || typeof code !== 'string') return null;
  const cleanCode = code.trim();
  const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

  try {
    // Exigir formato cifrado seguro: ref_{iv}_{tag}_{ciphertext}
    if (!cleanCode.startsWith('ref_')) {
      return null;
    }

    const parts = cleanCode.split('_');
    if (parts.length !== 4) {
      return null;
    }

    const iv = Buffer.from(parts[1], 'hex');
    const tag = Buffer.from(parts[2], 'hex');
    const encrypted = parts[3];

    if (iv.length !== 12 || tag.length !== 16 || !encrypted) {
      return null;
    }

    const decryptWith = (key: Buffer): string | null => {
      try {
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
        decipher.setAuthTag(tag);
        let decrypted = decipher.update(encrypted, 'hex', 'utf8');
        decrypted += decipher.final('utf8');
        const candidate = decrypted.trim().toLowerCase();
        return EMAIL_REGEX.test(candidate) ? candidate : null;
      } catch {
        return null;
      }
    };

    const primary = decryptWith(getReferralSecret());
    if (primary) return primary;

    // Compatibilidad transitoria SOLO de lectura para enlaces previos firmados con CRON_SECRET
    const legacyCron = (process.env.CRON_SECRET || '').trim();
    if (legacyCron && legacyCron !== (process.env.MAGIC_LINK_SECRET || '').trim()) {
      return decryptWith(deriveReferralKey(legacyCron));
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * R3-M02-016: Genera un código de referido corto y opaco sin PII (10 caracteres base32/hex).
 */
export function generateOpaqueReferralCode(): string {
  return crypto.randomBytes(5).toString('hex');
}

/**
 * R3-M02-016: Obtiene o asigna de forma idempotente un referral_code corto en subscribers.
 */
export async function getOrCreateReferralCode(
  client: { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> },
  email: string
): Promise<string | null> {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) return null;
  try {
    const existing = await client.query(
      "SELECT referral_code FROM subscribers WHERE email = $1 AND (status IS NULL OR status != 'erased') LIMIT 1",
      [cleanEmail]
    );
    const current = String(existing.rows?.[0]?.referral_code || '').trim();
    if (/^[a-f0-9]{8,16}$/i.test(current)) {
      return current;
    }
    if (!existing.rows || existing.rows.length === 0) {
      return null;
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      const code = generateOpaqueReferralCode();
      try {
        await client.query(
          'UPDATE subscribers SET referral_code = $1 WHERE email = $2 AND referral_code IS NULL',
          [code, cleanEmail]
        );
        const verify = await client.query(
          'SELECT referral_code FROM subscribers WHERE email = $1 LIMIT 1',
          [cleanEmail]
        );
        const saved = String(verify.rows?.[0]?.referral_code || '').trim();
        if (saved) return saved;
      } catch (err: any) {
        if (err?.code === 'ER_BAD_FIELD_ERROR' || Number(err?.errno || 0) === 1054) {
          return null;
        }
        // Colisión única improbable: reintentar
      }
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Resuelve la cookie referrer_email almacenada como código opaco corto o legado cifrado (ref_...).
 */
export function resolveReferrerEmailFromCookie(cookieVal: string | null | undefined, candidateEmail?: string): string | null {
  if (!cookieVal || typeof cookieVal !== 'string') return null;
  const trimmed = cookieVal.trim();
  if (!trimmed || !trimmed.startsWith('ref_')) return null;

  const resolved = decryptReferralCode(trimmed);
  if (!resolved) return null;
  if (candidateEmail && resolved === candidateEmail.trim().toLowerCase()) {
    return null;
  }
  return resolved;
}

/**
 * M02-043 + R3-M02-016: Cuenta referidos activos confirmados y activa is_premium automáticamente al llegar a 3.
 */
export async function syncReferrerRewards(
  client: { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> },
  referrerEmail: string | null | undefined,
  excludeEmail?: string | null
): Promise<number> {
  const cleanRef = (referrerEmail || '').trim().toLowerCase();
  if (!cleanRef || !cleanRef.includes('@')) return 0;
  if (excludeEmail && cleanRef === excludeEmail.trim().toLowerCase()) return 0;

  try {
    const countRes = await client.query(
      `SELECT COUNT(*) AS total
       FROM subscribers
       WHERE referred_by = $1
         AND is_active = TRUE
         AND (status IS NULL OR status != 'erased')`,
      [cleanRef]
    );
    const total = Number(countRes.rows?.[0]?.total || 0);
    await client.query(
      `UPDATE subscribers
       SET referrals_count = $1,
           is_premium = CASE WHEN $1 >= 3 THEN TRUE ELSE is_premium END
       WHERE email = $2`,
      [total, cleanRef]
    );
    return total;
  } catch (err) {
    console.error('[referral] Error sincronizando recompensas de referido:', err);
    return 0;
  }
}
