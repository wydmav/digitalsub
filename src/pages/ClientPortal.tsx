import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import { ArrowRight, LogOut, ShieldCheck } from 'lucide-react';
import { BrandMark } from '../components/BrandMark.tsx';
import { MasterAgreementReader } from '../components/MasterAgreementReader.tsx';
import { PrintableAgreementModal } from '../components/PrintableAgreementModal.tsx';
import { ClientInstallationHandover } from '../components/client/ClientInstallationHandover.tsx';
import { PartAApplicationForm } from '../components/client/PartAApplicationForm.tsx';
import { SiteOrderBuilder } from '../components/client/SiteOrderBuilder.tsx';
import { clientApi, getClientToken, setClientToken } from '../lib/api.ts';
import { firebaseAuth, googleAuthProvider } from '../lib/firebase.ts';
import { TCONNECT_ENTITY, formatMaloti } from '../shared/agreementContent.ts';
import type {
  InstallationReportRecord,
  MasterApplicationRecord,
  RateCardConfigData,
  SiteOrderRecord,
} from '../shared/types.ts';

interface ClientUser {
  id: number;
  email: string;
  firstName: string;
  lastName: string;
  phoneE164: string | null;
}

interface ClientPortalProps {
  onNavigateAdmin: () => void;
}

type WorkspaceTab = 'application' | 'sites' | 'schedule3' | 'handover' | 'terms';

const TAB_TO_PATH: Record<WorkspaceTab, string> = {
  application: '/portal/application',
  sites: '/portal/sites',
  schedule3: '/portal/register',
  handover: '/portal/handover',
  terms: '/portal/terms',
};

function parseTabFromPath(pathname: string): WorkspaceTab | null {
  switch (pathname) {
    case '/portal':
    case '/portal/application':
      return 'application';
    case '/portal/sites':
      return 'sites';
    case '/portal/register':
      return 'schedule3';
    case '/portal/handover':
      return 'handover';
    case '/portal/terms':
      return 'terms';
    default:
      return null;
  }
}

function formatGoogleAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Google Sign-In window was closed before completing sign-in.';
    case 'auth/unauthorized-domain':
      return `Google Sign-In is not yet authorised for "${window.location.hostname}". Add this domain in Firebase Console → Authentication → Settings → Authorized domains.`;
    case 'auth/operation-not-allowed':
      return 'Google Sign-In provider is disabled in Firebase Authentication settings.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Google Sign-In. Check your connection or Content-Security-Policy settings.';
    default:
      return err instanceof Error ? err.message : 'Google Sign-In could not be completed.';
  }
}

