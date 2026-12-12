import React, { useState } from 'react';
import { Mail, MessageSquare, Plus, Save, Send, Trash2 } from 'lucide-react';
import { adminApi } from '../../lib/api.ts';
import type {
  NotificationLogItem,
  NotificationSettingsData,
  RateCardConfigData,
} from '../../shared/types.ts';

interface AdminSettingsPanelProps {
  rateCard: RateCardConfigData;
  notificationSettings: NotificationSettingsData;
  notificationLogs: NotificationLogItem[];
  onRefresh: () => Promise<void>;
}

export const AdminSettingsPanel: React.FC<AdminSettingsPanelProps> = ({
  rateCard,
  notificationSettings,
  notificationLogs,
  onRefresh,
}) => {
  const [recipients, setRecipients] = useState<string[]>(notificationSettings.recipients);
  const [newEmail, setNewEmail] = useState('');
  const [whatsappRecipients, setWhatsappRecipients] = useState<string[]>(
    notificationSettings.whatsappRecipients ?? []
  );
  const [newWhatsapp, setNewWhatsapp] = useState('');
  const [notifyApp, setNotifyApp] = useState(notificationSettings.notifyOnApplication);
  const [notifyOrder, setNotifyOrder] = useState(notificationSettings.notifyOnSiteOrder);
  const [notifyInstall, setNotifyInstall] = useState(notificationSettings.notifyOnInstallationSignoff);

  const [rcVersion, setRcVersion] = useState(rateCard.version);
  const [rcEffective, setRcEffective] = useState(rateCard.effectiveFrom);
  const [plans, setPlans] = useState(rateCard.plans);
  const [adHoc, setAdHoc] = useState(rateCard.adHocCharges);

  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleAddRecipient = () => {
    const trimmed = newEmail.trim().toLowerCase();
    if (!trimmed || !trimmed.includes('@')) return;
    if (!recipients.includes(trimmed)) {
      setRecipients((prev) => [...prev, trimmed]);
    }
    setNewEmail('');
  };

  const handleAddWhatsApp = () => {
    const cleaned = newWhatsapp.trim().replace(/[\s\-()]/g, '');
    if (!cleaned) return;
    const normalized = /^[562]\d{7}$/.test(cleaned)
      ? `+266${cleaned}`
      : /^266\d{8}$/.test(cleaned)
        ? `+${cleaned}`
        : cleaned.startsWith('+')
          ? cleaned
          : `+${cleaned}`;
    if (!/^\+\d{8,15}$/.test(normalized)) {
      setError('Enter a valid WhatsApp number (e.g. +26652017346 or 52017346).');
      return;
    }
    setError(null);
    if (!whatsappRecipients.includes(normalized)) {
      setWhatsappRecipients((prev) => [...prev, normalized]);
    }
    setNewWhatsapp('');
  };

  const handleSaveNotifications = async () => {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      await adminApi.put('/notifications', {
        recipients,
        whatsappRecipients,
        notifyOnApplication: notifyApp,
        notifyOnSiteOrder: notifyOrder,
        notifyOnInstallationSignoff: notifyInstall,
      });
      await onRefresh();
      setStatus('Email and WhatsApp notification recipients saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save notification settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleTestNotification = async () => {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const res = await adminApi.post<{
        status: string;
        provider: string;
        error?: string;
        whatsapp?: { status: string; provider: string; recipients: string[]; error?: string };
      }>('/notifications/test', {});
      await onRefresh();

      const parts: string[] = [];
      if (res.status === 'sent') {
        parts.push(`Email sent via ${res.provider}`);
      } else {
        parts.push(`Email: ${res.error || res.status.replace(/_/g, ' ')}`);
      }
      if (res.whatsapp && res.whatsapp.recipients.length > 0) {
        if (res.whatsapp.status === 'sent') {
          parts.push(`WhatsApp sent via ${res.whatsapp.provider}`);
        } else {
          parts.push(`WhatsApp: ${res.whatsapp.error || res.whatsapp.status.replace(/_/g, ' ')}`);
        }
      }
      setStatus(parts.join(' · '));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Test notification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRateCard = async () => {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      await adminApi.put('/rate-card', {
        version: rcVersion,
        effectiveFrom: rcEffective,
        plans,
        adHocCharges: adHoc,
        volumeTiers: rateCard.volumeTiers,
      });
      await onRefresh();
      setStatus('Schedule 1 Rate Card updated for all future Site Orders.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save Rate Card.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-10">
      {error && (
        <div role="alert" className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]">
          {error}
        </div>
      )}
      {status && (
        <div role="status" className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 text-sm text-[#15803D]">
          {status}
        </div>
      )}

      {/* Real-Time Email (Microsoft 365) & WhatsApp Notifications */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E5EA] pb-4">
          <div>
            <p className="text-xs text-[#6E6E73]">
              Email: <span className="font-mono font-medium text-[#1D1D1F]">{notificationSettings.providerStatus}</span>
              {' · '}
              WhatsApp:{' '}
              <span className="font-mono font-medium text-[#1D1D1F]">
                {notificationSettings.whatsappProviderStatus ?? 'not_configured'}
              </span>
            </p>
            <h2 className="mt-1 text-xl font-semibold text-[#1D1D1F]">Real-Time Email &amp; WhatsApp Alerts</h2>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={handleTestNotification} disabled={busy} className="tc-btn-secondary text-xs py-2">
              <Send className="h-3.5 w-3.5" />
              Send Test Alert
            </button>
            <button type="button" onClick={handleSaveNotifications} disabled={busy} className="tc-btn-primary text-xs py-2">
              <Save className="h-3.5 w-3.5" />
              Save Recipients
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="rounded-xl border border-[#E5E5EA] p-5 space-y-4">
            <h3 className="text-sm font-semibold text-[#1D1D1F]">Email Recipients (Microsoft 365)</h3>
            <div className="flex gap-2">
              <input
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddRecipient();
                  }
                }}
                placeholder="connect@tconnect.africa"
                className="tc-input flex-1"
              />
              <button type="button" onClick={handleAddRecipient} className="tc-btn-secondary text-xs">
                <Plus className="h-3.5 w-3.5" />
                Add
              </button>
            </div>

            <div className="divide-y divide-[#E5E5EA] rounded-lg border border-[#E5E5EA]">
              {recipients.length === 0 ? (
                <p className="px-3.5 py-2.5 text-xs text-[#6E6E73]">No email recipients added.</p>
              ) : (
                recipients.map((addr) => (
                  <div key={addr} className="flex items-center justify-between px-3.5 py-2.5 text-sm">
                    <span className="inline-flex items-center gap-2 text-[#1D1D1F] truncate">
                      <Mail className="h-3.5 w-3.5 text-[#6E6E73] shrink-0" />
                      <span className="truncate">{addr}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setRecipients((prev) => prev.filter((r) => r !== addr))}
                      className="text-[#6E6E73] hover:text-[#B91C1C]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-xl border border-[#E5E5EA] p-5 space-y-4">
            <h3 className="text-sm font-semibold text-[#1D1D1F]">WhatsApp Alert Numbers</h3>
            <div className="flex gap-2">
              <input
                type="tel"
                value={newWhatsapp}
                onChange={(e) => setNewWhatsapp(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddWhatsApp();
                  }
                }}
                placeholder="+26652017346"
                className="tc-input flex-1 font-mono"
              />
              <button type="button" onClick={handleAddWhatsApp} className="tc-btn-secondary text-xs">
                <Plus className="h-3.5 w-3.5" />
                Add
              </button>
            </div>

            <div className="divide-y divide-[#E5E5EA] rounded-lg border border-[#E5E5EA]">
              {whatsappRecipients.length === 0 ? (
                <p className="px-3.5 py-2.5 text-xs text-[#6E6E73]">No WhatsApp numbers added yet.</p>
              ) : (
                whatsappRecipients.map((phone) => (
                  <div key={phone} className="flex items-center justify-between px-3.5 py-2.5 text-sm">
                    <span className="inline-flex items-center gap-2 font-mono text-xs text-[#1D1D1F]">
                      <MessageSquare className="h-3.5 w-3.5 text-[#15803D] shrink-0" />
                      {phone}
                    </span>
                    <button
                      type="button"
                      onClick={() => setWhatsappRecipients((prev) => prev.filter((p) => p !== phone))}
                      className="text-[#6E6E73] hover:text-[#B91C1C]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-xl border border-[#E5E5EA] p-5 space-y-4">
            <h3 className="text-sm font-semibold text-[#1D1D1F]">Alert Triggers</h3>
            <div className="space-y-3 text-sm text-[#1D1D1F]">
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input type="checkbox" checked={notifyApp} onChange={(e) => setNotifyApp(e.target.checked)} className="h-4 w-4 accent-[#1D1D1F]" />
                Client signs &amp; submits Part A Account Application
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input type="checkbox" checked={notifyOrder} onChange={(e) => setNotifyOrder(e.target.checked)} className="h-4 w-4 accent-[#1D1D1F]" />
                Client signs &amp; submits Annexure A Site Order Form
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input type="checkbox" checked={notifyInstall} onChange={(e) => setNotifyInstall(e.target.checked)} className="h-4 w-4 accent-[#1D1D1F]" />
                Client counter-signs Schedule 4 Installation Acceptance Report
              </label>
            </div>
            <p className="text-xs leading-relaxed text-[#6E6E73] pt-2 border-t border-[#E5E5EA]">
              Configure Microsoft 365 (<span className="font-mono">MS_GRAPH_*</span> or <span className="font-mono">SMTP_*</span>) and
              WhatsApp (<span className="font-mono">WHATSAPP_*</span> or <span className="font-mono">TWILIO_*</span>) in your server{' '}
              <span className="font-mono">.env</span>. Alerts fire 24/7 even when the portal is closed.
            </p>
          </div>
        </div>

        {/* Delivery Audit Log */}
        <div className="rounded-xl border border-[#E5E5EA] overflow-hidden">
          <div className="bg-[#F5F5F7] px-4 py-2.5 text-xs font-semibold text-[#1D1D1F]">
            Recent Notification Audit Log
          </div>
          {notificationLogs.length === 0 ? (
            <p className="p-5 text-xs text-[#6E6E73]">No submission notifications logged yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E5E5EA] text-[#6E6E73]">
                  <tr>
                    <th className="px-4 py-2">Time</th>
                    <th className="px-4 py-2">Subject</th>
                    <th className="px-4 py-2">Recipients</th>
                    <th className="px-4 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E5EA]">
                  {notificationLogs.slice(0, 12).map((log) => (
                    <tr key={log.id}>
                      <td className="px-4 py-2.5 font-mono text-[#6E6E73] whitespace-nowrap">
                        {new Date(log.createdAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5 text-[#1D1D1F]">
                        <p className="font-medium">{log.subject}</p>
                        {log.errorMessage && <p className="text-[11px] text-[#6E6E73]">{log.errorMessage}</p>}
                      </td>
                      <td className="px-4 py-2.5 text-[#6E6E73]">{(log.recipients || []).join(', ')}</td>
                      <td className="px-4 py-2.5 font-medium capitalize text-[#1D1D1F]">
                        {log.deliveryStatus.replace(/_/g, ' ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Schedule 1 Rate Card Editor */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E5EA] pb-4">
          <div>
            <p className="text-xs text-[#6E6E73]">Schedule 1 · Master Subscriber Agreement Pricing</p>
            <h2 className="mt-1 text-xl font-semibold text-[#1D1D1F]">Rate Card Configuration</h2>
          </div>
          <button type="button" onClick={handleSaveRateCard} disabled={busy} className="tc-btn-primary text-xs py-2">
            <Save className="h-3.5 w-3.5" />
            Save Rate Card
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-lg">
          <div>
            <label className="block text-xs text-[#6E6E73] mb-1">Rate Card Version</label>
            <input value={rcVersion} onChange={(e) => setRcVersion(e.target.value)} className="tc-input font-mono" />
          </div>
          <div>
            <label className="block text-xs text-[#6E6E73] mb-1">Effective From</label>
            <input type="date" value={rcEffective} onChange={(e) => setRcEffective(e.target.value)} className="tc-input font-mono" />
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-[#E5E5EA]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F5F5F7] text-[#6E6E73]">
              <tr>
                <th className="px-4 py-2.5">Plan</th>
                <th className="px-4 py-2.5">Fair Usage Threshold</th>
                <th className="px-4 py-2.5">Pricing Note (Optional)</th>
                <th className="px-4 py-2.5 text-right w-40">Monthly Fee (M, excl. VAT)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E5EA]">
              {plans.map((p, idx) => (
                <tr key={p.code}>
                  <td className="px-4 py-2.5 font-semibold text-[#1D1D1F]">{p.name}</td>
                  <td className="px-4 py-2.5">
                    <input
                      value={p.fairUsageThreshold}
                      onChange={(e) =>
                        setPlans((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, fairUsageThreshold: e.target.value } : item))
                        )
                      }
                      className="tc-input py-1.5 text-xs"
                    />
                  </td>
                  <td className="px-4 py-2.5">
                    <input
                      value={p.pricingNote ?? ''}
                      onChange={(e) =>
                        setPlans((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, pricingNote: e.target.value || undefined } : item
                          )
                        )
                      }
                      placeholder="e.g. Rental options available"
                      className="tc-input py-1.5 text-xs"
                    />
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {p.isCustom ? (
                      <span className="text-[#6E6E73]">Per Site Order</span>
                    ) : (
                      <input
                        type="number"
                        min={0}
                        value={p.monthlyFeeExclVat}
                        onChange={(e) =>
                          setPlans((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, monthlyFeeExclVat: Number(e.target.value) } : item
                            )
                          )
                        }
                        className="tc-input py-1.5 font-mono text-xs text-right"
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div>
            <label className="block text-xs text-[#6E6E73] mb-1">Transport / km return (M)</label>
            <input type="number" step="0.5" value={adHoc.transportPerKmReturn} onChange={(e) => setAdHoc({ ...adHoc, transportPerKmReturn: Number(e.target.value) })} className="tc-input font-mono" />
          </div>
          <div>
            <label className="block text-xs text-[#6E6E73] mb-1">Aborted Visit Fee (M)</label>
            <input type="number" value={adHoc.abortedVisitFee} onChange={(e) => setAdHoc({ ...adHoc, abortedVisitFee: Number(e.target.value) })} className="tc-input font-mono" />
          </div>
          <div>
            <label className="block text-xs text-[#6E6E73] mb-1">Site Relocation Fee (M)</label>
            <input type="number" value={adHoc.relocationFee} onChange={(e) => setAdHoc({ ...adHoc, relocationFee: Number(e.target.value) })} className="tc-input font-mono" />
          </div>
          <div>
            <label className="block text-xs text-[#6E6E73] mb-1">Reconnection Fee (M)</label>
            <input type="number" value={adHoc.reconnectionFee} onChange={(e) => setAdHoc({ ...adHoc, reconnectionFee: Number(e.target.value) })} className="tc-input font-mono" />
          </div>
          <div>
            <label className="block text-xs text-[#6E6E73] mb-1">Content Filtering (M)</label>
            <input type="number" value={adHoc.contentFilteringFee} onChange={(e) => setAdHoc({ ...adHoc, contentFilteringFee: Number(e.target.value) })} className="tc-input font-mono" />
          </div>
        </div>
      </section>
    </div>
  );
};
