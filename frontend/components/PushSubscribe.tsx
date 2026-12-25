'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { getSharedAuthState } from '@/lib/clientAuthState';
import { syncOneSignalNonPiiTags } from '@/lib/oneSignalTags';

declare global {
  interface Window {
    OneSignalDeferred?: any[];
  }
}

const QUICK_PUSH_STACKS = ['react', 'python', 'java', 'node', 'aws', 'typescript'];

export default function PushSubscribe({ lang = 'es' }: { lang?: string }) {
  const [isSupported, setIsSupported] = useState(false);
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [statusNote, setStatusNote] = useState('');
  const [quickStacks, setQuickStacks] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    let oneSignalInstance: any = null;
    const onSubChange = (event: any) => {
      if (active) setIsSubscribed(Boolean(event?.current?.optedIn));
    };

    try {
      const savedLocal = localStorage.getItem('subscriber_tech_keywords') || '';
      const initial = savedLocal
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter((s) => s && s !== 'todas')
        .slice(0, 3);
      if (initial.length > 0) setQuickStacks(initial);
    } catch {}

    getSharedAuthState()
      .then((auth) => {
        if (!active || !auth?.authenticated) return;
        const localSaved = localStorage.getItem('subscriber_tech_keywords') || '';
        if (!localSaved) {
          const rawPrefs = String(auth.preferences?.tech_keywords || '');
          const matched = rawPrefs
            .split(',')
            .map((s) => s.trim().toLowerCase())
            .filter((s) => QUICK_PUSH_STACKS.includes(s))
            .slice(0, 3);
          if (matched.length > 0) {
            setQuickStacks(matched);
          }
        }
      })
      .catch(() => {});

    if (typeof window !== 'undefined' && 'serviceWorker' in navigator && 'Notification' in window) {
      setIsSupported(true);
      if (Notification.permission === 'denied') {
        setPermissionDenied(true);
      }

      if (Notification.permission === 'granted' && typeof (window as any).loadOneSignal === 'function') {
        (window as any).loadOneSignal();
      }

      window.OneSignalDeferred = window.OneSignalDeferred || [];
      window.OneSignalDeferred.push(async function (OneSignal: any) {
        if (!active) return;
        oneSignalInstance = OneSignal;
        setIsSubscribed(Boolean(OneSignal?.User?.PushSubscription?.optedIn));
        OneSignal?.User?.PushSubscription?.addEventListener?.('change', onSubChange);
      });
    }

    return () => {
      active = false;
      try {
        oneSignalInstance?.User?.PushSubscription?.removeEventListener?.('change', onSubChange);
      } catch {}
    };
  }, []);

  const toggleQuickStack = (stack: string) => {
    setQuickStacks((prev) => {
      const next = prev.includes(stack) ? prev.filter((s) => s !== stack) : [...prev, stack].slice(0, 3);
      if (isSubscribed) {
        syncOneSignalNonPiiTags({ techs: next, lang });
      }
      return next;
    });
  };

  const handleSubscribe = () => {
    if (loading) return;
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'denied') {
      setPermissionDenied(true);
      setStatusNote(
        'Las notificaciones están bloqueadas en tu navegador; actívalas desde el candado de la barra de direcciones.'
      );
      return;
    }

    setLoading(true);
    setStatusNote('');

    if (typeof (window as any).loadOneSignal === 'function') {
      (window as any).loadOneSignal();
    }

    const timeoutId = setTimeout(() => {
      setLoading(false);
      setStatusNote('El servicio push no respondió a tiempo (puede estar bloqueado por un adblocker).');
    }, 4500);

    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async function (OneSignal: any) {
      // R3-M02-020: Cancelar timeout en cuanto el SDK arranca para no fallar mientras el usuario lee el diálogo nativo
      clearTimeout(timeoutId);
      try {
        if (isSubscribed) {
          await OneSignal.User.PushSubscription.optOut();
        } else {
          await OneSignal.Notifications.requestPermission();
          if (typeof Notification !== 'undefined' && Notification.permission === 'denied') {
            setPermissionDenied(true);
            setStatusNote(
              'Las notificaciones están bloqueadas en tu navegador; actívalas desde el candado de la barra de direcciones.'
            );
            return;
          }
          await OneSignal.User.PushSubscription.optIn();
          let remoteOnly = false;
          try {
            remoteOnly = localStorage.getItem('subscriber_remote_only') === '1';
          } catch {}
          syncOneSignalNonPiiTags({ techs: quickStacks, remoteOnly, lang });
        }
      } catch (err) {
        console.error('Error cambiando estado de notificaciones push:', err);
      } finally {
        clearTimeout(timeoutId);
        setLoading(false);
      }
    });
  };

  if (!isSupported || !process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID) {
    return null;
  }

  return (
    <div className="bg-[var(--bg-inverse)] text-[var(--text-inverse)] p-5 rounded-[var(--r-lg)] border border-[var(--border-subtle)] relative overflow-hidden">
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-[var(--r-md)] bg-white/10 border border-white/15 flex items-center justify-center text-[#5ab9fc] shrink-0">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
            </svg>
          </div>
          <div>
            <h4 className="font-medium text-[15px] tracking-tight text-white leading-tight">
              Alertas en tiempo real
            </h4>
            <p className="text-[13px] text-[var(--text-muted-inverse)] mt-0.5">
              Te avisamos al instante de nuevas ofertas de programación.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5" aria-label="Elegir tecnologías para notificaciones push">
          {QUICK_PUSH_STACKS.map((stack) => {
            const active = quickStacks.includes(stack);
            return (
              <button
                key={stack}
                type="button"
                onClick={() => toggleQuickStack(stack)}
                aria-pressed={active}
                className={`px-3 py-1.5 min-h-[44px] rounded-[var(--r-sm)] font-mono text-[12px] border cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-white'
                    : 'bg-white/5 border-white/15 text-[var(--text-muted-inverse)] hover:text-white'
                }`}
              >
                {stack}
              </button>
            );
          })}
        </div>

        <button
          onClick={handleSubscribe}
          disabled={loading || permissionDenied}
          className={`w-full min-h-[44px] text-center px-4 text-[14px] font-medium rounded-[var(--r-btn)] transition-colors cursor-pointer disabled:opacity-60 ${
            isSubscribed
              ? 'bg-white/10 hover:bg-white/15 text-white border border-white/15'
              : 'bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)]'
          }`}
        >
          {loading
            ? 'Procesando...'
            : permissionDenied
              ? 'Permiso bloqueado en navegador'
              : isSubscribed
                ? 'Desactivar Alertas'
                : 'Activar Notificaciones'}
        </button>

        {(permissionDenied || statusNote) && (
          <p role="alert" className="text-[12px] text-amber-300 text-center leading-snug m-0">
            {statusNote ||
              'Las notificaciones están bloqueadas en tu navegador; actívalas desde el candado de la barra de direcciones.'}
          </p>
        )}

        <p className="text-[13px] text-[var(--text-muted-inverse)] text-center leading-normal">
          Solo te avisaremos de nuevas ofertas tech. Token anónimo gestionado por OneSignal. Puedes darte de baja en cualquier momento con este botón o desde los ajustes de tu navegador. Consulta nuestra{' '}
          <Link href="/privacy" className="underline hover:text-white">
            Política de Privacidad
          </Link>.
        </p>
      </div>
    </div>
  );
}