export const ClientPortal: React.FC<ClientPortalProps> = ({ onNavigateAdmin }) => {
  const [user, setUser] = useState<ClientUser | null>(null);
  const [authMode, setAuthMode] = useState<'login' | 'register'>(() =>
    window.location.pathname.startsWith('/portal') ? 'login' : 'register'
  );
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(() =>
    window.location.pathname.startsWith('/portal')
      ? 'Please sign in to access your T-Connect client portal.'
      : null
  );
  const [authLoading, setAuthLoading] = useState(false);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>(
    () => parseTabFromPath(window.location.pathname) ?? 'application'
  );
  const pendingTabRef = useRef<WorkspaceTab>(
    parseTabFromPath(window.location.pathname) ?? 'application'
  );
  const [rateCard, setRateCard] = useState<RateCardConfigData | null>(null);
  const [application, setApplication] = useState<MasterApplicationRecord | null>(null);
  const [siteOrders, setSiteOrders] = useState<SiteOrderRecord[]>([]);
  const [reports, setReports] = useState<InstallationReportRecord[]>([]);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [showPrintModal, setShowPrintModal] = useState(false);

  useEffect(() => {
    clientApi
      .get<RateCardConfigData>('/rate-card')
      .then(setRateCard)
      .catch(() => {});
  }, []);

  // If user landed directly on /portal/* while unauthenticated, strip URL back to /
  useEffect(() => {
    if (!getClientToken() && window.location.pathname.startsWith('/portal')) {
      window.history.replaceState({ loggedOut: true }, '', '/');
    }
  }, []);

  const loadWorkspace = useCallback(async () => {
    setLoadingWorkspace(true);
    setWorkspaceError(null);
    try {
      const [appData, ordersData, reportsData, rateCardData] = await Promise.all([
        clientApi.get<MasterApplicationRecord>('/application'),
        clientApi.get<SiteOrderRecord[]>('/site-orders'),
        clientApi.get<InstallationReportRecord[]>('/installation-reports'),
        clientApi.get<RateCardConfigData>('/rate-card'),
      ]);
      setApplication(appData);
      setSiteOrders(ordersData);
      setReports(reportsData);
      setRateCard(rateCardData);
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Unable to load your portal data.');
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  useEffect(() => {
    if (user) {
      loadWorkspace();
    }
  }, [user, loadWorkspace]);

  const completeClientLogin = useCallback((token: string, loggedInUser: ClientUser) => {
    setClientToken(token);
    setAuthError(null);
    setAuthNotice(null);
    const targetTab = pendingTabRef.current || 'application';
    setActiveTab(targetTab);
    setUser(loggedInUser);
    const targetPath = TAB_TO_PATH[targetTab];
    window.history.pushState({ tab: targetTab, auth: true }, '', targetPath);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigateTab = useCallback((nextTab: WorkspaceTab) => {
    setActiveTab(nextTab);
    pendingTabRef.current = nextTab;
    const nextPath = TAB_TO_PATH[nextTab];
    if (window.location.pathname !== nextPath) {
      window.history.pushState({ tab: nextTab, auth: true }, '', nextPath);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const exchangeFirebaseIdToken = useCallback(
    async (idToken: string) => {
      const res = await clientApi.post<{ token: string; user: ClientUser }>('/auth/google', {
        idToken,
      });
      // Immediately clear transient Firebase browser persistence so logout cannot auto-re-authenticate
      try {
        await firebaseSignOut(firebaseAuth);
      } catch {
        // Ignore transient cleanup failure
      }
      completeClientLogin(res.token, res.user);
    },
    [completeClientLogin]
  );

  // Handle Google Sign-In redirect fallback if popup was blocked by browser
  useEffect(() => {
    let active = true;
    getRedirectResult(firebaseAuth)
      .then(async (result) => {
        if (!active || !result?.user) return;
        setAuthLoading(true);
        setAuthError(null);
        try {
          const idToken = await result.user.getIdToken();
          await exchangeFirebaseIdToken(idToken);
        } catch (err) {
          setClientToken(null);
          setAuthError(formatGoogleAuthError(err));
        } finally {
          if (active) setAuthLoading(false);
        }
      })
      .catch((err) => {
        if (active && err) {
          setAuthError(formatGoogleAuthError(err));
        }
      });
    return () => {
      active = false;
    };
  }, [exchangeFirebaseIdToken]);

  // Browser Back/Forward navigation + strict post-logout Back-button re-login guard
  useEffect(() => {
    const enforceLoggedOutState = () => {
      setClientToken(null);
      setUser(null);
      setApplication(null);
      setSiteOrders([]);
      setReports([]);
      setShowPrintModal(false);
      setAuthMode('login');
      setAuthNotice('You have signed out. Please sign in again to access your portal.');
      if (window.location.pathname.startsWith('/portal')) {
        window.history.replaceState({ loggedOut: true }, '', '/');
      }
    };

    const onPopState = () => {
      const path = window.location.pathname;
      if (path.startsWith('/admin')) return;

      const hasSession = Boolean(user && getClientToken());
      if (!hasSession) {
        if (path.startsWith('/portal')) {
          enforceLoggedOutState();
        }
        return;
      }

      const matchedTab = parseTabFromPath(path);
      if (matchedTab) {
        setActiveTab(matchedTab);
        pendingTabRef.current = matchedTab;
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        // User pressed Back past the first portal tab while still signed in — keep them safely on Application
        setActiveTab('application');
        pendingTabRef.current = 'application';
        window.history.replaceState({ tab: 'application', auth: true }, '', TAB_TO_PATH.application);
      }
    };

    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted && !getClientToken()) {
        enforceLoggedOutState();
      }
    };

    window.addEventListener('popstate', onPopState);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [user]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthNotice(null);
    if (password !== confirmPassword) {
      setAuthError('Passwords do not match.');
      return;
    }
    setAuthLoading(true);
    try {
      const res = await clientApi.post<{ token: string; user: ClientUser }>('/auth/register', {
        firstName,
        lastName,
        email,
        phone,
        password,
      });
      setPassword('');
      setConfirmPassword('');
      completeClientLogin(res.token, res.user);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthNotice(null);
    setAuthLoading(true);
    try {
      const res = await clientApi.post<{ token: string; user: ClientUser }>('/auth/login', {
        identifier,
        password,
      });
      setPassword('');
      completeClientLogin(res.token, res.user);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setAuthNotice(null);
    setAuthLoading(true);
    try {
      const result = await signInWithPopup(firebaseAuth, googleAuthProvider);
      const idToken = await result.user.getIdToken();
      await exchangeFirebaseIdToken(idToken);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-blocked' || code === 'auth/cancelled-popup-request') {
        try {
          await signInWithRedirect(firebaseAuth, googleAuthProvider);
          return;
        } catch (redirectErr) {
          setClientToken(null);
          setAuthError(formatGoogleAuthError(redirectErr));
        }
      } else {
        setClientToken(null);
        setAuthError(formatGoogleAuthError(err));
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    setClientToken(null);
    setUser(null);
    setApplication(null);
    setSiteOrders([]);
    setReports([]);
    setShowPrintModal(false);
    pendingTabRef.current = 'application';
    setActiveTab('application');
    setAuthMode('login');
    setAuthError(null);
    setAuthNotice('You have signed out. Please sign in again to access your portal.');
    try {
      await firebaseSignOut(firebaseAuth);
    } catch {
      // Ignore if signed in via email/phone session
    }
    // Replace current protected URL and push a fresh logged-out guard entry so clicking Back stays on Sign In
    window.history.replaceState({ loggedOut: true }, '', '/');
    window.history.pushState({ loggedOut: true }, '', '/');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // -------------------------------------------------------------------------
  // Unauthenticated Landing & Client Onboarding Entry (Apple Minimalist White)
  // -------------------------------------------------------------------------
  if (!user) {
    return (
      <div className="min-h-screen flex flex-col bg-white text-[#1D1D1F]">
        {/* Strict 3-Zone Top Bar Contract */}
        <header className="sticky top-0 z-40 border-b border-[#E5E5EA] bg-white/90 backdrop-blur-md">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-6">
            <BrandMark />
            <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#6E6E73]" aria-label="Primary">
              <a href="#plans" className="hover:text-[#1D1D1F] transition-colors whitespace-nowrap shrink-0">
                Plans
              </a>
              <a href="#workflow" className="hover:text-[#1D1D1F] transition-colors whitespace-nowrap shrink-0">
                How It Works
              </a>
              <button
                type="button"
                onClick={onNavigateAdmin}
                className="hover:text-[#1D1D1F] transition-colors whitespace-nowrap shrink-0"
              >
                Staff Portal
              </button>
            </nav>
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                document.getElementById('client-auth-card')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="tc-btn-primary text-xs py-2 px-4"
            >
              Sign In
            </button>
          </div>
        </header>

        {/* Hero Split */}
        <main className="flex-1">
          <section className="mx-auto max-w-6xl px-6 pt-14 pb-20 lg:pt-20 lg:pb-24">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-14 items-start">
              {/* Left Narrative Column */}
              <div className="lg:col-span-7 space-y-7 pt-2">
                <p className="text-xs font-medium text-[#6E6E73]">
                  Authorised Starlink Business Reseller · Lesotho Communications Authority Licence {TCONNECT_ENTITY.licenceNo}
                </p>
                <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight leading-[1.08] text-[#1D1D1F]">
                  Enterprise satellite connectivity, onboarded with precision.
                </h1>
                <p className="max-w-xl text-base sm:text-lg leading-relaxed text-[#6E6E73]">
                  Complete your T-Connect Master Subscriber Agreement once, manage authorised signatories, order
                  additional branches with automatic volume discounts, and counter-sign handover reports online.
                </p>

                <div className="grid grid-cols-3 gap-6 border-t border-[#E5E5EA] pt-7 max-w-xl">
                  <div>
                    <p className="font-mono text-2xl font-semibold tabular-nums text-[#1D1D1F]">99.0%</p>
                    <p className="mt-1 text-xs text-[#6E6E73]">Per-site monthly SLA target</p>
                  </div>
                  <div>
                    <p className="font-mono text-2xl font-semibold tabular-nums text-[#1D1D1F]">30 min</p>
                    <p className="mt-1 text-xs text-[#6E6E73]">Critical P1 initial response</p>
                  </div>
                  <div>
                    <p className="font-mono text-2xl font-semibold tabular-nums text-[#1D1D1F]">Up to 10%</p>
                    <p className="mt-1 text-xs text-[#6E6E73]">Multi-site volume discounts</p>
                  </div>
                </div>
              </div>

              {/* Right Auth Card */}
              <div id="client-auth-card" className="lg:col-span-5 rounded-2xl border border-[#D2D2D7] bg-[#F5F5F7] p-6 sm:p-7 space-y-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg font-semibold text-[#1D1D1F]">Client Portal Access</h2>
                  <div className="inline-flex rounded-lg border border-[#D2D2D7] bg-white p-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode('register');
                        setAuthError(null);
                      }}
                      className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                        authMode === 'register' ? 'bg-[#1D1D1F] text-white' : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                      }`}
                    >
                      Register
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode('login');
                        setAuthError(null);
                      }}
                      className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                        authMode === 'login' ? 'bg-[#1D1D1F] text-white' : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                      }`}
                    >
                      Sign In
                    </button>
                  </div>
                </div>

                {authNotice && !authError && (
                  <div role="status" className="rounded-lg border border-[#D2D2D7] bg-white px-3.5 py-2.5 text-xs text-[#424245]">
                    {authNotice}
                  </div>
                )}

                {authError && (
                  <div role="alert" className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#B91C1C]">
                    {authError}
                  </div>
                )}

                {authMode === 'register' ? (
                  <form onSubmit={handleRegister} className="space-y-3.5">
                    <div className="grid grid-cols-2 gap-3">
                      <input
                        required
                        value={firstName}
                        onChange={(e) => setFirstName(e.target.value)}
                        placeholder="First name"
                        autoComplete="given-name"
                        className="tc-input"
                      />
                      <input
                        required
                        value={lastName}
                        onChange={(e) => setLastName(e.target.value)}
                        placeholder="Last name"
                        autoComplete="family-name"
                        className="tc-input"
                      />
                    </div>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Work email address"
                      autoComplete="email"
                      className="tc-input"
                    />
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="Lesotho phone (optional, e.g. 5XXXXXXX)"
                      className="tc-input font-mono"
                    />
                    <div className="grid grid-cols-2 gap-3">
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Password (8+ chars)"
                        autoComplete="new-password"
                        className="tc-input"
                      />
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Confirm password"
                        autoComplete="new-password"
                        className="tc-input"
                      />
                    </div>
                    <button type="submit" disabled={authLoading} className="tc-btn-primary w-full py-2.5">
                      {authLoading ? 'Creating account…' : 'Start Application'}
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleLogin} className="space-y-3.5">
                    <input
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="Work email or Lesotho phone (5XXXXXXX)"
                      autoComplete="username"
                      className="tc-input"
                    />
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Password"
                      autoComplete="current-password"
                      className="tc-input"
                    />
                    <button type="submit" disabled={authLoading} className="tc-btn-primary w-full py-2.5">
                      {authLoading ? 'Signing in…' : 'Continue to Portal'}
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </form>
                )}

                <div className="relative py-1">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-[#D2D2D7]" />
                  </div>
                  <div className="relative flex justify-center text-xs">
                    <span className="bg-[#F5F5F7] px-2.5 text-[#6E6E73]">or continue with</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={authLoading}
                  className="tc-btn-secondary w-full py-2.5 text-sm"
                >
                  Sign in with Google
                </button>

                <p className="text-[11px] leading-relaxed text-[#6E6E73] text-center">
                  All submissions are protected with isolated client storage and governed by the Data Protection Act, 2011 of Lesotho.
                </p>
              </div>
            </div>
          </section>

          {/* Plans Overview (Schedule 1) */}
          {rateCard && (
            <section id="plans" className="border-t border-[#E5E5EA] bg-[#F5F5F7] py-16">
              <div className="mx-auto max-w-6xl px-6 space-y-8">
                <div className="max-w-2xl">
                  <p className="text-xs font-medium text-[#6E6E73]">Schedule 1 · Rate Card v{rateCard.version}</p>
                  <h2 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-[#1D1D1F]">
                    Starlink Priority plans built for Lesotho enterprises.
                  </h2>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  {rateCard.plans.map((plan) => (
                    <div
                      key={plan.code}
                      className="rounded-2xl border border-[#E5E5EA] bg-white p-6 flex flex-col justify-between space-y-5"
                    >
                      <div>
                        <h3 className="text-lg font-semibold text-[#1D1D1F]">{plan.name}</h3>
                        <p className="mt-1 text-sm text-[#6E6E73]">{plan.audience}</p>
                      </div>
                      <div className="border-t border-[#E5E5EA] pt-4 space-y-1">
                        <p className="font-mono text-2xl font-semibold tabular-nums text-[#1D1D1F]">
                          {plan.isCustom ? 'Custom' : formatMaloti(plan.monthlyFeeExclVat)}
                          {!plan.isCustom && (
                            <span className="text-xs font-normal text-[#6E6E73]">
                              {plan.code === 'Mobility' ? ' / 30 days excl. VAT' : ' / mo excl. VAT'}
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-[#424245]">Fair usage: {plan.fairUsageThreshold}</p>
                        {plan.pricingNote && (
                          <p className="text-xs font-medium text-[#EA580C] pt-0.5">{plan.pricingNote}</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          )}

          {/* 3-Step Workflow Strip */}
          <section id="workflow" className="border-t border-[#E5E5EA] bg-white py-16">
            <div className="mx-auto max-w-6xl px-6 space-y-8">
              <h2 className="text-2xl font-semibold tracking-tight text-[#1D1D1F]">
                From Master Agreement to live connectivity in three steps.
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                <div className="space-y-2">
                  <span className="font-mono text-xs font-semibold text-[#EA580C]">01</span>
                  <h3 className="text-base font-semibold text-[#1D1D1F]">Complete Part A Once</h3>
                  <p className="text-sm leading-relaxed text-[#6E6E73]">
                    Register your legal entity, authorised Site Order signatories, debit order authority, and private KYC documents.
                  </p>
                </div>
                <div className="space-y-2">
                  <span className="font-mono text-xs font-semibold text-[#EA580C]">02</span>
                  <h3 className="text-base font-semibold text-[#1D1D1F]">Add Sites via Annexure A</h3>
                  <p className="text-sm leading-relaxed text-[#6E6E73]">
                    Order connectivity for one headquarters or dozens of branches with automatic multi-site volume discounts.
                  </p>
                </div>
                <div className="space-y-2">
                  <span className="font-mono text-xs font-semibold text-[#EA580C]">03</span>
                  <h3 className="text-base font-semibold text-[#1D1D1F]">Verify &amp; Sign Handover</h3>
                  <p className="text-sm leading-relaxed text-[#6E6E73]">
                    Inspect speed tests, Wi-Fi coverage dBm readings, and installation photos in Schedule 4 before signing acceptance.
                  </p>
                </div>
              </div>
            </div>
          </section>
        </main>

        {/* Quiet Editorial Footer */}
        <footer className="border-t border-[#E5E5EA] bg-[#FAFAFA]">
          <div className="mx-auto max-w-6xl px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#6E6E73]">
            <div>
              <p className="font-medium text-[#1D1D1F]">
                {TCONNECT_ENTITY.legalName} t/a {TCONNECT_ENTITY.tradingAs}
              </p>
              <p className="mt-0.5">{TCONNECT_ENTITY.address}</p>
            </div>
            <div className="flex flex-wrap items-center gap-5">
              <a href={`mailto:${TCONNECT_ENTITY.salesEmail}`} className="hover:text-[#1D1D1F] transition-colors">
                {TCONNECT_ENTITY.salesEmail}
              </a>
              <button
                type="button"
                onClick={onNavigateAdmin}
                className="inline-flex items-center gap-1 hover:text-[#1D1D1F] transition-colors"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Staff Admin
              </button>
            </div>
          </div>
        </footer>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // Authenticated Client Workspace
  // -------------------------------------------------------------------------
  return (
    <div className="min-h-screen flex flex-col bg-white text-[#1D1D1F]">
      {/* Clean 3-Zone Top Bar */}
      <header className="sticky top-0 z-40 border-b border-[#E5E5EA] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-6">
          <BrandMark />

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#6E6E73]" aria-label="Workspace">
            {(
              [
                { id: 'application', label: 'Application' },
                { id: 'sites', label: 'Site Orders' },
                { id: 'schedule3', label: 'Sites Register' },
                { id: 'handover', label: 'Handover' },
                { id: 'terms', label: 'Terms & SLA' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTab(item.id)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === item.id
                    ? 'text-[#1D1D1F] border-b-2 border-[#EA580C]'
                    : 'hover:text-[#1D1D1F]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <button type="button" onClick={handleSignOut} className="tc-btn-secondary text-xs py-2 px-3.5">
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>

        {/* Mobile Tab Strip */}
        <div className="flex md:hidden overflow-x-auto border-t border-[#E5E5EA] px-4 py-2 gap-2">
          {(
            [
              { id: 'application', label: 'Part A' },
              { id: 'sites', label: 'Site Orders' },
              { id: 'schedule3', label: 'Schedule 3' },
              { id: 'handover', label: 'Schedule 4' },
              { id: 'terms', label: 'Terms' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateTab(item.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                activeTab === item.id ? 'bg-[#1D1D1F] text-white' : 'bg-[#F5F5F7] text-[#6E6E73]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-6xl px-6 py-10">
        {workspaceError && (
          <div role="alert" className="mb-6 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]">
            {workspaceError}
          </div>
        )}

        {loadingWorkspace || !application ? (
          <div className="space-y-4 py-10">
            <div className="h-7 w-64 rounded-lg bg-[#F5F5F7] animate-pulse" />
            <div className="h-40 w-full rounded-xl bg-[#F5F5F7] animate-pulse" />
            <div className="h-40 w-full rounded-xl bg-[#F5F5F7] animate-pulse" />
          </div>
        ) : (
          <>
            {/* Keep Part A and Site Orders mounted across tab switches so unsaved edits are never lost */}
            <div className={activeTab === 'application' ? 'block' : 'hidden'}>
              <PartAApplicationForm
                application={application}
                onUpdated={setApplication}
                onOpenPrint={() => setShowPrintModal(true)}
                onOpenTerms={() => navigateTab('terms')}
              />
            </div>

            <div className={activeTab === 'sites' ? 'block' : 'hidden'}>
              <SiteOrderBuilder
                application={application}
                rateCard={rateCard}
                siteOrders={siteOrders}
                onOrderCreated={(order) => setSiteOrders((prev) => [order, ...prev])}
              />
            </div>

            {activeTab === 'schedule3' && (
              <div className="space-y-6">
                <div className="border-b border-[#E5E5EA] pb-5">
                  <p className="text-xs text-[#6E6E73]">Schedule 3 · Live Register of Sites on Your Account</p>
                  <h1 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-[#1D1D1F]">
                    Schedule of Sites
                  </h1>
                </div>

                {siteOrders.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#D2D2D7] bg-[#FAFAFA] py-12 px-6 text-center space-y-3">
                    <p className="text-sm font-medium text-[#1D1D1F]">No Sites registered yet</p>
                    <button type="button" onClick={() => navigateTab('sites')} className="tc-btn-primary text-xs">
                      Order Your First Site
                    </button>
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-[#E5E5EA]">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-[#F5F5F7] text-xs text-[#6E6E73]">
                        <tr>
                          <th className="px-4 py-3">Site Order No.</th>
                          <th className="px-4 py-3">Site Name</th>
                          <th className="px-4 py-3">District</th>
                          <th className="px-4 py-3">Plan</th>
                          <th className="px-4 py-3 text-right">Monthly Fee</th>
                          <th className="px-4 py-3">Activation</th>
                          <th className="px-4 py-3">Term Ends</th>
                          <th className="px-4 py-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5E5EA]">
                        {siteOrders.map((s) => (
                          <tr key={s.id} className="hover:bg-[#FAFAFA]">
                            <td className="px-4 py-3 font-mono text-xs">{s.siteOrderNo}</td>
                            <td className="px-4 py-3 font-medium text-[#1D1D1F]">{s.siteName}</td>
                            <td className="px-4 py-3 text-[#6E6E73]">{s.district}</td>
                            <td className="px-4 py-3">{s.planCode}</td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">
                              {formatMaloti(s.discountedMonthlyFee)}
                            </td>
                            <td className="px-4 py-3 font-mono text-xs text-[#6E6E73]">{s.activationDate || 'Pending'}</td>
                            <td className="px-4 py-3 font-mono text-xs text-[#6E6E73]">{s.siteTermEndsAt || '—'}</td>
                            <td className="px-4 py-3 text-xs font-medium capitalize text-[#1D1D1F]">
                              {s.status.replace(/_/g, ' ')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'handover' && (
              <ClientInstallationHandover
                reports={reports}
                defaultRepName={application.formData.companyRep?.name || `${user.firstName} ${user.lastName}`.trim()}
                onReportAccepted={(updated) =>
                  setReports((prev) => prev.map((r) => (r.id === updated.id ? updated : r)))
                }
              />
            )}

            {activeTab === 'terms' && <MasterAgreementReader rateCard={rateCard} />}
          </>
        )}
      </main>

      {showPrintModal && application && (
        <PrintableAgreementModal
          application={application}
          siteOrders={siteOrders}
          onClose={() => setShowPrintModal(false)}
        />
      )}
    </div>
  );
};
