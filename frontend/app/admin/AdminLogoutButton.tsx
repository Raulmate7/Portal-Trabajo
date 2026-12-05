'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function AdminLogoutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  const runLogout = async (query: string = '') => {
    if (busy) return;
    setBusy(true);
    try {
      await fetch(`/api/admin/auth${query}`, { method: 'DELETE' });
    } finally {
      setBusy(false);
      router.refresh();
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        onClick={() => runLogout('')}
        disabled={busy}
        className="px-3.5 py-2 bg-red-950/40 hover:bg-red-900/60 text-red-200 border border-red-800 font-bold text-xs rounded-xl transition-colors cursor-pointer disabled:opacity-50"
      >
        🔒 Cerrar sesión
      </button>
      <button
        onClick={() => runLogout('?forgetDevice=true')}
        disabled={busy}
        title="Cierra sesión y revoca la confianza 2FA de 30 días en este navegador"
        className="px-3 py-2 bg-amber-950/40 hover:bg-amber-900/60 text-amber-200 border border-amber-800 font-semibold text-xs rounded-xl transition-colors cursor-pointer disabled:opacity-50"
      >
        🧹 Olvidar dispositivo
      </button>
      <button
        onClick={() => runLogout('?scope=all')}
        disabled={busy}
        title="Revoca todas las sesiones y todos los dispositivos confiables activos"
        className="px-3 py-2 bg-slate-900/70 hover:bg-red-950/80 text-slate-200 border border-slate-700 font-semibold text-xs rounded-xl transition-colors cursor-pointer disabled:opacity-50"
      >
        🚨 Revocar todo
      </button>
    </div>
  );
}
