import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ClipboardCheck, Download, Eye, FileText, Image as ImageIcon } from 'lucide-react';
import { clientApi } from '../../lib/api.ts';
import {
  COMPLETED_HANDOVER_FORM_SLOT,
  PHOTO_RECORD_SLOTS,
  rateWifiSignal,
} from '../../shared/agreementContent.ts';
import type {
  InstallationReportRecord,
  MasterApplicationRecord,
} from '../../shared/types.ts';
import { SignatureStudio } from '../SignatureStudio.tsx';

interface ClientInstallationHandoverProps {
  reports: InstallationReportRecord[];
  application: MasterApplicationRecord;
  defaultRepName: string;
  onReportAccepted: (updated: InstallationReportRecord) => void;
}

type SignMode = 'reuse_saved' | 'authorised_signatory' | 'new_authorised';

interface DisplayEquipmentRow {
  description: string;
  serialNumbers: string[];
  quantity: number;
  condition: string;
}

function extractDisplayEquipment(report: InstallationReportRecord): DisplayEquipmentRow[] {
  const rows: DisplayEquipmentRow[] = [];
  const eq = report.equipmentInstalled;

  if (eq?.starlinkTerminal?.model) {
    rows.push({
      description: eq.starlinkTerminal.model,
      serialNumbers: eq.starlinkTerminal.serialNumbers?.filter(Boolean) || [],
      quantity: eq.starlinkTerminal.quantity || 1,
      condition: eq.starlinkTerminal.condition || 'New',
    });
  } else if (eq?.starlinkKitType || eq?.kitSerialNo || eq?.dishSerial) {
    rows.push({
      description: eq.starlinkKitType || 'Starlink Terminal',
      serialNumbers: [eq.kitSerialNo, eq.dishSerial].filter((v): v is string => Boolean(v)),
      quantity: 1,
      condition: 'New',
    });
  }

  if (Array.isArray(eq?.additionalEquipment) && eq.additionalEquipment.length > 0) {
    for (const item of eq.additionalEquipment) {
      const label = item.description ? `${item.category} — ${item.description}` : item.category;
      rows.push({
        description: label,
        serialNumbers: item.serialNumbers?.filter(Boolean) || [],
        quantity: item.quantity || 1,
        condition: item.condition || 'New',
      });
    }
  } else {
    if (eq?.routerSerial) {
      rows.push({
        description: 'Starlink Router',
        serialNumbers: [eq.routerSerial],
        quantity: 1,
        condition: 'New',
      });
    }
    if (eq?.accessPoints) {
      rows.push({
        description: `Access Points — ${eq.accessPoints}`,
        serialNumbers: [],
        quantity: 1,
        condition: 'New',
      });
    }
    if (eq?.switches) {
      rows.push({
        description: `Switches — ${eq.switches}`,
        serialNumbers: [],
        quantity: 1,
        condition: 'New',
      });
    }
    if (eq?.upsSurgeProtection) {
      rows.push({
        description: `UPS / Surge Protection — ${eq.upsSurgeProtection}`,
        serialNumbers: [],
        quantity: 1,
        condition: 'New',
      });
    }
    if (eq?.otherEquipment) {
      rows.push({
        description: eq.otherEquipment,
        serialNumbers: [],
        quantity: 1,
        condition: 'New',
      });
    }
  }

  return rows;
}

