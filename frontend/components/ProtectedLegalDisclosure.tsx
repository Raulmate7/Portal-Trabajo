'use client';

import { useState } from 'react';
import { decodeLegalValue, LEGAL_CONFIG } from '@/lib/legalConfig';

type Props = {
  encodedNif: string;
  encodedAddress: string;
  registry?: string;
  summaryLabel?: string;
  compact?: boolean;
};

/**
 * Muestra NIF/CIF y domicilio LSSI-CE Art. 10 únicamente tras expandir en cliente,
 * evitando la exposición literal en HTML SSR, snippets de buscadores o scrapers pasivos.
 */
export default function ProtectedLegalDisclosure({
  encodedNif,
  encodedAddress,
  registry,
  summaryLabel = 'Ver identificación fiscal y domicilio legal (Art. 10 LSSI-CE)',
  compact = false,
}: Props) {
  const [revealed, setRevealed] = useState(false);

  const nif = revealed ? decodeLegalValue(encodedNif) : '';
  const address = revealed ? decodeLegalValue(encodedAddress) : '';

  return (
    <details
      data-nosnippet
      onToggle={(e) => setRevealed((e.currentTarget as HTMLDetailsElement).open)}
      className={
        compact
          ? 'mt-1.5 inline-block text-[12px] text-[var(--text-muted)]'
          : 'mt-2 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-[12px] text-[var(--text-muted)]'
      }
    >
      <summary className="inline-flex items-center min-h-[44px] cursor-pointer select-none font-medium text-[var(--text-secondary)] hover:text-[var(--accent-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)] focus-visible:outline-offset-2 rounded transition-colors">
        {summaryLabel}
      </summary>
      {revealed && (
        <div
          data-nosnippet
          className="mt-2 space-y-1 border-t border-[var(--border-subtle)] pt-2 text-[12px] text-[var(--text-secondary)] leading-relaxed"
        >
          <p>
            <strong>NIF / CIF:</strong> {nif}
          </p>
          <p>
            <strong>Domicilio de notificaciones:</strong> {address}
          </p>
          {registry ? (
            <p>
              <strong>Datos registrales:</strong> {registry}
            </p>
          ) : null}
        </div>
      )}
      <noscript>
        <p className="mt-1.5 text-[12px]">
          Identificación fiscal y domicilio LSSI-CE protegidos frente a rastreo automatizado: activa JavaScript para consultarlos o escríbenos a {LEGAL_CONFIG.email}.
        </p>
      </noscript>
    </details>
  );
}
