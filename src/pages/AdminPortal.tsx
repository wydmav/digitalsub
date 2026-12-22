import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  ClipboardCheck,
  Download,
  Eye,
  FileText,
  LayoutDashboard,
  Lock,
  LogOut,
  MapPin,
  Printer,
  Search,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import { BrandMark } from '../components/BrandMark.tsx';
import { PrintableAgreementModal } from '../components/PrintableAgreementModal.tsx';
import { SignatureStudio } from '../components/SignatureStudio.tsx';
import { AdminInstallationBuilder } from '../components/admin/AdminInstallationBuilder.tsx';
import { AdminLegacyArchive } from '../components/admin/AdminLegacyArchive.tsx';
import { AdminSettingsPanel } from '../components/admin/AdminSettingsPanel.tsx';
import { adminApi, getAdminToken, setAdminToken } from '../lib/api.ts';
import {
  SITE_STATUSES,
  calculateVatBreakdown,
  formatContractTermLabel,
  formatMaloti,
} from '../shared/agreementContent.ts';
import type {
  InstallationReportRecord,
  LegacyContractRecord,
  MasterApplicationRecord,
  NotificationLogItem,
  NotificationSettingsData,
  RateCardConfigData,
  SiteOrderRecord,
} from '../shared/types.ts';

interface AdminPortalProps {
  onNavigateClient: () => void;
}

type AdminSection = 'overview' | 'applications' | 'sites' | 'installations' | 'legacy' | 'settings';

const ADMIN_SECTION_PATH: Record<AdminSection, string> = {
  overview: '/admin/overview',
  applications: '/admin/applications',
  sites: '/admin/sites',
  installations: '/admin/installations',
  legacy: '/admin/legacy',
  settings: '/admin/settings',
};

function parseAdminRoute(pathname: string, search: string): { section: AdminSection; appId: number | null } {
  const params = new URLSearchParams(search);
  const rawId = Number(params.get('appId'));
  const appId = Number.isInteger(rawId) && rawId > 0 ? rawId : null;
  switch (pathname) {
    case '/admin/applications':
      return { section: 'applications', appId };
    case '/admin/sites':
      return { section: 'sites', appId: null };
    case '/admin/installations':
      return { section: 'installations', appId: null };
    case '/admin/legacy':
      return { section: 'legacy', appId: null };
    case '/admin/settings':
      return { section: 'settings', appId: null };
    default:
      return { section: 'overview', appId: null };
  }
}

interface OverviewStats {
  totalApplications: number;
  pendingApplications: number;
  totalSiteOrders: number;
  activeSites: number;
  pendingHandovers: number;
  legacyContractsCount: number;
  activeMonthlyRevenue: number;
}

