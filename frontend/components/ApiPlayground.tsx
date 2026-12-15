'use client';

import { useState } from 'react';
import { BASE_URL } from '@/lib/constants';

interface ApiPlaygroundProps {
  path: string;
  sampleQuery?: string;
}

export default function ApiPlayground({ path, sampleQuery = '' }: ApiPlaygroundProps) {
  const fullPath = `${path}${sampleQuery}`;
  const curlCommand = `curl -s "${BASE_URL}${fullPath}"`;
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<number | null>(null);
  const [responseBody, setResponseBody] = useState<string | null>(null);
  const [copiedCurl, setCopiedCurl] = useState(false);

  const handleTest = async () => {
    setLoading(true);
    try {
      const res = await fetch(fullPath, { cache: 'no-store' });
      setStatus(res.status);
      const text = await res.text();
      try {
        setResponseBody(JSON.stringify(JSON.parse(text), null, 2));
      } catch {
        setResponseBody(text.slice(0, 1200));
      }
    } catch {
      setStatus(0);
      setResponseBody('Error de red al consultar el endpoint en vivo.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyCurl = () => {
    navigator.clipboard.writeText(curlCommand);
    setCopiedCurl(true);
    setTimeout(() => setCopiedCurl(false), 1800);
  };

  return (
    <div className="pt-2 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleTest}
          disabled={loading}
          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--accent-primary)] text-[var(--accent-ink)] hover:opacity-90 disabled:opacity-60 transition-opacity"
        >
          {loading ? 'Consultando...' : 'Probar endpoint en vivo'}
        </button>
        <button
          type="button"
          onClick={handleCopyCurl}
          className="px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-default)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          {copiedCurl ? 'curl copiado ✓' : 'Copiar curl'}
        </button>
        <code className="text-[11px] font-mono text-[var(--text-muted)] break-all">{curlCommand}</code>
      </div>

      {responseBody !== null && (
        <div className="space-y-1">
          <span className="text-[12px] font-medium text-[var(--text-secondary)]">
            Respuesta en vivo {status ? `(HTTP ${status})` : ''}:
          </span>
          <pre className="p-3 bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-mono text-[12px] rounded-lg overflow-x-auto max-h-60">
            {responseBody}
          </pre>
        </div>
      )}
    </div>
  );
}