export const ClientInstallationHandover: React.FC<ClientInstallationHandoverProps> = ({
  reports,
  application,
  defaultRepName,
  onReportAccepted,
}) => {
  const [selectedId, setSelectedId] = useState<number>(reports[0]?.id ?? 0);
  const selected = reports.find((r) => r.id === selectedId) ?? reports[0] ?? null;

  const hasSavedMasterSignature = Boolean(
    application.clientSignatureData && application.clientSignatureData.length >= 20
  );
  const registeredSignatories = application.signatories ?? [];

  const defaultMasterLabel = [
    application.formData.declarantFullName || defaultRepName,
    application.formData.declarantCapacity,
  ]
    .filter(Boolean)
    .join(' — ');

  const [satisfied, setSatisfied] = useState<boolean>(true);
  const [comments, setComments] = useState('');
  const [signMode, setSignMode] = useState<SignMode>(
    hasSavedMasterSignature ? 'reuse_saved' : 'new_authorised'
  );
  const [selectedSignatoryIndex, setSelectedSignatoryIndex] = useState<number>(0);
  const [nameTitle, setNameTitle] = useState(defaultMasterLabel || defaultRepName);
  const [signatureData, setSignatureData] = useState<string | null>(
    hasSavedMasterSignature ? application.clientSignatureData : null
  );
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{ title: string; url: string; mime: string } | null>(null);

  useEffect(() => {
    if (!selected && reports.length > 0) {
      setSelectedId(reports[0].id);
    }
  }, [reports, selected]);

  const applySignMode = (mode: SignMode, sigIdx = selectedSignatoryIndex) => {
    setSignMode(mode);
    setError(null);
    if (mode === 'reuse_saved' && hasSavedMasterSignature) {
      setNameTitle(defaultMasterLabel || defaultRepName);
      setSignatureData(application.clientSignatureData);
    } else if (mode === 'authorised_signatory' && registeredSignatories[sigIdx]) {
      const sig = registeredSignatories[sigIdx];
      setSelectedSignatoryIndex(sigIdx);
      setNameTitle([sig.fullName, sig.position].filter(Boolean).join(' — '));
      setSignatureData(sig.specimenSignature || null);
    } else {
      setNameTitle('');
      setSignatureData(null);
    }
  };

  const equipmentRows = useMemo(
    () => (selected ? extractDisplayEquipment(selected) : []),
    [selected]
  );

  const openAttachmentPreview = async (photoId: number, title: string) => {
    try {
      const { url, contentType } = await clientApi.fetchBlobUrl(`/installation-photos/${photoId}`);
      setPreviewDoc({ title, url, mime: contentType });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load attachment.');
    }
  };

  const downloadAttachment = async (photoId: number, fileName: string) => {
    try {
      await clientApi.downloadFile(`/installation-photos/${photoId}?download=1`, fileName);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download handover form.');
    }
  };

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setError(null);
    setSuccess(null);

    if (!nameTitle.trim()) {
      setError('Enter the full name and title of the person signing.');
      return;
    }
    if (!signatureData) {
      setError('Please select a saved signature or sign using the Signature Studio before confirming handover.');
      return;
    }

    setSubmitting(true);
    try {
      const updated = await clientApi.post<InstallationReportRecord>(
        `/installation-reports/${selected.id}/accept`,
        {
          clientSatisfied: satisfied,
          clientComments: comments,
          nameTitle: nameTitle.trim(),
          signatureData,
          date,
        }
      );
      onReportAccepted({
        ...selected,
        ...updated,
        photos: selected.photos,
      });
      setSuccess('Handover sign-off recorded. T-Connect has been notified.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit handover sign-off.');
    } finally {
      setSubmitting(false);
    }
  };

  if (reports.length === 0) {
    return (
      <div className="space-y-6">
        <div className="border-b border-[#E5E5EA] pb-5">
          <p className="text-xs text-[#6E6E73]">Schedule 4 · Client Service Completion &amp; Sign-Off</p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-[#1D1D1F]">
            Installation Handover Reports
          </h1>
        </div>
        <div className="rounded-xl border border-dashed border-[#D2D2D7] bg-[#FAFAFA] py-14 px-6 text-center space-y-2">
          <ClipboardCheck className="h-6 w-6 mx-auto text-[#86868B]" />
          <p className="text-sm font-medium text-[#1D1D1F]">No installation reports ready yet</p>
          <p className="text-xs text-[#6E6E73] max-w-md mx-auto">
            Once our field engineers complete your Starlink installation, your equipment serials, site photos, and
            handover sign-off form will appear here.
          </p>
        </div>
      </div>
    );
  }

  const completedFormFile =
    selected?.photos.find((p) => p.slotIndex === COMPLETED_HANDOVER_FORM_SLOT) ?? null;
  const sitePhotos =
    selected?.photos.filter((p) => PHOTO_RECORD_SLOTS.some((slot) => slot.index === p.slotIndex)) ?? [];
  const workTypes = selected?.installationDetails?.workTypes ?? [];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E5EA] pb-5">
        <div>
          <p className="text-xs text-[#6E6E73]">Schedule 4 · Client Service Completion &amp; Sign-Off</p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-[#1D1D1F]">
            Installation Handover
          </h1>
        </div>

        {reports.length > 1 && (
          <select
            value={selected?.id ?? ''}
            onChange={(e) => {
              setSelectedId(Number(e.target.value));
              setError(null);
              setSuccess(null);
            }}
            className="tc-input w-full sm:w-72"
          >
            {reports.map((r) => (
              <option key={r.id} value={r.id}>
                {r.siteOrderNo} — {r.siteName}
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
      {success && (
        <div role="status" className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 text-sm text-[#15803D]">
          {success}
        </div>
      )}

      {selected && (
        <div className="space-y-8">
          {/* Site & Work Summary Header */}
          <div className="rounded-xl border border-[#E5E5EA] bg-[#F5F5F7] p-5 space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
              <div>
                <span className="text-[#6E6E73] block">Site / Order</span>
                <span className="mt-0.5 text-sm font-semibold text-[#1D1D1F] block">{selected.siteName}</span>
                <span className="font-mono text-[#6E6E73]">{selected.siteOrderNo}</span>
              </div>
              <div>
                <span className="text-[#6E6E73] block">Location &amp; Plan</span>
                <span className="mt-0.5 text-sm font-medium text-[#1D1D1F] block">
                  {selected.district || 'Lesotho'} · {selected.planCode || 'Starlink'}
                </span>
                {selected.physicalAddress && (
                  <span className="text-[#6E6E73] block truncate">{selected.physicalAddress}</span>
                )}
              </div>
              <div>
                <span className="text-[#6E6E73] block">Installation Date &amp; Team</span>
                <span className="mt-0.5 font-mono text-sm font-medium text-[#1D1D1F] block">
                  {selected.installationDate || '—'}
                </span>
                <span className="text-[#6E6E73]">{selected.teamLead || 'T-Connect Technical Team'}</span>
              </div>
              <div>
                <span className="text-[#6E6E73] block">Handover Status</span>
                <span
                  className={`mt-0.5 text-sm font-semibold block ${
                    selected.status === 'accepted' ? 'text-[#15803D]' : 'text-[#EA580C]'
                  }`}
                >
                  {selected.status === 'accepted' ? 'Signed & Accepted' : 'Awaiting Your Sign-Off'}
                </span>
                {(selected.avgDownloadMbps || selected.avgUploadMbps) && (
                  <span className="font-mono text-[#6E6E73]">
                    {selected.avgDownloadMbps || '—'}↓ / {selected.avgUploadMbps || '—'}↑ Mbps
                  </span>
                )}
              </div>
            </div>

            {workTypes.length > 0 && (
              <div className="border-t border-[#E5E5EA] pt-3 flex flex-wrap items-center gap-2 text-xs text-[#424245]">
                <span className="font-medium text-[#6E6E73]">Type of Work:</span>
                <span>{workTypes.join(' · ')}</span>
              </div>
            )}
          </div>

          {/* Completed Handover Form (Uploaded by Admin / Technical Team) */}
          {completedFormFile && (
            <div className="rounded-xl border border-[#D2D2D7] bg-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#F5F5F7] text-[#1D1D1F]">
                  <FileText className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[#6E6E73]">Completed Handover Form</p>
                  <p className="text-sm font-semibold text-[#1D1D1F] truncate">{completedFormFile.fileName}</p>
                  <p className="text-xs text-[#6E6E73] font-mono">
                    {(completedFormFile.byteSize / 1024).toFixed(0)} KB
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openAttachmentPreview(completedFormFile.id, completedFormFile.fileName)}
                  className="tc-btn-secondary text-xs py-2 px-3"
                >
                  <Eye className="h-3.5 w-3.5" />
                  View Form
                </button>
                <button
                  type="button"
                  onClick={() => downloadAttachment(completedFormFile.id, completedFormFile.fileName)}
                  className="tc-btn-primary text-xs py-2 px-3"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </button>
              </div>
            </div>
          )}

          {/* Section C: Installed Equipment & Serial Numbers */}
          <div className="space-y-3">
            <h2 className="text-base font-semibold text-[#1D1D1F] border-b border-[#E5E5EA] pb-2">
              Work &amp; Equipment Installed
            </h2>
            {equipmentRows.length === 0 ? (
              <p className="text-xs text-[#6E6E73]">No equipment entries listed yet.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[#E5E5EA]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F5F5F7] text-[#6E6E73]">
                    <tr>
                      <th className="px-4 py-2.5 w-10">#</th>
                      <th className="px-4 py-2.5">Description of Equipment</th>
                      <th className="px-4 py-2.5">Serial Number(s)</th>
                      <th className="px-4 py-2.5 w-16 text-center">Qty</th>
                      <th className="px-4 py-2.5 w-28">Condition</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E5EA] bg-white">
                    {equipmentRows.map((row, idx) => (
                      <tr key={idx}>
                        <td className="px-4 py-3 font-mono text-[#6E6E73]">{idx + 1}</td>
                        <td className="px-4 py-3 font-medium text-[#1D1D1F]">{row.description}</td>
                        <td className="px-4 py-3 font-mono text-[#1D1D1F]">
                          {row.serialNumbers.length > 0 ? row.serialNumbers.join(', ') : '—'}
                        </td>
                        <td className="px-4 py-3 font-mono text-center tabular-nums">{row.quantity}</td>
                        <td className="px-4 py-3 text-[#424245]">{row.condition}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex flex-wrap gap-6 pt-1 text-xs text-[#424245]">
              <span>
                Weatherproofing:{' '}
                <strong className="text-[#1D1D1F]">
                  {selected.installationDetails?.weatherproofingDone ? 'Completed' : 'Pending'}
                </strong>
              </span>
              <span>
                Earthing / grounding:{' '}
                <strong className="text-[#1D1D1F]">
                  {selected.installationDetails?.earthingGrounding ? 'Verified' : 'Pending'}
                </strong>
              </span>
              {selected.obstructionPct && (
                <span>
                  Sky obstruction:{' '}
                  <strong className="font-mono text-[#1D1D1F]">{selected.obstructionPct}</strong>
                </span>
              )}
            </div>
          </div>

          {/* Wi-Fi Coverage Table */}
          {selected.wifiCoverage?.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-base font-semibold text-[#1D1D1F] border-b border-[#E5E5EA] pb-2">
                Wi-Fi Signal Coverage Readings
              </h2>
              <div className="overflow-x-auto rounded-xl border border-[#E5E5EA]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F5F5F7] text-[#6E6E73]">
                    <tr>
                      <th className="px-4 py-2.5">Location</th>
                      <th className="px-4 py-2.5">Distance (m)</th>
                      <th className="px-4 py-2.5">Band</th>
                      <th className="px-4 py-2.5">Signal (dBm)</th>
                      <th className="px-4 py-2.5">Quality</th>
                      <th className="px-4 py-2.5">Down / Up (Mbps)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E5EA]">
                    {selected.wifiCoverage.map((row, idx) => {
                      const rating = rateWifiSignal(row.signalDbm);
                      return (
                        <tr key={idx}>
                          <td className="px-4 py-2.5 font-medium text-[#1D1D1F]">{row.location}</td>
                          <td className="px-4 py-2.5 font-mono">{row.distanceM || '—'}</td>
                          <td className="px-4 py-2.5">{row.band}</td>
                          <td className="px-4 py-2.5 font-mono">{row.signalDbm || '—'}</td>
                          <td className="px-4 py-2.5 font-medium">{rating.label}</td>
                          <td className="px-4 py-2.5 font-mono">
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

          {/* 6-Slot Photographic Record */}
          <div className="space-y-3">
            <h2 className="text-base font-semibold text-[#1D1D1F] border-b border-[#E5E5EA] pb-2">
              Photographic Record ({sitePhotos.length} / {PHOTO_RECORD_SLOTS.length} photos)
            </h2>
            {sitePhotos.length === 0 ? (
              <p className="text-xs text-[#6E6E73]">No site photographs uploaded yet.</p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {sitePhotos.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => openAttachmentPreview(p.id, `0${p.slotIndex} · ${p.slotLabel}`)}
                    className="text-left rounded-xl border border-[#E5E5EA] bg-[#FAFAFA] p-3.5 hover:border-[#1D1D1F] transition-colors space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-semibold text-[#EA580C]">0{p.slotIndex}</span>
                      <ImageIcon className="h-3.5 w-3.5 text-[#86868B]" />
                    </div>
                    <p className="text-xs font-medium text-[#1D1D1F] line-clamp-2">{p.slotLabel}</p>
                    <span className="inline-flex items-center gap-1 text-[11px] text-[#6E6E73]">
                      <Eye className="h-3 w-3" /> View photo
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* T-Connect Technician Sign-Off Preview */}
          {selected.installerSignoff && (
            <div className="rounded-xl border border-[#E5E5EA] bg-[#FAFAFA] p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div className="space-y-1">
                <p className="font-semibold text-[#1D1D1F]">T-Connect Technician / Team Sign-Off</p>
                <p className="text-[#424245]">
                  {selected.installerSignoff.nameTitle || selected.teamLead || 'T-Connect Field Engineer'} ·{' '}
                  <span className="font-mono">{selected.installerSignoff.date || selected.reportDate}</span>
                </p>
              </div>
              {selected.installerSignoff.signatureData && (
                <img
                  src={selected.installerSignoff.signatureData}
                  alt="T-Connect technician signature"
                  className="h-14 rounded-lg border border-[#E5E5EA] bg-white p-1.5 object-contain"
                />
              )}
            </div>
          )}

          {/* Sections D & E: Client Confirmation & Sign-Off */}
          {selected.status === 'accepted' ? (
            <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#15803D]">
                  <CheckCircle2 className="h-4 w-4" />
                  Client Confirmation &amp; Sign-Off Completed
                </div>
                <p className="text-xs text-[#1D1D1F]">
                  Confirmation:{' '}
                  <strong>
                    {selected.clientSatisfied
                      ? 'I confirm the work / equipment above is satisfactory'
                      : 'Not satisfactory — see comments'}
                  </strong>
                </p>
                <p className="text-xs text-[#424245]">
                  Signed by {selected.clientSignoff?.nameTitle} on {selected.clientSignoff?.date}.
                </p>
                {selected.clientComments && (
                  <p className="text-xs text-[#424245]">Comments: {selected.clientComments}</p>
                )}
              </div>
              {selected.clientSignoff?.signatureData && (
                <img
                  src={selected.clientSignoff.signatureData}
                  alt="Client handover signature"
                  className="h-14 rounded-lg border border-[#BBF7D0] bg-white p-1.5 object-contain"
                />
              )}
            </div>
          ) : (
            <form onSubmit={handleAccept} className="rounded-xl border border-[#D2D2D7] bg-[#F5F5F7] p-6 space-y-6">
              {/* Section D: Client Confirmation */}
              <div className="space-y-3">
                <h2 className="text-base font-semibold text-[#1D1D1F]">Client Confirmation</h2>
                <p className="text-xs leading-relaxed text-[#424245]">
                  I, the undersigned, confirm that the work described above has been completed, and that any equipment
                  installed, repaired, replaced, or handed over is present and functioning to my satisfaction at the
                  time of signing.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <label
                    className={`flex items-center gap-2.5 rounded-lg border px-4 py-3 text-sm cursor-pointer transition-colors ${
                      satisfied
                        ? 'border-[#1D1D1F] bg-white text-[#1D1D1F] font-medium'
                        : 'border-[#D2D2D7] bg-white/60 text-[#424245]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={satisfied}
                      onChange={() => setSatisfied(true)}
                      className="h-4 w-4 accent-[#1D1D1F]"
                    />
                    <span>I confirm the work / equipment above is satisfactory</span>
                  </label>
                  <label
                    className={`flex items-center gap-2.5 rounded-lg border px-4 py-3 text-sm cursor-pointer transition-colors ${
                      !satisfied
                        ? 'border-[#1D1D1F] bg-white text-[#1D1D1F] font-medium'
                        : 'border-[#D2D2D7] bg-white/60 text-[#424245]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={!satisfied}
                      onChange={() => setSatisfied(false)}
                      className="h-4 w-4 accent-[#1D1D1F]"
                    />
                    <span>Not satisfactory — see comments</span>
                  </label>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#424245] mb-1">
                    Comments / Concerns {!satisfied && <span className="text-[#EA580C]">*</span>}
                  </label>
                  <textarea
                    rows={2}
                    required={!satisfied}
                    value={comments}
                    onChange={(e) => setComments(e.target.value)}
                    placeholder="Add any handover notes, concerns, or follow-up items…"
                    className="tc-input"
                  />
                </div>
              </div>

              {/* Section E: Flexible Client / Authorised Signatory Sign-Off */}
              <div className="space-y-4 border-t border-[#E5E5EA] pt-5">
                <div>
                  <h2 className="text-base font-semibold text-[#1D1D1F]">Client Sign-Off</h2>
                  <p className="text-xs text-[#6E6E73]">
                    Reuse your saved Master Agreement signature, select an Authorised Signatory on file, or let another
                    authorised person sign directly below.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {hasSavedMasterSignature && (
                    <button
                      type="button"
                      onClick={() => applySignMode('reuse_saved')}
                      className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                        signMode === 'reuse_saved'
                          ? 'border-[#1D1D1F] bg-[#1D1D1F] text-white'
                          : 'border-[#D2D2D7] bg-white text-[#424245] hover:border-[#1D1D1F]'
                      }`}
                    >
                      Reuse My Saved Signature
                    </button>
                  )}
                  {registeredSignatories.length > 0 && (
                    <button
                      type="button"
                      onClick={() => applySignMode('authorised_signatory', selectedSignatoryIndex)}
                      className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                        signMode === 'authorised_signatory'
                          ? 'border-[#1D1D1F] bg-[#1D1D1F] text-white'
                          : 'border-[#D2D2D7] bg-white text-[#424245] hover:border-[#1D1D1F]'
                      }`}
                    >
                      Authorised Signatory on File
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => applySignMode('new_authorised')}
                    className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                      signMode === 'new_authorised'
                        ? 'border-[#1D1D1F] bg-[#1D1D1F] text-white'
                        : 'border-[#D2D2D7] bg-white text-[#424245] hover:border-[#1D1D1F]'
                    }`}
                  >
                    Sign Fresh (Authorised Person)
                  </button>
                </div>

                {signMode === 'authorised_signatory' && registeredSignatories.length > 0 && (
                  <div>
                    <label className="block text-xs font-medium text-[#424245] mb-1">
                      Select Authorised Signatory
                    </label>
                    <select
                      value={selectedSignatoryIndex}
                      onChange={(e) => applySignMode('authorised_signatory', Number(e.target.value))}
                      className="tc-input"
                    >
                      {registeredSignatories.map((sig, idx) => (
                        <option key={sig.id ?? idx} value={idx}>
                          {sig.fullName}
                          {sig.position ? ` — ${sig.position}` : ''}
                          {sig.specimenSignature ? ' (signature on file)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#424245] mb-1">
                      Name &amp; Title <span className="text-[#EA580C]">*</span>
                    </label>
                    <input
                      required
                      value={nameTitle}
                      onChange={(e) => setNameTitle(e.target.value)}
                      placeholder="Full Name & Title"
                      className="tc-input"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#424245] mb-1">Date</label>
                    <input
                      type="date"
                      required
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      className="tc-input font-mono"
                    />
                  </div>
                </div>

                {(signMode === 'reuse_saved' ||
                  (signMode === 'authorised_signatory' &&
                    registeredSignatories[selectedSignatoryIndex]?.specimenSignature)) &&
                signatureData ? (
                  <div className="rounded-xl border border-[#D2D2D7] bg-white p-4 flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-[#1D1D1F]">Reusing Saved Signature</p>
                      <p className="text-xs text-[#6E6E73]">
                        This saved signature will be applied to this handover record for {nameTitle || 'the signatory'}.
                      </p>
                    </div>
                    <img
                      src={signatureData}
                      alt="Saved signature preview"
                      className="h-16 rounded-lg border border-[#E5E5EA] bg-[#FAFAFA] p-2 object-contain"
                    />
                  </div>
                ) : (
                  <SignatureStudio
                    label="Authorised Client Representative Signature"
                    signerName={nameTitle}
                    value={signatureData}
                    onChange={setSignatureData}
                  />
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <p className="text-[11px] text-[#6E6E73]">
                    By signing above, the client acknowledges the details recorded on this form as an accurate record of
                    the work carried out on the stated date.
                  </p>
                  <button type="submit" disabled={submitting} className="tc-btn-accent px-6 shrink-0">
                    {submitting ? 'Recording Sign-Off…' : 'Confirm & Sign Handover'}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Photo / Completed Handover Form Preview Modal */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-3xl rounded-2xl bg-white overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E5E5EA] bg-[#F5F5F7] px-5 py-3">
              <p className="text-sm font-medium text-[#1D1D1F] truncate">{previewDoc.title}</p>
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
            <div className="p-4 flex justify-center bg-[#FAFAFA] max-h-[75vh] overflow-auto">
              {previewDoc.mime === 'application/pdf' ? (
                <iframe
                  src={previewDoc.url}
                  title={previewDoc.title}
                  className="w-full h-[65vh] rounded border border-[#E5E5EA]"
                />
              ) : (
                <img
                  src={previewDoc.url}
                  alt={previewDoc.title}
                  className="max-h-[65vh] rounded-lg object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
