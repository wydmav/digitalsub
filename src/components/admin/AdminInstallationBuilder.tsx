import React, { useEffect, useState } from 'react';
import {
  Camera,
  Check,
  Download,
  Eye,
  FileText,
  Plus,
  Save,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import { adminApi } from '../../lib/api.ts';
import {
  COMPLETED_HANDOVER_FORM_SLOT,
  EQUIPMENT_CONDITIONS,
  HANDOVER_WORK_TYPES,
  OTHER_EQUIPMENT_PRESETS,
  PHOTO_RECORD_SLOTS,
  STARLINK_TERMINAL_MODELS,
  rateWifiSignal,
} from '../../shared/agreementContent.ts';
import type {
  InstallationReportRecord,
  SiteOrderRecord,
  SpeedTestRow,
  WifiCoverageRow,
} from '../../shared/types.ts';
import { SignatureStudio } from '../SignatureStudio.tsx';

interface AdminInstallationBuilderProps {
  siteOrders: SiteOrderRecord[];
  reports: InstallationReportRecord[];
  onRefresh: () => Promise<void>;
}

interface StarlinkEquipmentState {
  model: string;
  quantity: number;
  serialNumbers: string[];
  condition: string;
}

interface AdditionalEquipmentRow {
  category: string;
  description: string;
  quantity: number;
  serialNumbers: string[];
  condition: string;
}

const DEFAULT_SPEED_TESTS: SpeedTestRow[] = [
  { testLabel: 'Test 1', time: '', toolUsed: 'Starlink App', downloadMbps: '', uploadMbps: '', latencyMs: '', notes: '' },
  { testLabel: 'Test 2', time: '', toolUsed: 'Speedtest.net', downloadMbps: '', uploadMbps: '', latencyMs: '', notes: '' },
  { testLabel: 'Test 3', time: '', toolUsed: 'Fast.com', downloadMbps: '', uploadMbps: '', latencyMs: '', notes: '' },
];

const DEFAULT_WIFI_ROWS: WifiCoverageRow[] = [
  { location: 'Router Room', distanceM: '1', band: '5 GHz', signalDbm: '-45', downloadMbps: '', uploadMbps: '', ok: true },
  { location: 'Main Office Area', distanceM: '8', band: 'Dual Band', signalDbm: '-58', downloadMbps: '', uploadMbps: '', ok: true },
  { location: 'Boardroom / Reception', distanceM: '15', band: '2.4 GHz', signalDbm: '-66', downloadMbps: '', uploadMbps: '', ok: true },
];

function resizeSerialNumbers(current: string[], nextQty: number): string[] {
  const safeQty = Math.max(1, Math.min(20, Math.floor(nextQty) || 1));
  if (current.length === safeQty) return current;
  if (current.length < safeQty) {
    return [...current, ...Array.from({ length: safeQty - current.length }, () => '')];
  }
  return current.slice(0, safeQty);
}

function hydrateStarlinkState(report?: InstallationReportRecord): StarlinkEquipmentState {
  const structured = report?.equipmentInstalled?.starlinkTerminal;
  if (structured && structured.model) {
    const qty = Math.max(1, Number(structured.quantity || 1));
    return {
      model: structured.model,
      quantity: qty,
      serialNumbers: resizeSerialNumbers(
        Array.isArray(structured.serialNumbers) ? structured.serialNumbers : [''],
        qty
      ),
      condition: structured.condition || 'New',
    };
  }
  // Graceful fallback for older reports
  const legacyModel = report?.equipmentInstalled?.starlinkKitType || '';
  const mappedModel =
    STARLINK_TERMINAL_MODELS.find((m) => m.toLowerCase().includes(legacyModel.toLowerCase())) ||
    STARLINK_TERMINAL_MODELS[1];
  const legacySerial =
    report?.equipmentInstalled?.kitSerialNo || report?.equipmentInstalled?.dishSerial || '';
  return {
    model: mappedModel,
    quantity: 1,
    serialNumbers: [legacySerial],
    condition: 'New',
  };
}

function hydrateAdditionalEquipment(report?: InstallationReportRecord): AdditionalEquipmentRow[] {
  const structured = report?.equipmentInstalled?.additionalEquipment;
  if (Array.isArray(structured) && structured.length > 0) {
    return structured.map((item) => {
      const qty = Math.max(1, Number(item.quantity || 1));
      return {
        category: item.category || OTHER_EQUIPMENT_PRESETS[0],
        description: item.description || '',
        quantity: qty,
        serialNumbers: resizeSerialNumbers(
          Array.isArray(item.serialNumbers) ? item.serialNumbers : [''],
          qty
        ),
        condition: item.condition || 'New',
      };
    });
  }

  // Graceful fallback from legacy flat fields
  const rows: AdditionalEquipmentRow[] = [];
  const eq = report?.equipmentInstalled;
  if (eq?.routerSerial) {
    rows.push({
      category: 'Router / Access Point',
      description: 'Starlink Router',
      quantity: 1,
      serialNumbers: [eq.routerSerial],
      condition: 'New',
    });
  }
  if (eq?.accessPoints) {
    rows.push({
      category: 'Router / Access Point',
      description: eq.accessPoints,
      quantity: 1,
      serialNumbers: [''],
      condition: 'New',
    });
  }
  if (eq?.switches) {
    rows.push({
      category: 'Network Switch',
      description: eq.switches,
      quantity: 1,
      serialNumbers: [''],
      condition: 'New',
    });
  }
  if (eq?.upsSurgeProtection) {
    rows.push({
      category: 'UPS / Surge Protection',
      description: eq.upsSurgeProtection,
      quantity: 1,
      serialNumbers: [''],
      condition: 'New',
    });
  }
  if (eq?.otherEquipment) {
    rows.push({
      category: 'Other Equipment',
      description: eq.otherEquipment,
      quantity: 1,
      serialNumbers: [''],
      condition: 'New',
    });
  }
  return rows;
}

export const AdminInstallationBuilder: React.FC<AdminInstallationBuilderProps> = ({
  siteOrders,
  reports,
  onRefresh,
}) => {
  const [selectedSiteOrderId, setSelectedSiteOrderId] = useState<number>(siteOrders[0]?.id ?? 0);
  const selectedOrder = siteOrders.find((o) => o.id === selectedSiteOrderId) ?? null;
  const existingReport = reports.find((r) => r.siteOrderId === selectedSiteOrderId);

  const [installationDate, setInstallationDate] = useState(new Date().toISOString().split('T')[0]);
  const [reportDate, setReportDate] = useState(new Date().toISOString().split('T')[0]);
  const [teamLead, setTeamLead] = useState('');
  const [teamMembers, setTeamMembers] = useState('');
  const [workTypes, setWorkTypes] = useState<string[]>([HANDOVER_WORK_TYPES[0]]);

  const [starlink, setStarlink] = useState<StarlinkEquipmentState>({
    model: STARLINK_TERMINAL_MODELS[1],
    quantity: 1,
    serialNumbers: [''],
    condition: 'New',
  });
  const [additionalEquipment, setAdditionalEquipment] = useState<AdditionalEquipmentRow[]>([]);

  const [weatherproofingDone, setWeatherproofingDone] = useState(true);
  const [earthingGrounding, setEarthingGrounding] = useState(true);

  const [speedTests, setSpeedTests] = useState<SpeedTestRow[]>(DEFAULT_SPEED_TESTS);
  const [obstructionPct, setObstructionPct] = useState('0.0%');
  const [avgDownloadMbps, setAvgDownloadMbps] = useState('');
  const [avgUploadMbps, setAvgUploadMbps] = useState('');
  const [serviceWorkingAtHandover, setServiceWorkingAtHandover] = useState(true);
  const [planMatchesSiteOrder, setPlanMatchesSiteOrder] = useState(true);
  const [wifiCoverage, setWifiCoverage] = useState<WifiCoverageRow[]>(DEFAULT_WIFI_ROWS);
  const [deviations, setDeviations] = useState('None');
  const [installerName, setInstallerName] = useState('');
  const [installerSig, setInstallerSig] = useState<string | null>(null);
  const [installerDate, setInstallerDate] = useState(new Date().toISOString().split('T')[0]);

  const [saving, setSaving] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState<number | null>(null);
  const [uploadingForm, setUploadingForm] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<{ title: string; url: string; mime: string } | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedSiteOrderId && siteOrders.length > 0) {
      setSelectedSiteOrderId(siteOrders[0].id);
    }
  }, [siteOrders, selectedSiteOrderId]);

  useEffect(() => {
    if (existingReport) {
      setInstallationDate(existingReport.installationDate || new Date().toISOString().split('T')[0]);
      setReportDate(existingReport.reportDate || new Date().toISOString().split('T')[0]);
      setTeamLead(existingReport.teamLead || '');
      setTeamMembers(existingReport.teamMembers || '');
      const savedWorkTypes = existingReport.installationDetails?.workTypes;
      setWorkTypes(
        Array.isArray(savedWorkTypes) && savedWorkTypes.length > 0
          ? savedWorkTypes
          : [HANDOVER_WORK_TYPES[0]]
      );
      setStarlink(hydrateStarlinkState(existingReport));
      setAdditionalEquipment(hydrateAdditionalEquipment(existingReport));
      setWeatherproofingDone(existingReport.installationDetails?.weatherproofingDone ?? true);
      setEarthingGrounding(existingReport.installationDetails?.earthingGrounding ?? true);
      setSpeedTests(existingReport.speedTests?.length ? existingReport.speedTests : DEFAULT_SPEED_TESTS);
      setObstructionPct(existingReport.obstructionPct || '0.0%');
      setAvgDownloadMbps(existingReport.avgDownloadMbps || '');
      setAvgUploadMbps(existingReport.avgUploadMbps || '');
      setServiceWorkingAtHandover(existingReport.serviceWorkingAtHandover ?? true);
      setPlanMatchesSiteOrder(existingReport.planMatchesSiteOrder ?? true);
      setWifiCoverage(existingReport.wifiCoverage?.length ? existingReport.wifiCoverage : DEFAULT_WIFI_ROWS);
      setDeviations(existingReport.deviations || 'None');
      setInstallerName(existingReport.installerSignoff?.nameTitle || existingReport.teamLead || '');
      setInstallerSig(existingReport.installerSignoff?.signatureData || null);
      setInstallerDate(existingReport.installerSignoff?.date || new Date().toISOString().split('T')[0]);
    } else if (selectedOrder) {
      setInstallationDate(new Date().toISOString().split('T')[0]);
      setReportDate(new Date().toISOString().split('T')[0]);
      setTeamLead('');
      setTeamMembers('');
      setWorkTypes([HANDOVER_WORK_TYPES[0]]);
      setStarlink({
        model: STARLINK_TERMINAL_MODELS[1],
        quantity: 1,
        serialNumbers: [''],
        condition: 'New',
      });
      setAdditionalEquipment([]);
      setWeatherproofingDone(true);
      setEarthingGrounding(true);
      setSpeedTests(DEFAULT_SPEED_TESTS);
      setObstructionPct('0.0%');
      setAvgDownloadMbps('');
      setAvgUploadMbps('');
      setServiceWorkingAtHandover(true);
      setPlanMatchesSiteOrder(true);
      setWifiCoverage(DEFAULT_WIFI_ROWS);
      setDeviations('None');
      setInstallerName('');
      setInstallerSig(null);
      setInstallerDate(new Date().toISOString().split('T')[0]);
    }
    setBanner(null);
    setError(null);
  }, [selectedSiteOrderId, existingReport?.id, selectedOrder?.id]);

  const toggleWorkType = (workType: string) => {
    setWorkTypes((prev) =>
      prev.includes(workType) ? prev.filter((item) => item !== workType) : [...prev, workType]
    );
  };

  const buildPayload = (status: 'draft' | 'awaiting_client_signoff') => ({
    siteOrderId: selectedSiteOrderId,
    status,
    installationDate,
    reportDate,
    teamLead,
    teamMembers,
    // Keep clientRepresentative & contactNumber synced automatically from Site Order without asking staff to re-type
    clientRepresentative: selectedOrder?.onsiteContact?.name || '',
    contactNumber: selectedOrder?.onsiteContact?.telephone || '',
    equipmentInstalled: {
      starlinkTerminal: {
        model: starlink.model,
        quantity: starlink.quantity,
        serialNumbers: starlink.serialNumbers.map((s) => s.trim()),
        condition: starlink.condition,
      },
      additionalEquipment: additionalEquipment.map((item) => ({
        category: item.category,
        description: item.description.trim(),
        quantity: item.quantity,
        serialNumbers: item.serialNumbers.map((s) => s.trim()),
        condition: item.condition,
      })),
      // Keep summary mirror for backward compatibility in exports/emails
      starlinkKitType: starlink.model,
      kitSerialNo: starlink.serialNumbers.filter(Boolean).join(', '),
      plan: selectedOrder?.planCode || '',
    },
    installationDetails: {
      workTypes,
      weatherproofingDone,
      earthingGrounding,
    },
    speedTests,
    obstructionPct,
    avgDownloadMbps,
    avgUploadMbps,
    serviceWorkingAtHandover,
    planMatchesSiteOrder,
    wifiCoverage,
    deviations,
    installerSignoff: installerName
      ? { nameTitle: installerName, signatureData: installerSig, date: installerDate }
      : null,
  });

  const ensureReportSaved = async (): Promise<number | null> => {
    if (existingReport?.id) return existingReport.id;
    const created = await adminApi.post<InstallationReportRecord>(
      '/installation-reports',
      buildPayload('draft')
    );
    await onRefresh();
    return created.id;
  };

  const handleSaveReport = async (status: 'draft' | 'awaiting_client_signoff') => {
    if (!selectedSiteOrderId) return;
    setError(null);
    setBanner(null);

    if (status === 'awaiting_client_signoff') {
      if (workTypes.length === 0) {
        setError('Tick at least one Type of Work in Section B before publishing for client sign-off.');
        return;
      }
      const missingStarlinkSerial = starlink.serialNumbers.some((sn) => !sn.trim());
      if (missingStarlinkSerial) {
        setError('Enter the serial number for every installed Starlink terminal before publishing.');
        return;
      }
    }

    setSaving(true);
    try {
      await adminApi.post('/installation-reports', buildPayload(status));
      await onRefresh();
      setBanner(
        status === 'awaiting_client_signoff'
          ? 'Handover report published to the Client Portal and notification email sent.'
          : 'Installation handover draft saved.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save installation report.');
    } finally {
      setSaving(false);
    }
  };

  const handlePhotoUpload = async (slotIndex: number, file: File | null) => {
    if (!file) return;
    setError(null);
    setBanner(null);
    setUploadingSlot(slotIndex);
    try {
      const reportId = await ensureReportSaved();
      if (!reportId) throw new Error('Unable to initialize handover report before uploading.');
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Failed to read image file'));
        reader.readAsDataURL(file);
      });
      await adminApi.post(`/installation-reports/${reportId}/photos`, {
        slotIndex,
        fileName: file.name,
        mimeType: file.type,
        contentBase64: dataUrl,
        capturedAt: new Date(file.lastModified).toISOString(),
        gpsTag: selectedOrder?.gpsCoordinates || '',
      });
      await onRefresh();
      setBanner(`Photo slot 0${slotIndex} uploaded.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Photo upload failed.');
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleCompletedFormUpload = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setBanner(null);
    setUploadingForm(true);
    try {
      const reportId = await ensureReportSaved();
      if (!reportId) throw new Error('Unable to initialize handover report before uploading.');
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Failed to read completed handover form file'));
        reader.readAsDataURL(file);
      });
      await adminApi.post(`/installation-reports/${reportId}/completed-form`, {
        fileName: file.name,
        mimeType: file.type,
        contentBase64: dataUrl,
      });
      await onRefresh();
      setBanner(`Completed handover form "${file.name}" uploaded successfully.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Completed handover form upload failed.');
    } finally {
      setUploadingForm(false);
    }
  };

  const handleDeleteAttachment = async (photoId: number, label: string) => {
    setError(null);
    try {
      await adminApi.delete(`/installation-photos/${photoId}`);
      await onRefresh();
      setBanner(`${label} removed.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove file.');
    }
  };

  const handlePreviewAttachment = async (photoId: number, title: string) => {
    try {
      const { url, contentType } = await adminApi.fetchBlobUrl(`/installation-photos/${photoId}`);
      setPreviewDoc({ title, url, mime: contentType });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to preview file.');
    }
  };

  const handleDownloadAttachment = async (photoId: number, fileName: string) => {
    try {
      await adminApi.downloadFile(`/installation-photos/${photoId}?download=1`, fileName);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download file.');
    }
  };

  const addEquipmentRow = () => {
    setAdditionalEquipment((prev) => [
      ...prev,
      {
        category: OTHER_EQUIPMENT_PRESETS[0],
        description: '',
        quantity: 1,
        serialNumbers: [''],
        condition: 'New',
      },
    ]);
  };

  const updateEquipmentRow = (idx: number, patch: Partial<AdditionalEquipmentRow>) => {
    setAdditionalEquipment((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const nextQty = patch.quantity !== undefined ? Math.max(1, Math.min(20, patch.quantity)) : row.quantity;
        const nextSerials =
          patch.serialNumbers !== undefined
            ? patch.serialNumbers
            : patch.quantity !== undefined
              ? resizeSerialNumbers(row.serialNumbers, nextQty)
              : row.serialNumbers;
        return { ...row, ...patch, quantity: nextQty, serialNumbers: nextSerials };
      })
    );
  };

  if (siteOrders.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[#D2D2D7] bg-[#FAFAFA] py-12 px-6 text-center">
        <p className="text-sm font-medium text-[#1D1D1F]">No Site Orders available yet</p>
        <p className="mt-1 text-xs text-[#6E6E73]">
          Once a client submits an Annexure A Site Order, you can build its Installation &amp; Handover Report here.
        </p>
      </div>
    );
  }

  const allAttachments = existingReport?.photos ?? [];
  const completedFormFile = allAttachments.find((p) => p.slotIndex === COMPLETED_HANDOVER_FORM_SLOT) ?? null;
  const sitePhotos = allAttachments.filter((p) =>
    PHOTO_RECORD_SLOTS.some((slot) => slot.index === p.slotIndex)
  );

  return (
    <div className="space-y-8">
      {/* Site Selector & Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E5EA] pb-5">
        <div>
          <p className="text-xs text-[#6E6E73]">
            Schedule 4 · Client Service Completion, Equipment Serials &amp; Handover Sign-Off
          </p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight text-[#1D1D1F]">
            Field Installation &amp; Handover Builder
          </h2>
        </div>

        <div className="w-full sm:w-80">
          <label className="block text-xs font-medium text-[#424245] mb-1">Select Site Order</label>
          <select
            value={selectedSiteOrderId}
            onChange={(e) => setSelectedSiteOrderId(Number(e.target.value))}
            className="tc-input"
          >
            {siteOrders.map((o) => (
              <option key={o.id} value={o.id}>
                {o.siteOrderNo} — {o.siteName} ({o.companyName})
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]">
          {error}
        </div>
      )}
      {banner && (
        <div role="status" className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 text-sm text-[#15803D]">
          {banner}
        </div>
      )}

      {/* Auto-populated Site Summary (No duplicate Job/Client/Contact/Location entry) */}
      {selectedOrder && (
        <div className="rounded-xl border border-[#E5E5EA] bg-[#F5F5F7] p-4 grid grid-cols-2 lg:grid-cols-5 gap-4 text-xs">
          <div>
            <span className="text-[#6E6E73] block">Job / Site Order No.</span>
            <span className="mt-0.5 font-mono font-semibold text-[#1D1D1F] block">{selectedOrder.siteOrderNo}</span>
          </div>
          <div>
            <span className="text-[#6E6E73] block">Client</span>
            <span className="mt-0.5 font-medium text-[#1D1D1F] block truncate">{selectedOrder.companyName || '—'}</span>
          </div>
          <div>
            <span className="text-[#6E6E73] block">Site &amp; District</span>
            <span className="mt-0.5 font-medium text-[#1D1D1F] block truncate">
              {selectedOrder.siteName} · {selectedOrder.district}
            </span>
          </div>
          <div>
            <span className="text-[#6E6E73] block">On-Site Contact</span>
            <span className="mt-0.5 text-[#1D1D1F] block truncate">
              {selectedOrder.onsiteContact?.name || '—'}
              {selectedOrder.onsiteContact?.telephone ? ` (${selectedOrder.onsiteContact.telephone})` : ''}
            </span>
          </div>
          <div>
            <span className="text-[#6E6E73] block">Handover Status</span>
            <span className="mt-0.5 font-semibold capitalize text-[#1D1D1F] block">
              {(existingReport?.status || 'Not started').replace(/_/g, ' ')}
            </span>
          </div>
        </div>
      )}

      {/* 1. Assignment & Section B: Type of Work */}
      <section className="space-y-4">
        <h3 className="text-base font-semibold text-[#1D1D1F] border-b border-[#E5E5EA] pb-2">
          1. Installation Team &amp; Type of Work
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs text-[#6E6E73] mb-1">Installation Date</label>
            <input
              type="date"
              value={installationDate}
              onChange={(e) => setInstallationDate(e.target.value)}
              className="tc-input font-mono"
            />
          </div>
          <div>
            <label className="block text-xs text-[#6E6E73] mb-1">Report Date</label>
            <input
              type="date"
              value={reportDate}
              onChange={(e) => setReportDate(e.target.value)}
              className="tc-input font-mono"
            />
          </div>
          <div>
            <label className="block text-xs text-[#6E6E73] mb-1">Assigned Technician / Team Lead</label>
            <input
              value={teamLead}
              onChange={(e) => setTeamLead(e.target.value)}
              placeholder="Technician name"
              className="tc-input"
            />
          </div>
          <div>
            <label className="block text-xs text-[#6E6E73] mb-1">Team Members (optional)</label>
            <input
              value={teamMembers}
              onChange={(e) => setTeamMembers(e.target.value)}
              placeholder="Other technicians on site"
              className="tc-input"
            />
          </div>
        </div>

        <div className="space-y-2 pt-1">
          <p className="text-xs font-medium text-[#424245]">Type of Work (tick all that apply)</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {HANDOVER_WORK_TYPES.map((typeLabel) => {
              const checked = workTypes.includes(typeLabel);
              return (
                <label
                  key={typeLabel}
                  className={`flex items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm cursor-pointer transition-colors ${
                    checked
                      ? 'border-[#1D1D1F] bg-[#F5F5F7] text-[#1D1D1F] font-medium'
                      : 'border-[#E5E5EA] bg-white text-[#424245] hover:border-[#D2D2D7]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleWorkType(typeLabel)}
                    className="h-4 w-4 accent-[#1D1D1F]"
                  />
                  <span>{typeLabel}</span>
                </label>
              );
            })}
          </div>
        </div>
      </section>

      {/* 2. Section C: Installed Equipment & Dynamic Serial Numbers */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E5EA] pb-2">
          <div>
            <h3 className="text-base font-semibold text-[#1D1D1F]">
              2. Equipment Installed &amp; Serial Numbers
            </h3>
            <p className="text-xs text-[#6E6E73]">
              Starlink terminal is mandatory. Increasing quantity automatically adds a serial number field for each unit.
            </p>
          </div>
          <button type="button" onClick={addEquipmentRow} className="tc-btn-secondary text-xs py-1.5 px-3">
            <Plus className="h-3.5 w-3.5" />
            Add Other Equipment
          </button>
        </div>

        {/* Mandatory Starlink Terminal Block */}
        <div className="rounded-xl border border-[#D2D2D7] bg-[#FAFAFA] p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#1D1D1F]">
              Starlink Terminal <span className="text-[#EA580C]">*</span>
            </p>
            <span className="text-xs text-[#6E6E73]">Mandatory primary hardware</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
            <div className="md:col-span-5">
              <label className="block text-xs text-[#6E6E73] mb-1">Starlink Model</label>
              <select
                value={starlink.model}
                onChange={(e) => setStarlink((prev) => ({ ...prev, model: e.target.value }))}
                className="tc-input"
              >
                {STARLINK_TERMINAL_MODELS.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs text-[#6E6E73] mb-1">Quantity</label>
              <input
                type="number"
                min={1}
                max={20}
                value={starlink.quantity}
                onChange={(e) => {
                  const nextQty = Math.max(1, Math.min(20, Number(e.target.value) || 1));
                  setStarlink((prev) => ({
                    ...prev,
                    quantity: nextQty,
                    serialNumbers: resizeSerialNumbers(prev.serialNumbers, nextQty),
                  }));
                }}
                className="tc-input font-mono tabular-nums"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs text-[#6E6E73] mb-1">Condition</label>
              <select
                value={starlink.condition}
                onChange={(e) => setStarlink((prev) => ({ ...prev, condition: e.target.value }))}
                className="tc-input"
              >
                {EQUIPMENT_CONDITIONS.map((cond) => (
                  <option key={cond} value={cond}>
                    {cond}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3 space-y-2">
              <label className="block text-xs text-[#6E6E73]">
                Serial Number{starlink.quantity > 1 ? `s (${starlink.quantity})` : ''} <span className="text-[#EA580C]">*</span>
              </label>
              {starlink.serialNumbers.map((sn, snIdx) => (
                <input
                  key={snIdx}
                  value={sn}
                  onChange={(e) =>
                    setStarlink((prev) => ({
                      ...prev,
                      serialNumbers: prev.serialNumbers.map((val, i) => (i === snIdx ? e.target.value : val)),
                    }))
                  }
                  placeholder={starlink.quantity > 1 ? `Serial #${snIdx + 1}` : 'Enter serial number'}
                  className="tc-input font-mono text-xs"
                />
              ))}
            </div>
          </div>
        </div>

        {/* Optional Additional Equipment Rows */}
        {additionalEquipment.length > 0 && (
          <div className="space-y-3">
            {additionalEquipment.map((item, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-[#E5E5EA] bg-white p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#1D1D1F]">Additional Equipment #{idx + 1}</p>
                  <button
                    type="button"
                    onClick={() => setAdditionalEquipment((prev) => prev.filter((_, i) => i !== idx))}
                    className="inline-flex items-center gap-1 text-xs text-[#B91C1C] hover:underline"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
                  <div className="md:col-span-3">
                    <label className="block text-xs text-[#6E6E73] mb-1">Equipment Type</label>
                    <select
                      value={item.category}
                      onChange={(e) => updateEquipmentRow(idx, { category: e.target.value })}
                      className="tc-input text-xs"
                    >
                      {OTHER_EQUIPMENT_PRESETS.map((preset) => (
                        <option key={preset} value={preset}>
                          {preset}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-3">
                    <label className="block text-xs text-[#6E6E73] mb-1">Model / Details</label>
                    <input
                      value={item.description}
                      onChange={(e) => updateEquipmentRow(idx, { description: e.target.value })}
                      placeholder="e.g. UniFi U6 Pro / 8-port switch"
                      className="tc-input text-xs"
                    />
                  </div>

                  <div className="md:col-span-1">
                    <label className="block text-xs text-[#6E6E73] mb-1">Qty</label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={item.quantity}
                      onChange={(e) => updateEquipmentRow(idx, { quantity: Number(e.target.value) || 1 })}
                      className="tc-input font-mono text-xs tabular-nums"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label className="block text-xs text-[#6E6E73] mb-1">Condition</label>
                    <select
                      value={item.condition}
                      onChange={(e) => updateEquipmentRow(idx, { condition: e.target.value })}
                      className="tc-input text-xs"
                    >
                      {EQUIPMENT_CONDITIONS.map((cond) => (
                        <option key={cond} value={cond}>
                          {cond}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-3 space-y-2">
                    <label className="block text-xs text-[#6E6E73]">
                      Serial Number{item.quantity > 1 ? `s (${item.quantity})` : ''}
                    </label>
                    {item.serialNumbers.map((sn, snIdx) => (
                      <input
                        key={snIdx}
                        value={sn}
                        onChange={(e) =>
                          updateEquipmentRow(idx, {
                            serialNumbers: item.serialNumbers.map((val, i) =>
                              i === snIdx ? e.target.value : val
                            ),
                          })
                        }
                        placeholder={item.quantity > 1 ? `Serial #${snIdx + 1}` : 'Serial number (if applicable)'}
                        className="tc-input font-mono text-xs"
                      />
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. Physical Verification Checkboxes Only */}
      <section className="space-y-3">
        <h3 className="text-base font-semibold text-[#1D1D1F] border-b border-[#E5E5EA] pb-2">
          3. Installation Verification Checks
        </h3>
        <div className="flex flex-wrap gap-6 pt-1">
          <label className="inline-flex items-center gap-2.5 text-sm text-[#1D1D1F] cursor-pointer">
            <input
              type="checkbox"
              checked={weatherproofingDone}
              onChange={(e) => setWeatherproofingDone(e.target.checked)}
              className="h-4 w-4 accent-[#1D1D1F]"
            />
            Weatherproofing completed
          </label>
          <label className="inline-flex items-center gap-2.5 text-sm text-[#1D1D1F] cursor-pointer">
            <input
              type="checkbox"
              checked={earthingGrounding}
              onChange={(e) => setEarthingGrounding(e.target.checked)}
              className="h-4 w-4 accent-[#1D1D1F]"
            />
            Earthing / grounding verified
          </label>
        </div>
      </section>

      {/* 4. Speed Tests & Wi-Fi Coverage */}
      <section className="space-y-4">
        <h3 className="text-base font-semibold text-[#1D1D1F] border-b border-[#E5E5EA] pb-2">
          4. Service &amp; Speed Verification
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <input
            value={obstructionPct}
            onChange={(e) => setObstructionPct(e.target.value)}
            placeholder="Obstruction check (%)"
            className="tc-input font-mono"
          />
          <input
            value={avgDownloadMbps}
            onChange={(e) => setAvgDownloadMbps(e.target.value)}
            placeholder="Avg Download (Mbps)"
            className="tc-input font-mono"
          />
          <input
            value={avgUploadMbps}
            onChange={(e) => setAvgUploadMbps(e.target.value)}
            placeholder="Avg Upload (Mbps)"
            className="tc-input font-mono"
          />
        </div>

        <div className="overflow-x-auto rounded-xl border border-[#E5E5EA]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F5F5F7] text-[#6E6E73]">
              <tr>
                <th className="px-3 py-2">Test</th>
                <th className="px-3 py-2">Time</th>
                <th className="px-3 py-2">Tool</th>
                <th className="px-3 py-2">Down (Mbps)</th>
                <th className="px-3 py-2">Up (Mbps)</th>
                <th className="px-3 py-2">Latency (ms)</th>
                <th className="px-3 py-2">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E5EA]">
              {speedTests.map((row, idx) => (
                <tr key={idx}>
                  <td className="px-3 py-2 font-medium">{row.testLabel}</td>
                  {(['time', 'toolUsed', 'downloadMbps', 'uploadMbps', 'latencyMs', 'notes'] as const).map(
                    (field) => (
                      <td key={field} className="px-2 py-1.5">
                        <input
                          value={row[field]}
                          onChange={(e) =>
                            setSpeedTests((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, [field]: e.target.value } : r))
                            )
                          }
                          className="tc-input py-1 px-2 text-xs font-mono"
                        />
                      </td>
                    )
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap gap-6 text-sm">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={serviceWorkingAtHandover}
              onChange={(e) => setServiceWorkingAtHandover(e.target.checked)}
              className="h-4 w-4 accent-[#1D1D1F]"
            />
            Service working at handover
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={planMatchesSiteOrder}
              onChange={(e) => setPlanMatchesSiteOrder(e.target.checked)}
              className="h-4 w-4 accent-[#1D1D1F]"
            />
            Matches Site Order plan
          </label>
        </div>

        {/* Wi-Fi Coverage */}
        <div className="space-y-3 pt-2">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-[#1D1D1F]">Wi-Fi Signal Coverage</h4>
            <button
              type="button"
              onClick={() =>
                setWifiCoverage((prev) => [
                  ...prev,
                  { location: '', distanceM: '', band: 'Dual Band', signalDbm: '', downloadMbps: '', uploadMbps: '', ok: true },
                ])
              }
              className="tc-btn-secondary text-xs py-1 px-2.5"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Room
            </button>
          </div>
          <div className="overflow-x-auto rounded-xl border border-[#E5E5EA]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F5F5F7] text-[#6E6E73]">
                <tr>
                  <th className="px-3 py-2">Location / Room</th>
                  <th className="px-3 py-2 w-24">Dist. (m)</th>
                  <th className="px-3 py-2 w-28">Band</th>
                  <th className="px-3 py-2 w-28">Signal (dBm)</th>
                  <th className="px-3 py-2 w-24">Rating</th>
                  <th className="px-3 py-2 w-24">Down</th>
                  <th className="px-3 py-2 w-24">Up</th>
                  <th className="px-3 py-2 w-12"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E5EA]">
                {wifiCoverage.map((row, idx) => {
                  const rating = rateWifiSignal(row.signalDbm);
                  return (
                    <tr key={idx}>
                      <td className="px-2 py-1.5">
                        <input
                          value={row.location}
                          onChange={(e) =>
                            setWifiCoverage((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, location: e.target.value } : r))
                            )
                          }
                          className="tc-input py-1 px-2 text-xs"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          value={row.distanceM}
                          onChange={(e) =>
                            setWifiCoverage((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, distanceM: e.target.value } : r))
                            )
                          }
                          className="tc-input py-1 px-2 text-xs font-mono"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <select
                          value={row.band}
                          onChange={(e) =>
                            setWifiCoverage((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, band: e.target.value as WifiCoverageRow['band'] } : r
                              )
                            )
                          }
                          className="tc-input py-1 px-2 text-xs"
                        >
                          <option value="2.4 GHz">2.4 GHz</option>
                          <option value="5 GHz">5 GHz</option>
                          <option value="Dual Band">Dual Band</option>
                        </select>
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          value={row.signalDbm}
                          onChange={(e) =>
                            setWifiCoverage((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, signalDbm: e.target.value } : r))
                            )
                          }
                          placeholder="-55"
                          className="tc-input py-1 px-2 text-xs font-mono"
                        />
                      </td>
                      <td className="px-3 py-1.5 font-medium">
                        <span
                          className={
                            rating.tone === 'excellent'
                              ? 'text-[#15803D]'
                              : rating.tone === 'good'
                                ? 'text-[#1D1D1F]'
                                : rating.tone === 'weak'
                                  ? 'text-[#B45309]'
                                  : rating.tone === 'poor'
                                    ? 'text-[#B91C1C]'
                                    : 'text-[#86868B]'
                          }
                        >
                          {rating.label}
                        </span>
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          value={row.downloadMbps}
                          onChange={(e) =>
                            setWifiCoverage((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, downloadMbps: e.target.value } : r))
                            )
                          }
                          className="tc-input py-1 px-2 text-xs font-mono"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          value={row.uploadMbps}
                          onChange={(e) =>
                            setWifiCoverage((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, uploadMbps: e.target.value } : r))
                            )
                          }
                          className="tc-input py-1 px-2 text-xs font-mono"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        <button
                          type="button"
                          onClick={() => setWifiCoverage((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-[#86868B] hover:text-[#B91C1C]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <textarea
          rows={2}
          value={deviations}
          onChange={(e) => setDeviations(e.target.value)}
          placeholder="Deviations, issues or non-standard work notes (default: None)"
          className="tc-input"
        />
      </section>

      {/* 5. 6-Slot Photographic Record (Slots 02, 03, 04, 05, 07, 08 ONLY) */}
      <section className="space-y-4">
        <div className="flex items-center justify-between border-b border-[#E5E5EA] pb-2">
          <div>
            <h3 className="text-base font-semibold text-[#1D1D1F]">
              5. Photographic Record ({sitePhotos.length} / {PHOTO_RECORD_SLOTS.length})
            </h3>
            <p className="text-xs text-[#6E6E73]">
              Required site photos: slots 02, 03, 04, 05, 07, and 08.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {PHOTO_RECORD_SLOTS.map((slot) => {
            const existingPhoto = sitePhotos.find((p) => p.slotIndex === slot.index);
            return (
              <div key={slot.index} className="rounded-xl border border-[#E5E5EA] bg-[#FAFAFA] p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="font-mono text-xs font-semibold text-[#EA580C]">0{slot.index}</span>
                    <p className="text-sm font-medium text-[#1D1D1F]">{slot.label}</p>
                  </div>
                  {existingPhoto && <Check className="h-4 w-4 text-[#15803D] shrink-0" />}
                </div>

                {existingPhoto ? (
                  <div className="space-y-2 text-xs">
                    <p className="font-mono text-[#6E6E73] truncate">{existingPhoto.fileName}</p>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => handlePreviewAttachment(existingPhoto.id, `0${slot.index} · ${slot.label}`)}
                        className="inline-flex items-center gap-1 font-medium text-[#1D1D1F] hover:text-[#EA580C]"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteAttachment(existingPhoto.id, `Photo slot 0${slot.index}`)}
                        className="inline-flex items-center gap-1 text-[#B91C1C] hover:underline"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    </div>
                  </div>
                ) : (
                  <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-[#D2D2D7] bg-white py-3 text-xs font-medium text-[#424245] hover:border-[#1D1D1F]">
                    <Camera className="h-3.5 w-3.5" />
                    {uploadingSlot === slot.index ? 'Uploading…' : 'Upload Photo'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      disabled={uploadingSlot !== null}
                      onChange={(e) => {
                        handlePhotoUpload(slot.index, e.target.files?.[0] ?? null);
                        e.target.value = '';
                      }}
                    />
                  </label>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 6. Upload Completed Handover Form (PDF / Photo — Admin & Technical Team Only) */}
      <section className="space-y-4">
        <div className="border-b border-[#E5E5EA] pb-2">
          <h3 className="text-base font-semibold text-[#1D1D1F]">
            6. Completed Handover Form Upload (Technical Team)
          </h3>
          <p className="text-xs text-[#6E6E73]">
            Upload the completed or scanned Client Service Completion &amp; Sign-Off Form (PDF or photo, max 10 MB).
            Clients can view and download this file from their Handover Portal.
          </p>
        </div>

        <div className="rounded-xl border border-[#D2D2D7] bg-[#F5F5F7] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          {completedFormFile ? (
            <>
              <div className="flex items-start gap-3 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white border border-[#E5E5EA] text-[#1D1D1F]">
                  <FileText className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#1D1D1F] truncate">{completedFormFile.fileName}</p>
                  <p className="text-xs text-[#6E6E73] font-mono">
                    {(completedFormFile.byteSize / 1024).toFixed(0)} KB · Uploaded{' '}
                    {new Date(completedFormFile.uploadedAt).toLocaleDateString()}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handlePreviewAttachment(completedFormFile.id, completedFormFile.fileName)}
                  className="tc-btn-secondary text-xs py-1.5 px-3"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Preview
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadAttachment(completedFormFile.id, completedFormFile.fileName)}
                  className="tc-btn-secondary text-xs py-1.5 px-3"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </button>
                <label className="tc-btn-secondary text-xs py-1.5 px-3 cursor-pointer">
                  <Upload className="h-3.5 w-3.5" />
                  {uploadingForm ? 'Uploading…' : 'Replace'}
                  <input
                    type="file"
                    accept="application/pdf,image/png,image/jpeg,image/webp"
                    className="hidden"
                    disabled={uploadingForm}
                    onChange={(e) => {
                      handleCompletedFormUpload(e.target.files?.[0] ?? null);
                      e.target.value = '';
                    }}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => handleDeleteAttachment(completedFormFile.id, 'Completed handover form')}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#FCA5A5] bg-white px-2.5 py-1.5 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove
                </button>
              </div>
            </>
          ) : (
            <>
              <div>
                <p className="text-sm font-medium text-[#1D1D1F]">No completed handover form uploaded yet</p>
                <p className="text-xs text-[#6E6E73]">
                  Accepted formats: PDF, JPG, PNG, or WEBP (up to 10 MB).
                </p>
              </div>
              <label className="tc-btn-primary text-xs py-2.5 px-4 cursor-pointer shrink-0">
                <Upload className="h-4 w-4" />
                {uploadingForm ? 'Uploading Form…' : 'Upload Completed Handover Form'}
                <input
                  type="file"
                  accept="application/pdf,image/png,image/jpeg,image/webp"
                  className="hidden"
                  disabled={uploadingForm}
                  onChange={(e) => {
                    handleCompletedFormUpload(e.target.files?.[0] ?? null);
                    e.target.value = '';
                  }}
                />
              </label>
            </>
          )}
        </div>
      </section>

      {/* 7. Section E: T-Connect Technician / Team Sign-Off */}
      <section className="space-y-4">
        <h3 className="text-base font-semibold text-[#1D1D1F] border-b border-[#E5E5EA] pb-2">
          7. T-Connect Technician / Team Sign-Off
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <input
            value={installerName}
            onChange={(e) => setInstallerName(e.target.value)}
            placeholder="T-Connect Technician / Team Lead Name & Title"
            className="tc-input"
          />
          <input
            type="date"
            value={installerDate}
            onChange={(e) => setInstallerDate(e.target.value)}
            className="tc-input font-mono"
          />
        </div>
        <SignatureStudio
          label="T-Connect Technician / Team Signature"
          signerName={installerName}
          signerRole="T-Connect Field Engineering"
          value={installerSig}
          onChange={setInstallerSig}
        />

        {/* Read-only view of Client Confirmation & Sign-Off once signed */}
        {existingReport?.status === 'accepted' && existingReport.clientSignoff && (
          <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="space-y-1">
              <p className="font-semibold text-[#15803D]">
                Client Confirmation &amp; Sign-Off Recorded
              </p>
              <p className="text-[#1D1D1F]">
                Confirmation:{' '}
                <strong>
                  {existingReport.clientSatisfied
                    ? 'Work / equipment confirmed satisfactory'
                    : 'Not satisfactory — see comments'}
                </strong>
              </p>
              <p className="text-[#424245]">
                Signed by: {existingReport.clientSignoff.nameTitle} · {existingReport.clientSignoff.date}
              </p>
              {existingReport.clientComments && (
                <p className="text-[#424245]">Comments: {existingReport.clientComments}</p>
              )}
            </div>
            {existingReport.clientSignoff.signatureData && (
              <img
                src={existingReport.clientSignoff.signatureData}
                alt="Client handover signature"
                className="h-14 rounded-lg border border-[#BBF7D0] bg-white p-1.5 object-contain"
              />
            )}
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-3 pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSaveReport('draft')}
            className="tc-btn-secondary"
          >
            <Save className="h-4 w-4" />
            Save Draft
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSaveReport('awaiting_client_signoff')}
            className="tc-btn-accent px-6"
          >
            <Send className="h-4 w-4" />
            Publish for Client Sign-Off
          </button>
        </div>
      </section>

      {/* Attachment / Photo Preview Modal */}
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
