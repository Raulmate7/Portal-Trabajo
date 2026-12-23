import crypto from 'crypto';

export interface DbQueryClient {
  query: (sql: string, params?: any[]) => Promise<{ rows: any[]; rowCount?: number }>;
}

function isMissingSchemaObjectError(err: unknown): boolean {
  const code = String((err as any)?.code || '');
  const errno = Number((err as any)?.errno || 0);
  const msg = String((err as any)?.message || '').toLowerCase();
  return (
    code === 'ER_NO_SUCH_TABLE' ||
    code === 'ER_BAD_FIELD_ERROR' ||
    errno === 1146 ||
    errno === 1054 ||
    msg.includes("doesn't exist") ||
    msg.includes('unknown column')
  );
}

async function safeQueryRows(
  client: DbQueryClient,
  sql: string,
  params: any[],
  label?: string,
  warnings?: string[]
): Promise<any[]> {
  try {
    const res = await client.query(sql, params);
    return res.rows || [];
  } catch (err) {
    const isSchema = isMissingSchemaObjectError(err);
    const msg = (err as Error)?.message || String(err);
    console.warn(
      `[gdprSubject] Error consultando datos RGPD (${label || 'query'}, ${isSchema ? 'esquema' : 'query'}):`,
      msg
    );
    if (warnings) {
      warnings.push(`${label || 'query'} (${isSchema ? 'esquema' : 'error_sql'})`);
    }
    return [];
  }
}

export interface GdprEraseResult {
  ok: boolean;
  tablesProcessed: string[];
  errors: string[];
}

async function safeExecute(
  client: DbQueryClient,
  label: string,
  sql: string,
  params: any[],
  tablesProcessed: string[],
  errors: string[]
): Promise<void> {
  try {
    await client.query(sql, params);
    tablesProcessed.push(label);
  } catch (err) {
    const isSchema = isMissingSchemaObjectError(err);
    const msg = (err as Error)?.message || String(err);
    console.warn(`[gdprSubject] Error ejecutando supresión RGPD (${label}, ${isSchema ? 'esquema' : 'query'}):`, msg);
    if (!isSchema) {
      errors.push(`${label}: ${msg}`);
    }
  }
}

/**
 * SEC-2026-038 / ADM-001 / ADM-002 / ADM-005: Recopilación ARSOLP unificada (Art. 15 y 20 RGPD) sobre todas las tablas con PII del titular.
 */
