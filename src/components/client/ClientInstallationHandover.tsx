import React, { useState } from 'react';
import { CheckCircle2, ClipboardCheck, Eye, Wifi } from 'lucide-react';
import { clientApi } from '../../lib/api.ts';
import { rateWifiSignal } from '../../shared/agreementContent.ts';
import type { InstallationReportRecord } from '../../shared/types.ts';
import { SignatureStudio } from '../SignatureStudio.tsx';

interface ClientInstallationHandoverProps {
  reports: InstallationReportRecord[];
  defaultRepName: string;
  onReportAccepted: (updated: InstallationReportRecord) => void;
}

export const ClientInstallationHandover: React.FC<ClientInstallationHandoverProps> = ({
  reports,
  defaultRepName,
  onReportAccepted,
}) => {
  const [selectedId, setSelectedId] = useState<number | null>(reports[0]?.id ?? null);
  const [satisfied, setSatisfied] = useState<boolean>(true);
  const [comments, setComments] = useState<string>('');
  const [nameTitle, setNameTitle] = useState<string>(defaultRepName);
  const [date, setDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [signatureData, setSignatureData] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [photoPreview, setPhotoPreview] = useState<{ label: string; url: string } | null>(null);

  const active = reports.find((r) => r.id === selectedId) || reports[0] || null;

  const handleSignAccept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!active) return;
    if (!signatureData) {
      setError('Please sign using the Signature Studio to confirm installation handover.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const updated = await clientApi.post<InstallationReportRecord>(
        `/installation-reports/${active.id}/accept`,
        {
          clientSatisfied: satisfied,
          clientComments: comments,
          nameTitle,
          signatureData,
          date,
        }
      );
      onReportAccepted({ ...active, ...updated });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit handover sign-off.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleViewPhoto = async (photoId: number, label: string) => {
    try {
      const { url } = await clientApi.fetchBlobUrl(`/installation-photos/${photoId}`);
      setPhotoPreview({ label, url });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load photo.');
    }
  };

  if (reports.length === 0) {
    return (
      <div className="space-y-6">
        <div className="border-b border-[#E5E5EA] pb-5">
          <p className="text-xs text-[#6E6E73]">Schedule 4 · Completed at installation &amp; signed at handover</p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-[#1D1D1F]">
            Installation &amp; Acceptance Reports
          </h1>
        </div>
        <div className="rounded-xl border border-dashed border-[#D2D2D7] bg-[#FAFAFA] py-14 px-6 text-center space-y-2">
          <ClipboardCheck className="h-6 w-6 mx-auto text-[#86868B]" />
          <p className="text-sm font-medium text-[#1D1D1F]">No installation reports ready for sign-off</p>
          <p className="text-xs text-[#6E6E73] max-w-md mx-auto">
            Once T-Connect installs Starlink hardware at your Site and publishes the Schedule 4 handover report, you can
            review speed tests, Wi-Fi coverage, and installation photos here and sign off digitally.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E5EA] pb-5">
        <div>
          <p className="text-xs text-[#6E6E73]">Schedule 4 · Site Installation &amp; Acceptance Report</p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-[#1D1D1F]">
            Handover &amp; Acceptance
          </h1>
        </div>

        {reports.length > 1 && (
          <select
            value={active?.id ?? ''}
            onChange={(e) => setSelectedId(Number(e.target.value))}
            className="tc-input w-auto min-w-[240px]"
          >
            {reports.map((r) => (
              <option key={r.id} value={r.id}>
                {r.siteOrderNo} — {r.siteName} ({r.status === 'accepted' ? 'Accepted' : 'Awaiting Sign-off'})
              </option>
            ))}
          </select>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]">
          {error}
        </div>
      )}

      {active && (
        <div className="space-y-8">
          {/* Summary header */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 rounded-xl border border-[#E5E5EA] bg-[#F5F5F7] p-4 text-xs">
            <div>
              <span className="text-[#6E6E73] block">Site</span>
              <span className="font-semibold text-[#1D1D1F]">{active.siteName}</span>
            </div>
            <div>
              <span className="text-[#6E6E73] block">Site Order No.</span>
              <span className="font-mono font-medium text-[#1D1D1F]">{active.siteOrderNo}</span>
            </div>
            <div>
              <span className="text-[#6E6E73] block">Installation Date</span>
              <span className="font-mono text-[#1D1D1F]">{active.installationDate || '—'}</span>
            </div>
            <div>
              <span className="text-[#6E6E73] block">Handover Status</span>
              <span
                className={`font-semibold ${
                  active.status === 'accepted' ? 'text-[#15803D]' : 'text-[#B45309]'
                }`}
              >
                {active.status === 'accepted' ? 'Signed & Accepted' : 'Awaiting Client Sign-off'}
              </span>
            </div>
          </div>

          {/* 2 & 3 Equipment & Installation Details */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="rounded-xl border border-[#E5E5EA] p-5 space-y-2 text-xs">
              <h2 className="text-sm font-semibold text-[#1D1D1F] pb-2 border-b border-[#E5E5EA]">
                Equipment Installed
              </h2>
              <p><span className="text-[#6E6E73]">Starlink Kit:</span> {active.equipmentInstalled?.starlinkKitType || '—'}</p>
              <p><span className="text-[#6E6E73]">Kit Serial:</span> <span className="font-mono">{active.equipmentInstalled?.kitSerialNo || '—'}</span></p>
              <p><span className="text-[#6E6E73]">Dish Serial:</span> <span className="font-mono">{active.equipmentInstalled?.dishSerial || '—'}</span></p>
              <p><span className="text-[#6E6E73]">Router Serial:</span> <span className="font-mono">{active.equipmentInstalled?.routerSerial || '—'}</span></p>
              <p><span className="text-[#6E6E73]">Access Points / Switches:</span> {active.equipmentInstalled?.accessPoints || 'None'} / {active.equipmentInstalled?.switches || 'None'}</p>
            </div>

            <div className="rounded-xl border border-[#E5E5EA] p-5 space-y-2 text-xs">
              <h2 className="text-sm font-semibold text-[#1D1D1F] pb-2 border-b border-[#E5E5EA]">
                Installation Specifications
              </h2>
              <p><span className="text-[#6E6E73]">Mount Type / Height:</span> {active.installationDetails?.mountType || '—'} ({active.installationDetails?.mountHeightM || '—'} m)</p>
              <p><span className="text-[#6E6E73]">Cable Length / Entry:</span> {active.installationDetails?.cableLengthM || '—'} m · {active.installationDetails?.cableEntryMethod || '—'}</p>
              <p><span className="text-[#6E6E73]">Weatherproofing:</span> {active.installationDetails?.weatherproofingDone ? 'Yes' : 'No'}</p>
              <p><span className="text-[#6E6E73]">Earthing / Grounding:</span> {active.installationDetails?.earthingGrounding ? 'Yes' : 'No'}</p>
              <p><span className="text-[#6E6E73]">Obstruction / Average Speed:</span> <span className="font-mono">{active.obstructionPct || '0%'} · ↓ {active.avgDownloadMbps || '—'} / ↑ {active.avgUploadMbps || '—'} Mbps</span></p>
            </div>
          </div>

          {/* 4. Speed Tests */}
          {active.speedTests.length > 0 && (
            <div className="rounded-xl border border-[#E5E5EA] overflow-hidden">
              <div className="bg-[#F5F5F7] px-4 py-2.5 text-xs font-semibold text-[#1D1D1F]">
                4. Internet Speed and Performance at Handover
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E5E5EA] text-[#6E6E73]">
                    <tr>
                      <th className="px-4 py-2">Test</th>
                      <th className="px-4 py-2">Time</th>
                      <th className="px-4 py-2">Tool</th>
                      <th className="px-4 py-2 text-right">Download (Mbps)</th>
                      <th className="px-4 py-2 text-right">Upload (Mbps)</th>
                      <th className="px-4 py-2 text-right">Latency (ms)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E5EA]">
                    {active.speedTests.map((t, i) => (
                      <tr key={i}>
                        <td className="px-4 py-2.5 font-medium">{t.testLabel || `Test ${i + 1}`}</td>
                        <td className="px-4 py-2.5 font-mono">{t.time || '—'}</td>
                        <td className="px-4 py-2.5">{t.toolUsed || 'Starlink App'}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">{t.downloadMbps || '—'}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">{t.uploadMbps || '—'}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">{t.latencyMs || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 5. Wi-Fi Coverage */}
          {active.wifiCoverage.length > 0 && (
            <div className="rounded-xl border border-[#E5E5EA] overflow-hidden">
              <div className="bg-[#F5F5F7] px-4 py-2.5 text-xs font-semibold text-[#1D1D1F] flex items-center gap-2">
                <Wifi className="h-3.5 w-3.5 text-[#6E6E73]" />
                5. Wi-Fi Coverage Survey
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E5E5EA] text-[#6E6E73]">
                    <tr>
                      <th className="px-4 py-2">Location / Room</th>
                      <th className="px-4 py-2 text-right">Distance (m)</th>
                      <th className="px-4 py-2">Band</th>
                      <th className="px-4 py-2 text-right">Signal (dBm)</th>
                      <th className="px-4 py-2">Quality</th>
                      <th className="px-4 py-2 text-right">Down / Up (Mbps)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E5EA]">
                    {active.wifiCoverage.map((row, idx) => {
                      const rating = rateWifiSignal(row.signalDbm);
                      return (
                        <tr key={idx}>
                          <td className="px-4 py-2.5 font-medium">{row.location}</td>
                          <td className="px-4 py-2.5 text-right font-mono">{row.distanceM || '—'}</td>
                          <td className="px-4 py-2.5">{row.band}</td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums">{row.signalDbm || '—'}</td>
                          <td className="px-4 py-2.5 font-medium">{rating.label}</td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                            {row.downloadMbps || '—'} / {row.uploadMbps || '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 6. Photographic Record */}
          {active.photos.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-[#1D1D1F]">6. Photographic Record</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {active.photos.map((photo) => (
                  <button
                    key={photo.id}
                    type="button"
                    onClick={() => handleViewPhoto(photo.id, `${photo.slotIndex}. ${photo.slotLabel}`)}
                    className="text-left rounded-xl border border-[#E5E5EA] bg-[#FAFAFA] p-3.5 hover:border-[#1D1D1F] transition-colors space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-xs text-[#6E6E73]">
                      <span className="font-mono">0{photo.slotIndex}</span>
                      <Eye className="h-3.5 w-3.5" />
                    </div>
                    <p className="text-xs font-medium text-[#1D1D1F]">{photo.slotLabel}</p>
                    <p className="text-[11px] font-mono text-[#86868B] truncate">{photo.fileName}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 7. Deviations */}
          <div className="rounded-xl border border-[#E5E5EA] p-4 text-xs space-y-1">
            <p className="font-semibold text-[#1D1D1F]">7. Deviations &amp; Outstanding Items (T-Connect)</p>
            <p className="text-[#424245]">{active.deviations || 'None'}</p>
          </div>

          {/* 9. Handover & Acceptance */}
          {active.status === 'accepted' ? (
            <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-6 space-y-4">
              <div className="flex items-center gap-2 text-[#15803D] font-semibold text-sm">
                <CheckCircle2 className="h-5 w-5" />
                Handover Signed &amp; Accepted
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <p className="text-[#6E6E73]">Client Representative</p>
                  <p className="font-medium text-[#1D1D1F]">{active.clientSignoff?.nameTitle}</p>
                  <p className="font-mono text-[#6E6E73]">{active.clientSignoff?.date}</p>
                </div>
                {active.clientSignoff?.signatureData && (
                  <img
                    src={active.clientSignoff.signatureData}
                    alt="Client handover signature"
                    className="h-14 rounded bg-white border border-[#E5E5EA] p-1 object-contain"
                  />
                )}
              </div>
            </div>
          ) : (
            <form onSubmit={handleSignAccept} className="rounded-xl border border-[#D2D2D7] bg-white p-6 space-y-5">
              <h2 className="text-base font-semibold text-[#1D1D1F]">9. Client Handover Acceptance</h2>
              <div className="flex items-center gap-6 text-sm">
                <span className="text-[#424245]">Satisfied with installation?</span>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="satisfied"
                    checked={satisfied}
                    onChange={() => setSatisfied(true)}
                    className="accent-[#1D1D1F]"
                  />
                  Yes
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="satisfied"
                    checked={!satisfied}
                    onChange={() => setSatisfied(false)}
                    className="accent-[#1D1D1F]"
                  />
                  No (state reasons below)
                </label>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#424245] mb-1.5">
                  8. Client Comments on Installation &amp; Workmanship
                </label>
                <textarea
                  rows={3}
                  value={comments}
                  onChange={(e) => setComments(e.target.value)}
                  placeholder="Optional feedback or items noted at handover"
                  className="tc-input"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <input
                  required
                  value={nameTitle}
                  onChange={(e) => setNameTitle(e.target.value)}
                  placeholder="Client Representative Name & Title *"
                  className="tc-input"
                />
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="tc-input font-mono"
                />
              </div>

              <SignatureStudio
                label="Client Handover Acceptance Signature"
                signerName={nameTitle}
                value={signatureData}
                onChange={setSignatureData}
              />

              <div className="flex justify-end">
                <button type="submit" disabled={submitting} className="tc-btn-accent px-6">
                  {submitting ? 'Confirming…' : 'Sign & Confirm Installation Handover'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {photoPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-3xl rounded-2xl bg-white overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E5E5EA] bg-[#F5F5F7] px-5 py-3">
              <p className="text-sm font-medium text-[#1D1D1F]">{photoPreview.label}</p>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(photoPreview.url);
                  setPhotoPreview(null);
                }}
                className="tc-btn-secondary text-xs py-1.5 px-3"
              >
                Close
              </button>
            </div>
            <div className="p-4 flex justify-center bg-[#FAFAFA]">
              <img src={photoPreview.url} alt={photoPreview.label} className="max-h-[70vh] object-contain rounded" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
