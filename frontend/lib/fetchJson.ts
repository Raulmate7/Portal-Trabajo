export interface FetchJsonResult<T = any> {
  ok: boolean;
  status: number;
  rateLimited: boolean;
  data: T | null;
  error: string | null;
}

const DEFAULT_FETCH_TIMEOUT_MS = 15_000;
const MAX_FETCH_RESPONSE_BYTES = 2 * 1024 * 1024;

/**
 * Wrapper seguro sobre fetch() que evita excepciones de parseo ("Unexpected token '<'")
 * cuando un proxy (p. ej. Nginx) o un error 5xx/429 devuelve HTML en lugar de JSON.
 * R3-M09-030: Timeout por defecto (15s) y tope de tamaño (2 MB).
 */
export async function fetchJson<T = any>(
  input: RequestInfo | URL,
  init?: RequestInit & { timeoutMs?: number; maxBytes?: number }
): Promise<FetchJsonResult<T>> {
  const timeoutMs = init?.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const maxBytes = init?.maxBytes ?? MAX_FETCH_RESPONSE_BYTES;
  const fetchInit: RequestInit = { ...(init || {}) };
  delete (fetchInit as { timeoutMs?: number }).timeoutMs;
  delete (fetchInit as { maxBytes?: number }).maxBytes;
  if (!fetchInit.signal && typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    fetchInit.signal = AbortSignal.timeout(timeoutMs);
  }

  let res: Response;
  try {
    res = await fetch(input, fetchInit);
  } catch {
    return {
      ok: false,
      status: 0,
      rateLimited: false,
      data: null,
      error: 'Error de conexión. Comprueba tu red e inténtalo de nuevo.',
    };
  }

  const rateLimited = res.status === 429;
  const contentLength = Number(res.headers.get('content-length') || '0');
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return {
      ok: false,
      status: res.status,
      rateLimited: false,
      data: null,
      error: 'La respuesta del servidor supera el tamaño máximo permitido.',
    };
  }
  const text = await res.text().catch(() => '');
  if (text.length > maxBytes) {
    return {
      ok: false,
      status: res.status,
      rateLimited: false,
      data: null,
      error: 'La respuesta del servidor supera el tamaño máximo permitido.',
    };
  }
  let parsed: any = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (res.ok) {
    if (text && parsed === null) {
      return {
        ok: false,
        status: res.status,
        rateLimited: false,
        data: null,
        error: 'Respuesta inesperada del servidor.',
      };
    }
    return {
      ok: true,
      status: res.status,
      rateLimited: false,
      data: parsed as T,
      error: null,
    };
  }

  const apiError =
    parsed && typeof parsed === 'object'
      ? (typeof parsed.error === 'string' && parsed.error) ||
        (typeof parsed.message === 'string' && parsed.message) ||
        null
      : null;

  if (rateLimited) {
    const retryAfter = res.headers.get('Retry-After');
    const waitHint = retryAfter && /^\d+$/.test(retryAfter) ? ` (${retryAfter}s)` : '';
    return {
      ok: false,
      status: 429,
      rateLimited: true,
      data: parsed as T | null,
      error: apiError || `Demasiadas solicitudes seguidas. Espera unos segundos${waitHint} e inténtalo de nuevo.`,
    };
  }

  return {
    ok: false,
    status: res.status,
    rateLimited: false,
    data: parsed as T | null,
    error: apiError || `Error del servidor (HTTP ${res.status}).`,
  };
}