export async function exportGdprSubjectData(client: DbQueryClient, rawEmail: string) {
  const email = rawEmail.trim().toLowerCase();
  const emailHash = crypto.createHash('sha256').update(email).digest('hex');
  const partialWarnings: string[] = [];
  const users = await safeQueryRows(
    client,
    `SELECT id, uuid, email, full_name, role, email_verified, email_notifications_enabled,
            email_consent_updated_at, privacy_policy_version, last_login_at, is_active, created_at
     FROM users WHERE email = $1`,
    [email],
    'users',
    partialWarnings
  );
  const userIds = users.map((u) => Number(u.id)).filter((id) => Number.isFinite(id) && id > 0);

  const [
    subscribers,
    subscriberSkills,
    subscriberJobNotifications,
    emailDeliveries,
    tracking,
    reviewReports,
    savedReminders,
    streakReminders,
    premiumLeads,
    sponsoredJobs,
    publishedJobs,
    newsletterSponsors,
    displaySponsors,
    recruiterCredits,
    recruiterAffiliates,
    reportDownloads,
    emailVerificationsByEmail,
    consentAuditLog,
  ] = await Promise.all([
    safeQueryRows(
      client,
      `SELECT id, email, tech_keywords, location_pref, frequency, is_active, marketing_accepted,
              consent_policy_version, referred_by, created_at, confirmed_at, unsubscribed_at
       FROM subscribers WHERE email = $1`,
      [email],
      'subscribers',
      partialWarnings
    ),
    safeQueryRows(
      client,
      'SELECT subscriber_email, skill, created_at FROM subscriber_skills WHERE subscriber_email = $1',
      [email],
      'subscriber_skills',
      partialWarnings
    ),
    safeQueryRows(
      client,
      'SELECT subscriber_email, job_id, channel, sent_at FROM subscriber_job_notifications WHERE subscriber_email = $1 ORDER BY sent_at DESC LIMIT 200',
      [email],
      'subscriber_job_notifications',
      partialWarnings
    ),
    safeQueryRows(
      client,
      'SELECT id, subscriber_email, campaign_key, status, sent_at FROM email_deliveries WHERE subscriber_email = $1 ORDER BY sent_at DESC LIMIT 200',
      [email],
      'email_deliveries',
      partialWarnings
    ),
    safeQueryRows(
      client,
      'SELECT id, campaign, clicked_url, opened_at FROM email_tracking WHERE email = $1 ORDER BY opened_at DESC LIMIT 200',
      [email],
      'email_tracking',
      partialWarnings
    ),
    safeQueryRows(
      client,
      'SELECT id, review_id, company_slug, reason, status, created_at FROM review_reports WHERE reporter_email = $1',
      [email],
      'review_reports',
      partialWarnings
    ),
    safeQueryRows(
      client,
      'SELECT id, email, sent_at FROM saved_jobs_reminders WHERE email = $1',
      [email],
      'saved_jobs_reminders',
      partialWarnings
    ),
    safeQueryRows(
      client,
      'SELECT id, email, sent_at, date_sent FROM streak_reminders WHERE email = $1',
      [email],
      'streak_reminders',
      partialWarnings
    ),
    safeQueryRows(
      client,
      'SELECT id, name, email, linkedin, stack, experience, status, created_at FROM premium_leads WHERE email = $1',
      [email],
      'premium_leads',
      partialWarnings
    ),
    safeQueryRows(
      client,
      'SELECT id, company_name, company_email, company_phone, company_nif, company_fiscal_address, job_title, plan, status, created_at FROM sponsored_jobs WHERE company_email = $1',
      [email],
      'sponsored_jobs',
      partialWarnings
    ),
    safeQueryRows(
      client,
      'SELECT id, title, company, company_email, is_active, created_at FROM jobs WHERE company_email = $1',
      [email],
      'jobs',
      partialWarnings
    ),
    safeQueryRows(
      client,
      'SELECT id, company_name, company_email, company_nif, company_fiscal_address, headline, ad_copy, target_url, scheduled_edition_date, plan, status, created_at FROM newsletter_sponsors WHERE company_email = $1',
      [email],
      'newsletter_sponsors',
      partialWarnings
    ),
    safeQueryRows(
      client,
      'SELECT id, company_name, company_email, company_nif, company_fiscal_address, headline, description, target_url, slot_type, status, expires_at, created_at FROM display_sponsors WHERE company_email = $1',
      [email],
      'display_sponsors',
      partialWarnings
    ),
    safeQueryRows(
      client,
      'SELECT id, company_email, company_name, plan, target_job_plan, credits_total, credits_remaining, expires_at, created_at FROM recruiter_credits WHERE company_email = $1',
      [email],
      'recruiter_credits',
      partialWarnings
    ),
    safeQueryRows(
      client,
      'SELECT id, recruiter_email, affiliate_code, referred_company_name, commission_paid, created_at FROM recruiter_affiliates WHERE recruiter_email = $1',
      [email],
      'recruiter_affiliates',
      partialWarnings
    ),
    safeQueryRows(
      client,
      'SELECT session_id, email, plan, download_count, last_downloaded_at FROM report_downloads WHERE email = $1',
      [email],
      'report_downloads',
      partialWarnings
    ),
    safeQueryRows(
      client,
      'SELECT token_hash, user_id, email, created_at, expires_at, used_at FROM user_email_verifications WHERE email = $1',
      [email],
      'user_email_verifications',
      partialWarnings
    ),
    safeQueryRows(
      client,
      'SELECT id, email_hash, action, policy_version, marketing_accepted, created_at FROM consent_audit_log WHERE email_hash = $1 ORDER BY created_at DESC LIMIT 200',
      [emailHash],
      'consent_audit_log',
      partialWarnings
    ),
  ]);

  let savedJobs: any[] = [];
  let userSessions: any[] = [];
  let jobReactions: any[] = [];
  const userEmailVerifications = emailVerificationsByEmail;
  if (userIds.length > 0) {
    const placeholders = userIds.map((_, idx) => `$${idx + 1}`).join(',');
    const [savedRows, sessionRows, verifByIdRows, reactionRows] = await Promise.all([
      safeQueryRows(
        client,
        `SELECT user_id, job_id, saved_at FROM user_saved_jobs WHERE user_id IN (${placeholders}) ORDER BY saved_at DESC LIMIT 500`,
        userIds,
        'user_saved_jobs',
        partialWarnings
      ),
      safeQueryRows(
        client,
        `SELECT jti, user_id, ip_hash, user_agent, revoked, created_at, expires_at FROM user_sessions WHERE user_id IN (${placeholders}) ORDER BY created_at DESC LIMIT 100`,
        userIds,
        'user_sessions',
        partialWarnings
      ),
      safeQueryRows(
        client,
        `SELECT token_hash, user_id, email, created_at, expires_at, used_at FROM user_email_verifications WHERE user_id IN (${placeholders})`,
        userIds,
        'user_email_verifications_by_id',
        partialWarnings
      ),
      safeQueryRows(
        client,
        `SELECT id, job_id, user_id, reaction_type, created_at FROM job_reactions WHERE user_id IN (${placeholders}) ORDER BY created_at DESC LIMIT 200`,
        userIds,
        'job_reactions',
        partialWarnings
      ),
    ]);
    savedJobs = savedRows;
    userSessions = sessionRows;
    jobReactions = reactionRows;
    const seenVerifHashes = new Set(userEmailVerifications.map((r) => r.token_hash));
    for (const row of verifByIdRows) {
      if (!seenVerifHashes.has(row.token_hash)) {
        seenVerifHashes.add(row.token_hash);
        userEmailVerifications.push(row);
      }
    }
  }

  return {
    users,
    savedJobs,
    userSessions,
    userEmailVerifications,
    jobReactions,
    consentAuditLog,
    subscribers,
    subscriberSkills,
    subscriberJobNotifications,
    emailDeliveries,
    tracking,
    reviewReports,
    savedReminders,
    streakReminders,
    premiumLeads,
    sponsoredJobs,
    publishedJobs,
    newsletterSponsors,
    displaySponsors,
    recruiterCredits,
    recruiterAffiliates,
    reportDownloads,
    partialWarnings,
  };
}

