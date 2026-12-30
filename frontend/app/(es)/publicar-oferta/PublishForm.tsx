"use client";

import { useState, useEffect, useRef } from "react";
import { getRecruiterJobDraft, submitSponsoredJob } from "@/app/actions";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { isSafeStripeRedirectUrl } from "@/lib/urlSafety";
import { VALID_JOB_PLAN_IDS, JOB_PRICING_PLANS } from "@/lib/pricingPlans";
import { trackPortalMetric } from "@/lib/analytics";
import TurnstileWidget from "@/components/TurnstileWidget";

const EVASIVE_SALARY_RE = /^(?:a\s+convenir|seg[uú]n\s+val[ií]a|competitivo|consultar|n\/?a|negociable|por\s+definir)$/i;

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
    .refine((val) => !/^\s*-\d/.test(val), "El salario no puede ser negativo")
    .refine((val) => /\d/.test(val), "Incluye al menos un importe o rango numérico (ej. 40.000€ - 55.000€)")
    .refine((val) => !EVASIVE_SALARY_RE.test(val), "No se admiten fórmulas ambiguas como 'A convenir' o 'Competitivo' (UE 2023/970)"),
  job_description: z.string().min(50, "La descripción debe tener al menos 50 caracteres"),
  job_url: z.string().url("Debe ser una URL válida (ej. https://...)").refine((u) => /^https?:\/\//i.test(u), "La URL debe comenzar por https:// o http://"),
  category: z.string().optional(),
});
type JobFormValues = z.infer<typeof jobSchema>;

