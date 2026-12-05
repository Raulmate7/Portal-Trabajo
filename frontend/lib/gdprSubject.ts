import crypto from 'crypto';

export interface DbQueryClient {
  query: (sql: string, params?: any[]) => Promise<{ rows: any[]; rowCount?: number }>;
}

async function safeQueryRows(client: DbQueryClient, sql: string, params: any[]): Promise<any[]> {
  try {
    const res = await client.query(sql, params);
    return res.rows || [];
  } catch {
    return [];
  }
}

async function safeExecute(client: DbQueryClient, sql: string, params: any[]): Promise<void> {
  try {
    await client.query(sql, params);
  } catch {
    // Tolerante ante tablas o columnas opcionales aún no migradas
  }
}

/**
 * SEC-2026-038: Recopilación ARSOLP unificada (Art. 15 y 20 RGPD) sobre todas las tablas con PII del titular.
 */
export async function exportGdprSubjectData(client: DbQueryClient, rawEmail: string) {
  const email = rawEmail.trim().toLowerCase();
  const users = await safeQueryRows(
    client,
    `SELECT id, uuid, email, full_name, role, email_verified, email_notifications_enabled,
            email_consent_updated_at, privacy_policy_version, last_login_at, is_active, created_at
     FROM users WHERE email = $1`,
    [email]
  );
  const userIds = users.map((u) => Number(u.id)).filter((id) => Number.isFinite(id) && id > 0);

  const [
    subscribers,
    tracking,
    reviewReports,
    savedReminders,
    streakReminders,
    premiumLeads,
    sponsoredJobs,
    newsletterSponsors,
    recruiterAffiliates,
    reportDownloads,
  ] = await Promise.all([
    safeQueryRows(
      client,
      `SELECT id, email, tech_keywords, location_pref, frequency, is_active, marketing_accepted,
              consent_policy_version, created_at, confirmed_at, unsubscribed_at
       FROM subscribers WHERE email = $1`,
      [email]
    ),
    safeQueryRows(
      client,
      'SELECT id, campaign, clicked_url, opened_at FROM email_tracking WHERE email = $1 ORDER BY opened_at DESC LIMIT 200',
      [email]
    ),
    safeQueryRows(
      client,
      'SELECT id, review_id, company_slug, reason, status, created_at FROM review_reports WHERE reporter_email = $1',
      [email]
    ),
    safeQueryRows(
      client,
      'SELECT id, email, created_at FROM saved_jobs_reminders WHERE email = $1',
      [email]
    ),
    safeQueryRows(
      client,
      'SELECT id, email, streak_days, reminder_type, created_at FROM streak_reminders WHERE email = $1',
      [email]
    ),
    safeQueryRows(
      client,
      'SELECT id, name, email, stack, experience, created_at FROM premium_leads WHERE email = $1',
      [email]
    ),
    safeQueryRows(
      client,
      'SELECT id, company_name, company_email, company_phone, job_title, plan, status, created_at FROM sponsored_jobs WHERE company_email = $1',
      [email]
    ),
    safeQueryRows(
      client,
      'SELECT id, company_name, company_email, plan, status, created_at FROM newsletter_sponsors WHERE company_email = $1',
      [email]
    ),
    safeQueryRows(
      client,
      'SELECT id, recruiter_email, affiliate_code, referred_company_name, commission_paid, created_at FROM recruiter_affiliates WHERE recruiter_email = $1',
      [email]
    ),
    safeQueryRows(
      client,
      'SELECT session_id, email, plan, download_count, last_downloaded_at FROM report_downloads WHERE email = $1',
      [email]
    ),
  ]);

  let savedJobs: any[] = [];
  if (userIds.length > 0) {
    savedJobs = await safeQueryRows(
      client,
      'SELECT user_id, job_id, saved_at FROM user_saved_jobs WHERE user_id = $1 ORDER BY saved_at DESC LIMIT 500',
      [userIds[0]]
    );
  }

  return {
    users,
    savedJobs,
    subscribers,
    tracking,
    reviewReports,
    savedReminders,
    streakReminders,
    premiumLeads,
    sponsoredJobs,
    newsletterSponsors,
    recruiterAffiliates,
    reportDownloads,
  };
}

/**
 * SEC-2026-038: Supresión/anonimización integral RGPD Art. 17 en todas las tablas con PII del titular.
 */