/**
 * SEC-2026-038 / ADM-001 / ADM-002 / M09-030: Supresión/anonimización integral RGPD Art. 17 con reporte transaccional.
 */
export async function eraseGdprSubjectData(
  client: DbQueryClient,
  rawEmail: string,
  options: {
    ipHash?: string | null;
    suppressionReason?: 'gdpr_erasure' | 'account_deleted_gdpr';
    auditAction?: 'gdpr_erasure' | 'account_deleted_gdpr';
    preserveFiscalRecords?: boolean;
  } = {}
): Promise<GdprEraseResult> {
  const email = rawEmail.trim().toLowerCase();
  const emailHash = crypto.createHash('sha256').update(email).digest('hex');
  const suppressionReason = options.suppressionReason || 'gdpr_erasure';
  const auditAction = options.auditAction || 'gdpr_erasure';
  const preserveFiscalRecords = options.preserveFiscalRecords !== false;
  const tablesProcessed: string[] = [];
  const errors: string[] = [];

  await safeExecute(client, 'subscriber_job_notifications', 'DELETE FROM subscriber_job_notifications WHERE subscriber_email = $1', [email], tablesProcessed, errors);
  await safeExecute(client, 'subscriber_skills', 'DELETE FROM subscriber_skills WHERE subscriber_email = $1', [email], tablesProcessed, errors);
  await safeExecute(client, 'email_deliveries', 'DELETE FROM email_deliveries WHERE subscriber_email = $1', [email], tablesProcessed, errors);

  await safeExecute(
    client,
    'subscribers',
    "UPDATE subscribers SET email = CONCAT('gdpr_erased_', id, '@deleted.local'), tech_keywords = NULL, tech_keywords_json = NULL, location_pref = NULL, referred_by = NULL, is_active = FALSE, marketing_accepted = FALSE, status = 'erased', unsubscribed_at = NOW() WHERE email = $1",
    [email],
    tablesProcessed,
    errors
  );
  await safeExecute(
    client,
    'subscribers_referred_by',
    'UPDATE subscribers SET referred_by = NULL WHERE LOWER(referred_by) = $1',
    [email],
    tablesProcessed,
    errors
  );
  await safeExecute(client, 'email_tracking', 'DELETE FROM email_tracking WHERE email = $1', [email], tablesProcessed, errors);
  await safeExecute(client, 'saved_jobs_reminders', 'DELETE FROM saved_jobs_reminders WHERE email = $1', [email], tablesProcessed, errors);
  await safeExecute(client, 'streak_reminders', 'DELETE FROM streak_reminders WHERE email = $1', [email], tablesProcessed, errors);
  await safeExecute(client, 'premium_leads', 'DELETE FROM premium_leads WHERE email = $1', [email], tablesProcessed, errors);
  await safeExecute(
    client,
    'review_reports',
    "UPDATE review_reports SET reporter_email = CONCAT('gdpr_erased_', id, '@deleted.local') WHERE reporter_email = $1",
    [email],
    tablesProcessed,
    errors
  );
  const sponsoredSql = preserveFiscalRecords
    ? "UPDATE sponsored_jobs SET company_email = CONCAT('gdpr_erased_', id, '@deleted.local'), company_phone = NULL, company_nif = CASE WHEN stripe_session_id IS NOT NULL AND status = 'aprobado' THEN company_nif ELSE NULL END, company_fiscal_address = CASE WHEN stripe_session_id IS NOT NULL AND status = 'aprobado' THEN company_fiscal_address ELSE NULL END WHERE company_email = $1"
    : "UPDATE sponsored_jobs SET company_email = CONCAT('gdpr_erased_', id, '@deleted.local'), company_phone = NULL, company_nif = NULL, company_fiscal_address = NULL WHERE company_email = $1";
  await safeExecute(client, 'sponsored_jobs', sponsoredSql, [email], tablesProcessed, errors);
  await safeExecute(
    client,
    'jobs',
    "UPDATE jobs SET company_email = CONCAT('gdpr_erased_', SUBSTRING(SHA2(id, 256), 1, 16), '@deleted.local') WHERE company_email = $1",
    [email],
    tablesProcessed,
    errors
  );
  const newsletterSql = preserveFiscalRecords
    ? "UPDATE newsletter_sponsors SET company_email = CONCAT('gdpr_erased_', id, '@deleted.local'), company_nif = CASE WHEN stripe_session_id IS NOT NULL AND status IN ('aprobado', 'pagado', 'enviado') THEN company_nif ELSE NULL END, company_fiscal_address = CASE WHEN stripe_session_id IS NOT NULL AND status IN ('aprobado', 'pagado', 'enviado') THEN company_fiscal_address ELSE NULL END WHERE company_email = $1"
    : "UPDATE newsletter_sponsors SET company_email = CONCAT('gdpr_erased_', id, '@deleted.local'), company_nif = NULL, company_fiscal_address = NULL WHERE company_email = $1";
  await safeExecute(client, 'newsletter_sponsors', newsletterSql, [email], tablesProcessed, errors);
  const displaySql = preserveFiscalRecords
    ? "UPDATE display_sponsors SET company_email = CONCAT('gdpr_erased_', id, '@deleted.local'), company_name = CONCAT('Empresa suprimida #', id), company_nif = CASE WHEN stripe_session_id IS NOT NULL AND status IN ('aprobado', 'activo', 'pagado') THEN company_nif ELSE NULL END, company_fiscal_address = CASE WHEN stripe_session_id IS NOT NULL AND status IN ('aprobado', 'activo', 'pagado') THEN company_fiscal_address ELSE NULL END WHERE company_email = $1"
    : "UPDATE display_sponsors SET company_email = CONCAT('gdpr_erased_', id, '@deleted.local'), company_name = CONCAT('Empresa suprimida #', id), company_nif = NULL, company_fiscal_address = NULL WHERE company_email = $1";
  await safeExecute(client, 'display_sponsors', displaySql, [email], tablesProcessed, errors);
  await safeExecute(
    client,
    'recruiter_credits',
    "UPDATE recruiter_credits SET company_email = CONCAT('gdpr_erased_', id, '@deleted.local'), company_name = NULL WHERE company_email = $1",
    [email],
    tablesProcessed,
    errors
  );
  await safeExecute(
    client,
    'recruiter_affiliates',
    "UPDATE recruiter_affiliates SET recruiter_email = CONCAT('gdpr_erased_', id, '@deleted.local') WHERE recruiter_email = $1",
    [email],
    tablesProcessed,
    errors
  );
  await safeExecute(
    client,
    'report_downloads',
    "UPDATE report_downloads SET email = CONCAT('gdpr_erased_', SUBSTRING(SHA2(session_id, 256), 1, 16), '@deleted.local') WHERE email = $1",
    [email],
    tablesProcessed,
    errors
  );

  // Limpiar verificaciones de email incluso si el usuario ya fue borrado de users
  await safeExecute(client, 'user_email_verifications_by_email', 'DELETE FROM user_email_verifications WHERE LOWER(email) = $1', [email], tablesProcessed, errors);

  const userRes = await safeQueryRows(client, 'SELECT id FROM users WHERE email = $1', [email]);
  for (const u of userRes) {
    const userId = Number(u.id);
    if (Number.isFinite(userId) && userId > 0) {
      await safeExecute(client, 'user_sessions', 'DELETE FROM user_sessions WHERE user_id = $1', [userId], tablesProcessed, errors);
      await safeExecute(client, 'user_password_resets', 'DELETE FROM user_password_resets WHERE user_id = $1', [userId], tablesProcessed, errors);
      await safeExecute(client, 'user_email_verifications', 'DELETE FROM user_email_verifications WHERE user_id = $1', [userId], tablesProcessed, errors);
      await safeExecute(client, 'user_saved_jobs', 'DELETE FROM user_saved_jobs WHERE user_id = $1', [userId], tablesProcessed, errors);
      await safeExecute(client, 'job_reactions', 'UPDATE job_reactions SET user_id = NULL, client_ip_hash = NULL WHERE user_id = $1', [userId], tablesProcessed, errors);
      await safeExecute(client, 'users', 'DELETE FROM users WHERE id = $1', [userId], tablesProcessed, errors);
    }
  }

  await safeExecute(
    client,
    'email_suppression_list',
    `INSERT INTO email_suppression_list (email_hash, reason, created_at)
     VALUES ($1, $2, NOW())
     ON DUPLICATE KEY UPDATE reason = VALUES(reason)`,
    [emailHash, suppressionReason],
    tablesProcessed,
    errors
  );
  await safeExecute(
    client,
    'consent_audit_log',
    `INSERT INTO consent_audit_log (email_hash, action, policy_version, marketing_accepted, ip_hash, created_at)
     VALUES ($1, $2, 'v2026.11', FALSE, $3, NOW())`,
    [emailHash, auditAction, options.ipHash ?? null],
    tablesProcessed,
    errors
  );

  return {
    ok: errors.length === 0,
    tablesProcessed,
    errors,
  };
}