export const AdminPortal: React.FC<AdminPortalProps> = ({ onNavigateClient }) => {
  const [authStatus, setAuthStatus] = useState<{
    requiresInitialSetup: boolean;
    passwordLocked: boolean;
  } | null>(null);
  const [authenticated, setAuthenticated] = useState(false);

  const [emailInput, setEmailInput] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(() =>
    window.location.pathname.startsWith('/admin/')
      ? 'Please sign in to access the T-Connect Admin Console.'
      : null
  );
  const [authBusy, setAuthBusy] = useState(false);

  const [section, setSection] = useState<AdminSection>(
    () => parseAdminRoute(window.location.pathname, window.location.search).section
  );
  const [overview, setOverview] = useState<OverviewStats | null>(null);
  const [applications, setApplications] = useState<MasterApplicationRecord[]>([]);
  const [siteOrders, setSiteOrders] = useState<SiteOrderRecord[]>([]);
  const [reports, setReports] = useState<InstallationReportRecord[]>([]);
  const [legacyContracts, setLegacyContracts] = useState<LegacyContractRecord[]>([]);
  const [rateCard, setRateCard] = useState<RateCardConfigData | null>(null);
  const [notifSettings, setNotifSettings] = useState<NotificationSettingsData | null>(null);
  const [notifLogs, setNotifLogs] = useState<NotificationLogItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [portalError, setPortalError] = useState<string | null>(null);

  // Selected application review state
  const [appSearch, setAppSearch] = useState('');
  const [appStatusFilter, setAppStatusFilter] = useState<string>('all');
  const [selectedAppId, setSelectedAppId] = useState<number | null>(null);
  const [counterName, setCounterName] = useState('');
  const [counterCapacity, setCounterCapacity] = useState('Executive Director');
  const [counterPlace, setCounterPlace] = useState('Maseru');
  const [counterDate, setCounterDate] = useState(new Date().toISOString().split('T')[0]);
  const [counterWitness, setCounterWitness] = useState('');
  const [counterSig, setCounterSig] = useState<string | null>(null);
  const [counterInitials, setCounterInitials] = useState<string | null>(null);
  const [reviewAccountNo, setReviewAccountNo] = useState('');
  const [reviewSaving, setReviewSaving] = useState(false);
  const [reviewBanner, setReviewBanner] = useState<string | null>(null);
  const [printApp, setPrintApp] = useState<MasterApplicationRecord | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{ name: string; url: string; mime: string } | null>(null);

  // Site order activation drawer
  const [editingSiteId, setEditingSiteId] = useState<number | null>(null);
  const [siteStatusEdit, setSiteStatusEdit] = useState<SiteOrderRecord['status']>('pending_installation');
  const [siteActDate, setSiteActDate] = useState('');
  const [siteNoticeSent, setSiteNoticeSent] = useState(false);
  const [siteResendNotice, setSiteResendNotice] = useState(false);
  const [siteAlreadyNotified, setSiteAlreadyNotified] = useState(false);
  const [siteTcName, setSiteTcName] = useState('');
  const [siteTcPos, setSiteTcPos] = useState('Operations Lead');
  const [siteTcSig, setSiteTcSig] = useState<string | null>(null);
  const [siteSaveBanner, setSiteSaveBanner] = useState<string | null>(null);

  useEffect(() => {
    if (!getAdminToken() && window.location.pathname.startsWith('/admin/')) {
      window.history.replaceState({ loggedOut: true }, '', '/admin');
    }
    adminApi
      .get<{ requiresInitialSetup: boolean; passwordLocked: boolean }>('/auth/status')
      .then((res) => {
        setAuthStatus(res);
      })
      .catch((err) => setAuthError(err instanceof Error ? err.message : 'Unable to reach admin server.'));
  }, []);

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    setPortalError(null);
    try {
      const [ov, apps, orders, reps, legacy, rc, notifs] = await Promise.all([
        adminApi.get<OverviewStats>('/overview'),
        adminApi.get<MasterApplicationRecord[]>('/applications'),
        adminApi.get<SiteOrderRecord[]>('/site-orders'),
        adminApi.get<InstallationReportRecord[]>('/installation-reports'),
        adminApi.get<LegacyContractRecord[]>('/legacy-contracts'),
        adminApi.get<RateCardConfigData>('/rate-card'),
        adminApi.get<{ settings: NotificationSettingsData; logs: NotificationLogItem[] }>('/notifications'),
      ]);
      setOverview(ov);
      setApplications(apps);
      setSiteOrders(orders);
      setReports(reps);
      setLegacyContracts(legacy);
      setRateCard(rc);
      setNotifSettings(notifs.settings);
      setNotifLogs(notifs.logs);
    } catch (err) {
      setPortalError(err instanceof Error ? err.message : 'Failed to load admin console data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authenticated) {
      loadAdminData();
    }
  }, [authenticated, loadAdminData]);

  const navigateAdminSection = useCallback((nextSection: AdminSection, appId: number | null = null) => {
    setSection(nextSection);
    setSelectedAppId(appId);
    const base = ADMIN_SECTION_PATH[nextSection];
    const url = nextSection === 'applications' && appId ? `${base}?appId=${appId}` : base;
    if (window.location.pathname + window.location.search !== url) {
      window.history.pushState({ adminSection: nextSection, appId, auth: true }, '', url);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Browser Back/Forward sync + strict post-logout Back-button re-login guard
  useEffect(() => {
    const enforceAdminLoggedOut = () => {
      setAdminToken(null);
      setAuthenticated(false);
      setOverview(null);
      setApplications([]);
      setSiteOrders([]);
      setReports([]);
      setLegacyContracts([]);
      setSelectedAppId(null);
      setEditingSiteId(null);
      setPrintApp(null);
      setPreviewDoc(null);
      setEmailInput('');
      setPassword('');
      setConfirmPassword('');
      setAuthNotice('You have signed out. Please sign in again to access the Admin Console.');
      if (window.location.pathname.startsWith('/admin/')) {
        window.history.replaceState({ loggedOut: true }, '', '/admin');
      }
    };

    const onPopState = () => {
      const path = window.location.pathname;
      if (!path.startsWith('/admin')) return;

      if (!authenticated || !getAdminToken()) {
        if (path.startsWith('/admin/')) {
          enforceAdminLoggedOut();
        }
        return;
      }

      if (path === '/admin' || path === '/admin/') {
        setSection('overview');
        setSelectedAppId(null);
        window.history.replaceState({ adminSection: 'overview', appId: null, auth: true }, '', ADMIN_SECTION_PATH.overview);
        return;
      }

      const parsed = parseAdminRoute(path, window.location.search);
      setSection(parsed.section);
      setSelectedAppId(parsed.appId);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted && !getAdminToken()) {
        enforceAdminLoggedOut();
      }
    };

    window.addEventListener('popstate', onPopState);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [authenticated]);

  const handleClaimPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthNotice(null);
    if (password.length < 10) {
      setAuthError('Choose a strong permanent password of at least 10 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setAuthError('Passwords do not match.');
      return;
    }
    setAuthBusy(true);
    try {
      const res = await adminApi.post<{ token: string }>('/auth/claim-password', {
        email: emailInput,
        password,
        confirmPassword,
      });
      setAdminToken(res.token);
      setAuthenticated(true);
      setAuthStatus({ requiresInitialSetup: false, passwordLocked: true });
      setEmailInput('');
      setPassword('');
      setConfirmPassword('');
      navigateAdminSection('overview');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to claim permanent password.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthNotice(null);
    setAuthBusy(true);
    try {
      const res = await adminApi.post<{ token: string }>('/auth/login', {
        email: emailInput,
        password,
      });
      setAdminToken(res.token);
      setAuthenticated(true);
      setEmailInput('');
      setPassword('');
      navigateAdminSection('overview');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Invalid administrator credentials.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = () => {
    setAdminToken(null);
    setAuthenticated(false);
    setOverview(null);
    setApplications([]);
    setSiteOrders([]);
    setReports([]);
    setLegacyContracts([]);
    setSelectedAppId(null);
    setEditingSiteId(null);
    setPrintApp(null);
    setPreviewDoc(null);
    setEmailInput('');
    setPassword('');
    setConfirmPassword('');
    setSection('overview');
    setAuthError(null);
    setAuthNotice('You have signed out. Please sign in again to access the Admin Console.');
    window.history.replaceState({ loggedOut: true }, '', '/admin');
    window.history.pushState({ loggedOut: true }, '', '/admin');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const selectApplicationForReview = (app: MasterApplicationRecord) => {
    setReviewAccountNo(app.accountNumber || '');
    setCounterName(app.tconnectCountersign?.fullName || '');
    setCounterCapacity(app.tconnectCountersign?.capacity || 'Executive Director');
    setCounterPlace(app.tconnectCountersign?.place || 'Maseru');
    setCounterDate(app.tconnectCountersign?.date || new Date().toISOString().split('T')[0]);
    setCounterWitness(app.tconnectCountersign?.witness || '');
    setCounterSig(app.tconnectCountersign?.signatureData || null);
    setCounterInitials(app.tconnectCountersign?.initials || null);
    setReviewBanner(null);
    navigateAdminSection('applications', app.id);
  };

  const handleReviewDecision = async (status: 'pending' | 'reviewing' | 'approved' | 'rejected') => {
    if (!selectedAppId) return;
    setReviewSaving(true);
    setReviewBanner(null);
    try {
      await adminApi.patch(`/applications/${selectedAppId}/review`, {
        status,
        accountNumber: reviewAccountNo,
        tconnectCountersign: {
          fullName: counterName,
          capacity: counterCapacity,
          signatureData: counterSig,
          initials: counterInitials || '',
          date: counterDate,
          place: counterPlace,
          witness: counterWitness,
        },
      });
      await loadAdminData();
      setReviewBanner(`Application updated to "${status}".`);
    } catch (err) {
      setPortalError(err instanceof Error ? err.message : 'Unable to update application.');
    } finally {
      setReviewSaving(false);
    }
  };

  const openSiteEditor = (order: SiteOrderRecord) => {
    setEditingSiteId(order.id);
    setSiteStatusEdit(order.status);
    setSiteActDate(order.activationDate || '');
    setSiteNoticeSent(order.activationNoticeSent);
    setSiteAlreadyNotified(order.activationNoticeSent);
    setSiteResendNotice(false);
    setSiteTcName(order.tconnectSignatory?.fullName || '');
    setSiteTcPos(order.tconnectSignatory?.position || 'Operations Lead');
    setSiteTcSig(order.tconnectSignatory?.signatureData || null);
    setSiteSaveBanner(null);
  };

  const saveSiteOrderUpdate = async () => {
    if (!editingSiteId) return;
    setSiteSaveBanner(null);
    try {
      const result = await adminApi.patch<
        SiteOrderRecord & { activationEmailSent?: boolean; activationEmailRecipients?: string[] }
      >(`/site-orders/${editingSiteId}`, {
        status: siteStatusEdit,
        activationDate: siteActDate || null,
        activationNoticeSent: siteNoticeSent,
        activationNoticeDate: siteNoticeSent ? new Date().toISOString().split('T')[0] : null,
        resendActivationNotice: siteResendNotice,
        tconnectSignatory: siteTcName
          ? {
              fullName: siteTcName,
              position: siteTcPos,
              signatureData: siteTcSig,
              date: new Date().toISOString().split('T')[0],
            }
          : null,
      });
      setEditingSiteId(null);
      if (result.activationEmailSent && result.activationEmailRecipients?.length) {
        setSiteSaveBanner(
          `Site updated and Service Activation Notice emailed via Microsoft 365 to ${result.activationEmailRecipients.join(', ')}.`
        );
      } else {
        setSiteSaveBanner(`Site Order ${result.siteOrderNo} updated successfully.`);
      }
      await loadAdminData();
    } catch (err) {
      setPortalError(err instanceof Error ? err.message : 'Failed to update Site Order.');
    }
  };

  const handlePreviewKyc = async (kycId: number, name: string) => {
    try {
      const { url, contentType } = await adminApi.fetchBlobUrl(`/kyc/${kycId}/download`);
      setPreviewDoc({ name, url, mime: contentType });
    } catch (err) {
      setPortalError(err instanceof Error ? err.message : 'Unable to preview KYC file.');
    }
  };

  // -------------------------------------------------------------------------
  // Isolated Admin Gate (First-Time Permanent Claim OR Standard Login)
  // -------------------------------------------------------------------------
  if (!authenticated) {
    return (
      <div className="min-h-screen flex flex-col bg-[#F5F5F7] text-[#1D1D1F]">
        <header className="border-b border-[#E5E5EA] bg-white">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-6">
            <BrandMark />
            <button
              type="button"
              onClick={onNavigateClient}
              className="text-sm font-medium text-[#6E6E73] hover:text-[#1D1D1F] transition-colors whitespace-nowrap shrink-0"
            >
              Return to Client Portal
            </button>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center px-6 py-14">
          <div className="w-full max-w-md rounded-2xl border border-[#D2D2D7] bg-white p-8 space-y-6">
            <div className="space-y-2">
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#F5F5F7] text-[#1D1D1F]">
                <Lock className="h-5 w-5" />
              </div>
              <h1 className="text-2xl font-semibold tracking-tight text-[#1D1D1F]">
                {authStatus?.requiresInitialSetup
                  ? 'Initialize Administrator Password'
                  : 'Staff Portal'}
              </h1>
              <p className="text-sm leading-relaxed text-[#6E6E73]">
                {authStatus?.requiresInitialSetup
                  ? 'Enter the authorised administrator email and choose a permanent password.'
                  : 'Authorised staff access only.'}
              </p>
            </div>

            {authNotice && !authError && (
              <div role="status" className="rounded-lg border border-[#D2D2D7] bg-[#F5F5F7] px-3.5 py-2.5 text-xs text-[#424245]">
                {authNotice}
              </div>
            )}

            {authError && (
              <div role="alert" className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#B91C1C]">
                {authError}
              </div>
            )}

            {!authStatus ? (
              <div className="space-y-3 py-4">
                <div className="h-10 rounded-lg bg-[#F5F5F7] animate-pulse" />
                <div className="h-10 rounded-lg bg-[#F5F5F7] animate-pulse" />
              </div>
            ) : authStatus.requiresInitialSetup ? (
              <form onSubmit={handleClaimPassword} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#424245] mb-1.5">Administrator Email</label>
                  <input
                    type="email"
                    required
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="Enter administrator email"
                    autoComplete="off"
                    className="tc-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#424245] mb-1.5">
                    Permanent Password (min. 10 characters)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={10}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter a strong permanent password"
                    autoComplete="new-password"
                    className="tc-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#424245] mb-1.5">Confirm Permanent Password</label>
                  <input
                    type="password"
                    required
                    minLength={10}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter permanent password"
                    autoComplete="new-password"
                    className="tc-input"
                  />
                </div>
                <button type="submit" disabled={authBusy} className="tc-btn-accent w-full py-2.5">
                  {authBusy ? 'Locking Credentials…' : 'Set & Lock Permanent Password'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleAdminLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#424245] mb-1.5">Email</label>
                  <input
                    type="email"
                    required
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="Enter staff email"
                    autoComplete="off"
                    className="tc-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#424245] mb-1.5">Password</label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    autoComplete="current-password"
                    className="tc-input"
                  />
                </div>
                <button type="submit" disabled={authBusy} className="tc-btn-primary w-full py-2.5">
                  {authBusy ? 'Verifying…' : 'Sign In'}
                </button>
              </form>
            )}

            <div className="border-t border-[#E5E5EA] pt-4 flex items-center gap-2 text-xs text-[#6E6E73]">
              <ShieldCheck className="h-4 w-4 text-[#1D1D1F] shrink-0" />
              <span>Strictly isolated from client sessions and client APIs.</span>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // Authenticated Admin Console (Apple Silver Sidebar + Clean White Workspace)
  // -------------------------------------------------------------------------
  const selectedApp = applications.find((a) => a.id === selectedAppId) || null;
  const filteredApps = applications.filter((a) => {
    if (appStatusFilter !== 'all' && a.status !== appStatusFilter) return false;
    const q = appSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      (a.formData.registeredName || '').toLowerCase().includes(q) ||
      (a.accountNumber || '').toLowerCase().includes(q) ||
      (a.clientEmail || '').toLowerCase().includes(q)
    );
  });

  const navItems: Array<{ id: AdminSection; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'applications', label: 'Applications (Part A)', icon: <FileText className="h-4 w-4" /> },
    { id: 'sites', label: 'Site Orders & Schedule 3', icon: <MapPin className="h-4 w-4" /> },
    { id: 'installations', label: 'Handover (Schedule 4)', icon: <ClipboardCheck className="h-4 w-4" /> },
    { id: 'legacy', label: 'Legacy Archive', icon: <Archive className="h-4 w-4" /> },
    { id: 'settings', label: 'Rate Card & Alerts', icon: <Settings className="h-4 w-4" /> },
  ];

  return (
    <div className="min-h-screen flex bg-white text-[#1D1D1F]">
      {/* 256px Silver Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col justify-between border-r border-[#E5E5EA] bg-[#F5F5F7] p-5">
        <div className="space-y-8">
          <div className="px-2">
            <BrandMark compact />
            <p className="mt-2 text-xs text-[#6E6E73]">Operations Console</p>
          </div>

          <nav className="space-y-1" aria-label="Admin navigation">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateAdminSection(item.id)}
                className={`w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  section === item.id
                    ? 'bg-white text-[#1D1D1F] shadow-xs border border-[#E5E5EA]'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-white/60'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className="border-t border-[#E5E5EA] pt-4 space-y-2.5">
          <p className="px-2 font-mono text-xs text-[#6E6E73] truncate">connect@tconnect.africa</p>
          <button type="button" onClick={handleSignOut} className="tc-btn-secondary w-full text-xs py-2">
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Contextual Breadcrumb Header */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-[#E5E5EA] bg-white/95 backdrop-blur-md px-6">
          <div className="flex items-center gap-3 min-w-0">
            <div className="lg:hidden">
              <BrandMark compact />
            </div>
            <span className="text-xs text-[#6E6E73] truncate">
              T-Connect Admin /{' '}
              <strong className="font-medium text-[#1D1D1F]">
                {navItems.find((n) => n.id === section)?.label}
              </strong>
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => adminApi.downloadFile('/export/schedule-of-sites.csv', 'tconnect-schedule-of-sites.csv')}
              className="tc-btn-secondary text-xs py-2 px-3"
            >
              <Download className="h-3.5 w-3.5" />
              Schedule 3 CSV
            </button>
            <button type="button" onClick={handleSignOut} className="tc-btn-secondary lg:hidden text-xs py-2 px-3">
              Sign Out
            </button>
          </div>
        </header>

        {/* Mobile Admin Nav */}
        <div className="flex lg:hidden overflow-x-auto border-b border-[#E5E5EA] bg-[#F5F5F7] px-4 py-2 gap-2">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateAdminSection(item.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                section === item.id ? 'bg-[#1D1D1F] text-white' : 'bg-white text-[#6E6E73]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <main className="flex-1 mx-auto w-full max-w-6xl px-6 py-8 space-y-6">
          {portalError && (
            <div role="alert" className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]">
              {portalError}
            </div>
          )}

          {loading && !overview ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-24 rounded-xl bg-[#F5F5F7] animate-pulse" />
              ))}
            </div>
          ) : (
            <>
              {/* OVERVIEW */}
              {section === 'overview' && overview && (
                <div className="space-y-8">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="rounded-xl border border-[#E5E5EA] bg-white p-5">
                      <p className="text-xs text-[#6E6E73]">Submitted Master Agreements</p>
                      <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[#1D1D1F]">
                        {overview.totalApplications}
                      </p>
                      <p className="mt-1 text-xs text-[#B45309]">{overview.pendingApplications} awaiting review</p>
                    </div>
                    <div className="rounded-xl border border-[#E5E5EA] bg-white p-5">
                      <p className="text-xs text-[#6E6E73]">Active Sites (Schedule 3)</p>
                      <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[#1D1D1F]">
                        {overview.activeSites}
                      </p>
                      <p className="mt-1 text-xs text-[#6E6E73]">{overview.totalSiteOrders} total Site Orders</p>
                    </div>
                    <div className="rounded-xl border border-[#E5E5EA] bg-white p-5">
                      <p className="text-xs text-[#6E6E73]">Active Monthly Recurring</p>
                      <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#1D1D1F]">
                        {formatMaloti(overview.activeMonthlyRevenue)}
                      </p>
                      <p className="mt-1 text-xs text-[#6E6E73]">Excl. VAT across active Sites</p>
                    </div>
                    <div className="rounded-xl border border-[#E5E5EA] bg-white p-5">
                      <p className="text-xs text-[#6E6E73]">Legacy Signed Archive</p>
                      <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[#1D1D1F]">
                        {overview.legacyContractsCount}
                      </p>
                      <p className="mt-1 text-xs text-[#6E6E73]">{overview.pendingHandovers} handovers in progress</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="rounded-xl border border-[#E5E5EA] overflow-hidden">
                      <div className="flex items-center justify-between bg-[#F5F5F7] px-4 py-3">
                        <span className="text-xs font-semibold text-[#1D1D1F]">Latest Applications</span>
                        <button
                          type="button"
                          onClick={() => navigateAdminSection('applications')}
                          className="text-xs font-medium text-[#EA580C] hover:underline"
                        >
                          View all
                        </button>
                      </div>
                      {applications.length === 0 ? (
                        <p className="p-6 text-xs text-[#6E6E73]">No client applications yet.</p>
                      ) : (
                        <div className="divide-y divide-[#E5E5EA]">
                          {applications.slice(0, 5).map((app) => (
                            <button
                              key={app.id}
                              type="button"
                              onClick={() => selectApplicationForReview(app)}
                              className="w-full text-left px-4 py-3 hover:bg-[#FAFAFA] flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-[#1D1D1F] truncate">
                                  {app.formData.registeredName || app.clientEmail}
                                </p>
                                <p className="text-xs text-[#6E6E73] font-mono">
                                  {app.accountNumber || 'Draft'} · {new Date(app.updatedAt).toLocaleDateString()}
                                </p>
                              </div>
                              <span className="text-xs font-medium capitalize text-[#424245]">{app.status}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="rounded-xl border border-[#E5E5EA] overflow-hidden">
                      <div className="flex items-center justify-between bg-[#F5F5F7] px-4 py-3">
                        <span className="text-xs font-semibold text-[#1D1D1F]">Recent Site Orders</span>
                        <button
                          type="button"
                          onClick={() => navigateAdminSection('sites')}
                          className="text-xs font-medium text-[#EA580C] hover:underline"
                        >
                          Manage Schedule 3
                        </button>
                      </div>
                      {siteOrders.length === 0 ? (
                        <p className="p-6 text-xs text-[#6E6E73]">No Site Orders submitted yet.</p>
                      ) : (
                        <div className="divide-y divide-[#E5E5EA]">
                          {siteOrders.slice(0, 5).map((order) => (
                            <div key={order.id} className="px-4 py-3 flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-[#1D1D1F] truncate">{order.siteName}</p>
                                <p className="text-xs text-[#6E6E73]">
                                  {order.companyName} · {order.planCode}
                                </p>
                              </div>
                              <span className="font-mono text-xs tabular-nums text-[#1D1D1F]">
                                {formatMaloti(order.discountedMonthlyFee)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* APPLICATIONS (PART A) */}
              {section === 'applications' && (
                <div className="space-y-6">
                  {selectedApp ? (
                    <div className="space-y-6">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E5EA] pb-4">
                        <div>
                          <button
                            type="button"
                            onClick={() => navigateAdminSection('applications')}
                            className="text-xs font-medium text-[#6E6E73] hover:text-[#1D1D1F]"
                          >
                            ← Back to Applications
                          </button>
                          <h2 className="mt-1 text-2xl font-semibold text-[#1D1D1F]">
                            {selectedApp.formData.registeredName || selectedApp.clientEmail}
                          </h2>
                          <p className="text-xs text-[#6E6E73]">
                            {selectedApp.clientEmail} · Status: <strong className="capitalize text-[#1D1D1F]">{selectedApp.status}</strong>
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPrintApp(selectedApp)}
                          className="tc-btn-secondary text-xs py-2"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          Export Executive PDF
                        </button>
                      </div>

                      {reviewBanner && (
                        <div role="status" className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 text-sm text-[#15803D]">
                          {reviewBanner}
                        </div>
                      )}

                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
                        <div className="rounded-xl border border-[#E5E5EA] p-5 space-y-2">
                          <h3 className="text-sm font-semibold text-[#1D1D1F] border-b border-[#E5E5EA] pb-2">
                            A1 &amp; A4 Entity &amp; Invoicing
                          </h3>
                          <p><span className="text-[#6E6E73]">Trading As:</span> {selectedApp.formData.tradingAs || '—'}</p>
                          <p><span className="text-[#6E6E73]">Reg No / VAT:</span> <span className="font-mono">{selectedApp.formData.registrationNo || '—'} / {selectedApp.formData.tinVatNo || '—'}</span></p>
                          <p><span className="text-[#6E6E73]">Entity Type:</span> {selectedApp.formData.entityType}</p>
                          <p><span className="text-[#6E6E73]">Head Office:</span> {selectedApp.formData.headOfficeAddress || '—'}</p>
                          <p><span className="text-[#6E6E73]">Invoice Email:</span> {selectedApp.formData.invoiceEmail || '—'}</p>
                          <p><span className="text-[#6E6E73]">Debit Order Bank:</span> {selectedApp.formData.bankName || '—'} · <span className="font-mono">{selectedApp.formData.bankAccountNumber || '—'}</span></p>
                        </div>

                        <div className="rounded-xl border border-[#E5E5EA] p-5 space-y-3">
                          <h3 className="text-sm font-semibold text-[#1D1D1F] border-b border-[#E5E5EA] pb-2">
                            A6 Private KYC Uploads ({selectedApp.kycAttachments.length})
                          </h3>
                          {selectedApp.kycAttachments.length === 0 ? (
                            <p className="text-[#6E6E73]">No KYC files uploaded yet.</p>
                          ) : (
                            <div className="space-y-2">
                              {selectedApp.kycAttachments.map((file) => (
                                <div key={file.id} className="flex items-center justify-between gap-2 rounded-lg bg-[#F5F5F7] px-3 py-2">
                                  <div className="min-w-0">
                                    <p className="font-medium text-[#1D1D1F] truncate">{file.fileName}</p>
                                    <p className="text-[11px] text-[#6E6E73]">{file.documentType}</p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handlePreviewKyc(file.id, file.fileName)}
                                    className="inline-flex items-center gap-1 font-medium text-[#1D1D1F] hover:text-[#EA580C]"
                                  >
                                    <Eye className="h-3.5 w-3.5" />
                                    View
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Client Signature Preview */}
                      <div className="rounded-xl border border-[#E5E5EA] p-5 flex flex-wrap items-center justify-between gap-6">
                        <div className="text-xs space-y-1">
                          <p className="font-semibold text-[#1D1D1F]">Client Signatory (A8)</p>
                          <p>{selectedApp.formData.declarantFullName || '—'} · {selectedApp.formData.declarantCapacity || '—'}</p>
                          <p className="text-[#6E6E73]">
                            {selectedApp.formData.declarationPlace} · {selectedApp.formData.declarationDate}
                          </p>
                        </div>
                        {selectedApp.clientSignatureData ? (
                          <img
                            src={selectedApp.clientSignatureData}
                            alt="Client signature"
                            className="h-16 rounded-lg border border-[#E5E5EA] bg-[#FAFAFA] p-2 object-contain"
                          />
                        ) : (
                          <span className="text-xs text-[#86868B]">Not signed yet</span>
                        )}
                      </div>

                      {/* T-Connect Countersignature & Approval */}
                      <div className="rounded-xl border border-[#D2D2D7] bg-[#F5F5F7] p-6 space-y-5">
                        <h3 className="text-base font-semibold text-[#1D1D1F]">
                          T-Connect Countersignature &amp; Approval Decision
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                          <input value={reviewAccountNo} onChange={(e) => setReviewAccountNo(e.target.value)} placeholder="Account No. (e.g. TC-2026-0001)" className="tc-input font-mono" />
                          <input value={counterName} onChange={(e) => setCounterName(e.target.value)} placeholder="T-Connect Signatory Full Name" className="tc-input" />
                          <input value={counterCapacity} onChange={(e) => setCounterCapacity(e.target.value)} placeholder="Capacity" className="tc-input" />
                          <input value={counterPlace} onChange={(e) => setCounterPlace(e.target.value)} placeholder="Signed at (Place)" className="tc-input" />
                          <input type="date" value={counterDate} onChange={(e) => setCounterDate(e.target.value)} className="tc-input font-mono" />
                          <input value={counterWitness} onChange={(e) => setCounterWitness(e.target.value)} placeholder="Witness" className="tc-input" />
                        </div>

                        <div className="grid grid-cols-1 lg:grid-cols-[2fr_1fr] gap-5">
                          <SignatureStudio
                            label="For and on behalf of TANGERINE CONNECT (PTY) LTD"
                            signerName={counterName}
                            signerRole={counterCapacity}
                            value={counterSig}
                            onChange={setCounterSig}
                          />
                          <SignatureStudio
                            mode="initials"
                            label="T-Connect Initials"
                            signerName={counterName}
                            value={counterInitials}
                            onChange={setCounterInitials}
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-3 pt-2">
                          <button
                            type="button"
                            disabled={reviewSaving}
                            onClick={() => handleReviewDecision('reviewing')}
                            className="tc-btn-secondary text-xs"
                          >
                            Mark Reviewing
                          </button>
                          <button
                            type="button"
                            disabled={reviewSaving}
                            onClick={() => handleReviewDecision('approved')}
                            className="tc-btn-primary text-xs"
                          >
                            Countersign &amp; Approve
                          </button>
                          <button
                            type="button"
                            disabled={reviewSaving}
                            onClick={() => handleReviewDecision('rejected')}
                            className="rounded-lg border border-[#FCA5A5] bg-white px-4 py-2 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2]"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-3">
                          <div className="relative">
                            <Search className="h-4 w-4 text-[#86868B] absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              value={appSearch}
                              onChange={(e) => setAppSearch(e.target.value)}
                              placeholder="Search clients…"
                              className="tc-input pl-9 w-64"
                            />
                          </div>
                          <div className="inline-flex rounded-lg bg-[#F5F5F7] p-1">
                            {['all', 'pending', 'reviewing', 'approved', 'draft'].map((st) => (
                              <button
                                key={st}
                                type="button"
                                onClick={() => setAppStatusFilter(st)}
                                className={`rounded-md px-3 py-1 text-xs font-medium capitalize ${
                                  appStatusFilter === st ? 'bg-white text-[#1D1D1F] shadow-xs' : 'text-[#6E6E73]'
                                }`}
                              >
                                {st}
                              </button>
                            ))}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => adminApi.downloadFile('/export/applications.csv', 'tconnect-applications.csv')}
                          className="tc-btn-secondary text-xs py-2"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Export CSV
                        </button>
                      </div>

                      <div className="overflow-x-auto rounded-xl border border-[#E5E5EA]">
                        <table className="w-full text-left text-sm">
                          <thead className="bg-[#F5F5F7] text-xs text-[#6E6E73]">
                            <tr>
                              <th className="px-4 py-3">Client / Registered Name</th>
                              <th className="px-4 py-3">Account No.</th>
                              <th className="px-4 py-3">KYC Files</th>
                              <th className="px-4 py-3">Status</th>
                              <th className="px-4 py-3 text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E5E5EA]">
                            {filteredApps.map((app) => (
                              <tr key={app.id} className="hover:bg-[#FAFAFA]">
                                <td className="px-4 py-3">
                                  <p className="font-medium text-[#1D1D1F]">
                                    {app.formData.registeredName || 'Draft Application'}
                                  </p>
                                  <p className="text-xs text-[#6E6E73]">{app.clientEmail}</p>
                                </td>
                                <td className="px-4 py-3 font-mono text-xs">{app.accountNumber || '—'}</td>
                                <td className="px-4 py-3 font-mono text-xs">{app.kycAttachments.length}</td>
                                <td className="px-4 py-3 text-xs font-semibold capitalize text-[#1D1D1F]">{app.status}</td>
                                <td className="px-4 py-3 text-right">
                                  <button
                                    type="button"
                                    onClick={() => selectApplicationForReview(app)}
                                    className="text-xs font-medium text-[#EA580C] hover:underline"
                                  >
                                    Review &amp; Sign
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* SITE ORDERS & SCHEDULE 3 */}
              {section === 'sites' && (
                <div className="space-y-6">
                  <div className="border-b border-[#E5E5EA] pb-4">
                    <h2 className="text-2xl font-semibold text-[#1D1D1F]">Schedule 3 — Master Schedule of Sites</h2>
                    <p className="text-xs text-[#6E6E73]">
                      Manage Annexure A Site Orders, countersignatures, custom Site Terms, and automated Microsoft 365 Activation Notices.
                    </p>
                  </div>

                  {siteSaveBanner && (
                    <div role="status" className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 text-sm text-[#15803D]">
                      {siteSaveBanner}
                    </div>
                  )}

                  {editingSiteId && (
                    <div className="rounded-xl border border-[#D2D2D7] bg-[#F5F5F7] p-5 space-y-4">
                      <h3 className="text-sm font-semibold text-[#1D1D1F]">Update Site Order &amp; Activation</h3>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div>
                          <label className="block text-xs text-[#6E6E73] mb-1">Schedule 3 Status</label>
                          <select
                            value={siteStatusEdit}
                            onChange={(e) => setSiteStatusEdit(e.target.value as SiteOrderRecord['status'])}
                            className="tc-input"
                          >
                            {SITE_STATUSES.map((s) => (
                              <option key={s.value} value={s.value}>
                                {s.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs text-[#6E6E73] mb-1">Site Activation Date</label>
                          <input type="date" value={siteActDate} onChange={(e) => setSiteActDate(e.target.value)} className="tc-input font-mono" />
                        </div>
                        <div className="pt-4 space-y-1.5">
                          <label className="flex items-center gap-2 text-sm cursor-pointer font-medium text-[#1D1D1F]">
                            <input
                              type="checkbox"
                              checked={siteNoticeSent}
                              onChange={(e) => setSiteNoticeSent(e.target.checked)}
                              className="h-4 w-4 accent-[#1D1D1F]"
                            />
                            Activation Notice sent
                          </label>
                          <p className="text-[11px] leading-snug text-[#6E6E73]">
                            {siteAlreadyNotified
                              ? 'Already emailed to the client.'
                              : 'Automatically emails the client via Microsoft 365 when saved.'}
                          </p>
                          {siteAlreadyNotified && siteNoticeSent && (
                            <label className="flex items-center gap-1.5 text-xs text-[#EA580C] cursor-pointer pt-0.5">
                              <input
                                type="checkbox"
                                checked={siteResendNotice}
                                onChange={(e) => setSiteResendNotice(e.target.checked)}
                                className="h-3.5 w-3.5 accent-[#EA580C]"
                              />
                              Resend Activation Notice email
                            </label>
                          )}
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <input value={siteTcName} onChange={(e) => setSiteTcName(e.target.value)} placeholder="T-Connect Countersignatory Name" className="tc-input" />
                        <input value={siteTcPos} onChange={(e) => setSiteTcPos(e.target.value)} placeholder="Position" className="tc-input" />
                      </div>
                      <SignatureStudio
                        compact
                        label="T-Connect Site Order Countersignature"
                        signerName={siteTcName}
                        signerRole={siteTcPos}
                        value={siteTcSig}
                        onChange={setSiteTcSig}
                      />
                      <div className="flex justify-end gap-2">
                        <button type="button" onClick={() => setEditingSiteId(null)} className="tc-btn-secondary text-xs">
                          Cancel
                        </button>
                        <button type="button" onClick={saveSiteOrderUpdate} className="tc-btn-primary text-xs">
                          Save Site Update
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="overflow-x-auto rounded-xl border border-[#E5E5EA]">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-[#F5F5F7] text-xs text-[#6E6E73]">
                        <tr>
                          <th className="px-4 py-3">Site Order</th>
                          <th className="px-4 py-3">Client / Site</th>
                          <th className="px-4 py-3">Plan &amp; Term</th>
                          <th className="px-4 py-3 text-right">Monthly (Incl. VAT)</th>
                          <th className="px-4 py-3">Activation</th>
                          <th className="px-4 py-3">Status</th>
                          <th className="px-4 py-3 text-right">Manage</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5E5EA]">
                        {siteOrders.map((o) => {
                          const vat = calculateVatBreakdown(Number(o.discountedMonthlyFee || 0));
                          return (
                            <tr key={o.id} className="hover:bg-[#FAFAFA]">
                              <td className="px-4 py-3 font-mono text-xs">{o.siteOrderNo}</td>
                              <td className="px-4 py-3">
                                <p className="font-medium text-[#1D1D1F]">{o.siteName}</p>
                                <p className="text-xs text-[#6E6E73]">
                                  {o.companyName} · {o.district}
                                </p>
                              </td>
                              <td className="px-4 py-3 text-xs">
                                <p className="font-medium text-[#1D1D1F]">{o.planCode}</p>
                                <p className="text-[#6E6E73]">{formatContractTermLabel(o.siteTermType)}</p>
                              </td>
                              <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                                <p className="font-semibold text-[#1D1D1F]">{formatMaloti(vat.inclVat)}</p>
                                <p className="text-[11px] text-[#6E6E73]">{formatMaloti(vat.exclVat)} excl.</p>
                              </td>
                              <td className="px-4 py-3 font-mono text-xs text-[#6E6E73]">
                                <p>{o.activationDate || 'Pending'}</p>
                                {o.activationNoticeSent && (
                                  <p className="text-[11px] text-[#15803D]">Notice sent</p>
                                )}
                              </td>
                              <td className="px-4 py-3 text-xs font-medium capitalize">{o.status.replace(/_/g, ' ')}</td>
                              <td className="px-4 py-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => openSiteEditor(o)}
                                  className="text-xs font-medium text-[#EA580C] hover:underline"
                                >
                                  Activate / Edit
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* SCHEDULE 4 INSTALLATIONS */}
              {section === 'installations' && (
                <AdminInstallationBuilder
                  siteOrders={siteOrders}
                  reports={reports}
                  onRefresh={loadAdminData}
                />
              )}

              {/* LEGACY ARCHIVE */}
              {section === 'legacy' && (
                <AdminLegacyArchive contracts={legacyContracts} onRefresh={loadAdminData} />
              )}

              {/* SETTINGS */}
              {section === 'settings' && rateCard && notifSettings && (
                <AdminSettingsPanel
                  rateCard={rateCard}
                  notificationSettings={notifSettings}
                  notificationLogs={notifLogs}
                  onRefresh={loadAdminData}
                />
              )}
            </>
          )}
        </main>
      </div>

      {printApp && (
        <PrintableAgreementModal
          application={printApp}
          siteOrders={siteOrders.filter((o) => o.applicationId === printApp.id)}
          onClose={() => setPrintApp(null)}
        />
      )}

      {previewDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-3xl rounded-2xl bg-white overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E5E5EA] bg-[#F5F5F7] px-5 py-3">
              <p className="text-sm font-medium text-[#1D1D1F] truncate">{previewDoc.name}</p>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(previewDoc.url);
                  setPreviewDoc(null);
                }}
                className="tc-btn-secondary text-xs py-1.5 px-3"
              >
                Close
              </button>
            </div>
            <div className="p-4 max-h-[75vh] overflow-auto flex justify-center bg-[#FAFAFA]">
              {previewDoc.mime === 'application/pdf' ? (
                <iframe src={previewDoc.url} title={previewDoc.name} className="w-full h-[65vh] rounded border border-[#E5E5EA]" />
              ) : (
                <img src={previewDoc.url} alt={previewDoc.name} className="max-h-[65vh] object-contain rounded" />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
