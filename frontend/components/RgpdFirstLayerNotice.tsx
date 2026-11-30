import Link from 'next/link';

interface RgpdFirstLayerNoticeProps {
  purpose: string;
  includeMarketingCheckbox?: boolean;
  marketingName?: string;
  privacyName?: string;
  dark?: boolean;
}

/**
 * Primera Capa Informativa RGPD (Art. 13 RGPD / Art. 11 LOPDGDD).
 * Componente reutilizable con casillas desmarcadas por defecto.
 */
export default function RgpdFirstLayerNotice({
  includeMarketingCheckbox = false,
  marketingName = 'marketing_accepted',
  privacyName = 'privacy_accepted',
  dark = true,
}: RgpdFirstLayerNoticeProps) {
  const textMain = dark ? 'text-[var(--text-secondary)]' : 'text-[var(--text-primary)]';
  const textSub = dark ? 'text-[var(--text-muted)]' : 'text-[var(--text-secondary)]';

  return (
    <div className="space-y-2 pt-1 text-left">
      <label className={`flex items-start gap-2.5 text-[13px] ${textMain} cursor-pointer min-h-[44px]`}>
        <input
          type="checkbox"
          name={privacyName}
          required
          defaultChecked={false}
          className="mt-1 h-4 w-4 rounded border-[var(--border-subtle)] bg-[var(--bg-surface)] accent-[var(--accent-primary)] shrink-0 cursor-pointer"
        />
        <span className="leading-snug">
          He leído y acepto la{' '}
          <Link href="/privacy" target="_blank" className="text-[var(--accent-primary)] underline hover:opacity-80">
            Política de Privacidad
          </Link>
          . *
        </span>
      </label>

      {includeMarketingCheckbox && (
        <label className={`flex items-start gap-2.5 text-[13px] ${textSub} cursor-pointer min-h-[44px]`}>
          <input
            type="checkbox"
            name={marketingName}
            defaultChecked={false}
            className="mt-1 h-4 w-4 rounded border-[var(--border-subtle)] bg-[var(--bg-surface)] accent-[var(--accent-primary)] shrink-0 cursor-pointer"
          />
          <span className="leading-snug">
            (Opcional) Recibir novedades y ofertas formativas del sector IT.
          </span>
        </label>
      )}
    </div>
  );
}
