import { resolveDomainSecret } from './secrets';
import crypto from 'crypto';

export const GDPR_SUPPRESSION_REASONS = new Set(['gdpr_erasure', 'account_deleted_gdpr']);

/**
 * SEC-2026-031: Impide retirar bajas RGPD Art. 17 sin verificación de correo y acción autenticada del titular.
 */
export function canOverrideEmailSuppression(
  reason: string | null | undefined,
  opts: { emailVerified?: boolean; authenticatedUserAction?: boolean; doubleOptInConfirmed?: boolean }
): boolean {
  if (!reason) return true;
  const normalized = reason.trim().toLowerCase();
  if (!normalized) return true;
  if (GDPR_SUPPRESSION_REASONS.has(normalized)) {
    return Boolean(opts.emailVerified && opts.authenticatedUserAction);
  }
  return Boolean(
    opts.doubleOptInConfirmed ||
      (opts.authenticatedUserAction && opts.emailVerified)
  );
}

interface SyncEmailParams {
  client: { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };
  userId: number;
  email: string;
  enabled: boolean;
  emailNotificationsChanged?: boolean;
  emailVerified?: boolean;
  clientIp: string;
  action: string;
  techKeywords?: string;
  locationPref?: string;
  frequency?: string;
  techKeywordsJson?: string | null;
  minSalaryPref?: number | null;
}

/**
 * Sincroniza la preferencia de recepción de correos electrónicos del usuario
 * entre `users`, `subscribers`, `email_suppression_list` y `consent_audit_log`.
 */
