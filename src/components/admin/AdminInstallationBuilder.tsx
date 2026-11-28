import React, { useMemo, useState } from 'react';
import { Camera, Check, Eye, Plus, Save, Send, Trash2 } from 'lucide-react';
import { adminApi, readFileAsBase64 } from '../../lib/api.ts';
import { PHOTO_RECORD_SLOTS, rateWifiSignal } from '../../shared/agreementContent.ts';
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

const DEFAULT_SPEED_TESTS: SpeedTestRow[] = [
  { testLabel: 'Test 1', time: '09:30', toolUsed: 'Starlink App', downloadMbps: '', uploadMbps: '', latencyMs: '', notes: '' },
  { testLabel: 'Test 2', time: '09:35', toolUsed: 'Speedtest.net', downloadMbps: '', uploadMbps: '', latencyMs: '', notes: '' },
  { testLabel: 'Test 3', time: '09:40', toolUsed: 'Starlink App', downloadMbps: '', uploadMbps: '', latencyMs: '', notes: '' },
];

export const AdminInstallationBuilder: React.FC<AdminInstallationBuilderProps> = ({
  siteOrders,
  reports,
  onRefresh,
}) => {
  const [selectedOrderId, setSelectedOrderId] = useState<number>(siteOrders[0]?.id ?? 0);
  const existing = useMemo(
    () => reports.find((r) => r.siteOrderId === selectedOrderId) || null,
    [reports, selectedOrderId]
  );
  const selectedOrder = siteOrders.find((o) => o.id === selectedOrderId) || null;

  const [installationDate, setInstallationDate] = useState(
    existing?.installationDate || new Date().toISOString().split('T')[0]
  );
  const [reportDate, setReportDate] = useState(
    existing?.reportDate || new Date().toISOString().split('T')[0]
  );
  const [teamLead, setTeamLead] = useState(existing?.teamLead || '');
  const [teamMembers, setTeamMembers] = useState(existing?.teamMembers || '');
  const [clientRep, setClientRep] = useState(
    existing?.clientRepresentative || selectedOrder?.onsiteContact?.name || ''
  );
  const [contactNumber, setContactNumber] = useState(
    existing?.contactNumber || selectedOrder?.onsiteContact?.telephone || ''
  );

  const [equipment, setEquipment] = useState(
    existing?.equipmentInstalled || {
      starlinkKitType: 'Starlink Flat High Performance',
      kitSerialNo: '',
      dishSerial: '',
      routerSerial: '',
      serviceLineNo: '',
      plan: selectedOrder?.planCode || '',
      accessPoints: '',
      switches: '',
      upsSurgeProtection: '',
      otherEquipment: '',
    }
  );

  const [details, setDetails] = useState(
    existing?.installationDetails || {
      mountType: 'Non-penetrating roof mount',
      mountHeightM: '',
      mountingSurface: '',
      cableLengthM: '',
      cableEntryMethod: 'Weatherproof gland',
      weatherproofingDone: true,
      powerSource: 'Grid + UPS',
      earthingGrounding: true,
    }
  );

  const [speedTests, setSpeedTests] = useState<SpeedTestRow[]>(
    existing?.speedTests?.length ? existing.speedTests : DEFAULT_SPEED_TESTS
  );
  const [obstructionPct, setObstructionPct] = useState(existing?.obstructionPct || '0%');
  const [serviceWorking, setServiceWorking] = useState(existing?.serviceWorkingAtHandover ?? true);
  const [planMatches, setPlanMatches] = useState(existing?.planMatchesSiteOrder ?? true);

  const [wifiRows, setWifiRows] = useState<WifiCoverageRow[]>(
    existing?.wifiCoverage?.length
      ? existing.wifiCoverage
      : [
          {
            location: 'Router location',
            distanceM: '1',
            band: '5 GHz',
            signalDbm: '-45',
            downloadMbps: '',
            uploadMbps: '',
            ok: true,
          },
        ]
  );

  const [deviations, setDeviations] = useState(existing?.deviations || 'None');
  const [installerNameTitle, setInstallerNameTitle] = useState(
    existing?.installerSignoff?.nameTitle || ''
  );
  const [installerSignature, setInstallerSignature] = useState<string | null>(
    existing?.installerSignoff?.signatureData || null
  );
  const [installerDate, setInstallerDate] = useState(
    existing?.installerSignoff?.date || new Date().toISOString().split('T')[0]
  );

  const [saving, setSaving] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [photoPreview, setPhotoPreview] = useState<{ label: string; url: string } | null>(null);

  const loadOrderIntoEditor = (orderId: number) => {
    setSelectedOrderId(orderId);
    const rep = reports.find((r) => r.siteOrderId === orderId);
    const ord = siteOrders.find((o) => o.id === orderId);
    setInstallationDate(rep?.installationDate || new Date().toISOString().split('T')[0]);
    setReportDate(rep?.reportDate || new Date().toISOString().split('T')[0]);
    setTeamLead(rep?.teamLead || '');
    setTeamMembers(rep?.teamMembers || '');
    setClientRep(rep?.clientRepresentative || ord?.onsiteContact?.name || '');
    setContactNumber(rep?.contactNumber || ord?.onsiteContact?.telephone || '');
    setEquipment(
      rep?.equipmentInstalled || {
        starlinkKitType: 'Starlink Flat High Performance',
        kitSerialNo: '',
        dishSerial: '',
        routerSerial: '',
        serviceLineNo: '',
        plan: ord?.planCode || '',
        accessPoints: '',
        switches: '',
        upsSurgeProtection: '',
        otherEquipment: '',
      }
    );
    setDetails(
      rep?.installationDetails || {
        mountType: 'Non-penetrating roof mount',
        mountHeightM: '',
        mountingSurface: '',
        cableLengthM: '',
        cableEntryMethod: 'Weatherproof gland',
        weatherproofingDone: true,
        powerSource: 'Grid + UPS',
        earthingGrounding: true,
      }
    );
    setSpeedTests(rep?.speedTests?.length ? rep.speedTests : DEFAULT_SPEED_TESTS);
    setObstructionPct(rep?.obstructionPct || '0%');
    setServiceWorking(rep?.serviceWorkingAtHandover ?? true);
    setPlanMatches(rep?.planMatchesSiteOrder ?? true);
    setWifiRows(
      rep?.wifiCoverage?.length
        ? rep.wifiCoverage
        : [
            {
              location: 'Router location',
              distanceM: '1',
              band: '5 GHz',
              signalDbm: '-45',
              downloadMbps: '',
              uploadMbps: '',
              ok: true,
            },
          ]
    );
    setDeviations(rep?.deviations || 'None');
    setInstallerNameTitle(rep?.installerSignoff?.nameTitle || '');
    setInstallerSignature(rep?.installerSignoff?.signatureData || null);
    setInstallerDate(rep?.installerSignoff?.date || new Date().toISOString().split('T')[0]);
    setMessage(null);
    setError(null);
  };

  const averages = useMemo(() => {
    const downs = speedTests.map((t) => parseFloat(t.downloadMbps)).filter((n) => !Number.isNaN(n));
    const ups = speedTests.map((t) => parseFloat(t.uploadMbps)).filter((n) => !Number.isNaN(n));
    const avgDown = downs.length ? (downs.reduce((a, b) => a + b, 0) / downs.length).toFixed(1) : '';
    const avgUp = ups.length ? (ups.reduce((a, b) => a + b, 0) / ups.length).toFixed(1) : '';
    return { avgDown, avgUp };
  }, [speedTests]);

  const handleSave = async (targetStatus: 'draft' | 'awaiting_client_signoff') => {
    if (!selectedOrderId) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      await adminApi.post('/installation-reports', {
        siteOrderId: selectedOrderId,
        status: existing?.status === 'accepted' ? 'accepted' : targetStatus,
        installationDate,
        reportDate,
        teamLead,
        teamMembers,
        clientRepresentative: clientRep,
        contactNumber,
        equipmentInstalled: equipment,
        installationDetails: details,
        speedTests,
        obstructionPct,
        avgDownloadMbps: averages.avgDown,
        avgUploadMbps: averages.avgUp,
        serviceWorkingAtHandover: serviceWorking,
        planMatchesSiteOrder: planMatches,
        wifiCoverage: wifiRows,
        deviations,
        installerSignoff: {
          nameTitle: installerNameTitle,
          signatureData: installerSignature,
          date: installerDate,
        },
      });
      await onRefresh();
      setMessage(
        targetStatus === 'awaiting_client_signoff'
          ? 'Schedule 4 report published for Client handover signature.'
          : 'Installation report saved.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save installation report.');
    } finally {
      setSaving(false);
    }
  };

  const handlePhotoUpload = async (slotIndex: number, file: File | undefined) => {
    if (!file || !existing) return;
    setUploadingSlot(slotIndex);
    setError(null);
    try {
      const mime = file.type as 'image/png' | 'image/jpeg' | 'image/webp';
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(mime)) {
        throw new Error('Upload PNG, JPG, or WEBP photos.');
      }
      const contentBase64 = await readFileAsBase64(file);
      await adminApi.post(`/installation-reports/${existing.id}/photos`, {
        slotIndex,
        fileName: file.name,
        mimeType: mime,
        contentBase64,
        capturedAt: new Date().toISOString(),
        gpsTag: selectedOrder?.gpsCoordinates || '',
      });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Photo upload failed.');
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleViewPhoto = async (photoId: number, label: string) => {
    try {
      const { url } = await adminApi.fetchBlobUrl(`/installation-photos/${photoId}`);
      setPhotoPreview({ label, url });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load photo.');
    }
  };

  const handleDeletePhoto = async (photoId: number) => {
    try {
      await adminApi.delete(`/installation-photos/${photoId}`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete photo.');
    }
  };

  if (siteOrders.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[#D2D2D7] bg-[#FAFAFA] py-14 px-6 text-center space-y-2">
        <p className="text-sm font-medium text-[#1D1D1F]">No Site Orders available yet</p>
        <p className="text-xs text-[#6E6E73]">
          Schedule 4 Installation Reports attach to Annexure A Site Orders once a client submits a Site Order.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E5EA] pb-5">
        <div>
          <p className="text-xs text-[#6E6E73]">Schedule 4 · Site Installation and Acceptance Report</p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight text-[#1D1D1F]">
            Field Installation &amp; Handover Builder
          </h2>
        </div>

        <select
          value={selectedOrderId}
          onChange={(e) => loadOrderIntoEditor(Number(e.target.value))}
          className="tc-input w-auto min-w-[280px]"
        >
          {siteOrders.map((o) => (
            <option key={o.id} value={o.id}>
              {o.siteOrderNo} — {o.siteName} ({o.companyName})
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]">
          {error}
        </div>
      )}
      {message && (
        <div role="status" className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 text-sm text-[#15803D]">
          {message}
        </div>
      )}

      {/* Section 1: Site & Team */}
      <section className="space-y-4">
        <h3 className="text-sm font-semibold text-[#1D1D1F] border-b border-[#E5E5EA] pb-2">
          1. Site &amp; Installation Team Details
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs text-[#6E6E73] mb-1">Installation Date</label>
            <input type="date" value={installationDate} onChange={(e) => setInstallationDate(e.target.value)} className="tc-input font-mono" />
          </div>
          <div>
            <label className="block text-xs text-[#6E6E73] mb-1">Report Date</label>
            <input type="date" value={reportDate} onChange={(e) => setReportDate(e.target.value)} className="tc-input font-mono" />
          </div>
          <div>
            <label className="block text-xs text-[#6E6E73] mb-1">Team Lead</label>
            <input value={teamLead} onChange={(e) => setTeamLead(e.target.value)} placeholder="Lead technician" className="tc-input" />
          </div>
          <div>
            <label className="block text-xs text-[#6E6E73] mb-1">Team Members</label>
            <input value={teamMembers} onChange={(e) => setTeamMembers(e.target.value)} placeholder="Comma-separated names" className="tc-input" />
          </div>
          <div>
            <label className="block text-xs text-[#6E6E73] mb-1">Client Representative</label>
            <input value={clientRep} onChange={(e) => setClientRep(e.target.value)} className="tc-input" />
          </div>
          <div>
            <label className="block text-xs text-[#6E6E73] mb-1">Contact Number</label>
            <input value={contactNumber} onChange={(e) => setContactNumber(e.target.value)} className="tc-input font-mono" />
          </div>
        </div>
      </section>

      {/* Section 2: Equipment Installed */}
      <section className="space-y-4">
        <h3 className="text-sm font-semibold text-[#1D1D1F] border-b border-[#E5E5EA] pb-2">
          2. Equipment Installed &amp; Serial Numbers
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <input value={equipment.starlinkKitType} onChange={(e) => setEquipment({ ...equipment, starlinkKitType: e.target.value })} placeholder="Starlink kit type" className="tc-input" />
          <input value={equipment.kitSerialNo} onChange={(e) => setEquipment({ ...equipment, kitSerialNo: e.target.value })} placeholder="Kit serial no." className="tc-input font-mono" />
          <input value={equipment.dishSerial} onChange={(e) => setEquipment({ ...equipment, dishSerial: e.target.value })} placeholder="Terminal (dish) serial" className="tc-input font-mono" />
          <input value={equipment.routerSerial} onChange={(e) => setEquipment({ ...equipment, routerSerial: e.target.value })} placeholder="Router serial" className="tc-input font-mono" />
          <input value={equipment.serviceLineNo} onChange={(e) => setEquipment({ ...equipment, serviceLineNo: e.target.value })} placeholder="Service line / account no." className="tc-input font-mono" />
          <input value={equipment.accessPoints} onChange={(e) => setEquipment({ ...equipment, accessPoints: e.target.value })} placeholder="Access points (qty, serials)" className="tc-input" />
          <input value={equipment.switches} onChange={(e) => setEquipment({ ...equipment, switches: e.target.value })} placeholder="Switches (qty, serials)" className="tc-input" />
          <input value={equipment.upsSurgeProtection} onChange={(e) => setEquipment({ ...equipment, upsSurgeProtection: e.target.value })} placeholder="UPS / surge protection" className="tc-input" />
        </div>
      </section>

      {/* Section 3: Installation Details */}
      <section className="space-y-4">
        <h3 className="text-sm font-semibold text-[#1D1D1F] border-b border-[#E5E5EA] pb-2">
          3. Physical Installation Specifications
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <input value={details.mountType} onChange={(e) => setDetails({ ...details, mountType: e.target.value })} placeholder="Mount type" className="tc-input" />
          <input value={details.mountHeightM} onChange={(e) => setDetails({ ...details, mountHeightM: e.target.value })} placeholder="Mount height (m)" className="tc-input font-mono" />
          <input value={details.mountingSurface} onChange={(e) => setDetails({ ...details, mountingSurface: e.target.value })} placeholder="Mounting surface" className="tc-input" />
          <input value={details.cableLengthM} onChange={(e) => setDetails({ ...details, cableLengthM: e.target.value })} placeholder="Cable length used (m)" className="tc-input font-mono" />
          <input value={details.cableEntryMethod} onChange={(e) => setDetails({ ...details, cableEntryMethod: e.target.value })} placeholder="Cable entry method" className="tc-input" />
          <input value={details.powerSource} onChange={(e) => setDetails({ ...details, powerSource: e.target.value })} placeholder="Power source" className="tc-input" />
        </div>
        <div className="flex flex-wrap gap-6 text-sm">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={details.weatherproofingDone} onChange={(e) => setDetails({ ...details, weatherproofingDone: e.target.checked })} className="h-4 w-4 accent-[#1D1D1F]" />
            Weatherproofing completed
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={details.earthingGrounding} onChange={(e) => setDetails({ ...details, earthingGrounding: e.target.checked })} className="h-4 w-4 accent-[#1D1D1F]" />
            Earthing / grounding verified
          </label>
        </div>
      </section>

      {/* Section 4: Speed Tests */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E5EA] pb-2">
          <h3 className="text-sm font-semibold text-[#1D1D1F]">4. Speed &amp; Performance at Handover</h3>
          <span className="font-mono text-xs text-[#6E6E73] tabular-nums">
            Average: ↓ {averages.avgDown || '—'} Mbps / ↑ {averages.avgUp || '—'} Mbps
          </span>
        </div>

        <div className="overflow-x-auto rounded-xl border border-[#E5E5EA]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F5F5F7] text-[#6E6E73]">
              <tr>
                <th className="px-3 py-2">Test</th>
                <th className="px-3 py-2">Time</th>
                <th className="px-3 py-2">Tool</th>
                <th className="px-3 py-2">Download (Mbps)</th>
                <th className="px-3 py-2">Upload (Mbps)</th>
                <th className="px-3 py-2">Latency (ms)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E5EA]">
              {speedTests.map((t, idx) => (
                <tr key={idx}>
                  <td className="px-3 py-2 font-medium">{t.testLabel}</td>
                  <td className="px-3 py-2">
                    <input value={t.time} onChange={(e) => setSpeedTests((prev) => prev.map((r, i) => (i === idx ? { ...r, time: e.target.value } : r)))} className="tc-input py-1 font-mono text-xs" />
                  </td>
                  <td className="px-3 py-2">
                    <input value={t.toolUsed} onChange={(e) => setSpeedTests((prev) => prev.map((r, i) => (i === idx ? { ...r, toolUsed: e.target.value } : r)))} className="tc-input py-1 text-xs" />
                  </td>
                  <td className="px-3 py-2">
                    <input value={t.downloadMbps} onChange={(e) => setSpeedTests((prev) => prev.map((r, i) => (i === idx ? { ...r, downloadMbps: e.target.value } : r)))} placeholder="185" className="tc-input py-1 font-mono text-xs" />
                  </td>
                  <td className="px-3 py-2">
                    <input value={t.uploadMbps} onChange={(e) => setSpeedTests((prev) => prev.map((r, i) => (i === idx ? { ...r, uploadMbps: e.target.value } : r)))} placeholder="28" className="tc-input py-1 font-mono text-xs" />
                  </td>
                  <td className="px-3 py-2">
                    <input value={t.latencyMs} onChange={(e) => setSpeedTests((prev) => prev.map((r, i) => (i === idx ? { ...r, latencyMs: e.target.value } : r)))} placeholder="38" className="tc-input py-1 font-mono text-xs" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center gap-6 text-sm">
          <div className="w-48">
            <label className="block text-xs text-[#6E6E73] mb-1">Obstruction (% Starlink App)</label>
            <input value={obstructionPct} onChange={(e) => setObstructionPct(e.target.value)} className="tc-input font-mono py-1.5" />
          </div>
          <label className="inline-flex items-center gap-2 pt-4 cursor-pointer">
            <input type="checkbox" checked={serviceWorking} onChange={(e) => setServiceWorking(e.target.checked)} className="h-4 w-4 accent-[#1D1D1F]" />
            Service working at handover
          </label>
          <label className="inline-flex items-center gap-2 pt-4 cursor-pointer">
            <input type="checkbox" checked={planMatches} onChange={(e) => setPlanMatches(e.target.checked)} className="h-4 w-4 accent-[#1D1D1F]" />
            Plan matches Site Order
          </label>
        </div>
      </section>

      {/* Section 5: Wi-Fi Coverage */}
      <section className="space-y-3">
        <div className="flex items-center justify-between border-b border-[#E5E5EA] pb-2">
          <div>
            <h3 className="text-sm font-semibold text-[#1D1D1F]">5. Wi-Fi Coverage Survey</h3>
            <p className="text-[11px] text-[#6E6E73]">-30 to -60 dBm excellent · -61 to -70 good · -71 to -80 weak · &lt;-80 poor</p>
          </div>
          <button
            type="button"
            onClick={() =>
              setWifiRows((prev) => [
                ...prev,
                { location: '', distanceM: '', band: '5 GHz', signalDbm: '-60', downloadMbps: '', uploadMbps: '', ok: true },
              ])
            }
            className="tc-btn-secondary text-xs py-1.5 px-3"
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
                <th className="px-3 py-2 w-24">Dist (m)</th>
                <th className="px-3 py-2 w-28">Band</th>
                <th className="px-3 py-2 w-28">Signal (dBm)</th>
                <th className="px-3 py-2 w-24">Rating</th>
                <th className="px-3 py-2 w-24">Down</th>
                <th className="px-3 py-2 w-24">Up</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E5EA]">
              {wifiRows.map((row, idx) => {
                const rating = rateWifiSignal(row.signalDbm);
                return (
                  <tr key={idx}>
                    <td className="px-3 py-2">
                      <input value={row.location} onChange={(e) => setWifiRows((p) => p.map((r, i) => (i === idx ? { ...r, location: e.target.value } : r)))} placeholder="Boardroom / Reception" className="tc-input py-1 text-xs" />
                    </td>
                    <td className="px-3 py-2">
                      <input value={row.distanceM} onChange={(e) => setWifiRows((p) => p.map((r, i) => (i === idx ? { ...r, distanceM: e.target.value } : r)))} className="tc-input py-1 font-mono text-xs" />
                    </td>
                    <td className="px-3 py-2">
                      <select value={row.band} onChange={(e) => setWifiRows((p) => p.map((r, i) => (i === idx ? { ...r, band: e.target.value as WifiCoverageRow['band'] } : r)))} className="tc-input py-1 text-xs">
                        <option value="5 GHz">5 GHz</option>
                        <option value="2.4 GHz">2.4 GHz</option>
                        <option value="Dual Band">Dual Band</option>
                      </select>
                    </td>
                    <td className="px-3 py-2">
                      <input value={row.signalDbm} onChange={(e) => setWifiRows((p) => p.map((r, i) => (i === idx ? { ...r, signalDbm: e.target.value } : r)))} className="tc-input py-1 font-mono text-xs" />
                    </td>
                    <td className="px-3 py-2 font-medium text-[#1D1D1F]">{rating.label}</td>
                    <td className="px-3 py-2">
                      <input value={row.downloadMbps} onChange={(e) => setWifiRows((p) => p.map((r, i) => (i === idx ? { ...r, downloadMbps: e.target.value } : r)))} className="tc-input py-1 font-mono text-xs" />
                    </td>
                    <td className="px-3 py-2">
                      <input value={row.uploadMbps} onChange={(e) => setWifiRows((p) => p.map((r, i) => (i === idx ? { ...r, uploadMbps: e.target.value } : r)))} className="tc-input py-1 font-mono text-xs" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 6: 8-Slot Photographic Record */}
      <section className="space-y-3">
        <div className="border-b border-[#E5E5EA] pb-2">
          <h3 className="text-sm font-semibold text-[#1D1D1F]">
            6. Photographic Record (SiteID_01 to SiteID_08)
          </h3>
          <p className="text-xs text-[#6E6E73]">
            {existing
              ? 'Upload geotagged/timestamped installation photos for each of the 8 required slots.'
              : 'Save this installation report once first to unlock the 8 photo upload slots.'}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {PHOTO_RECORD_SLOTS.map((slot) => {
            const uploaded = existing?.photos?.find((p) => p.slotIndex === slot.index);
            return (
              <div key={slot.index} className="rounded-xl border border-[#E5E5EA] bg-[#FAFAFA] p-3.5 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center justify-between text-xs text-[#6E6E73]">
                    <span className="font-mono font-semibold">0{slot.index}</span>
                    {uploaded && <Check className="h-3.5 w-3.5 text-[#15803D]" />}
                  </div>
                  <p className="mt-1 text-xs font-medium text-[#1D1D1F]">{slot.label}</p>
                  {uploaded && <p className="mt-0.5 font-mono text-[11px] text-[#6E6E73] truncate">{uploaded.fileName}</p>}
                </div>

                <div className="flex items-center gap-2">
                  <label
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#D2D2D7] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1D1D1F] transition-colors ${
                      existing ? 'cursor-pointer hover:bg-[#F5F5F7]' : 'opacity-40 pointer-events-none'
                    }`}
                  >
                    <Camera className="h-3.5 w-3.5" />
                    {uploadingSlot === slot.index ? 'Uploading…' : uploaded ? 'Replace' : 'Upload'}
                    <input
                      type="file"
                      accept=".png,.jpg,.jpeg,.webp"
                      disabled={!existing || uploadingSlot === slot.index}
                      onChange={(e) => handlePhotoUpload(slot.index, e.target.files?.[0])}
                      className="hidden"
                    />
                  </label>
                  {uploaded && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleViewPhoto(uploaded.id, slot.label)}
                        className="rounded-lg border border-[#D2D2D7] bg-white p-1.5 text-[#1D1D1F] hover:bg-[#F5F5F7]"
                        title="View photo"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePhoto(uploaded.id)}
                        className="rounded-lg border border-[#D2D2D7] bg-white p-1.5 text-[#6E6E73] hover:text-[#B91C1C]"
                        title="Delete photo"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 7 & 9: Deviations + T-Connect Installer Signature */}
      <section className="space-y-4">
        <h3 className="text-sm font-semibold text-[#1D1D1F] border-b border-[#E5E5EA] pb-2">
          7 &amp; 9. Deviations &amp; T-Connect Installer Sign-Off
        </h3>
        <textarea
          rows={2}
          value={deviations}
          onChange={(e) => setDeviations(e.target.value)}
          placeholder='Deviations from site survey and completion dates (or "None")'
          className="tc-input"
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <input
            value={installerNameTitle}
            onChange={(e) => setInstallerNameTitle(e.target.value)}
            placeholder="T-Connect Installer Name & Title"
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
          label="T-Connect Installer Signature"
          signerName={installerNameTitle}
          value={installerSignature}
          onChange={setInstallerSignature}
        />

        <div className="flex flex-wrap justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={() => handleSave('draft')}
            disabled={saving}
            className="tc-btn-secondary"
          >
            <Save className="h-4 w-4" />
            Save Draft
          </button>
          <button
            type="button"
            onClick={() => handleSave('awaiting_client_signoff')}
            disabled={saving}
            className="tc-btn-accent"
          >
            <Send className="h-4 w-4" />
            {saving ? 'Publishing…' : 'Publish for Client Acceptance'}
          </button>
        </div>
      </section>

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
