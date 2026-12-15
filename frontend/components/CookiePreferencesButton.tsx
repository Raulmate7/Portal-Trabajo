'use client';

interface CookiePreferencesButtonProps {
  variant?: 'footer' | 'button';
}

export default function CookiePreferencesButton({
  variant = 'footer',
}: CookiePreferencesButtonProps) {
  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('open_cookie_preferences'));
    }
  };

  const className =
    variant === 'button'
      ? 'btn-primary inline-flex items-center justify-center min-h-[44px] px-4 text-[13px] font-medium cursor-pointer'
      : 'inline-flex items-center min-h-[44px] font-mono text-[13px] text-[var(--p-inv-muted)] hover:text-[var(--p-inv-ink)] transition-colors text-left cursor-pointer';

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label="Configurar preferencias de cookies y privacidad"
      className={className}
    >
      Configurar cookies
    </button>
  );
}
