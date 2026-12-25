'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { BASE_URL } from '@/lib/constants';

interface ApiPlaygroundProps {
  path: string;
  sampleQuery?: string;
}

export default function ApiPlayground({ path, sampleQuery = '' }: ApiPlaygroundProps) {
  const inputId = useId();
  const [query, setQuery] = useState(sampleQuery);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<number | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [cacheHeader, setCacheHeader] = useState<string | null>(null);
  const [contentType, setContentType] = useState<string>('');
  const [responseBody, setResponseBody] = useState<string | null>(null);
  const [viewTab, setViewTab] = useState<'code' | 'preview'>('code');
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [copyFallbackError, setCopyFallbackError] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const normalizedQuery = query.trim() === '' ? '' : query.trim().startsWith('?') ? query.trim() : `?${query.trim()}`;
  const fullPath = `${path}${normalizedQuery}`;
  const curlCommand = `curl -s "${BASE_URL}${fullPath}"`;
  const isHtmlResponse = contentType.toLowerCase().includes('text/html');

  const handleTest = async () => {
    setLoading(true);
    setViewTab('code');
    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    try {
      const res = await fetch(fullPath, { cache: 'no-store' });
      const elapsed = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt);
      setStatus(res.status);
      setLatencyMs(elapsed);
      setCacheHeader(res.headers.get('x-cache'));
      const cType = res.headers.get('content-type') || '';
      setContentType(cType);
      const text = await res.text();
      if (cType.includes('application/json')) {
        try {
          setResponseBody(JSON.stringify(JSON.parse(text), null, 2));
        } catch {
          setResponseBody(text.slice(0, 2400));
        }
      } else {
        setResponseBody(text.slice(0, 2400));
      }
    } catch {
      setStatus(0);
      setLatencyMs(null);
      setCacheHeader(null);
      setContentType('');
      setResponseBody('Error de red al consultar el endpoint en vivo.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyCurl = async () => {
    setCopyFallbackError(false);
    try {
      await navigator.clipboard.writeText(curlCommand);
      setCopiedCurl(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedCurl(false), 1800);
    } catch {
      setCopyFallbackError(true);
    }
  };

  const statusTone =
    status === null
      ? ''
      : status >= 200 && status < 300
      ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--status-emerald)]/30'
      : status === 429
      ? 'bg-[var(--status-amber-tint)] text-[var(--status-amber)] border-[var(--border-featured)]'
      : 'bg-[var(--status-danger-tint)] text-[var(--status-danger)] border-[var(--border-subtle)]';

  return (
    <div className="pt-2 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <label htmlFor={inputId} className="sr-only">
          Parámetros de consulta para {path}
        </label>
        <div className="flex-1 flex items-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] overflow-hidden">
          <span className="px-2.5 py-2 text-xs font-mono text-[var(--text-muted)] border-r border-[var(--border-subtle)] bg-[var(--bg-subtle)] shrink-0">
            {path}
          </span>
          <input
            id={inputId}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="?param=valor"
            className="flex-1 min-h-[44px] px-2.5 text-xs font-mono text-[var(--text-primary)] bg-transparent focus:outline-none"
          />
        </div>
        <button
          type="button"
          onClick={handleTest}
          disabled={loading}
          className="min-h-[44px] px-4 rounded-lg text-xs font-semibold bg-[var(--accent-primary)] text-[var(--accent-ink)] hover:opacity-90 disabled:opacity-60 transition-opacity cursor-pointer"
        >
          {loading ? 'Consultando...' : 'Probar en vivo'}
        </button>
        <button
          type="button"
          onClick={handleCopyCurl}
          className="min-h-[44px] px-4 rounded-lg text-xs font-medium border border-[var(--border-default)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          {copiedCurl ? 'curl copiado ✓' : 'Copiar curl'}
        </button>
      </div>

      <code className="block text-[11px] font-mono text-[var(--text-muted)] break-all">{curlCommand}</code>
      {copyFallbackError && (
        <p role="alert" className="text-[11px] text-[var(--status-danger)] m-0">
          No se pudo copiar automáticamente al portapapeles. Selecciona el comando curl de arriba.
        </p>
      )}

      {responseBody !== null && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-[12px] font-mono">
              {status !== null && (
                <span className={`px-2 py-0.5 rounded border font-semibold ${statusTone}`}>
                  {status === 0 ? 'ERR RED' : `HTTP ${status}`}
                </span>
              )}
              {latencyMs !== null && (
                <span className="px-2 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)] tabular-nums">
                  {latencyMs} ms
                </span>
              )}
              {cacheHeader && (
                <span className="px-2 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
                  X-Cache: {cacheHeader}
                </span>
              )}
            </div>
            {isHtmlResponse && (
              <div className="inline-flex rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setViewTab('code')}
                  className={`min-h-[36px] px-3 rounded cursor-pointer ${
                    viewTab === 'code' ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)]' : 'text-[var(--text-secondary)]'
                  }`}
                >
                  Ver código
                </button>
                <button
                  type="button"
                  onClick={() => setViewTab('preview')}
                  className={`min-h-[36px] px-3 rounded cursor-pointer ${
                    viewTab === 'preview' ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)]' : 'text-[var(--text-secondary)]'
                  }`}
                >
                  Abrir en iframe
                </button>
              </div>
            )}
          </div>

          {isHtmlResponse && viewTab === 'preview' ? (
            <iframe
              src={fullPath}
              sandbox="allow-popups allow-popups-to-escape-sandbox"
              title={`Vista previa ${path}`}
              className="w-full h-72 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            />
          ) : (
            <pre className="p-3 bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-mono text-[12px] rounded-lg overflow-x-auto max-h-60">
              {responseBody}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
