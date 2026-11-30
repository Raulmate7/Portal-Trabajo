'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function AdminLoginForm() {
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return;

    setLoading(true);
    setError('');

    try {
      const res = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        router.refresh();
      } else {
        setError(data.error || 'Acceso denegado.');
      }
    } catch {
      setError('Error de comunicación con el servidor.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] p-4">
      <div className="ledger-card w-full max-w-md bg-[var(--bg-surface)] p-8 space-y-6">
        <div className="space-y-2">
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--accent-tint)] text-[var(--accent-primary)] font-mono text-[13px] font-medium uppercase tracking-wider">
            Administración
          </span>
          <h1 className="text-2xl font-medium text-[var(--text-primary)]">Acceso Administrador</h1>
          <p className="text-[14px] text-[var(--text-secondary)]">Introduce la clave de acceso para visualizar las métricas y conversiones.</p>
        </div>

        {error && (
          <div role="alert" className="bg-[var(--status-danger-tint)] border border-[var(--border-subtle)] text-[var(--status-danger)] text-[13px] p-3.5 rounded-[var(--r-md)] font-medium text-center">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <input
              type="password"
              name="password"
              required
              placeholder="Contraseña del panel"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)] text-[16px] transition-colors"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="btn-primary w-full min-h-[48px] disabled:opacity-50 text-[15px] cursor-pointer"
          >
            {loading ? 'Comprobando...' : 'Entrar al Panel →'}
          </button>
        </form>
      </div>
    </main>
  );
}
