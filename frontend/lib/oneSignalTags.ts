'use client';

/**
 * Envía tags técnicos sin PII (tech_stack, remote_only, lang) a OneSignal cuando está cargado.
 */
export function syncOneSignalNonPiiTags(params: {
  techs?: string[];
  remoteOnly?: boolean;
  lang?: string;
  persistLocal?: boolean;
}): void {
  if (typeof window === 'undefined') return;
  const cleanTechs = Array.from(
    new Set(
      (params.techs || [])
        .map((t) => String(t).trim().toLowerCase().replace(/[^a-z0-9.+#/_-]/g, ''))
        .filter((t) => t && t !== 'todas')
    )
  ).slice(0, 8);

  const tags: Record<string, string> = {
    tech_stack: cleanTechs.length > 0 ? cleanTechs.join(',') : 'todas',
    remote_only: params.remoteOnly ? '1' : '0',
    lang: params.lang === 'en' ? 'en' : 'es',
  };

  if (params.persistLocal) {
    try {
      localStorage.setItem('subscriber_tech_keywords', cleanTechs.join(','));
    } catch {}
  }

  const deferred = (window as any).OneSignalDeferred;
  if (!Array.isArray(deferred)) return;
  try {
    deferred.push(function (OneSignal: any) {
      const optedIn = Boolean(OneSignal?.User?.PushSubscription?.optedIn);
      if (optedIn && !params.persistLocal) {
        try {
          localStorage.setItem('subscriber_tech_keywords', cleanTechs.join(','));
        } catch {}
      }
      if (OneSignal?.User?.addTags && optedIn) {
        Promise.resolve(OneSignal.User.addTags(tags)).catch(() => {});
      }
    });
  } catch {}
}