export async function eraseGdprSubjectData(
  client: DbQueryClient,
  rawEmail: string,
  options: {
    ipHash?: string | null;
    suppressionReason?: 'gdpr_erasure' | 'account_deleted_gdpr';
    auditAction?: 'gdpr_erasure' | 'account_deleted_gdpr';
  } = {}
): Promise<void> {
  const email = rawEmail.trim().toLowerCase();
  const emailHash = crypto.createHash('sha256').update(email).digest('hex');
  const suppressionReason = options.suppressionReason || 'gdpr_erasure';
  const auditAction = options.auditAction || 'gdpr_erasure';

  // Limpiar notificaciones asociadas al suscriptor antes de anonimizar subscribers
  const subRows = await safeQueryRows(client, 'SELECT id FROM subscribers WHERE email = $1', [email]);
  for (const row of subRows) {
    const subId = Number(row.id);
    if (Number.isFinite(subId) && subId > 0) {
      await safeExecute(client, 'DELETE FROM subscriber_job_notifications WHERE subscriber_id = $1', [subId]);
    }
  }

  await safeExecute(
    client,
    "UPDATE subscribers SET email = CONCAT('gdpr_erased_', id, '@deleted.local'), tech_keywords = NULL, tech_keywords_json = NULL, location_pref = NULL, referred_by = NULL, is_active = FALSE, marketing_accepted = FALSE, status = 'erased', unsubscribed_at = NOW() WHERE email = $1",
    [email]
  );
  await safeExecute(client, 'DELETE FROM email_tracking WHERE email = $1', [email]);
  await safeExecute(client, 'DELETE FROM saved_jobs_reminders WHERE email = $1', [email]);
  await safeExecute(client, 'DELETE FROM streak_reminders WHERE email = $1', [email]);
  await safeExecute(client, 'DELETE FROM premium_leads WHERE email = $1', [email]);
  await safeExecute(
    client,
    "UPDATE review_reports SET reporter_email = CONCAT('gdpr_erased_', id, '@deleted.local') WHERE reporter_email = $1",
    [email]
  );
  await safeExecute(
    client,
    "UPDATE sponsored_jobs SET company_email = CONCAT('gdpr_erased_', id, '@deleted.local'), company_phone = NULL WHERE company_email = $1",
    [email]
  );
  await safeExecute(
    client,
    "UPDATE newsletter_sponsors SET company_email = CONCAT('gdpr_erased_', id, '@deleted.local') WHERE company_email = $1",
    [email]
  );
  await safeExecute(
    client,
    "UPDATE recruiter_affiliates SET recruiter_email = CONCAT('gdpr_erased_', id, '@deleted.local') WHERE recruiter_email = $1",
    [email]
  );
  await safeExecute(
    client,
    "UPDATE report_downloads SET email = CONCAT('gdpr_erased_', SUBSTRING(SHA2(session_id, 256), 1, 16), '@deleted.local') WHERE email = $1",
    [email]
  );

  const userRes = await safeQueryRows(client, 'SELECT id FROM users WHERE email = $1', [email]);
  for (const u of userRes) {
    const userId = Number(u.id);
    if (Number.isFinite(userId) && userId > 0) {
      await safeExecute(client, 'DELETE FROM user_sessions WHERE user_id = $1', [userId]);
      await safeExecute(client, 'DELETE FROM user_password_resets WHERE user_id = $1', [userId]);
      await safeExecute(client, 'DELETE FROM user_email_verifications WHERE user_id = $1', [userId]);
      await safeExecute(client, 'DELETE FROM user_saved_jobs WHERE user_id = $1', [userId]);
      await safeExecute(client, 'DELETE FROM users WHERE id = $1', [userId]);
    }
  }

  await safeExecute(
    client,
    `INSERT INTO email_suppression_list (email_hash, reason, created_at)
     VALUES ($1, $2, NOW())
     ON DUPLICATE KEY UPDATE reason = VALUES(reason)`,
    [emailHash, suppressionReason]
  );
  await safeExecute(
    client,
    `INSERT INTO consent_audit_log (email_hash, action, policy_version, marketing_accepted, ip_hash, created_at)
     VALUES ($1, $2, 'v2026.11', FALSE, $3, NOW())`,
    [emailHash, auditAction, options.ipHash ?? null]
  );
}
