'use client';

import { useState, useEffect, useRef, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  generateCandidateLoginLink,
  updateSubscriberPreferences,
  getReferralStats,
  getReferralLink,
} from '@/app/actions';
import AdBanner from '@/components/AdBanner';
import StickyDesktopAd from '@/components/StickyDesktopAd';
import TurnstileWidget from '@/components/TurnstileWidget';
import ReferralShareActions from '@/components/ReferralShareActions';
import { getJobSlug } from '@/lib/slug';
import { buildAuthHref, isSafeStripeRedirectUrl } from '@/lib/urlSafety';
import { resetSharedAuthState } from '@/lib/clientAuthState';
import { syncOneSignalNonPiiTags } from '@/lib/oneSignalTags';
import { SHARED_TECH_OPTIONS, sanitizeCustomTechKeyword } from '@/lib/techOptions';
import {
  ApplicationStatus,
  purgeCandidateBrowserStorage,
  readLocalSavedJobs,
  removeLocalSavedJob,
  updateLocalSavedJobMeta,
} from '@/lib/savedJobsStorage';

interface SubscriberData {
  email: string;
  tech_keywords: string;
  location_pref: string;
  frequency: string;
  tech_keywords_json?: string | null;
  min_salary_pref?: number | null;
}

interface SavedJob {
  id: string | number;
  title: string;
  company: string;
  location: string;
  salary?: string | null;
  applicationStatus?: ApplicationStatus;
  isExpired?: boolean;
  daysRemaining?: number | null;
}

interface ActiveSessionInfo {
  id: string;
  device: string;
  createdAt: string | null;
  expiresAt: string | null;
  isCurrent: boolean;
}

const TECH_LIST = SHARED_TECH_OPTIONS;
const TECH_VALUE_SET = new Set(TECH_LIST.map((t) => t.value));
const STATUS_LABELS: Record<ApplicationStatus, string> = {
  saved: 'Guardada',
  applied: 'Aplicada',
  interview: 'Entrevista',
  offer: 'Oferta',
  rejected: 'Descartada',
};

