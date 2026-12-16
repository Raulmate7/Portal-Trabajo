/**
 * Enrutamiento centralizado de notificaciones Telegram Admin por Temas (Topics).
 * Mantiene fallback automático al chat privado TELEGRAM_ADMIN_ID si el supergrupo
 * o el tema específico no están configurados.
 */

export type TelegramAdminTopic =
  | 'security'
  | 'business'
  | 'agents'
  | 'reports'
  | 'deploy'
  | 'seo';

const TOPIC_ENV_MAP: Record<TelegramAdminTopic, string> = {
  security: 'TELEGRAM_TOPIC_SECURITY',
  business: 'TELEGRAM_TOPIC_BUSINESS',
  agents: 'TELEGRAM_TOPIC_AGENTS',
  reports: 'TELEGRAM_TOPIC_REPORTS',
  deploy: 'TELEGRAM_TOPIC_DEPLOY',
  seo: 'TELEGRAM_TOPIC_SEO',
};

export interface TelegramDestination {
  chatId: string;
  messageThreadId?: number;
}

export function resolveTelegramAdminDestination(
  topic?: TelegramAdminTopic
): TelegramDestination | null {
  const groupId = process.env.TELEGRAM_ADMIN_GROUP_ID?.trim();
  if (groupId && topic) {
    const envVar = TOPIC_ENV_MAP[topic];
    const rawThread = process.env[envVar]?.trim() || '';
    if (/^[1-9]\d*$/.test(rawThread)) {
      return {
        chatId: groupId,
        messageThreadId: Number(rawThread),
      };
    }
  }

  const dmChatId = process.env.TELEGRAM_ADMIN_ID?.trim();
  if (!dmChatId) return null;
  return { chatId: dmChatId };
}

export interface SendTelegramAdminOptions {
  topic?: TelegramAdminTopic;
  parseMode?: 'HTML';
  disableWebPagePreview?: boolean;
  timeoutMs?: number;
}

export async function sendTelegramAdminMessage(
  text: string,
  options: SendTelegramAdminOptions = {}
): Promise<boolean> {
  const token = process.env.TELEGRAM_TOKEN?.trim();
  const dest = resolveTelegramAdminDestination(options.topic);
  if (!token || !dest) return false;

  const payload: Record<string, unknown> = {
    chat_id: dest.chatId,
    text: text.slice(0, 4000),
    disable_web_page_preview: options.disableWebPagePreview ?? true,
  };
  if (options.parseMode) {
    payload.parse_mode = options.parseMode;
  }
  if (dest.messageThreadId !== undefined) {
    payload.message_thread_id = dest.messageThreadId;
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(options.timeoutMs ?? 4500),
      cache: 'no-store',
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function deleteTelegramAdminMessage(
  chatId: string,
  messageId: number,
  timeoutMs = 4500
): Promise<boolean> {
  const token = (process.env.TELEGRAM_TOKEN || process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const cleanChat = String(chatId || '').trim();
  if (!token || !cleanChat || !Number.isInteger(messageId) || messageId <= 0) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/deleteMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: cleanChat, message_id: messageId }),
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    });
    return res.ok;
  } catch {
    return false;
  }
}

export interface DbQueryClient {
  query: (sql: string, params?: unknown[]) => Promise<{ rows?: Array<Record<string, unknown>> }>;
}

export async function cleanupResolvedTelegramMessages(
  client: DbQueryClient,
  eventIds: number[]
): Promise<number> {
  const cleanIds = eventIds.filter((id) => Number.isInteger(id) && id > 0);
  if (cleanIds.length === 0) return 0;

  try {
    const ph = cleanIds.map((_, idx) => `$${idx + 1}`).join(', ');
    const refsRes = await client.query(
      `SELECT DISTINCT telegram_chat_id, telegram_message_id
       FROM agent_events
       WHERE id IN (${ph})
         AND telegram_chat_id IS NOT NULL
         AND telegram_message_id IS NOT NULL`,
      cleanIds
    );
    const refs = refsRes.rows || [];
    if (refs.length === 0) return 0;

    let deleted = 0;
    for (const row of refs) {
      const chatId = String(row.telegram_chat_id || '').trim();
      const msgId = Number(row.telegram_message_id);
      if (!chatId || !Number.isInteger(msgId) || msgId <= 0) continue;

      const remRes = await client.query(
        `SELECT COUNT(*) AS cnt
         FROM agent_events
         WHERE telegram_chat_id = $1
           AND telegram_message_id = $2
           AND requires_human_review = TRUE
           AND review_status = 'pending'`,
        [chatId, msgId]
      );
      const remaining = Number(remRes.rows?.[0]?.cnt || 0);
      if (remaining > 0) continue;

      const okDeleted = await deleteTelegramAdminMessage(chatId, msgId);
      if (!okDeleted) continue;
      deleted += 1;
      await client.query(
        `UPDATE agent_events
         SET telegram_message_id = NULL
         WHERE telegram_chat_id = $1 AND telegram_message_id = $2`,
        [chatId, msgId]
      );
    }
    return deleted;
  } catch {
    return 0;
  }
}
