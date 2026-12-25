export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * Comprobación de visibilidad compatible con hijos `position: fixed`
 * (reemplaza `el.offsetParent !== null`, que devuelve null en fixed).
 */
export function isElementVisible(el: HTMLElement): boolean {
  const winAny = el as HTMLElement & { checkVisibility?: (opts?: Record<string, boolean>) => boolean };
  if (typeof winAny.checkVisibility === 'function') {
    try {
      return winAny.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true });
    } catch {}
  }
  return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
}

export function getVisibleFocusables(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => isElementVisible(el)
  );
}
