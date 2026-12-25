import Link from 'next/link';
import { LEGAL_CONFIG } from '@/lib/legalConfig';

interface RgpdFirstLayerNoticeProps {
  purpose: string;
  legalBasis?: string;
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
  purpose,
  legalBasis = 'Tu consentimiento expreso (Art. 6.1.a RGPD)',
  includeMarketingCheckbox = false,
  marketingName = 'marketing_accepted',
  privacyName = 'privacy_accepted',
  dark = true,
}: RgpdFirstLayerNoticeProps) {
  const textMain = dark ? 'text-[var(--text-secondary)]' : 'text-[var(--text-primary)]';
  const textSub = dark ? 'text-[var(--text-muted)]' : 'text-[var(--text-secondary)]';
  const boxStyle = dark
    ? 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-muted)]'
    : 'bg-[var(--bg-subtle)] border-[var(--border-subtle)] text-[var(--text-secondary)]';

  return (
    <div className="space-y-2 pt-1 text-left">
      <div className={`rounded-[var(--r-sm)] border px-3 py-2 text-[12.5px] leading-snug ${boxStyle}`}>
        <p className="m-0">
          <strong className={textMain}>Información básica RGPD:</strong> Responsable: {LEGAL_CONFIG.owner}.{' '}
          Finalidad: {purpose}.{' '}
          Legitimación: {legalBasis}.{' '}
          Derechos: acceso, rectificación y supresión en{' '}
          <a href={`mailto:${LEGAL_CONFIG.email}`} className="text-[var(--accent-primary)] underline">
            {LEGAL_CONFIG.email}
          </a>
          . Más info en{' '}
          <Link href="/privacy" target="_blank" rel="noopener noreferrer" className="text-[var(--accent-primary)] underline">
            Privacidad
          </Link>
          .
        </p>
      </div>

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
          <Link href="/privacy" target="_blank" rel="noopener noreferrer" className="text-[var(--accent-primary)] underline hover:opacity-80">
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
