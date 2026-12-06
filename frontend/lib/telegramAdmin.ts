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