function MiPerfilContent() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const emailParam = searchParams.get('email') || '';
  const tokenParam = searchParams.get('token') || '';
  const verifiedParam = searchParams.get('verified');
  const confirmedParam = searchParams.get('confirmed');
  const lang = searchParams.get('lang') === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';
  const queryParam = isEnglish ? '?lang=en' : '';

  // Auth States
  const [authMode, setAuthMode] = useState<'none' | 'session' | 'magic'>('none');
  const [authenticated, setAuthenticated] = useState(false);
  const [sessionToken, setSessionToken] = useState(tokenParam);
  const [emailInput, setEmailInput] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const magicHandledRef = useRef<string | null>(null);

  // Account & Candidate Data States
  const [loadingData, setLoadingData] = useState(true);
  const [userUuid, setUserUuid] = useState('');
  const [fullName, setFullName] = useState('');
  const [userRole, setUserRole] = useState<'candidate' | 'company' | 'recruiter'>('candidate');
  const [emailVerified, setEmailVerified] = useState(true);
  const [resendingVerif, setResendingVerif] = useState(false);
  const [verifMsg, setVerifMsg] = useState('');
  const [emailNotificationsEnabled, setEmailNotificationsEnabled] = useState(false);
  const [emailConsentUpdatedAt, setEmailConsentUpdatedAt] = useState<string | null>(null);
  const [subData, setSubData] = useState<SubscriberData | null>(null);
  const [referralCount, setReferralCount] = useState(0);
  const [referralLink, setReferralLink] = useState('');
  const [checklistDismissed, setChecklistDismissed] = useState(false);

  // Magic Link -> Account Upgrade States (M02-019)
  const [upgradeName, setUpgradeName] = useState('');
  const [upgradePassword, setUpgradePassword] = useState('');
  const [upgradeLoading, setUpgradeLoading] = useState(false);
  const [upgradeError, setUpgradeError] = useState('');

  // Saved Jobs & Streak
  const [savedJobs, setSavedJobs] = useState<SavedJob[]>([]);
  const [streakCount, setStreakCount] = useState(0);
  const [showAdminShortcut, setShowAdminShortcut] = useState(false);
  const [isPremium, setIsPremium] = useState(false);
  const [hasBillingPortal, setHasBillingPortal] = useState(false);
  const [billingPortalLoading, setBillingPortalLoading] = useState(false);
  const [billingPortalError, setBillingPortalError] = useState('');

  // Alert Preferences States
  const [selectedTechs, setSelectedTechs] = useState<string[]>([]);
  const [customKeywordInput, setCustomKeywordInput] = useState('');
  const [remoteOnly, setRemoteOnly] = useState(false);
  const [frequency, setFrequency] = useState('weekly');
  const [operator, setOperator] = useState<'OR' | 'AND'>('OR');
  const [minSalaryPref, setMinSalaryPref] = useState<string>('');
  const [previewCount, setPreviewCount] = useState<number | null>(null);
  const [saveLoading, setSaveLoading] = useState(false);
  const [profileSaveLoading, setProfileSaveLoading] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState('');
  const [saveError, setSaveError] = useState('');

  // Security / Password / Delete Account / Active Sessions States (M02-010, M02-013)
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showCurrPwd, setShowCurrPwd] = useState(false);
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showDeletePwd, setShowDeletePwd] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState('');
  const [passwordErr, setPasswordErr] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [activeSessions, setActiveSessions] = useState<ActiveSessionInfo[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [magicTurnstileToken, setMagicTurnstileToken] = useState('');
  const [magicTurnstileReset, setMagicTurnstileReset] = useState(0);

  const parseTechPrefs = (sub: SubscriberData) => {
    let kws: string[] = [];
    let op: 'OR' | 'AND' = 'OR';
    if (sub.tech_keywords_json) {
      try {
        const parsed = JSON.parse(sub.tech_keywords_json);
        kws = parsed.keywords || parsed.techs || [];
        op = parsed.operator || 'OR';
      } catch {
        kws = sub.tech_keywords ? sub.tech_keywords.split(',').map((s: string) => s.trim()) : [];
      }
    } else if (sub.tech_keywords && sub.tech_keywords !== 'todas') {
      kws = sub.tech_keywords.split(',').map((s: string) => s.trim()).filter(Boolean);
    }
    setSelectedTechs(kws.filter((k) => k && k !== 'todas'));
    setOperator(op);
    setFrequency(sub.frequency || 'weekly');
    setRemoteOnly((sub.location_pref || '').toLowerCase().includes('remoto'));
    setMinSalaryPref(sub.min_salary_pref ? String(sub.min_salary_pref) : '');
  };

  useEffect(() => {
    if (verifiedParam === 'true' && typeof window !== 'undefined') {
      resetSharedAuthState();
      const url = new URL(window.location.href);
      url.searchParams.delete('verified');
      window.history.replaceState({}, '', url.pathname + (url.search ? url.search : ''));
    }
  }, [verifiedParam]);

  useEffect(() => {
    if (!authenticated || (!emailNotificationsEnabled && authMode !== 'magic')) return;
    if (selectedTechs.length === 0 && !remoteOnly && !minSalaryPref) {
      setPreviewCount(null);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ countOnly: '1', op: operator });
      if (selectedTechs.length > 0) params.set('techs', selectedTechs.join(','));
      if (remoteOnly) params.set('remote', '1');
      if (minSalaryPref) params.set('min_salary', minSalaryPref);
      fetch(`/api/jobs?${params.toString()}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (active && typeof d?.count === 'number') {
            setPreviewCount(d.count);
          }
        })
        .catch(() => {});
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [authenticated, emailNotificationsEnabled, authMode, selectedTechs, remoteOnly, operator, minSalaryPref]);

  useEffect(() => {
    let localSaved: SavedJob[] = [];
    if (typeof window !== 'undefined') {
      localSaved = readLocalSavedJobs().map((j) => ({
        id: j.id,
        title: j.title || 'Oferta IT guardada',
        company: j.company || 'Empresa IT',
        location: j.location || 'España',
        salary: j.salary || null,
      }));
      setSavedJobs(localSaved);
      try {
        const streakData = JSON.parse(localStorage.getItem('portal_streak_data') || 'null');
        if (streakData && streakData.count) {
          setStreakCount(streakData.count);
        }
      } catch {}
    }

    if (emailParam && tokenParam) {
      const magicKey = `${emailParam.toLowerCase()}:${tokenParam}`;
      if (magicHandledRef.current === magicKey) return;
      magicHandledRef.current = magicKey;
      setSessionToken(tokenParam);
      loadMagicProfile(emailParam, tokenParam);
    } else {
      loadSessionProfile(localSaved);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emailParam, tokenParam]);

  // CAND-015: Limpiar estado privado al cerrar sesión desde Header.tsx u otra pestaña
  useEffect(() => {
    const handleAuthChanged = () => {
      resetSharedAuthState();
      const latestLocal = readLocalSavedJobs().map((j) => ({
        id: j.id,
        title: j.title || 'Oferta IT guardada',
        company: j.company || 'Empresa IT',
        location: j.location || 'España',
        salary: j.salary || null,
      }));
      loadSessionProfile(latestLocal);
    };
    window.addEventListener('auth_state_changed', handleAuthChanged);
    return () => window.removeEventListener('auth_state_changed', handleAuthChanged);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function loadSessionProfile(localSaved: SavedJob[]) {
    setLoadingData(true);
    try {
      const res = await fetch('/api/auth/me', { cache: 'no-store' });
      const data = await res.json();
      if (data?.authenticated && data?.user) {
        setShowAdminShortcut(Boolean(data?.showAdminShortcut));
        setAuthMode('session');
        setAuthenticated(true);
        const uuidStr = String(data.user.uuid || '');
        setUserUuid(uuidStr);
        try {
          if (uuidStr && localStorage.getItem(`portal_onboarding_dismissed:${uuidStr}`) === '1') {
            setChecklistDismissed(true);
          }
        } catch {}
        setFullName(data.user.fullName || '');
        setUserRole(data.user.role || 'candidate');
        setEmailVerified(Boolean(data.user.emailVerified));
        setEmailNotificationsEnabled(Boolean(data.user.emailNotificationsEnabled));
        setEmailConsentUpdatedAt(data.user.emailConsentUpdatedAt || null);
        setIsPremium(Boolean(data.user.isPremium));
        setHasBillingPortal(Boolean(data.user.hasBillingPortal));

        fetch('/api/streak', { cache: 'no-store' })
          .then((sr) => (sr.ok ? sr.json() : null))
          .then((sd) => {
            if (typeof sd?.count === 'number' && sd.count > 0) {
              setStreakCount((prev) => Math.max(prev, sd.count));
            }
          })
          .catch(() => {});

        fetch('/api/auth/sessions', { cache: 'no-store' })
          .then((sr) => (sr.ok ? sr.json() : null))
          .then((sd) => {
            if (sd?.success && Array.isArray(sd.sessions)) {
              setActiveSessions(sd.sessions);
            }
          })
          .catch(() => {});

        const sub: SubscriberData = {
          email: data.user.email,
          tech_keywords: data.preferences?.tech_keywords || '',
          location_pref: data.preferences?.location_pref || 'Remoto/España',
          frequency: data.preferences?.frequency || 'weekly',
          tech_keywords_json: data.preferences?.tech_keywords_json || null,
          min_salary_pref: data.preferences?.min_salary_pref ?? null,
        };
        setSubData(sub);
        parseTechPrefs(sub);
        setReferralCount(Number(data.preferences?.referrals_count || 0));

        try {
          const encLink = await getReferralLink(data.user.email);
          if (encLink) setReferralLink(encLink);
        } catch {}

        // Sincronizar ofertas guardadas locales con la nube
        try {
          const localIds = localSaved.map((j) => String(j.id)).filter(Boolean);
          if (localIds.length > 0) {
            await fetch('/api/auth/saved-jobs', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ jobIds: localIds }),
            });
          }
          const cloudRes = await fetch('/api/auth/saved-jobs', { cache: 'no-store' });
          const cloudData = await cloudRes.json();
          if (cloudData?.success && Array.isArray(cloudData.savedJobs)) {
            const cloudJobs: SavedJob[] = cloudData.savedJobs
              .filter((r: any) => r.title)
              .map((r: any) => ({
                id: r.job_id,
                title: r.title_es || r.title,
                company: r.company || 'Empresa IT',
                location: r.location || 'Remoto',
                salary: r.salary || null,
                applicationStatus: (r.applicationStatus || r.application_status || 'saved') as ApplicationStatus,
                isExpired: Boolean(r.isExpired),
                daysRemaining: typeof r.daysRemaining === 'number' ? r.daysRemaining : null,
              }));
            const mergedMap = new Map<string, SavedJob>();
            for (const j of cloudJobs) mergedMap.set(String(j.id), j);
            for (const j of localSaved) {
              if (!mergedMap.has(String(j.id))) mergedMap.set(String(j.id), j);
            }
            setSavedJobs(Array.from(mergedMap.values()));
          }
        } catch {}
      } else {
        // Intentar recuperar cookie HttpOnly de enlace mágico si el usuario recargó la página (CAND-023)
        const magicRes = await fetch('/api/auth/magic-session', { cache: 'no-store' }).catch(() => null);
        const magicData = magicRes && magicRes.ok ? await magicRes.json().catch(() => null) : null;
        if (magicData?.authenticated && magicData?.subscriber) {
          const sub = magicData.subscriber as SubscriberData & { is_active?: boolean; referrals_count?: number };
          setAuthMode('magic');
          setSubData(sub);
          setEmailNotificationsEnabled(Boolean(sub.is_active));
          parseTechPrefs(sub);
          setReferralCount(Number(sub.referrals_count || 0));
          setAuthenticated(true);
          try {
            const refRes = await getReferralStats(sub.email);
            if (refRes.success && refRes.authenticated) setReferralCount(refRes.count || 0);
          } catch {}
          try {
            const encLink = await getReferralLink(sub.email);
            if (encLink) setReferralLink(encLink);
          } catch {}
        } else {
          setAuthenticated(false);
          setAuthMode('none');
          setSubData(null);
          setFullName('');
          setSelectedTechs([]);
          setShowAdminShortcut(false);
          setEmailNotificationsEnabled(false);
          setReferralLink('');
          setReferralCount(0);
        }
      }
    } catch {
      setAuthenticated(false);
      setAuthMode('none');
    } finally {
      setLoadingData(false);
    }
  }

  async function loadMagicProfile(email: string, token: string) {
    setLoadingData(true);
    setErrorMsg('');
    try {
      const httpRes = await fetch('/api/auth/magic-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, token }),
      });
      const res = await httpRes.json().catch(() => ({}));
      if (httpRes.ok && res.success && res.subscriber) {
        const sub = res.subscriber as SubscriberData & { is_active?: boolean; referrals_count?: number };
        setAuthMode('magic');
        setSubData(sub);
        setEmailNotificationsEnabled(Boolean(sub.is_active));
        parseTechPrefs(sub);
        setReferralCount(Number(sub.referrals_count || 0));
        setAuthenticated(true);

        if (typeof window !== 'undefined') {
          const url = new URL(window.location.href);
          url.searchParams.delete('token');
          url.searchParams.delete('email');
          window.history.replaceState({}, '', url.pathname + (url.search ? url.search : ''));
        }

        const refRes = await getReferralStats(email, token);
        if (refRes.success && refRes.authenticated) setReferralCount(refRes.count || 0);

        try {
          const encLink = await getReferralLink(email, token);
          if (encLink) setReferralLink(encLink);
        } catch {}
      } else {
        setErrorMsg(res.error || 'Enlace de acceso no válido o caducado.');
        setAuthenticated(false);
      }
    } catch {
      setErrorMsg('Error al conectar con el servidor.');
      setAuthenticated(false);
    } finally {
      setLoadingData(false);
    }
  }

  async function handleOpenBillingPortal() {
    setBillingPortalLoading(true);
    setBillingPortalError('');
    try {
      const res = await fetch('/api/auth/billing-portal', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.url && isSafeStripeRedirectUrl(data.url)) {
        window.location.href = data.url;
        return;
      }
      setBillingPortalError(data?.error || 'No se pudo abrir el portal de suscripción.');
    } catch {
      setBillingPortalError('Error de conexión al abrir el portal de Stripe.');
    } finally {
      setBillingPortalLoading(false);
    }
  }

  async function handleLoginRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!emailInput.trim()) return;

    setAuthLoading(true);
    setStatusMsg('');
    setErrorMsg('');

    try {
      const res = await generateCandidateLoginLink(emailInput.trim(), magicTurnstileToken);
      if (res.success) {
        setStatusMsg(res.message);
      } else {
        setErrorMsg(res.message || 'Error al solicitar acceso.');
        setMagicTurnstileReset((k) => k + 1);
      }
    } catch {
      setErrorMsg('Error de red.');
      setMagicTurnstileReset((k) => k + 1);
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleResendVerification() {
    setResendingVerif(true);
    setVerifMsg('');
    setSaveError('');
    try {
      const res = await fetch('/api/auth/resend-verification', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setVerifMsg(data.message || 'Te hemos enviado un nuevo enlace de verificación.');
      } else {
        setSaveError(data.error || 'No pudimos reenviar el correo de verificación.');
      }
    } catch {
      setSaveError('Error de conexión al reenviar verificación.');
    } finally {
      setResendingVerif(false);
    }
  }

  async function handleSaveFullName() {
    if (authMode !== 'session') return;
    const trimmed = fullName.trim();
    if (trimmed.length < 2) {
      setSaveError(isEnglish ? 'Name must be at least 2 characters.' : 'El nombre debe tener al menos 2 caracteres.');
      return;
    }
    setProfileSaveLoading(true);
    setSaveError('');
    setSaveSuccess('');
    try {
      const res = await fetch('/api/auth/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        window.dispatchEvent(new Event('auth_state_changed'));
        setSaveSuccess(isEnglish ? 'Profile name updated.' : 'Nombre actualizado correctamente.');
        setTimeout(() => setSaveSuccess(''), 4000);
      } else {
        setSaveError(data?.error || 'No se pudo actualizar el nombre.');
      }
    } catch {
      setSaveError('Error de conexión al guardar tu nombre.');
    } finally {
      setProfileSaveLoading(false);
    }
  }

  async function handleSavePreferences(nextEmailOpt?: boolean) {
    if (!subData) return;
    const effectiveEmailPref = nextEmailOpt !== undefined ? nextEmailOpt : emailNotificationsEnabled;
    setSaveLoading(true);
    setSaveSuccess('');
    setSaveError('');

    try {
      const techKeywords = selectedTechs.join(',');
      const locationPref = remoteOnly ? 'remoto' : 'Remoto/España';
      const techKeywordsJson = JSON.stringify({ keywords: selectedTechs, operator });
      const parsedMinSalary = minSalaryPref ? parseInt(minSalaryPref, 10) : null;

      syncOneSignalNonPiiTags({ techs: selectedTechs, remoteOnly, lang });

      if (authMode === 'session') {
        const res = await fetch('/api/auth/me', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: fullName.trim() || undefined,
            emailNotificationsEnabled: effectiveEmailPref,
            techKeywords,
            locationPref,
            frequency,
            techKeywordsJson,
            minSalaryPref: Number.isFinite(parsedMinSalary as number) ? parsedMinSalary : null,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success) {
          setEmailNotificationsEnabled(Boolean(data.emailNotificationsEnabled));
          setEmailConsentUpdatedAt(new Date().toISOString());
          window.dispatchEvent(new Event('auth_state_changed'));
          setSaveSuccess(
            data.emailNotificationsEnabled
              ? isEnglish
                ? 'Preferences saved. Email alerts are active.'
                : 'Preferencias guardadas. Tienes activado el envío de correos.'
              : isEnglish
              ? 'Preferences saved. You will not receive emails.'
              : 'Preferencias guardadas. Has desactivado el envío de correos.'
          );
          setTimeout(() => setSaveSuccess(''), 4000);
        } else {
          setSaveError(data.error || 'Error al guardar las preferencias.');
        }
      } else {
        const res = await updateSubscriberPreferences(
          subData.email,
          sessionToken,
          techKeywords,
          locationPref,
          frequency,
          techKeywordsJson
        );
        if (res.success) {
          if (res.sessionToken) setSessionToken(res.sessionToken);
          setSaveSuccess('Preferencias actualizadas correctamente.');
          setTimeout(() => setSaveSuccess(''), 4000);
        } else {
          setSaveError(res.error || 'Error al guardar las preferencias.');
        }
      }
    } catch {
      setSaveError('Error de conexión al guardar preferencias.');
    } finally {
      setSaveLoading(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPasswordMsg('');
    setPasswordErr('');
    if (newPassword.length < 8 || !/[a-zA-Z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setPasswordErr(
        isEnglish
          ? 'New password must be at least 8 characters and include a letter and a number.'
          : 'La nueva contraseña debe tener al menos 8 caracteres e incluir una letra y un número.'
      );
      return;
    }
    try {
      const res = await fetch('/api/auth/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setPasswordMsg(isEnglish ? 'Password updated.' : 'Contraseña actualizada correctamente.');
        setCurrentPassword('');
        setNewPassword('');
      } else {
        setPasswordErr(data.error || 'No se pudo cambiar la contraseña.');
      }
    } catch {
      setPasswordErr('Error de red.');
    }
  }

  async function handleUpgradeMagicAccount(e: React.FormEvent) {
    e.preventDefault();
    if (upgradeLoading) return;
    setUpgradeError('');
    if (upgradeName.trim().length < 2) {
      setUpgradeError('Introduce tu nombre completo (mínimo 2 caracteres).');
      return;
    }
    if (upgradePassword.length < 8 || !/[a-zA-Z]/.test(upgradePassword) || !/\d/.test(upgradePassword)) {
      setUpgradeError('La contraseña debe tener al menos 8 caracteres, con al menos una letra y un número.');
      return;
    }
    setUpgradeLoading(true);
    try {
      const res = await fetch('/api/auth/upgrade-magic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: upgradeName.trim(), password: upgradePassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setUpgradeError(data?.error || 'No se pudo activar tu cuenta.');
        return;
      }
      resetSharedAuthState();
      window.dispatchEvent(new Event('auth_state_changed'));
      const latestLocal = readLocalSavedJobs().map((j) => ({
        id: j.id,
        title: j.title || 'Oferta IT guardada',
        company: j.company || 'Empresa IT',
        location: j.location || 'España',
        salary: j.salary || null,
      }));
      await loadSessionProfile(latestLocal);
    } catch {
      setUpgradeError('Error de conexión al activar tu cuenta.');
    } finally {
      setUpgradeLoading(false);
    }
  }

  async function handleRevokeSessions(targetId?: string) {
    setSessionsLoading(true);
    try {
      const url = targetId
        ? `/api/auth/sessions?id=${encodeURIComponent(targetId)}`
        : '/api/auth/sessions?scope=others';
      const res = await fetch(url, { method: 'DELETE' });
      if (res.ok) {
        const refreshed = await fetch('/api/auth/sessions', { cache: 'no-store' });
        const d = await refreshed.json().catch(() => null);
        if (d?.success && Array.isArray(d.sessions)) {
          setActiveSessions(d.sessions);
        }
      }
    } catch {} finally {
      setSessionsLoading(false);
    }
  }

  async function handleDeleteAccount(e: React.FormEvent) {
    e.preventDefault();
    setDeleteError('');
    if (!deletePassword.trim()) {
      setDeleteError('Introduce tu contraseña actual para continuar.');
      return;
    }
    if (!confirmDeleteOpen) {
      setConfirmDeleteOpen(true);
      return;
    }
    setDeleteLoading(true);
    try {
      const res = await fetch('/api/auth/me', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: deletePassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        purgeCandidateBrowserStorage();
        resetSharedAuthState();
        window.dispatchEvent(new Event('auth_state_changed'));
        router.push('/');
        router.refresh();
      } else {
        setDeleteError(data.error || 'No se pudo eliminar la cuenta.');
        setConfirmDeleteOpen(false);
      }
    } catch {
      setDeleteError('Error de red al eliminar la cuenta.');
    } finally {
      setDeleteLoading(false);
    }
  }

  const handleRemoveSavedJob = async (jobId: string | number) => {
    const idStr = String(jobId);
    const previousList = savedJobs;
    setSavedJobs((prev) => prev.filter((j) => String(j.id) !== idStr));
    removeLocalSavedJob(idStr);
    if (authMode === 'session') {
      try {
        const res = await fetch(`/api/auth/saved-jobs?jobId=${encodeURIComponent(idStr)}`, {
          method: 'DELETE',
        });
        if (!res.ok) {
          setSavedJobs(previousList);
          setSaveError('No se pudo eliminar la oferta de tu cuenta.');
        }
      } catch {
        setSavedJobs(previousList);
        setSaveError('Error de red al quitar la oferta.');
      }
    }
  };

  const handleLogout = async () => {
    if (authMode === 'session') {
      await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
      resetSharedAuthState();
      window.dispatchEvent(new Event('auth_state_changed'));
    } else {
      await fetch('/api/auth/magic-session', { method: 'DELETE' }).catch(() => {});
    }
    setSessionToken('');
    setAuthenticated(false);
    setAuthMode('none');
    setSubData(null);
    setFullName('');
    setSelectedTechs([]);
    router.push(isEnglish ? '/mi-perfil?lang=en' : '/mi-perfil');
  };

  const getReferralUrl = () => {
    if (referralLink) return referralLink;
    if (!subData) return '';
    return typeof window !== 'undefined' ? `${window.location.origin}/referidos` : 'https://portalempleoit.com/referidos';
  };

  if (loadingData) {
    return (
      <main className="min-h-screen bg-[var(--bg-canvas)] flex flex-col items-center justify-center py-16 gap-3">
        <div className="w-8 h-8 border-2 border-[var(--border-subtle)] border-t-[var(--accent-primary)] rounded-full animate-spin" />
        <p className="text-[13px] font-mono text-[var(--text-muted)]">
          {isEnglish ? 'Loading your profile...' : 'Cargando tu perfil...'}
        </p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] py-10 px-4 md:px-8">
      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-8 pb-6 border-b border-[var(--border-subtle)]">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)] tracking-tight">
              {isEnglish ? 'My Personal Area' : 'Mi Área Personal'}
            </h1>
            <p className="text-[var(--text-secondary)] text-sm mt-1">
              {isEnglish
                ? 'Manage your email preferences, saved jobs and account security.'
                : 'Gestiona tus preferencias de correo, alertas, ofertas guardadas y seguridad.'}
            </p>
          </div>
          {authenticated && (
            <button
              type="button"
              onClick={handleLogout}
              className="ui-card ui-card-interactive ui-btn-press min-h-[44px] px-4 py-2 rounded-lg text-[13px] font-medium text-[var(--text-primary)] cursor-pointer"
            >
              {isEnglish ? 'Sign out' : 'Cerrar sesión'} ({subData?.email})
            </button>
          )}
        </div>

        {confirmedParam === 'true' && (
          <div role="status" className="mb-6 p-4 rounded-xl bg-[var(--status-emerald-tint)] border border-[var(--border-featured)] text-sm font-medium text-[var(--status-emerald)]">
            {isEnglish
              ? 'Subscription confirmed! Customize your stack and alert frequency below.'
              : '¡Suscripción confirmada! Ya puedes afinar tu stack, frecuencia o activar una contraseña debajo.'}
          </div>
        )}
        {verifiedParam === 'true' && (
          <div role="status" className="mb-6 p-4 rounded-xl bg-[var(--status-emerald-tint)] border border-[var(--border-featured)] text-sm font-medium text-[var(--status-emerald)]">
            {isEnglish ? 'Your email has been verified successfully.' : '¡Tu correo electrónico ha sido verificado correctamente!'}
          </div>
        )}
        {verifiedParam === 'error' && (
          <div role="alert" className="mb-6 p-4 rounded-xl bg-[var(--status-danger-tint)] border border-[var(--border-subtle)] text-sm font-medium text-[var(--status-danger)]">
            {isEnglish ? 'Verification link expired or already used.' : 'El enlace de verificación ha caducado o ya fue utilizado. Solicita uno nuevo debajo.'}
          </div>
        )}

        {errorMsg && !authenticated && (
          <div role="alert" className="bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 p-4 rounded-xl mb-8 text-sm font-medium">
            {errorMsg}
          </div>
        )}

        {!authenticated ? (
          <div className="max-w-lg mx-auto space-y-5 mt-4">
            <div className="ui-card rounded-xl p-6 sm:p-8 text-center space-y-4">
              <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                {isEnglish ? 'Sign in to access your profile' : 'Accede a tu cuenta'}
              </h2>
              <p className="text-sm text-[var(--text-secondary)]">
                {isEnglish
                  ? 'Create a free account or sign in to save jobs and decide whether you want to receive emails.'
                  : 'Inicia sesión o crea tu cuenta gratuita para guardar ofertas en la nube y elegir si quieres recibir correos.'}
              </p>
              <div className="grid grid-cols-2 gap-3 pt-1">
                <Link
                  href={buildAuthHref('/login', { lang, next: `/mi-perfil${queryParam}` })}
                  className="ui-btn-press min-h-[44px] flex items-center justify-center py-2.5 px-4 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white font-medium text-sm transition-colors"
                >
                  {isEnglish ? 'Sign in' : 'Iniciar sesión'}
                </Link>
                <Link
                  href={buildAuthHref('/registro', { lang, next: `/mi-perfil${queryParam}` })}
                  className="ui-btn-press min-h-[44px] flex items-center justify-center py-2.5 px-4 rounded-lg bg-[var(--bg-subtle)] hover:border-[var(--border-strong)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-medium text-sm transition-colors"
                >
                  {isEnglish ? 'Create account' : 'Crear cuenta'}
                </Link>
              </div>
            </div>

            <div className="ui-card rounded-xl p-6">
              <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-1">
                {isEnglish ? 'Newsletter subscriber without password?' : '¿Suscrito al boletín sin contraseña?'}
              </h3>
              <p className="text-[var(--text-secondary)] text-[13px] mb-4 leading-relaxed">
                Introduce tu correo de suscripción y te enviaremos un enlace temporal de acceso.
              </p>

              <form onSubmit={handleLoginRequest} className="space-y-3">
                <div className="flex flex-col sm:flex-row gap-2">
                  <label htmlFor="magic-login-email" className="sr-only">
                    Correo de suscripción
                  </label>
                  <input
                    id="magic-login-email"
                    type="email"
                    required
                    placeholder="nombre@correo.com"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    className="flex-1 min-h-[44px] px-3.5 py-2 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-accent)] focus:ring-2 focus:ring-[var(--accent-tint)] text-sm"
                  />
                  <button
                    type="submit"
                    disabled={authLoading}
                    className="ui-btn-press min-h-[44px] bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white font-medium py-2 px-4 rounded-lg text-[13px] cursor-pointer transition-colors"
                  >
                    {authLoading ? 'Enviando...' : 'Enviar enlace'}
                  </button>
                </div>
                <TurnstileWidget
                  onTokenChange={setMagicTurnstileToken}
                  resetKey={magicTurnstileReset}
                  className="flex justify-start"
                />
              </form>

              {statusMsg && (
                <p className="mt-3 text-[13px] font-medium text-[var(--status-emerald)]">
                  {statusMsg}
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            {/* Columna Izquierda */}
            <div className="lg:col-span-2 space-y-6">
              <AdBanner variant="inline" />

              {/* Conversión de sesión Magic Link a cuenta completa (M02-019) */}
              {authMode === 'magic' && (
                <div className="ui-card rounded-xl p-6 md:p-7 space-y-4 border border-[var(--border-accent)] bg-[var(--accent-tint)]/30">
                  <div>
                    <h2 className="text-lg font-semibold text-[var(--text-primary)] m-0">
                      Activa tu cuenta completa en 1 clic
                    </h2>
                    <p className="text-[13px] text-[var(--text-secondary)] mt-1 mb-0">
                      Como ya verificaste tu correo ({subData?.email}), elige una contraseña para guardar ofertas en la nube, gestionar dispositivos y usar el pipeline de candidaturas.
                    </p>
                  </div>
                  <form onSubmit={handleUpgradeMagicAccount} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                    <div>
                      <label htmlFor="upgrade-fullname" className="block font-mono text-[12px] uppercase text-[var(--text-muted)] mb-1">
                        Tu nombre
                      </label>
                      <input
                        id="upgrade-fullname"
                        type="text"
                        required
                        value={upgradeName}
                        onChange={(e) => setUpgradeName(e.target.value)}
                        placeholder="Ej. Laura García"
                        className="w-full min-h-[44px] px-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label htmlFor="upgrade-password" className="block font-mono text-[12px] uppercase text-[var(--text-muted)] mb-1">
                        Elige una contraseña
                      </label>
                      <input
                        id="upgrade-password"
                        type="password"
                        required
                        minLength={8}
                        value={upgradePassword}
                        onChange={(e) => setUpgradePassword(e.target.value)}
                        placeholder="Mín. 8 chars (letra + núm.)"
                        className="w-full min-h-[44px] px-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={upgradeLoading}
                      className="btn-primary min-h-[44px] px-4 text-[13px] cursor-pointer disabled:opacity-60"
                    >
                      {upgradeLoading ? 'Activando...' : 'Activar cuenta →'}
                    </button>
                  </form>
                  {upgradeError && <p role="alert" className="text-[13px] text-[var(--status-danger)] m-0">{upgradeError}</p>}
                </div>
              )}

              {/* Checklist Onboarding Progresivo (M02-030) */}
              {authMode === 'session' && !checklistDismissed && (() => {
                const steps = [
                  { ok: emailVerified, label: 'Verificar tu correo electrónico', target: '#profile-email-opt' },
                  { ok: selectedTechs.length > 0, label: 'Elegir al menos 1 tecnología de alerta', target: '#profile-alert-filters' },
                  { ok: savedJobs.length > 0, label: 'Guardar al menos 1 oferta interesante', target: '#profile-saved-jobs' },
                  { ok: referralCount > 0 || streakCount >= 3, label: 'Invitar a 1 compañero o lograr racha de 3 días', target: '#referral-link-input' },
                ];
                const doneCount = steps.filter((s) => s.ok).length;
                if (doneCount >= 4) return null;
                return (
                  <div className="ui-card rounded-xl p-5 space-y-3 border border-[var(--border-featured)] bg-[var(--bg-surface)]">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-semibold text-[var(--text-primary)] m-0">
                          Completa tu configuración ({doneCount}/4)
                        </h2>
                        <div className="w-48 h-1.5 rounded-full bg-[var(--bg-subtle)] mt-2 overflow-hidden">
                          <div
                            className="h-full bg-[var(--accent-primary)] transition-all"
                            style={{ width: `${(doneCount / 4) * 100}%` }}
                          />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setChecklistDismissed(true);
                          try {
                            if (userUuid) localStorage.setItem(`portal_onboarding_dismissed:${userUuid}`, '1');
                          } catch {}
                        }}
                        className="text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)] underline min-h-[36px] px-2 cursor-pointer"
                      >
                        Descartar guía
                      </button>
                    </div>
                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 list-none p-0 m-0 text-[13px]">
                      {steps.map((step, i) => (
                        <li key={i} className="flex items-center gap-2">
                          <span className={step.ok ? 'text-[var(--status-emerald)] font-bold' : 'text-[var(--text-muted)]'}>
                            {step.ok ? '✓' : '○'}
                          </span>
                          <a href={step.target} className={step.ok ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)] hover:underline'}>
                            {step.label}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })()}

              {/* Control Principal de Correos Electrónicos */}
              {authMode === 'session' && (
                <div className="ui-card rounded-xl p-6 md:p-7 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                        {isEnglish ? 'Email Preferences' : 'Preferencias de Correos Electrónicos'}
                      </h2>
                      <p className="text-[13px] text-[var(--text-secondary)] mt-1">
                        {isEnglish
                          ? 'Choose whether you want to receive job alerts and our weekly newsletter.'
                          : 'Marca o desmarca esta casilla en cualquier momento para recibir o dejar de recibir correos.'}
                      </p>
                    </div>
                    <span
                      className={`font-mono px-2.5 py-1 rounded-md text-[13px] font-medium border ${
                        emailNotificationsEnabled
                          ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--status-emerald)]/25'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                      }`}
                    >
                      {emailNotificationsEnabled
                        ? isEnglish
                          ? 'Emails Active'
                          : 'Correos Activados'
                        : isEnglish
                        ? 'Emails Off'
                        : 'Correos Desactivados'}
                    </span>
                  </div>

                  {!emailVerified && (
                    <div className="p-4 rounded-lg border border-[var(--border-featured)] bg-[var(--status-amber-tint)] space-y-2.5">
                      <p className="text-sm font-medium text-[var(--text-primary)]">
                        {isEnglish
                          ? 'Verify your email address to enable email job alerts and security features.'
                          : 'Tu correo electrónico aún no está verificado. Verifícalo para poder activar las alertas por correo.'}
                      </p>
                      <button
                        type="button"
                        onClick={handleResendVerification}
                        disabled={resendingVerif}
                        className="btn-primary min-h-[44px] px-4 text-[13px] font-medium cursor-pointer disabled:opacity-60"
                      >
                        {resendingVerif
                          ? isEnglish
                            ? 'Sending...'
                            : 'Reenviando...'
                          : isEnglish
                          ? 'Resend verification email'
                          : 'Reenviar enlace de verificación'}
                      </button>
                      {verifMsg && (
                        <p role="status" className="text-[13px] font-medium text-[var(--status-emerald)]">
                          {verifMsg}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                    <div>
                      <label htmlFor="profile-fullname" className="block font-mono text-[13px] font-medium uppercase text-[var(--text-muted)] mb-1.5">
                        {isEnglish ? 'Full name' : 'Nombre completo'}
                      </label>
                      <div className="flex gap-2">
                        <input
                          id="profile-fullname"
                          type="text"
                          value={fullName}
                          maxLength={120}
                          onChange={(e) => setFullName(e.target.value)}
                          className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-accent)]"
                        />
                        <button
                          type="button"
                          onClick={handleSaveFullName}
                          disabled={profileSaveLoading}
                          className="btn-secondary min-h-[44px] px-4 text-[13px] font-medium shrink-0 cursor-pointer disabled:opacity-60"
                        >
                          {profileSaveLoading ? '...' : isEnglish ? 'Save' : 'Guardar nombre'}
                        </button>
                      </div>
                    </div>
                    <div>
                      <span className="block font-mono text-[13px] font-medium uppercase text-[var(--text-muted)] mb-1.5">
                        {isEnglish ? 'Account type' : 'Perfil'}
                      </span>
                      <div className="min-h-[44px] flex items-center px-3.5 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-sm font-mono text-[var(--text-secondary)] capitalize">
                        {userRole}
                      </div>
                    </div>
                  </div>

                  <label htmlFor="profile-email-opt" className="flex items-start gap-3 p-4 rounded-lg border border-[var(--border-accent)] bg-[var(--accent-tint)] cursor-pointer min-h-[44px]">
                    <input
                      id="profile-email-opt"
                      type="checkbox"
                      checked={emailNotificationsEnabled}
                      onChange={(e) => handleSavePreferences(e.target.checked)}
                      disabled={saveLoading || (!emailVerified && !emailNotificationsEnabled)}
                      className="mt-0.5 h-4 w-4 rounded border-[var(--border-strong)] text-[var(--accent-primary)] focus:ring-[var(--accent-primary)] shrink-0 cursor-pointer disabled:cursor-not-allowed"
                    />
                    <span className="text-sm text-[var(--text-primary)]">
                      <strong className="font-semibold block">
                        {isEnglish
                          ? 'Yes, send me IT job alerts and the weekly newsletter by email'
                          : 'Sí, quiero recibir correos electrónicos con alertas de empleo IT y boletín semanal'}
                      </strong>
                      <span className="text-[13px] text-[var(--text-secondary)]">
                        {emailConsentUpdatedAt
                          ? `${isEnglish ? 'Last updated:' : 'Última actualización:'} ${new Date(
                              emailConsentUpdatedAt
                            ).toLocaleString()}`
                          : isEnglish
                          ? 'You can toggle this option anytime.'
                          : 'Puedes activar o desactivar esta opción al instante.'}
                      </span>
                    </span>
                  </label>
                </div>
              )}

              {/* Alertas de Empleo (si emails activos o en modo magic link) */}
              {(emailNotificationsEnabled || authMode === 'magic') && (
                <div id="profile-alert-filters" className="ui-card rounded-xl p-6 md:p-7 space-y-5">
                  <div>
                    <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                      {isEnglish ? 'Job Alert Filters' : 'Configuración de Alertas de Empleo'}
                    </h2>
                    <p className="text-[13px] text-[var(--text-secondary)] mt-1">
                      {isEnglish
                        ? 'Choose the technologies and frequency for your email alerts.'
                        : 'Configura las tecnologías, operador OR/AND, salario mínimo y frecuencia.'}
                    </p>
                  </div>

                  <div className="space-y-4">
                    <div>
                      <label className="font-mono text-[13px] font-medium uppercase text-[var(--text-muted)] tracking-wider mb-2 block">
                        Tecnologías Preferidas
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {TECH_LIST.map((t) => {
                          const active = selectedTechs.includes(t.value);
                          return (
                            <button
                              key={t.value}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                setSelectedTechs((prev) =>
                                  prev.includes(t.value) ? prev.filter((v) => v !== t.value) : [...prev, t.value]
                                )
                              }
                              className={`ui-btn-press min-h-[44px] font-mono text-[13px] px-3 py-2 rounded-md border font-medium transition-colors cursor-pointer ${
                                active
                                  ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-white'
                                  : 'bg-[var(--bg-subtle)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                              }`}
                            >
                              {t.label}
                            </button>
                          );
                        })}
                        {selectedTechs
                          .filter((k) => !TECH_VALUE_SET.has(k))
                          .map((customKw) => (
                            <button
                              key={customKw}
                              type="button"
                              onClick={() =>
                                setSelectedTechs((prev) => prev.filter((v) => v !== customKw))
                              }
                              className="min-h-[44px] font-mono text-[13px] px-3 py-2 rounded-md border bg-[var(--accent-primary)] border-[var(--accent-primary)] text-white cursor-pointer"
                              title="Quitar keyword personalizada"
                            >
                              {customKw} ×
                            </button>
                          ))}
                      </div>

                      <div className="mt-3 flex gap-2 max-w-md">
                        <input
                          type="text"
                          value={customKeywordInput}
                          onChange={(e) => setCustomKeywordInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const clean = sanitizeCustomTechKeyword(customKeywordInput);
                              const currentCustom = selectedTechs.filter((k) => !TECH_VALUE_SET.has(k));
                              if (clean && !selectedTechs.includes(clean) && currentCustom.length < 8) {
                                setSelectedTechs((prev) => [...prev, clean]);
                                setCustomKeywordInput('');
                              }
                            }
                          }}
                          placeholder="Añadir otra keyword (ej. Terraform, Next.js)"
                          aria-label="Añadir keyword personalizada"
                          className="flex-1 min-h-[44px] px-3 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)]"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const clean = sanitizeCustomTechKeyword(customKeywordInput);
                            const currentCustom = selectedTechs.filter((k) => !TECH_VALUE_SET.has(k));
                            if (clean && !selectedTechs.includes(clean) && currentCustom.length < 8) {
                              setSelectedTechs((prev) => [...prev, clean]);
                              setCustomKeywordInput('');
                            }
                          }}
                          className="btn-secondary min-h-[44px] px-3.5 text-[13px] cursor-pointer"
                        >
                          + Añadir
                        </button>
                      </div>
                    </div>

                    <div>
                      <span className="font-mono text-[13px] font-medium uppercase text-[var(--text-muted)] tracking-wider mb-1.5 block">
                        Regla de coincidencia
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {(['OR', 'AND'] as const).map((op) => (
                          <button
                            key={op}
                            type="button"
                            aria-pressed={operator === op}
                            onClick={() => setOperator(op)}
                            className={`min-h-[44px] px-4 rounded-lg border text-[13px] font-medium cursor-pointer transition-colors ${
                              operator === op
                                ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-white'
                                : 'bg-[var(--bg-subtle)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {op === 'OR' ? 'Alguna de estas tecnologías (OR)' : 'Todas a la vez (AND)'}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
                      <div>
                        <label htmlFor="profile-alert-freq" className="font-mono text-[13px] font-medium uppercase text-[var(--text-muted)] tracking-wider mb-1.5 block">
                          Frecuencia
                        </label>
                        <select
                          id="profile-alert-freq"
                          value={frequency}
                          onChange={(e) => setFrequency(e.target.value)}
                          className="w-full min-h-[44px] px-3.5 py-2 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-accent)]"
                        >
                          <option value="weekly">Semanal (Resumen)</option>
                          <option value="daily">Diaria</option>
                          <option value="biweekly">Quincenal</option>
                          <option value="monthly">Mensual</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="profile-min-salary" className="font-mono text-[13px] font-medium uppercase text-[var(--text-muted)] tracking-wider mb-1.5 block">
                          Salario mínimo (€)
                        </label>
                        <select
                          id="profile-min-salary"
                          value={minSalaryPref}
                          onChange={(e) => setMinSalaryPref(e.target.value)}
                          className="w-full min-h-[44px] px-3.5 py-2 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-accent)]"
                        >
                          <option value="">Cualquier salario</option>
                          <option value="30000">Desde 30.000 €/año</option>
                          <option value="40000">Desde 40.000 €/año</option>
                          <option value="50000">Desde 50.000 €/año</option>
                          <option value="60000">Desde 60.000 €/año</option>
                          <option value="80000">Desde 80.000 €/año</option>
                        </select>
                      </div>
                      <div className="flex items-end pb-1">
                        <label htmlFor="profile-remote-only" className="flex items-center gap-2 min-h-[44px] cursor-pointer text-sm font-medium text-[var(--text-primary)]">
                          <input
                            id="profile-remote-only"
                            type="checkbox"
                            checked={remoteOnly}
                            onChange={(e) => setRemoteOnly(e.target.checked)}
                            className="h-4 w-4 rounded text-[var(--accent-primary)]"
                          />
                          Solo 100% remoto
                        </label>
                      </div>
                    </div>

                    {previewCount !== null && (
                      <div className="p-3 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] space-y-1">
                        <p className="font-mono text-[13px] text-[var(--text-primary)] m-0">
                          ~{previewCount} ofertas activas esta semana cumplen estos criterios
                        </p>
                        {previewCount === 0 && operator === 'AND' && (
                          <p className="text-[12px] text-[var(--status-amber)] m-0">
                            Con &apos;Todas (AND)&apos; no hay vacantes activas ahora; prueba &apos;Alguna (OR)&apos; para recibir más oportunidades.
                          </p>
                        )}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => handleSavePreferences()}
                      disabled={saveLoading}
                      className="ui-btn-press min-h-[44px] px-5 py-2.5 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white font-medium text-[13px] sm:text-sm cursor-pointer transition-colors"
                    >
                      {saveLoading ? 'Guardando...' : 'Guardar preferencias'}
                    </button>
                  </div>
                </div>
              )}

              {saveError && (
                <div role="alert" className="p-3.5 rounded-xl bg-[var(--status-danger-tint)] border border-[var(--border-subtle)] text-[13px] font-medium text-[var(--status-danger)]">
                  {saveError}
                </div>
              )}
              {saveSuccess && (
                <div role="status" className="p-3.5 rounded-xl bg-[var(--status-emerald-tint)] border border-[var(--status-emerald)]/25 text-[13px] font-medium text-[var(--status-emerald)]">
                  {saveSuccess}
                </div>
              )}

              {/* Ofertas Guardadas */}
              <div id="profile-saved-jobs" className="ui-card rounded-xl p-6 md:p-7 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                    {isEnglish ? 'Saved Jobs' : 'Ofertas Guardadas'}
                  </h2>
                  <span className="font-mono tabular-nums bg-[var(--accent-tint)] border border-[var(--border-accent)] text-[var(--accent-primary)] text-[13px] font-semibold px-2.5 py-0.5 rounded-md">
                    {savedJobs.length}
                  </span>
                </div>

                {savedJobs.length === 0 ? (
                  <p className="text-sm text-[var(--text-secondary)]">
                    {isEnglish
                      ? 'You have no saved jobs yet.'
                      : 'Aún no tienes ofertas guardadas. Usa el botón de guardar en cualquier vacante.'}
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {savedJobs.map((j) => {
                      const slug = getJobSlug({ id: j.id, title: j.title, company: j.company });
                      return (
                        <div
                          key={String(j.id)}
                          className="flex items-center justify-between gap-4 p-3.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <Link
                                href={`/job/${slug}${queryParam}`}
                                className="font-semibold text-sm text-[var(--text-primary)] hover:text-[var(--accent-primary)] truncate transition-colors"
                              >
                                {j.title}
                              </Link>
                              {j.isExpired && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[13px] font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 shrink-0">
                                  {isEnglish
                                    ? `Expired · deletes in ${j.daysRemaining ?? 0}d`
                                    : j.daysRemaining && j.daysRemaining > 0
                                    ? `Expirada · se eliminará en ${j.daysRemaining}d`
                                    : 'Expirada · se eliminará hoy'}
                                </span>
                              )}
                            </div>
                            <p className="text-[13px] text-[var(--text-secondary)] truncate">
                              {j.company} · {j.location}
                            </p>
                            {authMode === 'session' && (
                              <select
                                aria-label={`Estado de candidatura para ${j.title}`}
                                value={j.applicationStatus || 'saved'}
                                onChange={async (e) => {
                                  const nextStatus = e.target.value as ApplicationStatus;
                                  setSavedJobs((prev) =>
                                    prev.map((item) =>
                                      String(item.id) === String(j.id) ? { ...item, applicationStatus: nextStatus } : item
                                    )
                                  );
                                  updateLocalSavedJobMeta(j.id, { applicationStatus: nextStatus });
                                  await fetch('/api/auth/saved-jobs', {
                                    method: 'PATCH',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ jobId: String(j.id), applicationStatus: nextStatus }),
                                  }).catch(() => {});
                                }}
                                className="mt-1.5 min-h-[34px] px-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[12px] text-[var(--text-primary)]"
                              >
                                {(Object.keys(STATUS_LABELS) as ApplicationStatus[]).map((st) => (
                                  <option key={st} value={st}>
                                    {STATUS_LABELS[st]}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <Link
                              href={`/job/${slug}${queryParam}`}
                              className="ui-btn-press min-h-[44px] inline-flex items-center px-4 py-2 rounded-md bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium transition-colors"
                            >
                              Ver
                            </Link>
                            <button
                              type="button"
                              onClick={() => handleRemoveSavedJob(j.id)}
                              className="w-11 h-11 min-h-[44px] min-w-[44px] flex items-center justify-center border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--status-danger)] rounded-md transition-colors cursor-pointer"
                              title="Eliminar de guardados"
                              aria-label="Eliminar de guardados"
                            >
                              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                              </svg>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Seguridad y Eliminación RGPD */}
              {authMode === 'session' && (
                <div className="ui-card rounded-xl p-6 md:p-7 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-lg font-semibold text-[var(--text-primary)] m-0">
                      {isEnglish ? 'Security & Data Control' : 'Seguridad de Cuenta y Privacidad'}
                    </h2>
                    <a
                      href="/api/auth/export"
                      download="portalempleoit-mis-datos.json"
                      className="btn-secondary min-h-[44px] px-4 inline-flex items-center text-[13px] font-medium"
                    >
                      Descargar mis datos (JSON)
                    </a>
                  </div>

                  {/* Dispositivos conectados (M02-010) */}
                  {activeSessions.length > 0 && (
                    <div className="p-4 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-[var(--text-primary)] m-0">
                          Dispositivos conectados ({activeSessions.length})
                        </h3>
                        {activeSessions.some((s) => !s.isCurrent) && (
                          <button
                            type="button"
                            disabled={sessionsLoading}
                            onClick={() => handleRevokeSessions()}
                            className="text-[12px] font-medium text-[var(--status-danger)] hover:underline min-h-[36px] px-2 cursor-pointer disabled:opacity-50"
                          >
                            Cerrar otros dispositivos
                          </button>
                        )}
                      </div>
                      <ul className="space-y-2 list-none p-0 m-0 text-[13px]">
                        {activeSessions.map((sess) => (
                          <li key={sess.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5 border-b border-[var(--border-subtle)] last:border-b-0">
                            <div>
                              <span className="font-medium text-[var(--text-primary)]">{sess.device}</span>
                              {sess.isCurrent && (
                                <span className="ml-2 px-2 py-0.5 rounded-[var(--r-sm)] font-mono text-[11px] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)]">
                                  Sesión actual
                                </span>
                              )}
                              {sess.createdAt && (
                                <span className="block text-[12px] text-[var(--text-muted)]">
                                  Iniciada: {sess.createdAt.slice(0, 10)}
                                </span>
                              )}
                            </div>
                            {!sess.isCurrent && (
                              <button
                                type="button"
                                disabled={sessionsLoading}
                                onClick={() => handleRevokeSessions(sess.id)}
                                className="btn-secondary min-h-[36px] px-3 text-[12px] text-[var(--status-danger)] cursor-pointer disabled:opacity-50"
                              >
                                Cerrar sesión
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <form onSubmit={handleChangePassword} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                    <div>
                      <label htmlFor="profile-curr-pwd" className="block font-mono text-[13px] font-medium uppercase text-[var(--text-muted)] mb-1.5">
                        Contraseña actual
                      </label>
                      <div className="relative flex items-center">
                        <input
                          id="profile-curr-pwd"
                          type={showCurrPwd ? 'text' : 'password'}
                          required
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          className="w-full min-h-[44px] pl-3 pr-16 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-accent)]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowCurrPwd((v) => !v)}
                          className="absolute right-1 min-h-[44px] px-2 text-[12px] font-mono text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          {showCurrPwd ? 'Ocultar' : 'Ver'}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label htmlFor="profile-new-pwd" className="block font-mono text-[13px] font-medium uppercase text-[var(--text-muted)] mb-1.5">
                        Nueva contraseña
                      </label>
                      <div className="relative flex items-center">
                        <input
                          id="profile-new-pwd"
                          type={showNewPwd ? 'text' : 'password'}
                          required
                          minLength={8}
                          maxLength={128}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          className="w-full min-h-[44px] pl-3 pr-16 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-accent)]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewPwd((v) => !v)}
                          className="absolute right-1 min-h-[44px] px-2 text-[12px] font-mono text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          {showNewPwd ? 'Ocultar' : 'Ver'}
                        </button>
                      </div>
                    </div>
                    <button
                      type="submit"
                      className="ui-btn-press min-h-[44px] py-2 px-4 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium cursor-pointer transition-colors"
                    >
                      Cambiar contraseña
                    </button>
                  </form>
                  {passwordMsg && <p role="status" className="text-[13px] font-medium text-[var(--status-emerald)]">{passwordMsg}</p>}
                  {passwordErr && <p role="alert" className="text-[13px] font-medium text-[var(--status-danger)]">{passwordErr}</p>}

                  <form
                    onSubmit={handleDeleteAccount}
                    className="pt-4 border-t border-[var(--border-subtle)] space-y-3"
                  >
                    <p className="text-[12px] text-[var(--text-muted)] m-0">
                      Esta acción eliminará permanentemente tu perfil, sesiones activas, ofertas guardadas y notas personales conforme al Art. 17 RGPD.
                    </p>
                    <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-end justify-between">
                      <div className="flex-1 w-full sm:max-w-xs">
                        <label htmlFor="profile-delete-pwd" className="block font-mono text-[13px] font-medium uppercase text-[var(--status-danger)] mb-1.5">
                          Eliminar cuenta permanentemente (Art. 17 RGPD)
                        </label>
                        <div className="relative flex items-center">
                          <input
                            id="profile-delete-pwd"
                            type={showDeletePwd ? 'text' : 'password'}
                            required
                            placeholder="Confirma tu contraseña"
                            value={deletePassword}
                            onChange={(e) => {
                              setDeletePassword(e.target.value);
                              if (deleteError) setDeleteError('');
                            }}
                            className="w-full min-h-[44px] pl-3 pr-16 py-2 rounded-lg border border-rose-500/30 bg-rose-500/5 text-sm text-[var(--text-primary)] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowDeletePwd((v) => !v)}
                            className="absolute right-1 min-h-[44px] px-2 text-[12px] font-mono text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            {showDeletePwd ? 'Ocultar' : 'Ver'}
                          </button>
                        </div>
                      </div>
                      {!confirmDeleteOpen ? (
                        <button
                          type="submit"
                          disabled={deleteLoading || !deletePassword.trim()}
                          className="ui-btn-press min-h-[44px] py-2 px-4 rounded-lg border border-rose-500/40 text-[var(--status-danger)] hover:bg-rose-500/10 text-[13px] font-medium cursor-pointer transition-colors disabled:opacity-50"
                        >
                          Borrar mi cuenta
                        </button>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="submit"
                            disabled={deleteLoading || !deletePassword.trim()}
                            className="ui-btn-press min-h-[44px] py-2 px-4 rounded-lg bg-[var(--status-danger)] text-white text-[13px] font-medium cursor-pointer disabled:opacity-60"
                          >
                            {deleteLoading ? 'Eliminando...' : 'Confirmar borrado definitivo'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteOpen(false)}
                            className="ui-btn-press min-h-[44px] py-2 px-4 rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)] text-[13px] font-medium cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </div>
                      )}
                    </div>
                    {deleteError && (
                      <p role="alert" className="text-[13px] font-medium text-[var(--status-danger)]">
                        {deleteError}
                      </p>
                    )}
                  </form>
                </div>
              )}
            </div>

            {/* Columna Derecha: Racha y Referidos */}
            <div className="lg:col-span-1 space-y-5">
              {showAdminShortcut && (
                <div className="ui-card rounded-xl p-5 space-y-3 border border-[var(--border-accent)] bg-[var(--accent-tint)]/30">
                  <h3 className="font-semibold text-[var(--text-primary)] text-sm">🛡️ Administración Privada</h3>
                  <p className="text-[13px] text-[var(--text-secondary)]">
                    Acceso directo exclusivo para tu cuenta/dispositivo.
                  </p>
                  <div className="grid grid-cols-1 gap-2">
                    <a
                      href="/admin"
                      className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white font-medium text-sm transition-colors"
                    >
                      Panel Admin →
                    </a>
                    <a
                      href="/admin/oficina"
                      className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[var(--text-primary)] font-medium text-sm transition-colors"
                    >
                      🏢 La Oficina 24/7
                    </a>
                    <a
                      href="/admin/metricas"
                      className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[var(--text-primary)] font-medium text-sm transition-colors"
                    >
                      📊 Métricas y Pagos
                    </a>
                  </div>
                </div>
              )}
              {authMode === 'session' && (isPremium || hasBillingPortal) && (
                <div className="ui-card rounded-xl p-5 space-y-3 border border-[var(--border-featured)] bg-[var(--status-amber-tint)]/30">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-semibold text-[var(--text-primary)] text-sm">Candidato Premium</h3>
                    <span className="font-mono text-[13px] px-2 py-0.5 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)]">
                      {isPremium ? 'Activo' : 'Historial'}
                    </span>
                  </div>
                  <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
                    Gestiona tu método de pago, descarga facturas o cancela la renovación automática en cualquier momento sin permanencia.
                  </p>
                  {hasBillingPortal && (
                    <button
                      type="button"
                      onClick={handleOpenBillingPortal}
                      disabled={billingPortalLoading}
                      className="btn-secondary w-full min-h-[44px] text-[13px] font-medium cursor-pointer disabled:opacity-60"
                    >
                      {billingPortalLoading ? 'Abriendo Stripe...' : 'Gestionar o cancelar suscripción →'}
                    </button>
                  )}
                  {billingPortalError && (
                    <p role="alert" className="text-[13px] text-[var(--status-danger)]">{billingPortalError}</p>
                  )}
                </div>
              )}

              <div className="ui-card rounded-xl p-5 space-y-3.5">
                <h3 className="font-semibold text-[var(--text-primary)] text-sm">Racha de Visitas Diarias</h3>
                <div className="flex items-baseline gap-2">
                  <span className="font-mono tabular-nums text-3xl font-bold text-[var(--status-amber)]">{streakCount}</span>
                  <span className="font-mono text-[13px] text-[var(--text-muted)] uppercase tracking-wider">Días activos</span>
                </div>
                <div className="w-full bg-[var(--bg-subtle)] h-2 rounded-full overflow-hidden border border-[var(--border-subtle)]">
                  <div
                    className="bg-[var(--status-amber)] h-full rounded-full transition-all duration-300"
                    style={{ width: `${Math.min(100, (streakCount / 7) * 100)}%` }}
                  />
                </div>
                <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
                  Visita diariamente para mantener tu racha y desbloquear guías de salarios y recursos.
                </p>
              </div>

              <div className="ui-card rounded-xl p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold text-[var(--text-primary)] text-sm m-0">Programa de Recomendación</h3>
                  {referralCount >= 3 && (
                    <span className="px-2 py-0.5 rounded-[var(--r-sm)] font-mono text-[11px] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)]">
                      ¡Premium desbloqueado!
                    </span>
                  )}
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="font-mono tabular-nums text-3xl font-bold text-[var(--accent-primary)]">{referralCount}</span>
                  <span className="font-mono text-[13px] text-[var(--text-muted)] uppercase tracking-wider">Amigos suscritos ({Math.min(referralCount, 3)}/3)</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                  <div
                    className="h-full bg-[var(--accent-primary)] transition-all"
                    style={{ width: `${Math.min(100, Math.round((referralCount / 3) * 100))}%` }}
                  />
                </div>
                <div className="text-[13px] text-[var(--text-secondary)] leading-relaxed space-y-2.5">
                  <p className="m-0">Consigue que 3 compañeros se unan y obtendrás acceso premium sin anuncios.</p>
                  <div className="pt-1 space-y-2">
                    <label
                      htmlFor="referral-link-input"
                      className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] block"
                    >
                      Tu enlace exclusivo:
                    </label>
                    <input
                      id="referral-link-input"
                      type="text"
                      readOnly
                      value={getReferralUrl()}
                      onClick={(e) => (e.target as HTMLInputElement).select()}
                      className="w-full px-3 py-2 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[13px] font-mono text-[var(--text-primary)] select-all focus:outline-none"
                    />
                    {getReferralUrl() && (
                      <ReferralShareActions url={getReferralUrl()} isEnglish={isEnglish} />
                    )}
                  </div>
                </div>
              </div>

              <div className="sticky top-20">
                <AdBanner variant="sidebar" enableRefresh={true} />
              </div>
            </div>
          </div>
        )}
      </div>
      <StickyDesktopAd />
    </main>
  );
}

export default function MiPerfilPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-[var(--bg-canvas)] flex flex-col items-center justify-center py-16 gap-3">
          <div className="w-8 h-8 border-2 border-[var(--border-subtle)] border-t-[var(--accent-primary)] rounded-full animate-spin" />
          <p className="text-[13px] font-mono text-[var(--text-muted)]">Cargando...</p>
        </main>
      }
    >
      <MiPerfilContent />
    </Suspense>
  );
}
