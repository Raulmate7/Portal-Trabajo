"use client";

import { useState, useEffect } from "react";
import { submitSponsoredJob } from "@/app/actions";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { isSafeStripeRedirectUrl } from "@/lib/urlSafety";
import { VALID_JOB_PLAN_IDS, JOB_PRICING_PLANS } from "@/lib/pricingPlans";
import { trackPortalMetric } from "@/lib/analytics";
import { buildPayPalCheckoutUrl } from "@/lib/paypal";
import TurnstileWidget from "@/components/TurnstileWidget";

const jobSchema = z.object({
  company_name: z.string().min(2, "El nombre de la empresa o razón social es muy corto"),
  company_nif: z.string().optional(),
  company_fiscal_address: z.string().optional(),
  company_email: z.string().email("Correo electrónico inválido"),
  company_phone: z.string().optional(),
  job_title: z.string().min(5, "El título debe tener al menos 5 caracteres"),
  job_location: z.string().min(2, "Especifica una ubicación"),
  job_salary: z
    .string()
    .trim()
    .min(3, "Indica la banda salarial o retribución inicial (Directiva UE 2023/970)")
    .max(80, "El salario no puede superar los 80 caracteres")
    .refine((val) => !/^\s*-\d/.test(val), "El salario no puede ser negativo"),
  job_description: z.string().min(50, "La descripción debe tener al menos 50 caracteres"),
  job_url: z.string().url("Debe ser una URL válida (ej. https://...)").refine((u) => /^https?:\/\//i.test(u), "La URL debe comenzar por https:// o http://")
});
type JobFormValues = z.infer<typeof jobSchema>;

export default function PublishForm() {
  const searchParams = useSearchParams();
  const success = searchParams.get("success") === "true";
  const canceled = searchParams.get("canceled") === "true";
  const free = searchParams.get("free") === "true";
  const pending = searchParams.get("pending") === "true";
  const urlPlan = searchParams.get("plan");

  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [message, setMessage] = useState("");
  const [selectedPlan, setSelectedPlan] = useState<"basico" | "destacado_basico" | "destacado_pro" | "destacado_enterprise">("basico");
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [waiverAccepted, setWaiverAccepted] = useState(false);
  const [honeypot, setHoneypot] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");

  // VULN-22: Validación estricta del plan seleccionado vía parámetro de consulta
  useEffect(() => {
    if (urlPlan) {
      const normalized = urlPlan.trim().toLowerCase();
      if (normalized === "basico" || VALID_JOB_PLAN_IDS.has(normalized)) {
        setSelectedPlan(normalized as any);
      }
    }
  }, [urlPlan]);

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<JobFormValues>({
    resolver: zodResolver(jobSchema),
  });

  const isLoading = status === "loading" || isSubmitting;

  const onSubmitForm = async (data: JobFormValues) => {
    // VULN-21: Trampa honeypot silenciosa para mitigar bots en envíos gratuitos
    if (honeypot) {
      setStatus("success");
      setMessage("Tu solicitud ha sido recibida y está en proceso de revisión.");
      return;
    }

    if (!privacyAccepted) {
      setStatus("error");
      setMessage("Debes aceptar la Política de Privacidad para continuar.");
      return;
    }

    setStatus("loading");
    setMessage("");

    const formData = new FormData();
    Object.entries(data).forEach(([key, value]) => {
      if (value) formData.append(key, value);
    });
    formData.append("plan", selectedPlan);
    formData.append("website_hp", honeypot);
    formData.append("privacy_accepted", "true");
    if (turnstileToken) {
      formData.append("turnstileToken", turnstileToken);
    }

    if (selectedPlan === "basico") {
      const result = await submitSponsoredJob(formData);
      if (result.success && result.redirectUrl) {
        window.location.href = result.redirectUrl;
      } else {
        setStatus(result.success ? "success" : "error");
        setMessage(result.message);
      }
    } else {
      if (!waiverAccepted) {
        setStatus("error");
        setMessage("Debes aceptar la renuncia expresa al derecho de desistimiento para la difusión inmediata del anuncio de empleo (Art. 103.m TRLGDCU).");
        return;
      }

      if (!data.company_nif || data.company_nif.trim().length < 5 || !data.company_fiscal_address || data.company_fiscal_address.trim().length < 5) {
        setStatus("error");
        setMessage("Para planes de pago es obligatorio indicar el NIF/CIF y domicilio fiscal de la empresa o profesional para la emisión de factura legal (RD 1619/2012).");
        return;
      }

      try {
        trackPortalMetric({ eventType: "checkout_start", entitySlug: selectedPlan });
        // 1. Guardar la oferta en la base de datos como solicitud pendiente
        const result = await submitSponsoredJob(formData);
        if (!result.success) {
          throw new Error(result.message || "No se pudo registrar la oferta en el sistema.");
        }

        // 2. Redirigir a PayPal con desglose de IVA (21%) y dirección de facturación (RD 1619/2012)
        const planConfig = JOB_PRICING_PLANS[selectedPlan];
        const price = planConfig?.priceEur || 19;
        const planName = planConfig?.name || "Oferta Destacada";

        const paypalUrl = buildPayPalCheckoutUrl({
          amount: price,
          itemName: `${planName} - Portal Trabajo IT ("${data.job_title}")`,
          returnUrl: `${window.location.origin}/publicar-oferta?success=true&plan=${selectedPlan}`,
          cancelUrl: `${window.location.origin}/publicar-oferta?canceled=true`,
          custom: `job_${selectedPlan}_${data.company_email}_${data.company_nif.trim()}`,
          buyerEmail: data.company_email,
          applyVat21: true,
          requireBillingAddress: true,
        });

        window.location.href = paypalUrl;
      } catch (err: any) {
        setStatus("error");
        setMessage(err.message || "Error al conectar con la pasarela de PayPal.");
      }
    }
  };

  if (success) {
    if (free || pending) {
      return (
        <div className="ledger-card p-8 md:p-12 border-[var(--border-featured)] text-center">
          <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] font-mono text-[13px] font-medium mb-4">
            En revisión
          </span>
          <h2 className="text-2xl md:text-3xl font-medium text-[var(--text-primary)] mb-4">
            Oferta recibida y en revisión
          </h2>
          <p className="text-[var(--text-secondary)] mb-4 max-w-md mx-auto text-[15px]">
            Tu oferta ha quedado en espera de validación por un administrador para evitar spam y garantizar la calidad del portal.
          </p>
          <p className="text-[var(--text-muted)] text-[14px] max-w-md mx-auto mb-8">
            La revisaremos y publicaremos en menos de 24 horas. Te avisaremos por email en cuanto esté visible.
          </p>
          <Link href="/" className="btn-primary inline-flex items-center justify-center min-h-[44px] px-6 text-[14px]">
            Ir al Buscador
          </Link>
        </div>
      );
    }

    return (
      <div className="ledger-card p-8 md:p-12 border-[var(--border-featured)] text-center">
        <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] font-mono text-[13px] font-medium mb-4">
          Publicada
        </span>
        <h2 className="text-2xl md:text-3xl font-medium text-[var(--text-primary)] mb-4">
          Pago completado con éxito
        </h2>
        <p className="text-[var(--text-secondary)] mb-4 max-w-md mx-auto text-[15px]">
          Tu oferta ha sido publicada y destacada en el portal. Aparecerá en las posiciones prioritarias inmediatamente.
        </p>
        <p className="text-[var(--text-muted)] text-[14px] max-w-md mx-auto mb-8">
          Recibirás el justificante de la transacción y la factura legal correspondiente por correo electrónico.
        </p>
        <Link href="/" className="btn-primary inline-flex items-center justify-center min-h-[44px] px-6 text-[14px]">
          Ir al Buscador
        </Link>
      </div>
    );
  }

  if (status === "success") {
    return (
      <div className="ledger-card p-8 md:p-12 border-[var(--border-featured)] text-center">
        <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] font-mono text-[13px] font-medium mb-4">
          Confirmado
        </span>
        <h2 className="text-2xl md:text-3xl font-medium text-[var(--text-primary)] mb-4">
          Solicitud recibida
        </h2>
        <p className="text-[var(--text-secondary)] mb-4 max-w-md mx-auto text-[15px]">
          {message}
        </p>
        <p className="text-[var(--text-muted)] text-[14px] max-w-md mx-auto mb-8">
          Te contactaremos por email en menos de 24 horas para confirmar y activar tu oferta gratuita.
        </p>
        <button
          onClick={() => { setStatus("idle"); setMessage(""); }}
          className="link-arrow text-[14px] font-medium min-h-[44px] cursor-pointer"
        >
          ← Enviar otra oferta
        </button>
      </div>
    );
  }

  const getPlanPrice = () => {
    if (selectedPlan === "destacado_basico") return "9€";
    if (selectedPlan === "destacado_pro") return "19€";
    if (selectedPlan === "destacado_enterprise") return "49€";
    return "Gratis";
  };

  return (
    <div className="ledger-card p-6 md:p-10 bg-[var(--bg-surface)]">
      <h2 className="text-2xl md:text-3xl font-medium text-[var(--text-primary)] mb-2">
        Publicar tu oferta gratis
      </h2>
      <p className="text-[var(--text-secondary)] mb-6 text-[14px]">
        Rellena los datos de tu vacante. Un administrador la revisará antes de publicarla.
      </p>

      {/* Banner publicación gratuita con moderación */}
      <div className="mb-8 p-4 rounded-[var(--r-md)] border border-[var(--border-featured)] bg-[var(--status-emerald-tint)] flex items-center justify-between gap-4">
        <div>
          <span className="block text-[14px] font-medium text-[var(--status-emerald)]">Publicación Gratuita · Revisión previa (&lt;24h)</span>
          <span className="block text-[13px] text-[var(--text-secondary)] mt-0.5">
            Listado completo durante 30 días tras la validación del administrador.
          </span>
        </div>
        <span className="text-lg font-medium font-mono tabular-nums text-[var(--status-emerald)] shrink-0">0€</span>
      </div>

      {canceled && (
        <div className="mb-6 p-4 bg-[var(--status-amber-tint)] border border-[var(--border-featured)] rounded-[var(--r-md)] text-[var(--status-amber)] text-[14px] font-medium">
          El pago ha sido cancelado o no se completó. Puedes volver a intentarlo cuando desees.
        </div>
      )}

      {status === "error" && (
        <div role="alert" className="mb-6 p-4 bg-[var(--status-danger-tint)] border border-[var(--border-subtle)] rounded-[var(--r-md)] text-[var(--status-danger)] text-[14px]">
          {message}
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmitForm)} className="space-y-6">
        {/* VULN-21: Campo trampa honeypot invisible para humanos pero capturado por bots spammers */}
        <div style={{ display: 'none', position: 'absolute', left: '-9999px' }} aria-hidden="true">
          <label htmlFor="company_website_hp">No rellenar</label>
          <input
            id="company_website_hp"
            name="company_website_hp"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={honeypot}
            onChange={(e) => setHoneypot(e.target.value)}
          />
        </div>

        {/* Datos de la empresa */}
        <div className="pb-5 mb-4 border-b border-[var(--border-subtle)]">
          <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-wider mb-4">Datos de contacto</h3>
          <div className="space-y-4">
            <div>
              <label htmlFor="company_name" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">
                Nombre de la empresa
              </label>
              <input
                id="company_name"
                {...register("company_name")}
                type="text"
                disabled={isLoading}
                aria-invalid={errors.company_name ? 'true' : undefined}
                placeholder="Ej: Acme Technologies"
                className={`w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none transition-colors disabled:opacity-50 ${errors.company_name ? 'border-[var(--status-danger)]' : 'border-[var(--border-subtle)] focus:border-[var(--accent-primary)]'}`}
              />
              {errors.company_name && <p className="field__error text-[var(--status-danger)] text-[13px] mt-1.5">{errors.company_name.message}</p>}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="company_email" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">
                  Email de contacto
                </label>
                <input
                  id="company_email"
                  {...register("company_email")}
                  type="email"
                  disabled={isLoading}
                  aria-invalid={errors.company_email ? 'true' : undefined}
                  placeholder="rrhh@empresa.com"
                  className={`w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none transition-colors disabled:opacity-50 ${errors.company_email ? 'border-[var(--status-danger)]' : 'border-[var(--border-subtle)] focus:border-[var(--accent-primary)]'}`}
                />
                {errors.company_email && <p className="field__error text-[var(--status-danger)] text-[13px] mt-1.5">{errors.company_email.message}</p>}
              </div>
              <div>
                <label htmlFor="company_phone" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">
                  Teléfono (opcional)
                </label>
                <input
                  id="company_phone"
                  {...register("company_phone")}
                  type="tel"
                  disabled={isLoading}
                  placeholder="+34 600 123 456"
                  className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] transition-colors disabled:opacity-50"
                />
              </div>
            </div>
            {selectedPlan !== "basico" && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[var(--border-subtle)]">
                <div>
                  <label htmlFor="company_nif" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">
                    NIF / CIF / VAT ID (Facturación RD 1619/2012) *
                  </label>
                  <input
                    id="company_nif"
                    {...register("company_nif")}
                    type="text"
                    required
                    disabled={isLoading}
                    placeholder="Ej: B12345678"
                    className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] transition-colors disabled:opacity-50"
                  />
                </div>
                <div>
                  <label htmlFor="company_fiscal_address" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">
                    Domicilio Fiscal Completo *
                  </label>
                  <input
                    id="company_fiscal_address"
                    {...register("company_fiscal_address")}
                    type="text"
                    required
                    disabled={isLoading}
                    placeholder="Calle, Nº, CP, Ciudad, País"
                    className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] transition-colors disabled:opacity-50"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Datos de la oferta */}
        <div>
          <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-wider mb-4">Datos de la oferta</h3>
          <div className="space-y-4">
            <div>
              <label htmlFor="job_title" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">
                Título del puesto
              </label>
              <input
                id="job_title"
                {...register("job_title")}
                type="text"
                disabled={isLoading}
                aria-invalid={errors.job_title ? 'true' : undefined}
                placeholder="Ej: Senior React Developer"
                className={`w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none transition-colors disabled:opacity-50 ${errors.job_title ? 'border-[var(--status-danger)]' : 'border-[var(--border-subtle)] focus:border-[var(--accent-primary)]'}`}
              />
              {errors.job_title && <p className="field__error text-[var(--status-danger)] text-[13px] mt-1.5">{errors.job_title.message}</p>}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="job_location" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">
                  Ubicación
                </label>
                <input
                  id="job_location"
                  {...register("job_location")}
                  type="text"
                  disabled={isLoading}
                  aria-invalid={errors.job_location ? 'true' : undefined}
                  placeholder="Ej: Madrid / Remoto"
                  className={`w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none transition-colors disabled:opacity-50 ${errors.job_location ? 'border-[var(--status-danger)]' : 'border-[var(--border-subtle)] focus:border-[var(--accent-primary)]'}`}
                />
                {errors.job_location && <p className="field__error text-[var(--status-danger)] text-[13px] mt-1.5">{errors.job_location.message}</p>}
              </div>
              <div>
                <label htmlFor="job_salary" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5 flex items-center justify-between gap-2">
                  <span>Rango salarial bruto anual *</span>
                  <span className="font-mono text-[13px] text-[var(--accent-primary)] font-medium">UE 2023/970</span>
                </label>
                <input
                  id="job_salary"
                  {...register("job_salary")}
                  type="text"
                  disabled={isLoading}
                  aria-invalid={errors.job_salary ? 'true' : undefined}
                  placeholder="Ej: 40.000€ - 55.000€"
                  className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] transition-colors disabled:opacity-50"
                />
                {errors.job_salary && <p className="field__error text-[var(--status-danger)] text-[13px] mt-1.5">{errors.job_salary.message}</p>}
              </div>
            </div>

            {/* Aviso de Transparencia Retributiva y No Discriminación */}
            <div className="p-4 bg-[var(--accent-tint)] border border-[var(--border-subtle)] rounded-[var(--r-md)] text-[13px] text-[var(--text-secondary)] leading-relaxed space-y-1">
              <div className="font-medium text-[var(--accent-primary)]">
                Transparencia Retributiva e Igualdad (Directiva UE 2023/970 y Ley 15/2022)
              </div>
              <p>
                Se recomienda encarecidamente publicar el rango retributivo previsto. Conforme al Art. 5 de la Directiva (UE) 2023/970, los candidatos tienen derecho a conocer la retribución inicial antes de la entrevista y <strong className="text-[var(--text-primary)] font-medium">queda terminantemente prohibido preguntar al solicitante su historial salarial previo</strong>. Asimismo, la descripción de la vacante debe formularse con criterios objetivos y neutros sin discriminación directa o indirecta por razón de sexo, edad, origen o salud (Ley 15/2022).
              </p>
            </div>
            <div>
              <label htmlFor="job_description" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">
                Descripción del puesto
              </label>
              <textarea
                id="job_description"
                {...register("job_description")}
                disabled={isLoading}
                rows={5}
                aria-invalid={errors.job_description ? 'true' : undefined}
                placeholder="Describe las responsabilidades, requisitos y beneficios..."
                className={`w-full p-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none transition-colors disabled:opacity-50 resize-none ${errors.job_description ? 'border-[var(--status-danger)]' : 'border-[var(--border-subtle)] focus:border-[var(--accent-primary)]'}`}
              />
              {errors.job_description && <p className="field__error text-[var(--status-danger)] text-[13px] mt-1.5">{errors.job_description.message}</p>}
            </div>
            <div>
              <label htmlFor="job_url" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">
                URL de candidatura
              </label>
              <input
                id="job_url"
                {...register("job_url")}
                type="url"
                disabled={isLoading}
                aria-invalid={errors.job_url ? 'true' : undefined}
                placeholder="https://tu-empresa.com/careers/oferta-123"
                className={`w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none transition-colors disabled:opacity-50 ${errors.job_url ? 'border-[var(--status-danger)]' : 'border-[var(--border-subtle)] focus:border-[var(--accent-primary)]'}`}
              />
              {errors.job_url && <p className="field__error text-[var(--status-danger)] text-[13px] mt-1.5">{errors.job_url.message}</p>}
            </div>
          </div>
        </div>

        {/* Consentimiento RGPD y Primera Capa Informativa */}
        <div className="space-y-3 pt-2 text-left">
          <div className="flex items-start gap-2.5 p-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
            <input
              type="checkbox"
              id="privacy-accepted-job"
              required
              checked={privacyAccepted}
              onChange={(e) => setPrivacyAccepted(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-[var(--border-subtle)] bg-[var(--bg-surface)] accent-[var(--accent-primary)] cursor-pointer shrink-0"
            />
            <label htmlFor="privacy-accepted-job" className="text-[13px] text-[var(--text-secondary)] leading-snug cursor-pointer">
              He leído y acepto la{' '}
              <Link href="/privacy" target="_blank" className="text-[var(--accent-primary)] underline">
                Política de Privacidad
              </Link>{' '}
              y las <Link href="/aviso-legal" target="_blank" className="text-[var(--accent-primary)] underline">Condiciones Generales de Contratación</Link>. Declaro bajo mi responsabilidad que la vacante es veraz, no contiene requisitos discriminatorios contrarios a la Ley 15/2022 o a la legislación laboral (LISOS) y autorizo el tratamiento de los datos de contacto corporativos.*
            </label>
          </div>

          {/* Primera capa informativa AEPD */}
          <div className="p-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-muted)] leading-relaxed space-y-1">
            <p className="font-medium text-[var(--text-primary)]">Información básica sobre protección de datos:</p>
            <ul className="list-disc pl-4 space-y-0.5">
              <li><strong>Responsable:</strong> Portal Trabajo IT.</li>
              <li><strong>Finalidad:</strong> Moderación, publicación y gestión de la oferta de empleo, facturación y contacto con la empresa.</li>
              <li><strong>Legitimación:</strong> Ejecución de la relación precontractual / contractual (Art. 6.1.b RGPD).</li>
              <li><strong>Destinatarios:</strong> No se ceden datos de contacto a terceros; los datos públicos de la oferta serán visibles en el portal.</li>
              <li><strong>Derechos:</strong> Acceso, rectificación, supresión y demás derechos en contacto@portalempleoit.com (+ info en <Link href="/privacy" className="text-[var(--accent-primary)] underline">Política de Privacidad</Link>).</li>
            </ul>
          </div>
        </div>

        {selectedPlan !== "basico" && (
          <div className="flex items-start gap-2.5 p-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-left">
            <input
              type="checkbox"
              id="waiver-job"
              required
              checked={waiverAccepted}
              onChange={(e) => setWaiverAccepted(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-[var(--border-subtle)] bg-[var(--bg-surface)] accent-[var(--accent-primary)] cursor-pointer shrink-0"
            />
            <label htmlFor="waiver-job" className="text-[13px] text-[var(--text-secondary)] leading-snug cursor-pointer">
              Solicito la publicación y difusión inmediata del anuncio de empleo y <strong className="text-[var(--text-primary)] font-medium">renuncio expresamente a mi derecho de desistimiento de 14 días</strong> una vez iniciada la ejecución del servicio de difusión (Art. 103.m TRLGDCU). Facturación B2B.
            </label>
          </div>
        )}

        <TurnstileWidget onTokenChange={setTurnstileToken} className="flex justify-center" />

        <button
          type="submit"
          disabled={isLoading}
          className={`w-full min-h-[48px] font-medium text-[15px] px-6 rounded-[var(--r-btn)] transition-colors disabled:opacity-50 flex justify-center items-center gap-2 cursor-pointer ${
            selectedPlan !== "basico"
              ? "bg-[#0070ba] hover:bg-[#003087] text-white"
              : "btn-primary"
          }`}
        >
          {isLoading
            ? "Enviando..."
            : selectedPlan === "basico"
            ? "Enviar oferta gratuita para revisión"
            : `Pagar y Destacar con PayPal (${getPlanPrice()})`}
        </button>

        <p className="text-center text-[var(--text-muted)] text-[13px] mt-3">
          {selectedPlan !== "basico"
            ? "Procesamiento de pago seguro e instantáneo mediante PayPal (saldo o tarjeta)."
            : "Revisión manual y moderación previa por nuestro equipo."}
        </p>
      </form>
    </div>
  );
}
