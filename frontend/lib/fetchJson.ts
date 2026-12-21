export interface FetchJsonResult<T = any> {
  ok: boolean;
  status: number;
  rateLimited: boolean;
  data: T | null;
  error: string | null;
}

/**
 * Wrapper seguro sobre fetch() que evita excepciones de parseo ("Unexpected token '<'")
 * cuando un proxy (p. ej. Nginx) o un error 5xx/429 devuelve HTML en lugar de JSON.
 */
export async function fetchJson<T = any>(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<FetchJsonResult<T>> {
  let res: Response;
  try {
    res = await fetch(input, init);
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
  const text = await res.text().catch(() => '');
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
