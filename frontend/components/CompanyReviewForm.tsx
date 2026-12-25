'use client';

import { useState } from 'react';
import Link from 'next/link';
import { submitCompanyReview } from '@/app/actions';
import TurnstileWidget from '@/components/TurnstileWidget';

type Props = {
  companySlug: string;
};

export default function CompanyReviewForm({ companySlug }: Props) {
  const [rating, setRating] = useState<number>(0);
  const [hoveredRating, setHoveredRating] = useState<number>(0);
  const [salaryRating, setSalaryRating] = useState<number>(0);
  const [cultureRating, setCultureRating] = useState<number>(0);
  const [remoteRating, setRemoteRating] = useState<number>(0);
  const [recommends, setRecommends] = useState<'yes' | 'no' | ''>('');
  const [pros, setPros] = useState('');
  const [cons, setCons] = useState('');
  const [reviewText, setReviewText] = useState('');
  const [role, setRole] = useState('');
  const [guidelinesAccepted, setGuidelinesAccepted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ text: string; success: boolean } | null>(null);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (rating === 0) {
      setMessage({ text: 'Por favor, selecciona una puntuación de 1 a 5 estrellas.', success: false });
      return;
    }
    if (!reviewText.trim() || reviewText.trim().length < 20) {
      setMessage({ text: 'Por favor, escribe un comentario descriptivo de al menos 20 caracteres.', success: false });
      return;
    }
    if (!guidelinesAccepted) {
      setMessage({ text: 'Debes confirmar que tu opinión cumple las normas de la comunidad y no vulnera secretos empresariales ni derechos de terceros.', success: false });
      return;
    }
    if (!turnstileToken) {
      setMessage({ text: 'Completa la verificación de seguridad anti-bot antes de enviar tu reseña.', success: false });
      return;
    }

    setLoading(true);
    setMessage(null);

    const formData = new FormData();
    formData.append('company_slug', companySlug);
    formData.append('rating', rating.toString());
    if (salaryRating > 0) formData.append('salary_rating', salaryRating.toString());
    if (cultureRating > 0) formData.append('culture_rating', cultureRating.toString());
    if (remoteRating > 0) formData.append('remote_rating', remoteRating.toString());
    if (recommends === 'yes') formData.append('recommends', 'true');
    if (recommends === 'no') formData.append('recommends', 'false');
    if (pros.trim()) formData.append('pros', pros.trim());
    if (cons.trim()) formData.append('cons', cons.trim());
    formData.append('review_text', reviewText);
    formData.append('role', role);
    formData.append('guidelines_accepted', 'true');
    formData.append('privacy_accepted', 'true');
    formData.append('turnstileToken', turnstileToken);

    try {
      const res = await submitCompanyReview(formData);
      setMessage({ text: res.message, success: res.success });
      if (res.success) {
        setRating(0);
        setSalaryRating(0);
        setCultureRating(0);
        setRemoteRating(0);
        setRecommends('');
        setPros('');
        setCons('');
        setReviewText('');
        setRole('');
        setGuidelinesAccepted(false);
        setTurnstileResetKey((k) => k + 1);
      } else {
        setTurnstileResetKey((k) => k + 1);
      }
    } catch {
      setMessage({ text: 'Error de red. Inténtalo de nuevo más tarde.', success: false });
      setTurnstileResetKey((k) => k + 1);
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="ledger-card p-6 space-y-4">
      <h3 className="text-[18px] font-medium text-[var(--text-primary)] mb-1 flex items-center gap-2 m-0">
        <span>⭐</span> Deja tu Opinión / Experiencia
      </h3>
      <p className="text-[13px] text-[var(--text-secondary)] mb-4">
        Comparte de forma anónima tu experiencia trabajando en esta empresa o tu proceso de selección para ayudar a otros programadores.
      </p>

      {/* Selector de estrellas */}
      <div>
        <label className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-2">
          Puntuación general *
        </label>
        <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Puntuación general de 1 a 5 estrellas">
          {[1, 2, 3, 4, 5].map((star) => (
            <button
              key={star}
              type="button"
              role="radio"
              aria-checked={rating === star}
              onClick={() => setRating(star)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  setRating((prev) => Math.min(5, (prev || 0) + 1));
                } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
                  e.preventDefault();
                  setRating((prev) => Math.max(1, (prev || 2) - 1));
                }
              }}
              onMouseEnter={() => setHoveredRating(star)}
              onMouseLeave={() => setHoveredRating(0)}
              className="text-3xl transition-transform hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] rounded"
              aria-label={`${star} estrellas`}
            >
              <span
                className={
                  star <= (hoveredRating || rating) ? 'text-amber-500' : 'text-[var(--border-strong)]'
                }
              >
                ★
              </span>
            </button>
          ))}
          {rating > 0 && (
            <span className="text-[13px] font-medium text-[var(--text-secondary)] ml-2">
              {rating === 1 && 'Muy mala 😠'}
              {rating === 2 && 'Mala 🙁'}
              {rating === 3 && 'Aceptable 😐'}
              {rating === 4 && 'Buena 🙂'}
              {rating === 5 && '¡Excelente! 😄'}
            </span>
          )}
        </div>
      </div>

      {/* Sub-valoraciones opcionales y recomendación */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          { label: 'Salario', val: salaryRating, set: setSalaryRating },
          { label: 'Cultura técnica', val: cultureRating, set: setCultureRating },
          { label: 'Remoto / Conciliación', val: remoteRating, set: setRemoteRating },
        ].map((dim) => (
          <div key={dim.label} className="p-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
            <span className="block text-[12px] font-mono text-[var(--text-muted)] mb-1">
              {dim.label} (opc.)
            </span>
            <div className="flex items-center gap-1" role="radiogroup" aria-label={`${dim.label} de 1 a 5`}>
              {[1, 2, 3, 4, 5].map((s) => (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={dim.val === s}
                  onClick={() => dim.set(dim.val === s ? 0 : s)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
                      e.preventDefault();
                      dim.set(Math.min(5, (dim.val || 0) + 1));
                    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
                      e.preventDefault();
                      dim.set(Math.max(1, (dim.val || 2) - 1));
                    }
                  }}
                  className={`text-[18px] leading-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] rounded ${
                    s <= dim.val ? 'text-amber-500' : 'text-[var(--border-strong)]'
                  }`}
                  aria-label={`${dim.label}: ${s} de 5`}
                >
                  ★
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3 text-[13px]">
        <span className="font-mono text-[12px] text-[var(--text-muted)] uppercase">
          ¿Recomendarías trabajar aquí?
        </span>
        {[
          { id: 'yes' as const, label: 'Sí' },
          { id: 'no' as const, label: 'No' },
        ].map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => setRecommends(recommends === opt.id ? '' : opt.id)}
            aria-pressed={recommends === opt.id}
            className={`px-3 py-1 rounded-[var(--r-sm)] border text-[13px] font-medium transition-colors ${
              recommends === opt.id
                ? 'bg-[var(--accent-tint)] text-[var(--accent-primary)] border-[var(--border-accent)]'
                : 'bg-[var(--bg-canvas)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {/* Comentario */}
      <div>
        <label htmlFor="review-text-input" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
          Tu Opinión *
        </label>
        <textarea
          id="review-text-input"
          rows={4}
          required
          minLength={20}
          maxLength={2000}
          aria-describedby="review-text-help"
          value={reviewText}
          onChange={(e) => setReviewText(e.target.value)}
          placeholder="¿Cómo es el ambiente laboral, los salarios, el teletrabajo o la entrevista? Sé constructivo..."
          className="w-full text-[16px] p-3.5 rounded-[var(--r-md)] border border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent-primary)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
        />
        <div id="review-text-help" className="flex flex-wrap justify-between gap-2 mt-1 text-[12px] text-[var(--text-muted)]">
          <span>No incluyas nombres, emails, teléfonos ni DNI (protección RGPD).</span>
          <span className="font-mono tabular-nums">{reviewText.length}/2000</span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="review-pros-input" className="block font-mono text-[12px] font-medium uppercase tracking-wider text-[var(--status-emerald)] mb-1">
            Lo mejor / Pros (opcional)
          </label>
          <input
            id="review-pros-input"
            type="text"
            maxLength={500}
            value={pros}
            onChange={(e) => setPros(e.target.value)}
            placeholder="Ej: 100% remoto, buen onboarding, stack moderno"
            className="w-full min-h-[44px] text-[14px] px-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent-primary)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
          />
        </div>
        <div>
          <label htmlFor="review-cons-input" className="block font-mono text-[12px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1">
            A mejorar / Contras (opcional)
          </label>
          <input
            id="review-cons-input"
            type="text"
            maxLength={500}
            value={cons}
            onChange={(e) => setCons(e.target.value)}
            placeholder="Ej: procesos lentos, poca revisión salarial"
            className="w-full min-h-[44px] text-[14px] px-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent-primary)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
          />
        </div>
      </div>

      {/* Rol / Puesto */}
      <div>
        <label htmlFor="role-input" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
          Tu Puesto (opcional)
        </label>
        <input
          id="role-input"
          type="text"
          maxLength={80}
          value={role}
          onChange={(e) => setRole(e.target.value)}
          placeholder="Ej: Desarrollador Backend Node.js, Frontend..."
          className="w-full min-h-[48px] text-[16px] px-3.5 rounded-[var(--r-md)] border border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent-primary)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
        />
      </div>

      {/* Normas de la comunidad, DSA y RGPD */}
      <div className="p-4 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[var(--r-md)] space-y-2.5">
        <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
          <strong>Normas de publicación, responsabilidad y DSA:</strong> El usuario es el único responsable civil y penal de la veracidad y legalidad de las opiniones que emita (Arts. 205 y 208 Código Penal). Se prohíben insultos personales, calumnias, imputaciones delictivas sin sentencia firme, secretos empresariales (Ley 1/2019) y la inclusión de datos personales de terceros (RGPD). Las empresas afectadas cuentan con un canal de notificación y retirada inmediata (*Notice & Action* conforme al Art. 16 DSA).
        </p>
        <div className="flex items-start gap-2.5 pt-0.5">
          <input
            type="checkbox"
            id="guidelines-accepted-checkbox"
            required
            checked={guidelinesAccepted}
            onChange={(e) => setGuidelinesAccepted(e.target.checked)}
            className="mt-1 h-4 w-4 rounded border-[var(--border-subtle)] accent-[var(--accent-primary)] cursor-pointer shrink-0"
          />
          <label htmlFor="guidelines-accepted-checkbox" className="text-[13px] text-[var(--text-primary)] font-medium cursor-pointer leading-snug">
            Confirmo que esta valoración refleja mi experiencia laboral real, cumple las normas de la comunidad y acepto la{' '}
            <Link href="/privacy" target="_blank" className="text-[var(--accent-primary)] underline">
              Política de Privacidad
            </Link>. *
          </label>
        </div>
        {/* Primera capa informativa AEPD */}
        <div className="pt-2 border-t border-[var(--border-subtle)] text-[13px] text-[var(--text-muted)] leading-normal space-y-0.5">
          <p><strong>Información básica de protección de datos:</strong></p>
          <p><em>Responsable:</em> Portal Trabajo IT · <em>Finalidad:</em> Publicación de opiniones y experiencias laborales · <em>Legitimación:</em> Consentimiento (Art. 6.1.a RGPD) · <em>Destinatarios:</em> No se ceden datos a terceros · <em>Derechos:</em> Acceso y supresión de la reseña en <a href="mailto:contacto@portalempleoit.com" className="text-[var(--accent-primary)] underline">contacto@portalempleoit.com</a> (+ info en <Link href="/privacy" className="text-[var(--accent-primary)] underline">Política de Privacidad</Link>).</p>
        </div>
      </div>

      {message && (
        <div
          className={`p-4 rounded-[var(--r-md)] text-[14px] border font-medium ${
            message.success
              ? 'bg-[var(--status-emerald-tint)] border-[var(--border-featured)] text-[var(--status-emerald)]'
              : 'bg-[var(--status-danger-tint)] border-[var(--border-subtle)] text-[var(--status-danger)]'
          }`}
        >
          {message.text}
        </div>
      )}

      <TurnstileWidget
        onTokenChange={setTurnstileToken}
        resetKey={turnstileResetKey}
        className="flex justify-start"
      />

      <button
        type="submit"
        disabled={loading}
        className="btn-primary w-full min-h-[48px] text-[15px] flex justify-center items-center disabled:opacity-50"
      >
        {loading ? (
          <span className="flex items-center gap-2">
            <span className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full" />
            Enviando...
          </span>
        ) : (
          'Enviar Reseña'
        )}
      </button>
    </form>
  );
}