export async function syncEmailNotificationPreference(params: SyncEmailParams): Promise<void> {
  const cleanEmail = params.email.trim().toLowerCase();
  const emailHash = crypto.createHash('sha256').update(cleanEmail).digest('hex');
  const ipSalt = resolveDomainSecret('consent_ip', ['IP_HASH_SECRET', 'APP_SECRET']);
  const ipHash = crypto.createHash('sha256').update(`${params.clientIp}:${ipSalt}`).digest('hex');
  const policyVersion = 'v2026.11';

  const cleanTech = (params.techKeywords || 'todas').trim().slice(0, 500) || 'todas';
  const cleanLoc = (params.locationPref || 'Remoto/España').trim().slice(0, 255) || 'Remoto/España';
  const cleanFreq = ['daily', 'weekly', 'biweekly', 'monthly'].includes(params.frequency || '')
    ? (params.frequency as string)
    : 'weekly';

  const hasFilterUpdates =
    params.techKeywords !== undefined ||
    params.locationPref !== undefined ||
    params.frequency !== undefined ||
    params.techKeywordsJson !== undefined ||
    params.minSalaryPref !== undefined;

  // R3-M02-003: Si solo se actualizan filtros (sin cambiar opt-in/opt-out), guardar filtros
  // SIN alterar is_active, status, marketing_accepted ni consent_marketing_at.
  if (params.emailNotificationsChanged === false && hasFilterUpdates) {
    const existing = await params.client.query('SELECT id FROM subscribers WHERE email = $1 LIMIT 1', [cleanEmail]);
    if (existing.rows && existing.rows.length > 0) {
      await params.client.query(
        `UPDATE subscribers
         SET user_id = COALESCE(user_id, $1),
             tech_keywords = COALESCE(NULLIF($2, ''), tech_keywords),
             location_pref = COALESCE(NULLIF($3, ''), location_pref),
             frequency = COALESCE(NULLIF($4, ''), frequency),
             tech_keywords_json = CASE WHEN $5 THEN $6 ELSE tech_keywords_json END,
             min_salary_pref = CASE WHEN $7 THEN $8 ELSE min_salary_pref END
         WHERE email = $9`,
        [
          params.userId,
          params.techKeywords !== undefined ? cleanTech : '',
          params.locationPref !== undefined ? cleanLoc : '',
          params.frequency !== undefined ? cleanFreq : '',
          params.techKeywordsJson !== undefined ? 1 : 0,
          params.techKeywordsJson ?? null,
          params.minSalaryPref !== undefined ? 1 : 0,
          params.minSalaryPref ?? null,
          cleanEmail,
        ]
      );
    } else {
      await params.client.query(
        `INSERT INTO subscribers (
           email, user_id, tech_keywords, tech_keywords_json, location_pref, frequency, min_salary_pref,
           source, is_active, status, created_at, consent_policy_version, marketing_accepted
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'account_preferences', FALSE, 'pending_verification', NOW(), $8, FALSE)`,
        [
          cleanEmail,
          params.userId,
          cleanTech,
          params.techKeywordsJson ?? null,
          cleanLoc,
          cleanFreq,
          params.minSalaryPref ?? null,
          policyVersion,
        ]
      );
    }
    try {
      await params.client.query(
        `INSERT INTO consent_audit_log (email_hash, action, policy_version, marketing_accepted, ip_hash, created_at)
         VALUES ($1, $2, $3, FALSE, $4, NOW())`,
        [emailHash, params.action, policyVersion, ipHash]
      );
    } catch (auditErr) {
      console.error('[emailSync] Error registrando auditoría de filtros:', auditErr);
    }
    return;
  }

  if (params.enabled) {
    // SEC-2026-026: No activar listas de correo ni modificar suscripciones existentes con correos sin verificar
    if (!params.emailVerified) {
      await params.client
        .query('UPDATE users SET email_notifications_enabled = FALSE WHERE id = $1', [params.userId])
        .catch(() => {});
      return;
    }

    // SEC-2026-031: Comprobar razón de supresión antes de reactivar o borrar email_suppression_list
    let suppressionReason: string | null = null;
    try {
      const supRes = await params.client.query(
        'SELECT reason FROM email_suppression_list WHERE email_hash = $1 LIMIT 1',
        [emailHash]
      );
      if (supRes.rows && supRes.rows.length > 0) {
        suppressionReason = String(supRes.rows[0]?.reason || 'unsubscribe');
      }
    } catch {}

    const authenticatedUserAction = params.action.startsWith('profile_');
    if (
      suppressionReason &&
      !canOverrideEmailSuppression(suppressionReason, {
        emailVerified: params.emailVerified,
        authenticatedUserAction,
      })
    ) {
      // No reactivar correos ni revelar estado de supresión a registros no verificados
      await params.client
        .query('UPDATE users SET email_notifications_enabled = FALSE WHERE id = $1', [params.userId])
        .catch(() => {});
      return;
    }

    // 1. Retirar de la lista de supresión solo si es baja ordinaria o usuario verificado autenticado
    try {
      await params.client.query('DELETE FROM email_suppression_list WHERE email_hash = $1', [emailHash]);
    } catch {}

    // 2. Insertar o reactivar en subscribers
    const existing = await params.client.query('SELECT id FROM subscribers WHERE email = $1 LIMIT 1', [cleanEmail]);

    const isExplicitMarketingOptIn = params.action === 'profile_opt_in_emails';

    if (existing.rows && existing.rows.length > 0) {
      try {
        await params.client.query(
          `UPDATE subscribers
           SET is_active = TRUE,
               status = 'active',
               marketing_accepted = CASE WHEN $9 THEN TRUE ELSE marketing_accepted END,
               consent_marketing_at = CASE WHEN $9 THEN NOW() ELSE consent_marketing_at END,
               consent_alerts_at = COALESCE(consent_alerts_at, NOW()),
               unsubscribed_at = NULL,
               user_id = $1,
               tech_keywords = COALESCE(NULLIF($2, ''), tech_keywords),
               location_pref = COALESCE(NULLIF($3, ''), location_pref),
               frequency = COALESCE(NULLIF($4, ''), frequency),
               tech_keywords_json = COALESCE($5, tech_keywords_json),
               min_salary_pref = CASE WHEN $7 THEN $8 ELSE min_salary_pref END
           WHERE email = $6`,
          [
            params.userId,
            params.techKeywords !== undefined ? cleanTech : '',
            params.locationPref !== undefined ? cleanLoc : '',
            params.frequency !== undefined ? cleanFreq : '',
            params.techKeywordsJson ?? null,
            cleanEmail,
            params.minSalaryPref !== undefined ? 1 : 0,
            params.minSalaryPref ?? null,
            isExplicitMarketingOptIn ? 1 : 0,
          ]
        );
      } catch {
        await params.client.query(
          `UPDATE subscribers
           SET is_active = TRUE,
               status = 'active',
               marketing_accepted = CASE WHEN $2 THEN TRUE ELSE marketing_accepted END,
               unsubscribed_at = NULL
           WHERE email = $1`,
          [cleanEmail, isExplicitMarketingOptIn ? 1 : 0]
        );
      }
    } else {
      try {
        await params.client.query(
          `INSERT INTO subscribers (
             email, user_id, tech_keywords, tech_keywords_json, location_pref, frequency, min_salary_pref,
             source, is_active, status, created_at, consent_timestamp, consent_ip_hash,
             consent_policy_version, marketing_accepted, consent_alerts_at, consent_marketing_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'account_register', TRUE, 'active', NOW(), NOW(), $8, $9, $10, NOW(), ${isExplicitMarketingOptIn ? 'NOW()' : 'NULL'})`,
          [
            cleanEmail,
            params.userId,
            cleanTech,
            params.techKeywordsJson ?? null,
            cleanLoc,
            cleanFreq,
            params.minSalaryPref ?? null,
            ipHash,
            policyVersion,
            isExplicitMarketingOptIn,
          ]
        );
      } catch {
        await params.client.query(
          `INSERT INTO subscribers (
             email, tech_keywords, location_pref, frequency, source, is_active, status,
             created_at, consent_timestamp, consent_ip_hash, consent_policy_version, marketing_accepted
           )
           VALUES ($1, $2, $3, $4, 'account_register', TRUE, 'active', NOW(), NOW(), $5, $6, $7)`,
          [cleanEmail, cleanTech, cleanLoc, cleanFreq, ipHash, policyVersion, isExplicitMarketingOptIn]
        );
      }
    }

    // 3. Registrar evidencia de consentimiento
    try {
      await params.client.query(
        `INSERT INTO consent_audit_log (email_hash, action, policy_version, marketing_accepted, ip_hash, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())`,
        [emailHash, params.action, policyVersion, isExplicitMarketingOptIn, ipHash]
      );
    } catch (auditErr) {
      console.error('[emailSync] Error registrando consent_audit_log (opt-in):', auditErr);
    }
  } else {
    // El usuario desactiva los correos electrónicos (o se registra sin querer recibirlos)
    try {
      await params.client.query(
        `UPDATE subscribers
         SET is_active = FALSE,
             marketing_accepted = FALSE,
             status = 'unsubscribed_by_profile',
             unsubscribed_at = NOW(),
             user_id = COALESCE(user_id, $1)
         WHERE email = $2`,
        [params.userId, cleanEmail]
      );
    } catch {
      try {
        await params.client.query(
          `UPDATE subscribers
           SET is_active = FALSE,
               marketing_accepted = FALSE,
               status = 'unsubscribed_by_profile',
               unsubscribed_at = NOW()
           WHERE email = $1`,
          [cleanEmail]
        );
      } catch {}
    }

    try {
      await params.client.query(
        `INSERT INTO consent_audit_log (email_hash, action, policy_version, marketing_accepted, ip_hash, created_at)
         VALUES ($1, $2, $3, FALSE, $4, NOW())`,
        [emailHash, params.action, policyVersion, ipHash]
      );
    } catch (auditErr) {
      console.error('[emailSync] Error registrando consent_audit_log (opt-out):', auditErr);
    }
  }
}