export default function PublishForm() {
  const searchParams = useSearchParams();
  const success = searchParams.get("success") === "true";
  const canceled = searchParams.get("canceled") === "true";
  const free = searchParams.get("free") === "true";
  const pending = searchParams.get("pending") === "true";
  const sessionId = searchParams.get("session_id");
  const urlPlan = searchParams.get("plan");
  const urlRef = searchParams.get("ref");
  const cloneJobId = searchParams.get("clone");
  const AFFILIATE_STORAGE_KEY = "portal_b2b_affiliate_ref";
  const DRAFT_STORAGE_KEY = "portal_publish_draft_v1";

  const [paymentVerified, setPaymentVerified] = useState<"idle" | "checking" | "paid" | "unpaid">("idle");
  const [verifiedJobSlug, setVerifiedJobSlug] = useState<string | null>(null);

  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [message, setMessage] = useState("");
  const [selectedPlan, setSelectedPlan] = useState<"basico" | "destacado_basico" | "destacado_pro" | "destacado_enterprise">("basico");
  const [affiliateCode, setAffiliateCode] = useState("");
  const [showAffiliateBox, setShowAffiliateBox] = useState(false);
  const [manualAffiliateInput, setManualAffiliateInput] = useState("");
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [waiverAccepted, setWaiverAccepted] = useState(false);
  const [honeypot, setHoneypot] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [compareBasicPreview, setCompareBasicPreview] = useState(false);
  const [availableCredits, setAvailableCredits] = useState(0);
  const [creditTargetPlan, setCreditTargetPlan] = useState<'destacado_pro' | 'destacado_enterprise'>('destacado_pro');
  const [useCreditMode, setUseCreditMode] = useState(false);
  const [creditRedeemedSlug, setCreditRedeemedSlug] = useState<string | null>(null);
  const draftHydratedRef = useRef(false);

  useEffect(() => {
    fetch('/api/recruiter/credits', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((cred) => {
        if (cred && typeof cred.creditsRemaining === 'number' && cred.creditsRemaining > 0) {
          setAvailableCredits(cred.creditsRemaining);
          const firstTarget = cred.packs?.[0]?.targetJobPlan === 'destacado_enterprise'
            ? 'destacado_enterprise'
            : 'destacado_pro';
          setCreditTargetPlan(firstTarget);
          // R3-M03-005: Respetar ?plan= explícito en la URL sobre la auto-selección de crédito
          const normalizedUrlPlan = (urlPlan || '').trim().toLowerCase();
          if (!normalizedUrlPlan || normalizedUrlPlan === firstTarget) {
            setUseCreditMode(true);
            setSelectedPlan(firstTarget);
          } else {
            setUseCreditMode(false);
          }
        }
      })
      .catch(() => {});
  }, [urlPlan]);

  // VULN-22: Validación estricta del plan seleccionado vía parámetro de consulta y persistencia de código de afiliado B2B
  useEffect(() => {
    if (urlPlan) {
      const normalized = urlPlan.trim().toLowerCase();
      if (normalized === "basico" || VALID_JOB_PLAN_IDS.has(normalized)) {
        setSelectedPlan(normalized as any);
      }
    }
    try {
      const candidateRef = (urlRef || "").trim().toUpperCase();
      if (/^RECR-[A-Z0-9]{4,12}$/.test(candidateRef)) {
        sessionStorage.setItem(AFFILIATE_STORAGE_KEY, candidateRef);
        setAffiliateCode(candidateRef);
      } else {
        const storedRef = (sessionStorage.getItem(AFFILIATE_STORAGE_KEY) || "").trim().toUpperCase();
        if (/^RECR-[A-Z0-9]{4,12}$/.test(storedRef)) {
          setAffiliateCode(storedRef);
        }
      }
    } catch {}
  }, [urlPlan, urlRef]);

  useEffect(() => {
    if (!success || free || pending) return;
    if (!sessionId || !sessionId.startsWith("cs_")) {
      setPaymentVerified("unpaid");
      return;
    }
    let active = true;
    let attempts = 0;
    setPaymentVerified("checking");
    const verify = () => {
      attempts += 1;
      fetch(`/api/checkout/verify?expected_type=sponsored_job&session_id=${encodeURIComponent(sessionId)}`, { cache: "no-store" })
        .then((r) => r.json().catch(() => ({})))
        .then((d) => {
          if (!active) return;
          setPaymentVerified(d?.paid ? "paid" : "unpaid");
          const slug = typeof d?.jobSlug === "string" && d.jobSlug ? d.jobSlug : null;
          setVerifiedJobSlug(slug);
          // R3-M03-018: Reintentar brevemente si el webhook aún está propagando el jobSlug
          if (d?.paid && !slug && attempts < 3) {
            setTimeout(() => {
              if (active) verify();
            }, 1500);
          }
        })
        .catch(() => {
          if (!active) return;
          setPaymentVerified("unpaid");
        });
    };
    verify();
    return () => {
      active = false;
    };
  }, [success, free, pending, sessionId]);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    setError,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<JobFormValues>({
    resolver: zodResolver(jobSchema),
  });

  // M03-014: Restaurar borrador tras recarga / ?canceled=true o clonar oferta ?clone=
  useEffect(() => {
    if (success && (free || paymentVerified === "paid")) {
      try {
        sessionStorage.removeItem(DRAFT_STORAGE_KEY);
      } catch {}
      return;
    }
    if (draftHydratedRef.current) return;
    draftHydratedRef.current = true;

    if (cloneJobId) {
      getRecruiterJobDraft(cloneJobId)
        .then((res) => {
          if (res.success && res.draft) {
            reset(res.draft);
          }
        })
        .catch(() => {});
      return;
    }

    try {
      const raw = sessionStorage.getItem(DRAFT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          // R3-M03-005: No sobrescribir ?plan= explícito con el borrador guardado
          if (!urlPlan && parsed.selectedPlan && (parsed.selectedPlan === "basico" || VALID_JOB_PLAN_IDS.has(parsed.selectedPlan))) {
            setSelectedPlan(parsed.selectedPlan);
          }
          if (parsed.values && typeof parsed.values === "object") {
            reset(parsed.values);
          }
        }
      }
    } catch {}
  }, [cloneJobId, free, paymentVerified, reset, success, urlPlan]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const subscription = watch((values) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        try {
          // R3-M03-025: Excluir PII/datos fiscales del borrador en sessionStorage (RGPD Art. 5.1.c)
          const {
            company_nif: _nif,
            company_fiscal_address: _addr,
            company_email: _email,
            company_phone: _phone,
            ...safeValues
          } = values as Record<string, unknown>;
          sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({ selectedPlan, values: safeValues }));
        } catch {}
      }, 400);
    });
    return () => {
      if (timer) clearTimeout(timer);
      subscription.unsubscribe();
    };
  }, [watch, selectedPlan]);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(DRAFT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({ ...parsed, selectedPlan }));
      }
    } catch {}
  }, [selectedPlan]);

  const isLoading = status === "loading" || isSubmitting;

  const onSubmitError = (fieldErrors: Record<string, unknown>) => {
    const firstKey = Object.keys(fieldErrors)[0] as keyof JobFormValues | undefined;
    if (firstKey) {
      try {
        setFocus(firstKey);
      } catch {}
      const el = document.getElementById(firstKey);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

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

    if (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && !turnstileToken) {
      setStatus("error");
      setMessage("Completando verificación de seguridad anti-bot, espera un segundo y vuelve a intentarlo.");
      return;
    }

    setStatus("loading");
    setMessage("");

    const formData = new FormData();
    Object.entries(data).forEach(([key, value]) => {
      if (value) formData.append(key, value);
    });
    formData.append("plan", selectedPlan);
    formData.append("category", data.category || "Otros");
    formData.append("website_hp", honeypot);
    formData.append("privacy_accepted", "true");
    if (turnstileToken) {
      formData.append("turnstileToken", turnstileToken);
    }

    if (useCreditMode && selectedPlan === creditTargetPlan && availableCredits > 0) {
      if (!waiverAccepted) {
        setStatus("error");
        setMessage("Debes aceptar las condiciones de publicación inmediata para canjear tu crédito B2B.");
        return;
      }
      try {
        const res = await fetch("/api/checkout/redeem-credit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: data.job_title,
            company: data.company_name,
            company_phone: data.company_phone || "",
            company_nif: (data.company_nif || "").trim(),
            company_fiscal_address: (data.company_fiscal_address || "").trim(),
            privacy_accepted: true,
            waiver_accepted: true,
            location: data.job_location,
            salary: data.job_salary,
            description_snippet: data.job_description,
            url_source: data.job_url,
            category: data.category || "Otros",
            turnstileToken,
          }),
        });
        const resData = await res.json().catch(() => ({}));
        if (res.ok && resData?.success) {
          setAvailableCredits(Number(resData.creditsRemaining ?? Math.max(0, availableCredits - 1)));
          setCreditRedeemedSlug(typeof resData.jobSlug === "string" ? resData.jobSlug : null);
          try { sessionStorage.removeItem(DRAFT_STORAGE_KEY); } catch {}
          setStatus("success");
          setMessage("Oferta publicada y destacada al instante usando 1 crédito de tu Pack B2B.");
          return;
        }
        throw new Error(resData?.error || "No se pudo canjear el crédito disponible.");
      } catch (err: any) {
        setStatus("error");
        setMessage(err.message || "Error al canjear tu crédito disponible.");
        setTurnstileResetKey((k) => k + 1);
      }
      return;
    }

    if (selectedPlan === "basico") {
      const result = await submitSponsoredJob(formData);
      if (result.success && result.redirectUrl) {
        window.location.href = result.redirectUrl;
      } else {
        setStatus(result.success ? "success" : "error");
        setMessage(result.message);
        if (!result.success) setTurnstileResetKey((k) => k + 1);
      }
    } else {
      if (!waiverAccepted) {
        setStatus("error");
        setMessage("Debes aceptar la renuncia expresa al derecho de desistimiento para la difusión inmediata del anuncio de empleo (Art. 103.m TRLGDCU).");
        return;
      }

      if (!data.company_nif || data.company_nif.trim().length < 5 || !/^[A-Za-z0-9-]{5,32}$/.test(data.company_nif.trim())) {
        setError("company_nif", {
          type: "manual",
          message: "Indica un NIF/CIF/VAT válido de al menos 5 caracteres (RD 1619/2012).",
        });
        setFocus("company_nif");
        document.getElementById("company_nif")?.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
      if (!data.company_fiscal_address || data.company_fiscal_address.trim().length < 5) {
        setError("company_fiscal_address", {
          type: "manual",
          message: "El domicilio fiscal completo es obligatorio (>= 5 caracteres, RD 1619/2012).",
        });
        setFocus("company_fiscal_address");
        document.getElementById("company_fiscal_address")?.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }

      try {
        trackPortalMetric({ eventType: "checkout_start", entitySlug: selectedPlan });
        const response = await fetch("/api/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: data.job_title,
            company: data.company_name,
            company_email: data.company_email,
            company_phone: data.company_phone || "",
            company_nif: data.company_nif.trim(),
            company_fiscal_address: data.company_fiscal_address.trim(),
            privacy_accepted: true,
            waiver_accepted: true,
            location: data.job_location,
            salary: data.job_salary,
            description_snippet: data.job_description,
            url_source: data.job_url,
            category: data.category || "Otros",
            plan: selectedPlan,
            affiliate_code: affiliateCode || undefined,
            turnstileToken,
          }),
        });
        const checkoutData = await response.json().catch(() => ({}));
        if (response.ok && checkoutData?.url && isSafeStripeRedirectUrl(checkoutData.url)) {
          window.location.href = checkoutData.url;
          return;
        }
        throw new Error(checkoutData?.error || "No se pudo iniciar la pasarela de pago en Stripe.");
      } catch (err: any) {
        setStatus("error");
        setMessage(err.message || "Error al conectar con la pasarela de pago Stripe.");
        setTurnstileResetKey((k) => k + 1);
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

    if (paymentVerified === "checking") {
      return (
        <div className="ledger-card p-8 md:p-12 border-[var(--border-subtle)] text-center">
          <p className="text-[var(--text-secondary)] text-[15px]">Verificando confirmación de pago con Stripe...</p>
        </div>
      );
    }

    if (paymentVerified === "unpaid") {
      return (
        <div role="alert" className="ledger-card p-8 md:p-12 border-[var(--border-subtle)] text-center space-y-4">
          <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--status-amber-tint)] text-[var(--status-amber)] font-mono text-[13px] font-medium">
            Pago pendiente de confirmación
          </span>
          <h2 className="text-2xl font-medium text-[var(--text-primary)]">
            No pudimos confirmar el cobro en Stripe
          </h2>
          <p className="text-[var(--text-secondary)] max-w-md mx-auto text-[14px]">
            Si acabas de pagar, es posible que la pasarela tarde unos segundos o no se haya completado. Revisa tu Panel de Empresa o inténtalo de nuevo.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Link href="/empresa-dashboard" className="btn-primary inline-flex items-center justify-center min-h-[44px] px-6 text-[14px]">
              Ir a Panel de Empresa
            </Link>
            <Link href="/publicar-oferta" className="btn-secondary inline-flex items-center justify-center min-h-[44px] px-6 text-[14px]">
              Volver al formulario
            </Link>
          </div>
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
        <div className="flex flex-wrap justify-center gap-3">
          {verifiedJobSlug && (
            <Link href={`/job/${verifiedJobSlug}`} className="btn-primary inline-flex items-center justify-center min-h-[44px] px-6 text-[14px]">
              Ver mi oferta publicada →
            </Link>
          )}
          <Link href="/empresa-dashboard" className={`${verifiedJobSlug ? "btn-secondary" : "btn-primary"} inline-flex items-center justify-center min-h-[44px] px-6 text-[14px]`}>
            Gestionar en Panel de Empresa →
          </Link>
          <Link href="/" className="btn-secondary inline-flex items-center justify-center min-h-[44px] px-6 text-[14px]">
            Ir al Buscador
          </Link>
        </div>
      </div>
    );
  }

  if (status === "success") {
    return (
      <div className="ledger-card p-8 md:p-12 border-[var(--border-featured)] text-center space-y-5">
        <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] font-mono text-[13px] font-medium">
          {creditRedeemedSlug ? "Publicada con crédito B2B" : "Confirmado"}
        </span>
        <h2 className="text-2xl md:text-3xl font-medium text-[var(--text-primary)] m-0">
          {creditRedeemedSlug ? "Vacante destacada publicada al instante" : "Solicitud recibida"}
        </h2>
        <p className="text-[var(--text-secondary)] max-w-md mx-auto text-[15px] m-0">
          {message}
        </p>
        {!creditRedeemedSlug && (
          <p className="text-[var(--text-muted)] text-[14px] max-w-md mx-auto m-0">
            Te contactaremos por email en menos de 24 horas para confirmar y activar tu oferta gratuita.
          </p>
        )}
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          {creditRedeemedSlug && (
            <Link href={`/job/${creditRedeemedSlug}`} className="btn-primary min-h-[44px] inline-flex items-center px-5 text-[14px]">
              Ver mi oferta publicada →
            </Link>
          )}
          <Link href="/empresa-dashboard" className="btn-secondary min-h-[44px] inline-flex items-center px-5 text-[14px]">
            Ir a Panel de Empresa →
          </Link>
          <button
            type="button"
            onClick={() => { setStatus("idle"); setMessage(""); setCreditRedeemedSlug(null); }}
            className="link-arrow text-[14px] font-medium min-h-[44px] cursor-pointer px-3"
          >
            ← Enviar otra oferta
          </button>
        </div>
      </div>
    );
  }

  const getPlanBaseEur = () => {
    if (selectedPlan === "destacado_basico") return JOB_PRICING_PLANS.destacado_basico.priceEur;
    if (selectedPlan === "destacado_pro") return JOB_PRICING_PLANS.destacado_pro.priceEur;
    if (selectedPlan === "destacado_enterprise") return JOB_PRICING_PLANS.destacado_enterprise.priceEur;
    return 0;
  };
  const baseEur = getPlanBaseEur();
  const vatEur = Number((baseEur * 0.21).toFixed(2));
  const totalEur = Number((baseEur + vatEur).toFixed(2));
  const formatEur = (v: number) => v.toFixed(2).replace(".", ",");
  const getPlanPrice = () => (baseEur > 0 ? `${baseEur}€` : "Gratis");

  const activePlanMeta = selectedPlan === "basico" ? null : JOB_PRICING_PLANS[selectedPlan];

  return (
    <div className="ledger-card p-6 md:p-10 bg-[var(--bg-surface)]">
      <h2 className="text-2xl md:text-3xl font-medium text-[var(--text-primary)] mb-2">
        {selectedPlan === "basico" ? "Publicar tu oferta gratis" : `Publicar oferta — ${activePlanMeta?.name || "Plan Destacado"}`}
      </h2>
      <p className="text-[var(--text-secondary)] mb-6 text-[14px]">
        {selectedPlan === "basico"
          ? "Rellena los datos de tu vacante. Un administrador la revisará antes de publicarla."
          : "Activación prioritaria inmediata tras el pago seguro en Stripe con factura fiscal RD 1619/2012."}
      </p>

      {/* Selector interactivo de plan (B2B-016 + M03-015) */}
      <div className="mb-6">
        <span className="block font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-wider mb-2.5">
          Selecciona modalidad de publicación
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {[
            { id: "basico" as const, name: "Básico Gratis", channels: "Web · Revisión <24h", price: "0€", recommended: false },
            { id: "destacado_basico" as const, name: JOB_PRICING_PLANS.destacado_basico.name, channels: "Web (15d) · Arriba", price: `${JOB_PRICING_PLANS.destacado_basico.priceEur}€`, recommended: false },
            { id: "destacado_pro" as const, name: JOB_PRICING_PLANS.destacado_pro.name, channels: "Web (30d) + Newsletter", price: `${JOB_PRICING_PLANS.destacado_pro.priceEur}€`, recommended: true },
            { id: "destacado_enterprise" as const, name: JOB_PRICING_PLANS.destacado_enterprise.name, channels: "Web + Newsletter + Telegram", price: `${JOB_PRICING_PLANS.destacado_enterprise.priceEur}€`, recommended: false },
          ].map((option) => {
            const isSelected = selectedPlan === option.id;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => {
                  setSelectedPlan(option.id);
                  if (option.id !== creditTargetPlan) {
                    setUseCreditMode(false);
                  }
                }}
                className={`p-3 rounded-[var(--r-md)] border text-left transition-colors cursor-pointer relative ${
                  isSelected
                    ? "border-[var(--accent-primary)] bg-[var(--accent-tint)] text-[var(--text-primary)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                }`}
              >
                {option.recommended && (
                  <span className="inline-block mb-1 px-1.5 py-0.5 rounded bg-[var(--accent-primary)] text-white font-mono text-[10px] font-semibold uppercase tracking-wider">
                    Más elegido
                  </span>
                )}
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[13px] font-medium text-[var(--text-primary)]">{option.name}</span>
                  <span className="font-mono text-[13px] font-semibold text-[var(--accent-primary)] tabular-nums">{option.price}</span>
                </div>
                <span className="block text-[12px] text-[var(--text-muted)] mt-0.5">{option.channels}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Banner dinámico acorde al plan activo con desglose fiscal en vivo (M03-015) */}
      <div className={`mb-6 p-4 rounded-[var(--r-md)] border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
        selectedPlan === "basico"
          ? "border-[var(--border-featured)] bg-[var(--status-emerald-tint)]"
          : "border-[var(--border-accent)] bg-[var(--accent-tint)]"
      }`}>
        <div>
          <span className={`block text-[14px] font-medium ${selectedPlan === "basico" ? "text-[var(--status-emerald)]" : "text-[var(--accent-primary)]"}`}>
            {selectedPlan === "basico"
              ? "Publicación Gratuita · Revisión previa (<24h)"
              : `${activePlanMeta?.name} · Activación instantánea (${activePlanMeta?.durationDays} días)`}
          </span>
          <span className="block text-[13px] text-[var(--text-secondary)] mt-0.5">
            {selectedPlan === "basico"
              ? "Listado completo durante 30 días tras la validación del administrador."
              : `${activePlanMeta?.description} · Ajuste automático de IVA intracomunitario en Stripe si aplicase.`}
          </span>
        </div>
        <div className="text-left sm:text-right shrink-0">
          <span className={`block text-lg font-medium font-mono tabular-nums ${selectedPlan === "basico" || useCreditMode ? "text-[var(--status-emerald)]" : "text-[var(--accent-primary)]"}`}>
            {useCreditMode && availableCredits > 0
              ? `1 crédito B2B (saldo: ${availableCredits})`
              : selectedPlan === "basico"
              ? "0€"
              : `${formatEur(baseEur)}€ + ${formatEur(vatEur)}€ IVA = ${formatEur(totalEur)}€`}
          </span>
        </div>
      </div>

      {/* M03-019: Selector de uso de crédito disponible cuando la sesión de reclutador tiene saldo */}
      {availableCredits > 0 && (
        <div className="mb-6 p-4 rounded-[var(--r-md)] bg-[var(--status-emerald-tint)] border border-[var(--status-emerald)]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <label className="flex items-start gap-2.5 cursor-pointer text-[14px] text-[var(--text-primary)]">
            <input
              type="checkbox"
              checked={useCreditMode}
              onChange={(e) => {
                const checked = e.target.checked;
                setUseCreditMode(checked);
                if (checked) {
                  setSelectedPlan(creditTargetPlan);
                }
              }}
              className="mt-1 h-4 w-4 rounded accent-[var(--accent-primary)] shrink-0"
            />
            <span>
              <strong>Publicar usando 1 crédito disponible</strong>{' '}
              <span className="font-mono text-[13px] text-[var(--status-emerald)]">
                (Saldo actual: {availableCredits} · Plan {creditTargetPlan === 'destacado_enterprise' ? 'Enterprise' : 'Destacado Pro'})
              </span>
            </span>
          </label>
        </div>
      )}

      {/* M03-048: Indicador visible o entrada opcional de código partner */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-2 text-[13px]">
        {affiliateCode ? (
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[var(--r-md)] bg-[var(--status-emerald-tint)] border border-[var(--border-featured)] text-[var(--status-emerald)] font-mono">
            <span>✓ Código partner aplicado: {affiliateCode}</span>
            <button
              type="button"
              onClick={() => {
                setAffiliateCode("");
                try { sessionStorage.removeItem(AFFILIATE_STORAGE_KEY); } catch {}
              }}
              className="underline text-[12px] cursor-pointer"
            >
              Quitar
            </button>
          </div>
        ) : (
          <div>
            <button
              type="button"
              onClick={() => setShowAffiliateBox((prev) => !prev)}
              className="text-[var(--text-muted)] hover:text-[var(--accent-primary)] underline text-[12px] font-mono cursor-pointer"
            >
              {showAffiliateBox ? 'Ocultar código partner' : '¿Tienes código de partner o reclutador?'}
            </button>
            {showAffiliateBox && (
              <div className="mt-2 flex items-center gap-2">
                <input
                  type="text"
                  placeholder="RECR-XXXX"
                  value={manualAffiliateInput}
                  onChange={(e) => setManualAffiliateInput(e.target.value.toUpperCase())}
                  className="px-3 py-1.5 rounded-[var(--r-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] font-mono text-[13px] text-[var(--text-primary)]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const clean = manualAffiliateInput.trim().toUpperCase();
                    if (/^RECR-[A-Z0-9]{4,12}$/.test(clean)) {
                      setAffiliateCode(clean);
                      setShowAffiliateBox(false);
                      try { sessionStorage.setItem(AFFILIATE_STORAGE_KEY, clean); } catch {}
                    }
                  }}
                  className="btn-secondary px-3 py-1.5 text-[12px] cursor-pointer"
                >
                  Aplicar
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {canceled && (
        <div className="mb-6 p-4 bg-[var(--status-amber-tint)] border border-[var(--border-featured)] rounded-[var(--r-md)] text-[var(--status-amber)] text-[14px] font-medium">
          El pago ha sido cancelado o no se completó. Hemos conservado tus datos en este borrador para que puedas reintentarlo sin volver a escribirlos.
        </div>
      )}

      {status === "error" && (
        <div role="alert" className="mb-6 p-4 bg-[var(--status-danger-tint)] border border-[var(--border-subtle)] rounded-[var(--r-md)] text-[var(--status-danger)] text-[14px]">
          {message}
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmitForm, onSubmitError)} className="space-y-6">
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
            {selectedPlan !== "basico" && !useCreditMode && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[var(--border-subtle)]">
                <div>
                  <label htmlFor="company_nif" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">
                    NIF / CIF / VAT ID (Facturación RD 1619/2012) *
                  </label>
                  <input
                    id="company_nif"
                    {...register("company_nif")}
                    type="text"
                    required={!useCreditMode}
                    disabled={isLoading}
                    aria-invalid={errors.company_nif ? 'true' : undefined}
                    placeholder="Ej: B12345678"
                    className={`w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none transition-colors disabled:opacity-50 ${errors.company_nif ? 'border-[var(--status-danger)]' : 'border-[var(--border-subtle)] focus:border-[var(--accent-primary)]'}`}
                  />
                  {errors.company_nif && <p className="field__error text-[var(--status-danger)] text-[13px] mt-1.5">{errors.company_nif.message}</p>}
                </div>
                <div>
                  <label htmlFor="company_fiscal_address" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">
                    Domicilio Fiscal Completo *
                  </label>
                  <input
                    id="company_fiscal_address"
                    {...register("company_fiscal_address")}
                    type="text"
                    required={!useCreditMode}
                    disabled={isLoading}
                    aria-invalid={errors.company_fiscal_address ? 'true' : undefined}
                    placeholder="Calle, Nº, CP, Ciudad, País"
                    className={`w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none transition-colors disabled:opacity-50 ${errors.company_fiscal_address ? 'border-[var(--status-danger)]' : 'border-[var(--border-subtle)] focus:border-[var(--accent-primary)]'}`}
                  />
                  {errors.company_fiscal_address && <p className="field__error text-[var(--status-danger)] text-[13px] mt-1.5">{errors.company_fiscal_address.message}</p>}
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
                  className={`w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none transition-colors disabled:opacity-50 ${errors.job_salary ? 'border-[var(--status-danger)]' : 'border-[var(--border-subtle)] focus:border-[var(--accent-primary)]'}`}
                />
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {["30.000€ - 40.000€", "40.000€ - 55.000€", "55.000€ - 75.000€"].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={isLoading}
                      onClick={() => setValue("job_salary", preset, { shouldValidate: true, shouldDirty: true })}
                      className="px-2 py-0.5 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono text-[11px] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--border-accent)] transition-colors cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                {errors.job_salary && <p className="field__error text-[var(--status-danger)] text-[13px] mt-1.5">{errors.job_salary.message}</p>}
              </div>
            </div>

            {/* Aviso de Transparencia Retributiva y No Discriminación (RDL 39/2026) */}
            <div className="p-4 bg-[var(--accent-tint)] border border-[var(--border-subtle)] rounded-[var(--r-md)] text-[13px] text-[var(--text-secondary)] leading-relaxed space-y-1">
              <div className="font-medium text-[var(--accent-primary)]">
                Transparencia Retributiva e Igualdad (Real Decreto-ley 39/2026, Directiva UE 2023/970 y Ley 15/2022)
              </div>
              <p className="m-0">
                Desde el <strong className="text-[var(--text-primary)] font-medium">19 de noviembre de 2026 (RDL 39/2026)</strong>, las ofertas en España deben informar sobre la <strong className="text-[var(--text-primary)] font-medium">retribución inicial</strong> y el <strong className="text-[var(--text-primary)] font-medium">convenio colectivo aplicable</strong> (indícalo en la descripción), emplear títulos y anuncios neutros respecto al género y accesibles, y <strong className="text-[var(--text-primary)] font-medium">no preguntar por el historial salarial previo</strong>. Este aviso es informativo y no sustituye asesoramiento legal.
              </p>
            </div>
            <div>
              <label htmlFor="job_category" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">
                Especialidad / Categoría
              </label>
              <select
                id="job_category"
                {...register("category")}
                disabled={isLoading}
                defaultValue="Otros"
                className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[16px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)] transition-colors disabled:opacity-50"
              >
                {["Backend", "Frontend", "Fullstack", "Cloud & DevOps", "Data & AI", "Mobile", "Ciberseguridad", "QA", "Otros"].map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="job_description" className="block text-[14px] font-medium text-[var(--text-primary)] m-0">
                  Descripción del puesto
                </label>
                {(() => {
                  const len = (watch("job_description") || "").trim().length;
                  return (
                    <span className={`font-mono text-[12px] ${len >= 50 ? "text-[var(--status-emerald)]" : "text-[var(--text-muted)]"}`}>
                      {len} / 50 mín.
                    </span>
                  );
                })()}
              </div>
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

        {/* Vista previa en vivo ("Así verán tu vacante") — M03-022 */}
        {(() => {
          const previewCompany = (watch("company_name") || "").trim() || "Tu Empresa Tech";
          const previewTitle = (watch("job_title") || "").trim() || "Senior Full-Stack Engineer (React / Node.js)";
          const previewLocation = (watch("job_location") || "").trim() || "Madrid · Híbrido / Remoto";
          const previewSalary = (watch("job_salary") || "").trim() || "45.000€ - 60.000€";
          const previewCategory = (watch("category") || "").trim() || "React";
          const isFeaturedPreview = selectedPlan !== "basico" && !compareBasicPreview;
          const activePlanMeta = selectedPlan !== "basico" ? JOB_PRICING_PLANS[selectedPlan] : null;

          return (
            <div className="p-4 sm:p-5 rounded-[var(--r-lg)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-3 text-left">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                  Así verán tu vacante en el listado
                </span>
                {selectedPlan !== "basico" && (
                  <button
                    type="button"
                    onClick={() => setCompareBasicPreview((v) => !v)}
                    aria-pressed={compareBasicPreview}
                    className="font-mono text-[13px] font-medium text-[var(--accent-primary)] hover:underline min-h-[44px] px-2 cursor-pointer"
                  >
                    {compareBasicPreview ? "Ver con mi plan destacado →" : "Comparar con Básica"}
                  </button>
                )}
              </div>

              <div
                className={`ledger-card p-4 sm:p-5 transition-all ${
                  isFeaturedPreview
                    ? "border-[var(--border-featured)] bg-[var(--status-amber-tint)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[14px] font-medium text-[var(--text-secondary)]">
                      {previewCompany}
                    </span>
                    <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                    <span className="text-[13px] text-[var(--text-muted)]">{previewLocation}</span>
                  </div>
                  {isFeaturedPreview && activePlanMeta ? (
                    <span className="font-mono text-[13px] font-medium px-2.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--status-amber-tint)] text-[var(--status-amber)] border border-[var(--border-featured)]">
                      {activePlanMeta.badge}
                    </span>
                  ) : (
                    <span className="font-mono text-[13px] px-2.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] text-[var(--text-muted)] border border-[var(--border-subtle)]">
                      Publicación estándar
                    </span>
                  )}
                </div>

                <p className="text-[17px] font-medium text-[var(--text-primary)] mb-2.5">
                  {previewTitle}
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono tabular-nums text-[13px] font-medium px-2.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border border-[var(--status-emerald)]/25">
                    {previewSalary}
                  </span>
                  <span className="font-mono text-[13px] px-2.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
                    {previewCategory}
                  </span>
                </div>
              </div>
            </div>
          );
        })()}

        <TurnstileWidget onTokenChange={setTurnstileToken} resetKey={turnstileResetKey} className="flex justify-center" />

        <button
          type="submit"
          disabled={isLoading}
          aria-busy={isLoading}
          className="btn-primary w-full min-h-[48px] font-medium text-[15px] px-6 disabled:opacity-50 flex justify-center items-center gap-2 cursor-pointer"
        >
          {isLoading
            ? "Enviando..."
            : useCreditMode && availableCredits > 0
            ? `Publicar ahora usando 1 crédito (Quedan ${Math.max(0, availableCredits - 1)}) →`
            : selectedPlan === "basico"
            ? "Enviar oferta gratuita para revisión"
            : `Pagar y Destacar con Stripe (${getPlanPrice()} + ${formatEur(vatEur)}€ IVA = ${formatEur(totalEur)}€)`}
        </button>

        <p className="text-center text-[var(--text-muted)] text-[13px] mt-3">
          {selectedPlan !== "basico"
            ? "Procesamiento de pago seguro e instantáneo mediante Stripe (tarjeta y factura fiscal RD 1619/2012)."
            : "Revisión manual y moderación previa por nuestro equipo."}
        </p>
      </form>
    </div>
  );
}
