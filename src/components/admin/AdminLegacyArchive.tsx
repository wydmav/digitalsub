import React, { useState } from 'react';
import { Archive, Download, FileSpreadsheet, FileUp, Search, Trash2 } from 'lucide-react';
import { adminApi, readFileAsBase64 } from '../../lib/api.ts';
import type { LegacyContractRecord } from '../../shared/types.ts';

interface AdminLegacyArchiveProps {
  contracts: LegacyContractRecord[];
  onRefresh: () => Promise<void>;
}

function parseSimpleCsv(text: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let current: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      current.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      current.push(cell.trim());
      if (current.some((c) => c.length > 0)) rows.push(current);
      current = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || current.length > 0) {
    current.push(cell.trim());
    if (current.some((c) => c.length > 0)) rows.push(current);
  }
  if (rows.length < 2) return [];

  const headers = rows[0].map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, '_'));
  return rows.slice(1).map((cols) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] ?? '';
    });
    return obj;
  });
}

export const AdminLegacyArchive: React.FC<AdminLegacyArchiveProps> = ({ contracts, onRefresh }) => {
  const [search, setSearch] = useState('');
  const [showPdfForm, setShowPdfForm] = useState(false);

  const [companyName, setCompanyName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [repName, setRepName] = useState('');
  const [repEmail, setRepEmail] = useState('');
  const [planSummary, setPlanSummary] = useState('');
  const [monthlyFee, setMonthlyFee] = useState('');
  const [serviceTermMonths, setServiceTermMonths] = useState('12');
  const [signedDate, setSignedDate] = useState('');
  const [notes, setNotes] = useState('');
  const [pdfFile, setPdfFile] = useState<File | null>(null);

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filtered = contracts.filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      c.companyName.toLowerCase().includes(q) ||
      c.accountNumber.toLowerCase().includes(q) ||
      c.repName.toLowerCase().includes(q) ||
      c.planSummary.toLowerCase().includes(q)
    );
  });

  const handleUploadPdfArchive = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      let pdfBase64: string | undefined;
      let pdfFileName: string | undefined;
      let pdfMimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | undefined;

      if (pdfFile) {
        if (!['application/pdf', 'image/png', 'image/jpeg'].includes(pdfFile.type)) {
          throw new Error('Archive attachment must be PDF, PNG, or JPG.');
        }
        pdfBase64 = await readFileAsBase64(pdfFile);
        pdfFileName = pdfFile.name;
        pdfMimeType = pdfFile.type as 'application/pdf' | 'image/png' | 'image/jpeg';
      }

      await adminApi.post('/legacy-contracts/upload-pdf', {
        companyName,
        accountNumber,
        repName,
        repEmail,
        planSummary,
        monthlyFee,
        serviceTermMonths,
        signedDate,
        notes,
        pdfFileName,
        pdfMimeType,
        pdfBase64,
      });
      await onRefresh();
      setCompanyName('');
      setAccountNumber('');
      setRepName('');
      setRepEmail('');
      setPlanSummary('');
      setMonthlyFee('');
      setSignedDate('');
      setNotes('');
      setPdfFile(null);
      setShowPdfForm(false);
      setMessage('Signed contract archived securely in PostgreSQL.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to archive contract.');
    } finally {
      setBusy(false);
    }
  };

  const handleBulkImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    setMessage(null);

    try {
      const text = await file.text();
      let records: Array<Record<string, unknown>> = [];
      let sourceType: 'csv_import' | 'json_import' = 'csv_import';

      if (file.name.toLowerCase().endsWith('.json')) {
        sourceType = 'json_import';
        const parsed = JSON.parse(text);
        const list = Array.isArray(parsed) ? parsed : [parsed];
        records = list.map((item: Record<string, unknown>) => {
          const fd = (item.form_data || item) as Record<string, unknown>;
          return {
            companyName: String(fd.company_name || fd.registeredName || item.companyName || 'Imported Client'),
            accountNumber: String(fd.account_number || item.accountNumber || ''),
            repName: String(fd.rep_name || fd.declarant_name || item.repName || ''),
            repEmail: String(fd.rep_email || item.repEmail || ''),
            planSummary: String(fd.product_package || item.planSummary || ''),
            monthlyFee: String(fd.monthly_fee || item.monthlyFee || ''),
            serviceTermMonths: String(fd.service_term || item.serviceTermMonths || ''),
            signedDate: String(fd.declaration_date || item.created_at || item.signedDate || '').slice(0, 10),
            status: String(item.status || 'signed'),
            notes: 'Imported from legacy portal JSON export',
            rawMetadata: item,
          };
        });
      } else {
        const rows = parseSimpleCsv(text);
        records = rows.map((row) => ({
          companyName:
            row.company_name || row.company || row.registered_name || row.client || 'Imported Client',
          accountNumber: row.account_number || row.account_no || '',
          repName: row.rep_name || row.representative || row.owner_name || '',
          repEmail: row.rep_email || row.email || '',
          planSummary: row.product_package || row.package || row.plan || '',
          monthlyFee: row.monthly_fee || row.monthly || '',
          serviceTermMonths: row.service_term || row.term || '',
          signedDate: (row.declaration_date || row.submitted || row.created_at || '').slice(0, 10),
          status: row.status || 'signed',
          notes: 'Imported from legacy portal CSV export',
          rawMetadata: row,
        }));
      }

      if (records.length === 0) {
        throw new Error('No contract rows found in the selected file.');
      }

      const res = await adminApi.post<{ importedCount: number }>('/legacy-contracts/import', {
        sourceType,
        records,
      });
      await onRefresh();
      setMessage(`Imported ${res.importedCount} signed contract(s) into PostgreSQL archive.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed. Verify CSV or JSON format.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await adminApi.delete(`/legacy-contracts/${id}`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove record.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E5EA] pb-5">
        <div>
          <p className="text-xs text-[#6E6E73]">Historical Agreements · Preserved inside your new PostgreSQL database</p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight text-[#1D1D1F]">
            Legacy Signed Contracts Archive
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="tc-btn-secondary text-xs py-2 cursor-pointer">
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Import CSV / JSON
            <input
              type="file"
              accept=".csv,.json"
              onChange={handleBulkImportFile}
              disabled={busy}
              className="hidden"
            />
          </label>
          <button
            type="button"
            onClick={() => setShowPdfForm((v) => !v)}
            className="tc-btn-primary text-xs py-2"
          >
            <FileUp className="h-3.5 w-3.5" />
            {showPdfForm ? 'Close Form' : 'Archive Signed PDF'}
          </button>
        </div>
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

      {showPdfForm && (
        <form onSubmit={handleUploadPdfArchive} className="rounded-xl border border-[#D2D2D7] bg-[#F5F5F7] p-5 space-y-4">
          <h3 className="text-sm font-semibold text-[#1D1D1F]">Upload Already-Signed Agreement</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <input required value={companyName} onChange={(e) => setCompanyName(e.target.value)} placeholder="Company name *" className="tc-input" />
            <input value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} placeholder="Account number" className="tc-input font-mono" />
            <input value={repName} onChange={(e) => setRepName(e.target.value)} placeholder="Signatory / Rep name" className="tc-input" />
            <input type="email" value={repEmail} onChange={(e) => setRepEmail(e.target.value)} placeholder="Rep email" className="tc-input" />
            <input value={planSummary} onChange={(e) => setPlanSummary(e.target.value)} placeholder="Package (e.g. Connect Ultra 1TB)" className="tc-input" />
            <input value={monthlyFee} onChange={(e) => setMonthlyFee(e.target.value)} placeholder="Monthly fee (M)" className="tc-input font-mono" />
            <input value={serviceTermMonths} onChange={(e) => setServiceTermMonths(e.target.value)} placeholder="Term (months)" className="tc-input font-mono" />
            <input type="date" value={signedDate} onChange={(e) => setSignedDate(e.target.value)} className="tc-input font-mono" />
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg"
              onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
              className="tc-input text-xs file:mr-2 file:rounded file:border-0 file:bg-[#1D1D1F] file:px-2.5 file:py-1 file:text-xs file:text-white"
            />
          </div>
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Archive notes" className="tc-input" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowPdfForm(false)} className="tc-btn-secondary text-xs">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="tc-btn-primary text-xs">
              {busy ? 'Archiving…' : 'Save to Archive'}
            </button>
          </div>
        </form>
      )}

      {/* Search */}
      <div className="relative max-w-md">
        <Search className="h-4 w-4 text-[#86868B] absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search archived contracts by company, account, or plan…"
          className="tc-input pl-10"
        />
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#D2D2D7] bg-[#FAFAFA] py-12 px-6 text-center space-y-2">
          <Archive className="h-6 w-6 mx-auto text-[#86868B]" />
          <p className="text-sm font-medium text-[#1D1D1F]">No archived legacy contracts yet</p>
          <p className="text-xs text-[#6E6E73] max-w-md mx-auto">
            Export CSV/JSON from your previous portal and click <strong>Import CSV / JSON</strong>, or upload individual
            signed PDF agreements so all historical clients remain safely stored here.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E5E5EA]">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F5F5F7] text-xs text-[#6E6E73]">
              <tr>
                <th className="px-4 py-3">Company</th>
                <th className="px-4 py-3">Account No.</th>
                <th className="px-4 py-3">Plan &amp; Fee</th>
                <th className="px-4 py-3">Signed Date</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E5EA]">
              {filtered.map((c) => (
                <tr key={c.id} className="hover:bg-[#FAFAFA]">
                  <td className="px-4 py-3">
                    <p className="font-medium text-[#1D1D1F]">{c.companyName}</p>
                    {c.repName && (
                      <p className="text-xs text-[#6E6E73]">
                        {c.repName} {c.repEmail ? `· ${c.repEmail}` : ''}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-[#424245]">{c.accountNumber || '—'}</td>
                  <td className="px-4 py-3 text-xs">
                    <p className="text-[#1D1D1F]">{c.planSummary || '—'}</p>
                    {c.monthlyFee && <p className="font-mono text-[#6E6E73]">{c.monthlyFee}</p>}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-[#6E6E73]">{c.signedDate || '—'}</td>
                  <td className="px-4 py-3 text-xs text-[#6E6E73] capitalize">{c.sourceType.replace(/_/g, ' ')}</td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-2">
                      {c.pdfFileName && (
                        <button
                          type="button"
                          onClick={() =>
                            adminApi.downloadFile(`/legacy-contracts/${c.id}/download`, c.pdfFileName || 'contract.pdf')
                          }
                          className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-[#1D1D1F] hover:bg-[#F5F5F7]"
                        >
                          <Download className="h-3.5 w-3.5" />
                          PDF
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDelete(c.id)}
                        className="rounded-md p-1 text-[#6E6E73] hover:text-[#B91C1C]"
                        title="Remove archived record"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
