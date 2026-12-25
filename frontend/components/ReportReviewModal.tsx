'use client';

import { useEffect, useRef, useState } from 'react';
import { reportCompanyReview } from '@/app/actions';
import TurnstileWidget from '@/components/TurnstileWidget';
import AccessibleModal from '@/components/AccessibleModal';

interface ReportReviewModalProps {
  reviewId: number;
  companySlug: string;
}

export default function ReportReviewModal({ reviewId, companySlug }: ReportReviewModalProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [reason, setReason] = useState('difamacion');
  const [explanation, setExplanation] = useState('');
  const [reporterEmail, setReporterEmail] = useState('');
  const [goodFaith, setGoodFaith] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ text: string; success: boolean } | null>(null);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const autoCloseTimerRef = useRef<number | null>(null);

  const clearAutoCloseTimer = () => {
    if (autoCloseTimerRef.current !== null) {
      window.clearTimeout(autoCloseTimerRef.current);
      autoCloseTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearAutoCloseTimer();
  }, []);

  const handleOpen = () => {
    clearAutoCloseTimer();
    setIsOpen(true);
    setMessage(null);
  };

  const handleClose = () => {
    clearAutoCloseTimer();
    setIsOpen(false);
    setMessage(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goodFaith) {
      setMessage({ text: 'Debes declarar de buena fe la veracidad de la información comunicada.', success: false });
      return;
    }
    if (explanation.trim().length < 15) {
      setMessage({ text: 'Por favor, aporta una explicación motivada de al menos 15 caracteres.', success: false });
      return;
    }
    if (!turnstileToken) {
      setMessage({ text: 'Completa la verificación de seguridad antes de enviar la notificación.', success: false });
      return;
    }

    setLoading(true);
    setMessage(null);

    const formData = new FormData();
    formData.append('review_id', reviewId.toString());
    formData.append('company_slug', companySlug);
    formData.append('reason', reason);
    formData.append('explanation', explanation.trim());
    formData.append('reporter_email', reporterEmail.trim());
    formData.append('good_faith', 'true');
    formData.append('turnstileToken', turnstileToken);

    try {
      const res = await reportCompanyReview(formData);
      setMessage({ text: res.message, success: res.success });
      if (res.success) {
        setExplanation('');
        setReporterEmail('');
        setGoodFaith(false);
        setTurnstileToken('');
        setTurnstileResetKey((k) => k + 1);
        clearAutoCloseTimer();
        autoCloseTimerRef.current = window.setTimeout(() => {
          setIsOpen(false);
          setMessage(null);
          autoCloseTimerRef.current = null;
        }, 3500);
      } else {
        setTurnstileToken('');
        setTurnstileResetKey((k) => k + 1);
      }
    } catch {
      setMessage({ text: 'Error de red al enviar la notificación. Inténtalo de nuevo.', success: false });
      setTurnstileResetKey((k) => k + 1);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        className="text-[13px] text-[var(--text-muted)] hover:text-[var(--status-danger)] transition-colors flex items-center gap-1 cursor-pointer focus:outline-none min-h-[44px]"
        title="Notificar contenido ilícito o difamatorio conforme al Art. 16 de la Ley de Servicios Digitales (DSA)"
      >
        Reportar
      </button>

      <AccessibleModal
        isOpen={isOpen}
        onClose={handleClose}
        labelledBy={`report-review-title-${reviewId}`}
        overlayClassName="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-200"
      >
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-lg)] max-w-lg w-full p-6 shadow-2xl relative animate-in zoom-in-95 duration-200 text-left max-h-[90vh] overflow-y-auto">
          <button
            type="button"
            onClick={handleClose}
            className="absolute top-3 right-3 w-11 h-11 flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] text-lg font-medium"
            aria-label="Cerrar modal"
          >
            ✕
          </button>

          <div className="flex items-center gap-2 mb-2 pr-8">
            <h3 id={`report-review-title-${reviewId}`} className="text-base font-medium text-[var(--text-primary)]">
              Notificar contenido ilícito (Art. 16 DSA)
            </h3>
          </div>

          <p className="text-[13px] text-[var(--text-secondary)] mb-4 leading-relaxed">
            Mecanismo oficial de Notificación y Retirada conforme al Reglamento (UE) 2022/2065 (Ley de Servicios Digitales). Analizaremos tu solicitud con prontitud y te notificaremos la resolución.
          </p>

            {message && (
              <div
                className={`p-3 rounded-[var(--r-md)] text-[13px] mb-4 ${
                  message.success
                    ? 'bg-[var(--status-emerald-tint)] border border-[var(--border-featured)] text-[var(--status-emerald)]'
                    : 'bg-[var(--status-danger-tint)] border border-[var(--border-subtle)] text-[var(--status-danger)]'
                }`}
              >
                {message.text}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <label htmlFor={`report-reason-${reviewId}`} className="block font-mono text-[13px] font-medium text-[var(--text-muted)] mb-1">
                  Motivo de la infracción *
                </label>
                <select
                  id={`report-reason-${reviewId}`}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full min-h-[44px] text-[14px] px-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                >
                  <option value="difamacion">Injurias graves o calumnias / Difamación</option>
                  <option value="secretos_empresariales">Revelación de secretos comerciales (Ley 1/2019)</option>
                  <option value="datos_personales">Inclusión no consentida de nombres o datos personales (RGPD)</option>
                  <option value="contenido_falso">Contenido manifiestamente falso / Reseña fraudulenta</option>
                  <option value="otro">Otras infracciones legales</option>
                </select>
              </div>

              <div>
                <label htmlFor={`report-explanation-${reviewId}`} className="block font-mono text-[13px] font-medium text-[var(--text-muted)] mb-1">
                  Explicación motivada del carácter ilícito *
                </label>
                <textarea
                  id={`report-explanation-${reviewId}`}
                  rows={3}
                  required
                  minLength={15}
                  maxLength={2000}
                  value={explanation}
                  onChange={(e) => setExplanation(e.target.value)}
                  aria-describedby={`report-explanation-counter-${reviewId}`}
                  placeholder="Explica detalladamente por qué consideras que esta opinión infringe la legalidad..."
                  className="w-full text-[14px] px-3 py-2 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none resize-none"
                />
                <span
                  id={`report-explanation-counter-${reviewId}`}
                  className={`text-[12px] font-mono tabular-nums mt-1 block ${
                    explanation.trim().length >= 15 ? 'text-[var(--status-emerald)]' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {explanation.trim().length}/2000 (mín. 15)
                </span>
              </div>

              <div>
                <label htmlFor={`report-email-${reviewId}`} className="block font-mono text-[13px] font-medium text-[var(--text-muted)] mb-1">
                  Tu correo electrónico de contacto *
                </label>
                <input
                  id={`report-email-${reviewId}`}
                  type="email"
                  autoComplete="email"
                  required
                  value={reporterEmail}
                  onChange={(e) => setReporterEmail(e.target.value)}
                  placeholder="empresa@dominio.com o solicitante@email.com"
                  className="w-full min-h-[44px] text-[14px] px-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
                <span className="text-[13px] text-[var(--text-muted)] block mt-1">
                  Requerido para remitirte el acuse de recibo exigido por el Art. 16.5 de la DSA.
                </span>
              </div>

              <div className="flex items-start gap-2.5 pt-1">
                <input
                  type="checkbox"
                  id={`good-faith-${reviewId}`}
                  checked={goodFaith}
                  onChange={(e) => setGoodFaith(e.target.checked)}
                  className="mt-1 h-4 w-4 rounded border-[var(--border-subtle)] accent-[var(--accent-primary)] cursor-pointer shrink-0"
                />
                <label htmlFor={`good-faith-${reviewId}`} className="text-[13px] text-[var(--text-secondary)] leading-snug cursor-pointer">
                  Declaro de buena fe que las alegaciones e informaciones facilitadas en esta notificación son exactas y completas (Art. 16.2.d DSA).
                </label>
              </div>

              <p className="text-[13px] text-[var(--text-muted)] leading-normal">
                Tus datos se tratarán únicamente para tramitar la notificación conforme al Reglamento (UE) 2022/2065 (DSA).
              </p>

              <TurnstileWidget
                onTokenChange={setTurnstileToken}
                resetKey={turnstileResetKey}
                className="flex justify-center"
              />

              <div className="flex justify-end gap-3 pt-3 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={handleClose}
                  className="btn-secondary min-h-[44px] px-4 text-[13px]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="btn-primary min-h-[44px] px-4 text-[13px] disabled:opacity-50 cursor-pointer"
                >
                  {loading ? 'Enviando...' : 'Enviar notificación legal'}
                </button>
              </div>
            </form>
          </div>
      </AccessibleModal>
    </>
  );
}

