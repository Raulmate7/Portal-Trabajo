'use client';

import { useState, useEffect, useRef, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import {
  generateCandidateLoginLink,
  updateSubscriberPreferences,
  getReferralStats,
  getReferralLink,
} from '@/app/actions';
import { isSafeStripeRedirectUrl } from '@/lib/urlSafety';
import { getSharedAuthState, resetSharedAuthState } from '@/lib/clientAuthState';
import { getSharedSavedJobs, invalidateSharedSavedJobs } from '@/lib/clientSavedJobs';
import { fetchJson } from '@/lib/fetchJson';
import { syncOneSignalNonPiiTags } from '@/lib/oneSignalTags';
import {
  ApplicationStatus,
  purgeCandidateBrowserStorage,
  readLocalSavedJobs,
  removeLocalSavedJob,
  syncLocalCandidateActionsToCloud,
  writeLocalSavedJobs,
} from '@/lib/savedJobsStorage';
import ProfileAuthGate from './components/ProfileAuthGate';
import type { BillingSubscriptionStatus } from './components/ProfileSidebar';
import { ActiveSessionInfo, SavedJob, SubscriberData } from './components/types';

const ProfileEmailPreferences = dynamic(() => import('./components/ProfileEmailPreferences'));
const ProfileAlertFilters = dynamic(() => import('./components/ProfileAlertFilters'));
const ProfileSavedJobs = dynamic(() => import('./components/ProfileSavedJobs'));
const ProfileSecurity = dynamic(() => import('./components/ProfileSecurity'));
const ProfileSidebar = dynamic(() => import('./components/ProfileSidebar'));

function MiPerfilContent() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const emailParam = searchParams.get('email') || '';
  const tokenParam = searchParams.get('token') || '';
  const verifiedParam = searchParams.get('verified');
  const confirmedParam = searchParams.get('confirmed');
  const lang: 'es' | 'en' = searchParams.get('lang') === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';
  const queryParam = isEnglish ? '?lang=en' : '';

  const [authMode, setAuthMode] = useState<'none' | 'session' | 'magic'>('none');
  const [authenticated, setAuthenticated] = useState(false);
  const [sessionToken, setSessionToken] = useState(tokenParam);
  const [emailInput, setEmailInput] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const magicHandledRef = useRef<string | null>(null);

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

  const [upgradeName, setUpgradeName] = useState('');
  const [upgradePassword, setUpgradePassword] = useState('');
  const [upgradeLoading, setUpgradeLoading] = useState(false);
  const [upgradeError, setUpgradeError] = useState('');

  const [savedJobs, setSavedJobs] = useState<SavedJob[]>([]);
  const [streakCount, setStreakCount] = useState(0);
  const [showAdminShortcut, setShowAdminShortcut] = useState(false);
  const [isPremium, setIsPremium] = useState(false);
  const [hasBillingPortal, setHasBillingPortal] = useState(false);
  const [billingStatus, setBillingStatus] = useState<BillingSubscriptionStatus | null>(null);
  const [billingPortalLoading, setBillingPortalLoading] = useState(false);
  const [billingPortalError, setBillingPortalError] = useState('');

  const [selectedTechs, setSelectedTechs] = useState<string[]>([]);
  const [customKeywordInput, setCustomKeywordInput] = useState('');
  const [remoteOnly, setRemoteOnly] = useState(false);
  const [frequency, setFrequency] = useState('weekly');
  const [operator, setOperator] = useState<'OR' | 'AND'>('OR');
  const [minSalaryPref, setMinSalaryPref] = useState<string>('');
  const [savedPrefsSnapshot, setSavedPrefsSnapshot] = useState<string | null>(null);
  const [previewCount, setPreviewCount] = useState<number | null>(null);
  const [saveLoading, setSaveLoading] = useState(false);
  const [profileSaveLoading, setProfileSaveLoading] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState('');
  const [saveError, setSaveError] = useState('');
  const [savedJobsError, setSavedJobsError] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showCurrPwd, setShowCurrPwd] = useState(false);
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showDeletePwd, setShowDeletePwd] = useState(false);
  const [passwordLoading, setPasswordLoading] = useState(false);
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

  useEffect(() => {
    if (isEnglish) {
      document.title = 'My Profile | Portal Trabajo IT';
    }
  }, [isEnglish]);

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
    const cleanTechs = kws.filter((k) => k && k !== 'todas');
    const cleanOp = op;
    const cleanFreq = sub.frequency || 'weekly';
    const cleanRemote = (sub.location_pref || '').toLowerCase().includes('remoto');
    const cleanMinSal = sub.min_salary_pref ? String(sub.min_salary_pref) : '';
    setSelectedTechs(cleanTechs);
    setOperator(cleanOp);
    setFrequency(cleanFreq);
    setRemoteOnly(cleanRemote);
    setMinSalaryPref(cleanMinSal);
    setSavedPrefsSnapshot(
      JSON.stringify({
        techs: [...cleanTechs].sort(),
        op: cleanOp,
        freq: cleanFreq,
        remote: cleanRemote,
        minSal: cleanMinSal,
      })
    );
  };

  const currentPrefsSnapshot = JSON.stringify({
    techs: [...selectedTechs].sort(),
    op: operator,
    freq: frequency,
    remote: remoteOnly,
    minSal: minSalaryPref,
  });
  const hasUnsavedPrefChanges =
    savedPrefsSnapshot !== null && savedPrefsSnapshot !== currentPrefsSnapshot;

  useEffect(() => {
    if (verifiedParam === 'true' && typeof window !== 'undefined') {
      resetSharedAuthState();
      const url = new URL(window.location.href);
      url.searchParams.delete('verified');
      window.history.replaceState({}, '', url.pathname + (url.search ? url.search : ''));
    }
  }, [verifiedParam]);

  useEffect(() => {
    if (!authenticated || (authMode !== 'session' && authMode !== 'magic')) return;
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
  }, [authenticated, authMode, selectedTechs, remoteOnly, operator, minSalaryPref]);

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

  useEffect(() => {
    const handleAuthChanged = () => {
      const latestLocal = readLocalSavedJobs().map((j) => ({
        id: j.id,
        title: j.title || 'Oferta IT guardada',
        company: j.company || 'Empresa IT',
        location: j.location || 'España',
        salary: j.salary || null,
      }));
      loadSessionProfile(latestLocal, true);
    };
    window.addEventListener('auth_state_changed', handleAuthChanged);
    return () => window.removeEventListener('auth_state_changed', handleAuthChanged);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function loadSessionProfile(localSaved: SavedJob[], forceRefresh = false) {
    setLoadingData(true);
    setSavedJobsError('');
    setErrorMsg('');
    try {
      const authState = await getSharedAuthState(forceRefresh);
      if (authState.transientError && !authState.authenticated) {
        setErrorMsg(
          authState.error ||
            'No pudimos comprobar tu sesión en el servidor. Inténtalo de nuevo en unos segundos.'
        );
        return;
      }
      if (authState.authenticated && authState.user) {
        setShowAdminShortcut(Boolean(authState.showAdminShortcut));
        setAuthMode('session');
        setAuthenticated(true);
        const uuidStr = String(authState.user.uuid || '');
        setUserUuid(uuidStr);
        try {
          if (uuidStr && localStorage.getItem(`portal_onboarding_dismissed:${uuidStr}`) === '1') {
            setChecklistDismissed(true);
          }
        } catch {}
        setFullName(authState.user.fullName || '');
        setUserRole(authState.user.role || 'candidate');
        setEmailVerified(Boolean(authState.user.emailVerified));
        setEmailNotificationsEnabled(Boolean(authState.user.emailNotificationsEnabled));
        setEmailConsentUpdatedAt(authState.user.emailConsentUpdatedAt || null);
        setIsPremium(Boolean(authState.user.isPremium));
        setHasBillingPortal(Boolean(authState.user.hasBillingPortal));

        if (authState.user.isPremium || authState.user.hasBillingPortal) {
          fetch('/api/auth/billing-portal', { cache: 'no-store' })
            .then((br) => (br.ok ? br.json() : null))
            .then((bd) => {
              if (bd && typeof bd.status === 'string') {
                setBillingStatus(bd);
              }
            })
            .catch(() => {});
        }

        fetch('/api/streak', { cache: 'no-store' })
          .then((sr) => (sr.ok ? sr.json() : null))
          .then((sd) => {
            if (typeof sd?.count === 'number' && sd.count > 0) {
              setStreakCount((prev) => Math.max(prev, sd.count));
            }
          })
          .catch(() => {});

        fetchJson<{ success?: boolean; sessions?: ActiveSessionInfo[] }>('/api/auth/sessions', {
          cache: 'no-store',
        }).then((sr) => {
          if (sr.ok && sr.data?.success && Array.isArray(sr.data.sessions)) {
            setActiveSessions(sr.data.sessions);
          }
        });

        const prefs = authState.preferences;
        const sub: SubscriberData = {
          email: authState.user.email,
          tech_keywords: prefs?.tech_keywords || '',
          location_pref: prefs?.location_pref || 'Remoto/España',
          frequency: prefs?.frequency || 'weekly',
          tech_keywords_json: prefs?.tech_keywords_json || null,
          min_salary_pref: prefs?.min_salary_pref ?? null,
        };
        setSubData(sub);
        parseTechPrefs(sub);
        setReferralCount(Number(prefs?.referrals_count || 0));

        try {
          const encLink = await getReferralLink(authState.user.email);
          if (encLink) setReferralLink(encLink);
        } catch {}

        try {
          await syncLocalCandidateActionsToCloud(authState.savedJobIds);
          const cloudRes = await getSharedSavedJobs(forceRefresh);
          if (!cloudRes.ok) {
            setSavedJobsError(
              cloudRes.error || 'No pudimos cargar tus ofertas guardadas desde el servidor.'
            );
          } else if (cloudRes.data?.success && Array.isArray(cloudRes.data.savedJobs)) {
            const cloudJobs: SavedJob[] = cloudRes.data.savedJobs
              .filter((r: any) => r.title)
              .map((r: any) => ({
                id: r.job_id,
                title: r.title_es || r.title,
                company: r.company || 'Empresa IT',
                location: r.location || 'Remoto',
                salary: r.salary || null,
                applicationStatus: (r.applicationStatus || r.application_status || 'saved') as ApplicationStatus,
                personalNote: typeof r.personalNote === 'string' ? r.personalNote : (typeof r.personal_note === 'string' ? r.personal_note : ''),
                isExpired: Boolean(r.isExpired),
                daysRemaining: typeof r.daysRemaining === 'number' ? r.daysRemaining : null,
              }));
            const mergedMap = new Map<string, SavedJob>();
            for (const j of cloudJobs) mergedMap.set(String(j.id), j);
            for (const j of localSaved) {
              if (!mergedMap.has(String(j.id))) mergedMap.set(String(j.id), j);
            }
            setSavedJobs(Array.from(mergedMap.values()));
          } else {
            setSavedJobsError('Respuesta inesperada al cargar tus ofertas guardadas.');
          }
        } catch {
          setSavedJobsError('Error de conexión al cargar tus ofertas guardadas.');
        }
      } else {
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
      const res = await fetchJson<{ success?: boolean; error?: string }>('/api/auth/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: trimmed }),
      });
      if (res.ok && res.data?.success) {
        resetSharedAuthState({ broadcast: true, dispatchLocal: true });
        setSaveSuccess(isEnglish ? 'Profile name updated.' : 'Nombre actualizado correctamente.');
        setTimeout(() => setSaveSuccess(''), 4000);
      } else {
        setSaveError(res.error || res.data?.error || 'No se pudo actualizar el nombre.');
      }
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
        const res = await fetchJson<{
          success?: boolean;
          emailNotificationsEnabled?: boolean;
          error?: string;
        }>('/api/auth/me', {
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
        const data = res.data;
        if (res.ok && data?.success) {
          setEmailNotificationsEnabled(Boolean(data.emailNotificationsEnabled));
          if (nextEmailOpt !== undefined) {
            setEmailConsentUpdatedAt(new Date().toISOString());
          }
          setSavedPrefsSnapshot(currentPrefsSnapshot);
          resetSharedAuthState({ broadcast: true, dispatchLocal: true });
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
          setSaveError(res.error || data?.error || 'Error al guardar las preferencias.');
        }
      } else {
        const res = await updateSubscriberPreferences(
          subData.email,
          sessionToken,
          techKeywords,
          locationPref,
          frequency,
          techKeywordsJson,
          Number.isFinite(parsedMinSalary as number) ? parsedMinSalary : null
        );
        if (res.success) {
          if (res.sessionToken) setSessionToken(res.sessionToken);
          setSavedPrefsSnapshot(currentPrefsSnapshot);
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
    if (passwordLoading) return;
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
    setPasswordLoading(true);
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
        // R3-M02-027: Recargar sesiones activas tras revocar las demás sesiones
        fetch('/api/auth/sessions', { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            if (d?.success && Array.isArray(d.sessions)) {
              setActiveSessions(d.sessions);
            }
          })
          .catch(() => {});
      } else {
        setPasswordErr(data.error || 'No se pudo cambiar la contraseña.');
      }
    } catch {
      setPasswordErr('Error de red.');
    } finally {
      setPasswordLoading(false);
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
      resetSharedAuthState({ broadcast: true, dispatchLocal: true });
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
        resetSharedAuthState({ broadcast: true, dispatchLocal: true });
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
    const prevLocalSnapshot = readLocalSavedJobs();
    setSaveError('');
    setSavedJobs((prev) => prev.filter((j) => String(j.id) !== idStr));
    if (authMode === 'session') {
      const res = await fetchJson(`/api/auth/saved-jobs?jobId=${encodeURIComponent(idStr)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        setSavedJobs(previousList);
        writeLocalSavedJobs(prevLocalSnapshot);
        setSaveError(res.error || 'No se pudo eliminar la oferta de tu cuenta.');
        return;
      }
      invalidateSharedSavedJobs();
    }
    removeLocalSavedJob(idStr);
  };

  const handleLogout = async () => {
    if (authMode === 'session') {
      await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    } else {
      await fetch('/api/auth/magic-session', { method: 'DELETE' }).catch(() => {});
    }
    purgeCandidateBrowserStorage();
    resetSharedAuthState({ broadcast: true, dispatchLocal: true });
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
              className="ui-card ui-card-interactive ui-btn-press min-h-[44px] px-4 py-2 rounded-lg text-[13px] font-medium text-[var(--text-primary)] cursor-pointer whitespace-nowrap"
            >
              {isEnglish ? 'Sign out' : 'Cerrar sesión'}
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
          <ProfileAuthGate
            lang={lang}
            isEnglish={isEnglish}
            queryParam={queryParam}
            emailInput={emailInput}
            setEmailInput={setEmailInput}
            authLoading={authLoading}
            statusMsg={statusMsg}
            onMagicLoginSubmit={handleLoginRequest}
            onMagicTurnstileChange={setMagicTurnstileToken}
            magicTurnstileReset={magicTurnstileReset}
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 space-y-6">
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
                        className="text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)] underline min-h-[36px] px-2 cursor-pointer whitespace-nowrap shrink-0 self-start"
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

              {authMode === 'session' && (
                <ProfileEmailPreferences
                  isEnglish={isEnglish}
                  emailVerified={emailVerified}
                  resendingVerif={resendingVerif}
                  verifMsg={verifMsg}
                  onResendVerification={handleResendVerification}
                  fullName={fullName}
                  setFullName={setFullName}
                  userRole={userRole}
                  profileSaveLoading={profileSaveLoading}
                  onSaveFullName={handleSaveFullName}
                  emailNotificationsEnabled={emailNotificationsEnabled}
                  emailConsentUpdatedAt={emailConsentUpdatedAt}
                  saveLoading={saveLoading}
                  onToggleEmailOpt={(checked) => handleSavePreferences(checked)}
                />
              )}

              {(authMode === 'session' || authMode === 'magic') && (
                <ProfileAlertFilters
                  isEnglish={isEnglish}
                  selectedTechs={selectedTechs}
                  setSelectedTechs={setSelectedTechs}
                  customKeywordInput={customKeywordInput}
                  setCustomKeywordInput={setCustomKeywordInput}
                  operator={operator}
                  setOperator={setOperator}
                  frequency={frequency}
                  setFrequency={setFrequency}
                  minSalaryPref={minSalaryPref}
                  setMinSalaryPref={setMinSalaryPref}
                  remoteOnly={remoteOnly}
                  setRemoteOnly={setRemoteOnly}
                  previewCount={previewCount}
                  saveLoading={saveLoading}
                  hasUnsavedChanges={hasUnsavedPrefChanges}
                  disabledNote={
                    authMode === 'session' && (!emailVerified || !emailNotificationsEnabled)
                      ? isEnglish
                        ? 'Your filters will be saved now and applied once you verify your email and enable alerts.'
                        : 'Se aplicarán cuando verifiques tu email y actives las alertas.'
                      : undefined
                  }
                  onSavePreferences={() => handleSavePreferences()}
                />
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

              <ProfileSavedJobs
                isEnglish={isEnglish}
                queryParam={queryParam}
                authMode={authMode}
                savedJobs={savedJobs}
                setSavedJobs={setSavedJobs}
                onRemoveSavedJob={handleRemoveSavedJob}
                loadError={savedJobsError}
                onRetry={() => loadSessionProfile(savedJobs, true)}
              />

              {authMode === 'session' && (
                <ProfileSecurity
                  isEnglish={isEnglish}
                  activeSessions={activeSessions}
                  sessionsLoading={sessionsLoading}
                  onRevokeSessions={handleRevokeSessions}
                  currentPassword={currentPassword}
                  setCurrentPassword={setCurrentPassword}
                  newPassword={newPassword}
                  setNewPassword={setNewPassword}
                  showCurrPwd={showCurrPwd}
                  setShowCurrPwd={setShowCurrPwd}
                  showNewPwd={showNewPwd}
                  setShowNewPwd={setShowNewPwd}
                  onChangePassword={handleChangePassword}
                  passwordLoading={passwordLoading}
                  passwordMsg={passwordMsg}
                  passwordErr={passwordErr}
                  deletePassword={deletePassword}
                  setDeletePassword={setDeletePassword}
                  showDeletePwd={showDeletePwd}
                  setShowDeletePwd={setShowDeletePwd}
                  confirmDeleteOpen={confirmDeleteOpen}
                  setConfirmDeleteOpen={setConfirmDeleteOpen}
                  deleteLoading={deleteLoading}
                  deleteError={deleteError}
                  setDeleteError={setDeleteError}
                  onDeleteAccount={handleDeleteAccount}
                />
              )}
            </div>

            <ProfileSidebar
              isEnglish={isEnglish}
              showAdminShortcut={showAdminShortcut}
              authMode={authMode}
              isPremium={isPremium}
              hasBillingPortal={hasBillingPortal}
              billingStatus={billingStatus}
              billingPortalLoading={billingPortalLoading}
              billingPortalError={billingPortalError}
              onOpenBillingPortal={handleOpenBillingPortal}
              streakCount={streakCount}
              referralCount={referralCount}
              referralUrl={getReferralUrl()}
            />
          </div>
        )}
      </div>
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
