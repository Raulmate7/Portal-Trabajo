'use client';

import React, { useEffect, useRef } from 'react';

interface AccessibleModalProps {
  isOpen: boolean;
  onClose: () => void;
  labelledBy?: string;
  overlayClassName?: string;
  dialogClassName?: string;
  children: React.ReactNode;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function isElementVisible(el: HTMLElement): boolean {
  const winAny = el as HTMLElement & { checkVisibility?: (opts?: any) => boolean };
  if (typeof winAny.checkVisibility === 'function') {
    try {
      return winAny.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true });
    } catch {}
  }
  return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
}

/**
 * M04-011: Contenedor modal accesible con foco inicial, trap con Tab/Shift+Tab
 * compatible con hijos position:fixed, bloqueo de scroll + inert de fondo,
 * cierre por Escape y restauracion del foco al activador.
 */
export default function AccessibleModal({
  isOpen,
  onClose,
  labelledBy,
  overlayClassName = 'fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60',
  dialogClassName = 'w-full max-w-md outline-none',
  children,
}: AccessibleModalProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const bgTargets = Array.from(
      document.querySelectorAll<HTMLElement>('header, #top, #global-footer')
    ).map((el) => ({ el, prevInert: (el as any).inert === true }));
    for (const item of bgTargets) {
      (item.el as any).inert = true;
    }

    const container = containerRef.current;
    const focusTimer = window.requestAnimationFrame(() => {
      if (!container) return;
      const focusables = Array.from(
        container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      ).filter((el) => isElementVisible(el) || el === document.activeElement);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        container.focus();
      }
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !container) return;

      const focusables = Array.from(
        container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      ).filter((el) => isElementVisible(el));

      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;

      if (e.shiftKey) {
        if (active === first || !container.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !container.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(focusTimer);
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
      for (const item of bgTargets) {
        (item.el as any).inert = item.prevInert;
      }
      if (previousFocusRef.current && previousFocusRef.current.isConnected) {
        previousFocusRef.current.focus();
      }
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className={overlayClassName}
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={containerRef} tabIndex={-1} className={dialogClassName}>
        {children}
      </div>
    </div>
  );
}
