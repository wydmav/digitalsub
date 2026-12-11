import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Eye, FileText, Plus, Printer, Save, Send, Trash2, Upload } from 'lucide-react';
import { clientApi, readFileAsBase64 } from '../../lib/api.ts';
import {
  ENTITY_TYPES,
  INVOICE_FORMATS,
  KYC_DOCUMENT_TYPES,
  TCONNECT_ENTITY,
} from '../../shared/agreementContent.ts';
import type {
  AuthorisedSignatoryItem,
  MasterApplicationRecord,
  PartAFormData,
} from '../../shared/types.ts';
import { SignatureStudio } from '../SignatureStudio.tsx';

interface PartAApplicationFormProps {
  application: MasterApplicationRecord;
  onUpdated: (app: MasterApplicationRecord) => void;
  onOpenPrint: () => void;
  onOpenTerms: () => void;
}

const SECTIONS = [
  { id: 'a1', code: 'A1', title: 'Client Details' },
  { id: 'a2', code: 'A2', title: 'Contacts' },
  { id: 'a3', code: 'A3', title: 'Authorised Signatories' },
  { id: 'a4', code: 'A4', title: 'Invoicing' },
  { id: 'a5', code: 'A5', title: 'Debit Order Authority' },
  { id: 'a6', code: 'A6', title: 'KYC Documentation' },
  { id: 'a7', code: 'A7', title: 'Business Partner' },
  { id: 'a8', code: 'A8', title: 'Declaration & Sign' },
] as const;

export const PartAApplicationForm: React.FC<PartAApplicationFormProps> = ({
  application,
  onUpdated,
  onOpenPrint,
  onOpenTerms,
}) => {
  const [formData, setFormData] = useState<PartAFormData>(application.formData);
  const [signatories, setSignatories] = useState<AuthorisedSignatoryItem[]>(
    application.signatories.length > 0 ? application.signatories : []
  );
  const [clientSignature, setClientSignature] = useState<string | null>(
    application.clientSignatureData
  );
  const [clientInitials, setClientInitials] = useState<string | null>(
    application.clientInitials
  );
  const [activeSignatorySigIdx, setActiveSignatorySigIdx] = useState<number | null>(null);
  const [kycDocType, setKycDocType] = useState<string>(KYC_DOCUMENT_TYPES[0]);
  const [uploadingKyc, setUploadingKyc] = useState(false);
  const [saving, setSaving] = useState(false);
  const [autoSaveState, setAutoSaveState] = useState<'idle' | 'pending' | 'saving' | 'saved'>('idle');
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{ name: string; url: string; mime: string } | null>(null);

  const isLocked = application.status === 'approved';
  const isFirstRenderRef = useRef(true);
  const autoSaveTimerRef = useRef<number | null>(null);
  const saveInFlightRef = useRef(false);
  const latestDraftRef = useRef({
    formData,
    signatories,
    clientSignature,
    clientInitials,
  });

  latestDraftRef.current = {
    formData,
    signatories,
    clientSignature,
    clientInitials,
  };

  const updateField = <K extends keyof PartAFormData>(key: K, value: PartAFormData[K]) => {
    setFormData((prev) => ({ ...prev, [key]: value }));
  };

  const updateContact = (
    role: 'companyRep' | 'technicalContact' | 'accountsContact',
    field: 'name' | 'position' | 'telephone' | 'mobile' | 'email',
    value: string
  ) => {
    setFormData((prev) => ({
      ...prev,
      [role]: { ...prev[role], [field]: value },
    }));
  };

  const persistDraft = useCallback(
    async (silent: boolean) => {
      if (isLocked || saveInFlightRef.current) return;
      saveInFlightRef.current = true;
      if (silent) {
        setAutoSaveState('saving');
      } else {
        setSaving(true);
        setErrorMessage(null);
        setStatusMessage(null);
      }

      const snapshot = latestDraftRef.current;
      try {
        const updated = await clientApi.put<MasterApplicationRecord>('/application/draft', {
          formData: snapshot.formData,
          clientInitials: snapshot.clientInitials,
          clientSignatureData: snapshot.clientSignature,
          signatories: snapshot.signatories.filter((s) => s.fullName.trim().length > 0),
        });
        onUpdated(updated);
        setAutoSaveState('saved');
        if (!silent) {
          setStatusMessage('Draft saved securely to your account.');
          window.setTimeout(() => setStatusMessage(null), 4000);
        }
      } catch (err) {
        setAutoSaveState('pending');
        if (!silent) {
          setErrorMessage(err instanceof Error ? err.message : 'Unable to save draft.');
        }
      } finally {
        saveInFlightRef.current = false;
        if (!silent) {
          setSaving(false);
        }
      }
    },
    [isLocked, onUpdated]
  );

  // Debounced auto-save whenever the user edits ANY Part A field, signatory, initials, or signature
  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }
    if (isLocked) return;
    setAutoSaveState('pending');
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
    }
    autoSaveTimerRef.current = window.setTimeout(() => {
      void persistDraft(true);
    }, 1200);
    return () => {
      if (autoSaveTimerRef.current) {
        window.clearTimeout(autoSaveTimerRef.current);
      }
    };
  }, [formData, signatories, clientSignature, clientInitials, isLocked, persistDraft]);

  const handleSaveDraft = async () => {
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
    }
    await persistDraft(false);
  };

  const handleSubmitApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    if (!formData.registeredName.trim()) {
      setErrorMessage('Please enter the Registered Name in Section A1.');
      return;
    }
    if (!formData.declarantFullName.trim()) {
      setErrorMessage('Please enter the Signatory Full Name in Section A8.');
      return;
    }
    if (!formData.agreedToMasterTerms || !formData.agreedToCreditCheck) {
      setErrorMessage('Please confirm the Declaration & Credit Check checkboxes in Section A8.');
      return;
    }
    if (!clientSignature) {
      setErrorMessage('Please sign using the Signature Studio in Section A8 before submitting.');
      return;
    }

    setSubmitting(true);
    try {
      const updated = await clientApi.post<MasterApplicationRecord>('/application/submit', {
        formData,
        clientInitials,
        clientSignatureData: clientSignature,
        signatories: signatories.filter((s) => s.fullName.trim().length > 0),
      });
      onUpdated(updated);
      setStatusMessage(
        `Application submitted (${updated.accountNumber}). T-Connect has been notified and will review your agreement shortly.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleKycUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setUploadingKyc(true);
    setErrorMessage(null);

    try {
      for (const file of files) {
        const mime = file.type as 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
        if (!['application/pdf', 'image/png', 'image/jpeg', 'image/webp'].includes(mime)) {
          throw new Error(`Unsupported file type for ${file.name}. Use PDF, PNG, JPG, or WEBP.`);
        }
        const contentBase64 = await readFileAsBase64(file);
        const uploaded = await clientApi.post<MasterApplicationRecord['kycAttachments'][number]>(
          '/application/kyc',
          {
            documentType: kycDocType,
            fileName: file.name,
            mimeType: mime,
            contentBase64,
          }
        );
        onUpdated({
          ...application,
          kycAttachments: [uploaded, ...application.kycAttachments],
        });
      }
      setStatusMessage('KYC document uploaded privately.');
      setTimeout(() => setStatusMessage(null), 3500);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'KYC upload failed.');
    } finally {
      setUploadingKyc(false);
      e.target.value = '';
    }
  };

  const handleDeleteKyc = async (id: number) => {
    try {
      await clientApi.delete(`/application/kyc/${id}`);
      onUpdated({
        ...application,
        kycAttachments: application.kycAttachments.filter((k) => k.id !== id),
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to remove document.');
    }
  };

  const handlePreviewKyc = async (id: number, name: string) => {
    try {
      const { url, contentType } = await clientApi.fetchBlobUrl(`/application/kyc/${id}/download`);
      setPreviewDoc({ name, url, mime: contentType });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to preview document.');
    }
  };

  const addSignatory = () => {
    setSignatories((prev) => [
      ...prev,
      { fullName: '', position: '', email: '', mobile: '', specimenSignature: null, spendingLimit: '' },
    ]);
  };

  const statusTone =
    application.status === 'approved'
      ? 'text-[#15803D]'
      : application.status === 'rejected'
      ? 'text-[#B91C1C]'
      : application.status === 'pending' || application.status === 'reviewing'
      ? 'text-[#B45309]'
      : 'text-[#6E6E73]';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[220px_1fr] gap-10 items-start">
      {/* Left Section Navigation Rail */}
      <aside className="hidden lg:block sticky top-24 space-y-6">
        <div>
          <p className="text-xs font-medium text-[#6E6E73]">Part A · Account Application</p>
          <p className="mt-1 text-xs text-[#86868B]">
            Completed once per client under Master Agreement v2.0.
          </p>
        </div>
        <nav className="space-y-1" aria-label="Application sections">
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              className="w-full text-left flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-[#6E6E73] hover:bg-[#F5F5F7] hover:text-[#1D1D1F] transition-colors"
            >
              <span className="font-mono text-xs font-semibold text-[#86868B]">{s.code}</span>
              <span className="truncate">{s.title}</span>
            </button>
          ))}
        </nav>

        <div className="border-t border-[#E5E5EA] pt-4 space-y-2.5">
          <div className="text-xs space-y-1">
            <span className="text-[#6E6E73] block">Application Status</span>
            <span className={`font-semibold capitalize ${statusTone}`}>{application.status}</span>
          </div>
          {application.accountNumber && (
            <div className="text-xs space-y-0.5">
              <span className="text-[#6E6E73] block">Account Reference</span>
              <span className="font-mono font-medium text-[#1D1D1F]">{application.accountNumber}</span>
            </div>
          )}
          <button type="button" onClick={onOpenPrint} className="tc-btn-secondary w-full text-xs py-2">
            <Printer className="h-3.5 w-3.5" />
            Agreement PDF
          </button>
        </div>
      </aside>

      {/* Main Form Body */}
      <form onSubmit={handleSubmitApplication} className="space-y-10 min-w-0">
        {/* Top Action & Status Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E5EA] pb-6">
          <div>
            <div className="flex items-center gap-2 text-xs text-[#6E6E73]">
              <span>Part A — Account Application</span>
              <span aria-hidden="true">·</span>
              <span className={`font-semibold capitalize ${statusTone}`}>{application.status}</span>
              {application.accountNumber && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-[#1D1D1F]">{application.accountNumber}</span>
                </>
              )}
            </div>
            <h1 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-[#1D1D1F]">
              Master Account Onboarding
            </h1>
          </div>

          <div className="flex items-center gap-3">
            {!isLocked && autoSaveState !== 'idle' && (
              <span className="text-xs text-[#6E6E73] hidden sm:inline">
                {autoSaveState === 'saving'
                  ? 'Auto-saving…'
                  : autoSaveState === 'saved'
                  ? 'All changes saved'
                  : 'Unsaved changes…'}
              </span>
            )}
            {!isLocked && (
              <button
                type="button"
                onClick={handleSaveDraft}
                disabled={saving}
                className="tc-btn-secondary"
              >
                <Save className="h-4 w-4" />
                {saving ? 'Saving…' : 'Save Draft'}
              </button>
            )}
            <button type="button" onClick={onOpenPrint} className="tc-btn-secondary lg:hidden">
              <Printer className="h-4 w-4" />
              PDF
            </button>
          </div>
        </div>

        {errorMessage && (
          <div role="alert" className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]">
            {errorMessage}
          </div>
        )}
        {statusMessage && (
          <div role="status" className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 text-sm text-[#15803D]">
            {statusMessage}
          </div>
        )}

        {/* A1 Client Details */}
        <section id="a1" className="scroll-mt-24 space-y-5">
          <div className="border-b border-[#E5E5EA] pb-3">
            <h2 className="text-lg font-semibold text-[#1D1D1F]">A1. Client Details</h2>
            <p className="text-xs text-[#6E6E73]">Registered corporate entity details and domicilium address.</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs font-medium text-[#424245] mb-1.5">
                Existing T-Connect account?
              </label>
              <div className="flex items-center gap-4 pt-1">
                {(['no', 'yes'] as const).map((val) => (
                  <label key={val} className="inline-flex items-center gap-2 text-sm text-[#1D1D1F] cursor-pointer">
                    <input
                      type="radio"
                      name="existingAccount"
                      disabled={isLocked}
                      checked={formData.existingAccount === val}
                      onChange={() => updateField('existingAccount', val)}
                      className="accent-[#1D1D1F]"
                    />
                    <span className="capitalize">{val}</span>
                  </label>
                ))}
              </div>
            </div>

            {formData.existingAccount === 'yes' && (
              <div>
                <label className="block text-xs font-medium text-[#424245] mb-1.5">Account Number</label>
                <input
                  type="text"
                  disabled={isLocked}
                  value={formData.existingAccountNumber}
                  onChange={(e) => updateField('existingAccountNumber', e.target.value)}
                  placeholder="e.g. TC-2025-0104"
                  className="tc-input font-mono"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#424245] mb-1.5">
                Registered Name <span className="text-[#EA580C]">*</span>
              </label>
              <input
                type="text"
                required
                disabled={isLocked}
                value={formData.registeredName}
                onChange={(e) => updateField('registeredName', e.target.value)}
                placeholder="Legal registered company name"
                className="tc-input"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#424245] mb-1.5">Trading As</label>
              <input
                type="text"
                disabled={isLocked}
                value={formData.tradingAs}
                onChange={(e) => updateField('tradingAs', e.target.value)}
                placeholder="Operating brand name (if different)"
                className="tc-input"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#424245] mb-1.5">Registration No.</label>
              <input
                type="text"
                disabled={isLocked}
                value={formData.registrationNo}
                onChange={(e) => updateField('registrationNo', e.target.value)}
                placeholder="Company registration number"
                className="tc-input font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#424245] mb-1.5">TIN / VAT No.</label>
              <input
                type="text"
                disabled={isLocked}
                value={formData.tinVatNo}
                onChange={(e) => updateField('tinVatNo', e.target.value)}
                placeholder="Tax identification or VAT number"
                className="tc-input font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#424245] mb-1.5">Type of Entity</label>
              <select
                disabled={isLocked}
                value={formData.entityType}
                onChange={(e) => updateField('entityType', e.target.value)}
                className="tc-input"
              >
                {ENTITY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#424245] mb-1.5">Head Office Premises</label>
              <div className="flex items-center gap-5 pt-2">
                {(['owned', 'leased'] as const).map((val) => (
                  <label key={val} className="inline-flex items-center gap-2 text-sm text-[#1D1D1F] cursor-pointer">
                    <input
                      type="radio"
                      name="premises"
                      disabled={isLocked}
                      checked={formData.premises === val}
                      onChange={() => updateField('premises', val)}
                      className="accent-[#1D1D1F]"
                    />
                    <span className="capitalize">{val}</span>
                  </label>
                ))}
              </div>
            </div>

            {formData.entityType === 'Other' && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#424245] mb-1.5">Specify Entity Type</label>
                <input
                  type="text"
                  disabled={isLocked}
                  value={formData.entityTypeOther}
                  onChange={(e) => updateField('entityTypeOther', e.target.value)}
                  className="tc-input"
                />
              </div>
            )}

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#424245] mb-1.5">
                Head Office Address (Domicilium)
              </label>
              <input
                type="text"
                disabled={isLocked}
                value={formData.headOfficeAddress}
                onChange={(e) => updateField('headOfficeAddress', e.target.value)}
                placeholder="Street address, suburb, district, Lesotho"
                className="tc-input"
              />
            </div>

            <div className="sm:col-span-2 space-y-2">
              <label className="inline-flex items-center gap-2 text-sm text-[#1D1D1F] cursor-pointer">
                <input
                  type="checkbox"
                  disabled={isLocked}
                  checked={formData.postalSameAsHeadOffice}
                  onChange={(e) => updateField('postalSameAsHeadOffice', e.target.checked)}
                  className="accent-[#1D1D1F] h-4 w-4 rounded"
                />
                Postal address is the same as head office
              </label>
              {!formData.postalSameAsHeadOffice && (
                <input
                  type="text"
                  disabled={isLocked}
                  value={formData.postalAddress}
                  onChange={(e) => updateField('postalAddress', e.target.value)}
                  placeholder="P.O. Box / Postal Address"
                  className="tc-input"
                />
              )}
            </div>
          </div>
        </section>

        {/* A2 Contacts */}
        <section id="a2" className="scroll-mt-24 space-y-5">
          <div className="border-b border-[#E5E5EA] pb-3">
            <h2 className="text-lg font-semibold text-[#1D1D1F]">A2. Contacts</h2>
            <p className="text-xs text-[#6E6E73]">
              Primary commercial, technical escalation, and accounts billing contacts.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {(
              [
                { key: 'companyRep', title: 'Company Representative' },
                { key: 'technicalContact', title: 'Technical Contact' },
                { key: 'accountsContact', title: 'Accounts Contact' },
              ] as const
            ).map((col) => (
              <div key={col.key} className="rounded-xl border border-[#E5E5EA] bg-[#FAFAFA] p-4 space-y-3">
                <h3 className="text-sm font-semibold text-[#1D1D1F]">{col.title}</h3>
                <input
                  type="text"
                  disabled={isLocked}
                  value={formData[col.key].name}
                  onChange={(e) => updateContact(col.key, 'name', e.target.value)}
                  placeholder="Full name"
                  className="tc-input"
                />
                <input
                  type="text"
                  disabled={isLocked}
                  value={formData[col.key].position}
                  onChange={(e) => updateContact(col.key, 'position', e.target.value)}
                  placeholder="Position / Title"
                  className="tc-input"
                />
                <input
                  type="tel"
                  disabled={isLocked}
                  value={formData[col.key].telephone}
                  onChange={(e) => updateContact(col.key, 'telephone', e.target.value)}
                  placeholder="Telephone"
                  className="tc-input font-mono"
                />
                <input
                  type="tel"
                  disabled={isLocked}
                  value={formData[col.key].mobile}
                  onChange={(e) => updateContact(col.key, 'mobile', e.target.value)}
                  placeholder="Mobile (+266)"
                  className="tc-input font-mono"
                />
                <input
                  type="email"
                  disabled={isLocked}
                  value={formData[col.key].email}
                  onChange={(e) => updateContact(col.key, 'email', e.target.value)}
                  placeholder="Email address"
                  className="tc-input"
                />
              </div>
            ))}
          </div>
        </section>

        {/* A3 Authorised Signatories */}
        <section id="a3" className="scroll-mt-24 space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#E5E5EA] pb-3">
            <div>
              <h2 className="text-lg font-semibold text-[#1D1D1F]">A3. Authorised Signatories for Site Orders</h2>
              <p className="text-xs text-[#6E6E73]">
                Persons listed here may sign Annexure A Site Orders to add, change, or cancel Sites (Clause 3.6).
              </p>
            </div>
            {!isLocked && (
              <button type="button" onClick={addSignatory} className="tc-btn-secondary text-xs py-2 px-3">
                <Plus className="h-3.5 w-3.5" />
                Add Signatory
              </button>
            )}
          </div>

          {signatories.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D2D2D7] bg-[#FAFAFA] p-6 text-center space-y-2">
              <p className="text-sm text-[#6E6E73]">No additional Site Order signatories added yet.</p>
              {!isLocked && (
                <button type="button" onClick={addSignatory} className="tc-btn-secondary text-xs">
                  <Plus className="h-3.5 w-3.5" />
                  Add First Authorised Signatory
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {signatories.map((sig, idx) => (
                <div key={idx} className="rounded-xl border border-[#E5E5EA] bg-white p-4 space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#6E6E73]">Signatory {idx + 1}</span>
                    {!isLocked && (
                      <button
                        type="button"
                        onClick={() => setSignatories((prev) => prev.filter((_, i) => i !== idx))}
                        className="inline-flex items-center gap-1 text-xs text-[#6E6E73] hover:text-[#B91C1C]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3">
                    <input
                      type="text"
                      disabled={isLocked}
                      value={sig.fullName}
                      onChange={(e) =>
                        setSignatories((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, fullName: e.target.value } : item))
                        )
                      }
                      placeholder="Full name"
                      className="tc-input"
                    />
                    <input
                      type="text"
                      disabled={isLocked}
                      value={sig.position}
                      onChange={(e) =>
                        setSignatories((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, position: e.target.value } : item))
                        )
                      }
                      placeholder="Position"
                      className="tc-input"
                    />
                    <input
                      type="email"
                      disabled={isLocked}
                      value={sig.email}
                      onChange={(e) =>
                        setSignatories((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, email: e.target.value } : item))
                        )
                      }
                      placeholder="Email"
                      className="tc-input"
                    />
                    <input
                      type="tel"
                      disabled={isLocked}
                      value={sig.mobile}
                      onChange={(e) =>
                        setSignatories((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, mobile: e.target.value } : item))
                        )
                      }
                      placeholder="Mobile"
                      className="tc-input font-mono"
                    />
                    <input
                      type="text"
                      disabled={isLocked}
                      value={sig.spendingLimit}
                      onChange={(e) =>
                        setSignatories((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, spendingLimit: e.target.value } : item))
                        )
                      }
                      placeholder="Limit (if any)"
                      className="tc-input"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    {sig.specimenSignature ? (
                      <div className="flex items-center gap-3">
                        <img
                          src={sig.specimenSignature}
                          alt={`${sig.fullName} specimen`}
                          className="h-10 rounded border border-[#E5E5EA] bg-[#FAFAFA] px-2 object-contain"
                        />
                        <span className="text-xs text-[#15803D] inline-flex items-center gap-1">
                          <Check className="h-3.5 w-3.5" /> Specimen captured
                        </span>
                      </div>
                    ) : (
                      <span className="text-xs text-[#86868B]">No specimen signature captured yet</span>
                    )}

                    {!isLocked && (
                      <button
                        type="button"
                        onClick={() => setActiveSignatorySigIdx(activeSignatorySigIdx === idx ? null : idx)}
                        className="tc-btn-secondary text-xs py-1.5 px-3"
                      >
                        {activeSignatorySigIdx === idx ? 'Close Signature Pad' : 'Capture Specimen Signature'}
                      </button>
                    )}
                  </div>

                  {activeSignatorySigIdx === idx && !isLocked && (
                    <SignatureStudio
                      compact
                      label={`Specimen Signature — ${sig.fullName || `Signatory ${idx + 1}`}`}
                      signerName={sig.fullName}
                      signerRole={sig.position}
                      value={sig.specimenSignature}
                      onChange={(dataUrl) =>
                        setSignatories((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, specimenSignature: dataUrl } : item))
                        )
                      }
                    />
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* A4 Invoicing */}
        <section id="a4" className="scroll-mt-24 space-y-5">
          <div className="border-b border-[#E5E5EA] pb-3">
            <h2 className="text-lg font-semibold text-[#1D1D1F]">A4. Invoicing</h2>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#424245] mb-2">Invoice Format</label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {INVOICE_FORMATS.map((fmt) => (
                  <label
                    key={fmt.value}
                    className={`flex items-start gap-2.5 rounded-xl border p-3.5 cursor-pointer transition-colors ${
                      formData.invoiceFormat === fmt.value
                        ? 'border-[#1D1D1F] bg-[#F5F5F7]'
                        : 'border-[#E5E5EA] bg-white hover:border-[#D2D2D7]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="invoiceFormat"
                      disabled={isLocked}
                      checked={formData.invoiceFormat === fmt.value}
                      onChange={() => updateField('invoiceFormat', fmt.value)}
                      className="mt-0.5 accent-[#1D1D1F]"
                    />
                    <span className="text-xs leading-relaxed text-[#1D1D1F]">{fmt.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
              <div>
                <label className="block text-xs font-medium text-[#424245] mb-1.5">Purchase Order Required?</label>
                <div className="flex items-center gap-5 pt-2">
                  {(['no', 'yes'] as const).map((val) => (
                    <label key={val} className="inline-flex items-center gap-2 text-sm text-[#1D1D1F] cursor-pointer">
                      <input
                        type="radio"
                        name="poRequired"
                        disabled={isLocked}
                        checked={formData.poRequired === val}
                        onChange={() => updateField('poRequired', val)}
                        className="accent-[#1D1D1F]"
                      />
                      <span className="capitalize">{val}</span>
                    </label>
                  ))}
                </div>
              </div>

              {formData.poRequired === 'yes' && (
                <div>
                  <label className="block text-xs font-medium text-[#424245] mb-1.5">Standing PO No.</label>
                  <input
                    type="text"
                    disabled={isLocked}
                    value={formData.standingPoNo}
                    onChange={(e) => updateField('standingPoNo', e.target.value)}
                    placeholder="Standing PO reference"
                    className="tc-input font-mono"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#424245] mb-1.5">Invoice Email Address</label>
                <input
                  type="email"
                  disabled={isLocked}
                  value={formData.invoiceEmail}
                  onChange={(e) => updateField('invoiceEmail', e.target.value)}
                  placeholder="accounts@company.co.ls"
                  className="tc-input"
                />
              </div>
            </div>
          </div>
        </section>

        {/* A5 Debit Order Authority */}
        <section id="a5" className="scroll-mt-24 space-y-5">
          <div className="border-b border-[#E5E5EA] pb-3">
            <h2 className="text-lg font-semibold text-[#1D1D1F]">A5. Debit Order Authority</h2>
            <p className="text-xs text-[#6E6E73]">
              Used strictly for monthly service billing. T-Connect will never ask you to confirm banking changes by email or phone.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs font-medium text-[#424245] mb-1.5">Bank</label>
              <input
                type="text"
                disabled={isLocked}
                value={formData.bankName}
                onChange={(e) => updateField('bankName', e.target.value)}
                placeholder="e.g. Standard Lesotho Bank, FNB Lesotho, Nedbank"
                className="tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#424245] mb-1.5">Branch</label>
              <input
                type="text"
                disabled={isLocked}
                value={formData.branchName}
                onChange={(e) => updateField('branchName', e.target.value)}
                placeholder="Branch name"
                className="tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#424245] mb-1.5">Branch Code</label>
              <input
                type="text"
                disabled={isLocked}
                value={formData.branchCode}
                onChange={(e) => updateField('branchCode', e.target.value)}
                className="tc-input font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#424245] mb-1.5">Account Type</label>
              <select
                disabled={isLocked}
                value={formData.accountType}
                onChange={(e) => updateField('accountType', e.target.value)}
                className="tc-input"
              >
                <option value="Business Cheque">Business Cheque</option>
                <option value="Current Account">Current Account</option>
                <option value="Savings / Transmission">Savings / Transmission</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#424245] mb-1.5">Account Holder</label>
              <input
                type="text"
                disabled={isLocked}
                value={formData.accountHolder}
                onChange={(e) => updateField('accountHolder', e.target.value)}
                className="tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#424245] mb-1.5">Account Number</label>
              <input
                type="text"
                disabled={isLocked}
                value={formData.bankAccountNumber}
                onChange={(e) => updateField('bankAccountNumber', e.target.value)}
                className="tc-input font-mono"
              />
            </div>
          </div>

          <label className="flex items-start gap-3 rounded-xl border border-[#E5E5EA] bg-[#F5F5F7] p-4 cursor-pointer">
            <input
              type="checkbox"
              disabled={isLocked}
              checked={formData.debitOrderAuthorised}
              onChange={(e) => updateField('debitOrderAuthorised', e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#1D1D1F]"
            />
            <span className="text-xs leading-relaxed text-[#424245]">
              The Client authorises T-Connect to debit the above account on the 1st day of each month (or the next
              Business Day) for the Monthly Fees and other amounts due under this Agreement for <strong>all Sites on
              the Account</strong>, including Sites added after the date of signature, in accordance with Clause 6.5.
              The Client acknowledges that the bank may request a copy of this Agreement as proof of authority.
            </span>
          </label>
        </section>

        {/* A6 KYC Documents */}
        <section id="a6" className="scroll-mt-24 space-y-5">
          <div className="border-b border-[#E5E5EA] pb-3">
            <h2 className="text-lg font-semibold text-[#1D1D1F]">A6. KYC Documentation</h2>
            <p className="text-xs text-[#6E6E73]">
              Files are encrypted in transit and stored privately for T-Connect onboarding verification only.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {KYC_DOCUMENT_TYPES.map((doc) => {
              const checked = formData.kycChecklist.includes(doc);
              return (
                <label
                  key={doc}
                  className="flex items-center gap-2.5 rounded-lg border border-[#E5E5EA] px-3 py-2.5 text-sm text-[#1D1D1F] cursor-pointer hover:bg-[#FAFAFA]"
                >
                  <input
                    type="checkbox"
                    disabled={isLocked}
                    checked={checked}
                    onChange={(e) => {
                      const next = e.target.checked
                        ? [...formData.kycChecklist, doc]
                        : formData.kycChecklist.filter((d) => d !== doc);
                      updateField('kycChecklist', next);
                    }}
                    className="h-4 w-4 accent-[#1D1D1F]"
                  />
                  <span className="text-xs sm:text-sm">{doc}</span>
                </label>
              );
            })}
          </div>

          {!isLocked && (
            <div className="rounded-xl border border-[#D2D2D7] bg-[#F5F5F7] p-4 flex flex-col sm:flex-row sm:items-center gap-3">
              <select
                value={kycDocType}
                onChange={(e) => setKycDocType(e.target.value)}
                className="tc-input sm:max-w-xs"
              >
                {KYC_DOCUMENT_TYPES.map((doc) => (
                  <option key={doc} value={doc}>
                    {doc}
                  </option>
                ))}
              </select>
              <label className="tc-btn-primary cursor-pointer text-xs py-2.5">
                <Upload className="h-3.5 w-3.5" />
                {uploadingKyc ? 'Uploading…' : 'Upload PDF / Image'}
                <input
                  type="file"
                  multiple
                  accept=".pdf,.png,.jpg,.jpeg,.webp"
                  onChange={handleKycUpload}
                  disabled={uploadingKyc}
                  className="hidden"
                />
              </label>
              <span className="text-xs text-[#6E6E73]">PDF, PNG, JPG, WEBP · Max 8 MB each</span>
            </div>
          )}

          {application.kycAttachments.length > 0 && (
            <div className="divide-y divide-[#E5E5EA] rounded-xl border border-[#E5E5EA] bg-white">
              {application.kycAttachments.map((file) => (
                <div key={file.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                  <div className="flex items-center gap-3 min-w-0">
                    <FileText className="h-4 w-4 text-[#6E6E73] shrink-0" />
                    <div className="min-w-0">
                      <p className="font-medium text-[#1D1D1F] truncate">{file.fileName}</p>
                      <p className="text-xs text-[#6E6E73]">
                        {file.documentType} · {(file.byteSize / 1024).toFixed(0)} KB
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handlePreviewKyc(file.id, file.fileName)}
                      className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-[#1D1D1F] hover:bg-[#F5F5F7]"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      View
                    </button>
                    {!isLocked && (
                      <button
                        type="button"
                        onClick={() => handleDeleteKyc(file.id)}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#6E6E73] hover:text-[#B91C1C]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* A7 Partner / Referrer */}
        <section id="a7" className="scroll-mt-24 space-y-5">
          <div className="border-b border-[#E5E5EA] pb-3">
            <h2 className="text-lg font-semibold text-[#1D1D1F]">
              A7. T-Connect Business Partner / Referrer <span className="text-sm font-normal text-[#6E6E73]">(Optional)</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <input
              type="text"
              disabled={isLocked}
              value={formData.partnerName}
              onChange={(e) => updateField('partnerName', e.target.value)}
              placeholder="Partner / Referrer Name"
              className="tc-input"
            />
            <input
              type="tel"
              disabled={isLocked}
              value={formData.partnerTelephone}
              onChange={(e) => updateField('partnerTelephone', e.target.value)}
              placeholder="Telephone"
              className="tc-input font-mono"
            />
            <input
              type="email"
              disabled={isLocked}
              value={formData.partnerEmail}
              onChange={(e) => updateField('partnerEmail', e.target.value)}
              placeholder="Email"
              className="tc-input"
            />
            <input
              type="text"
              disabled={isLocked}
              value={formData.partnerCode}
              onChange={(e) => updateField('partnerCode', e.target.value)}
              placeholder="Partner Code"
              className="tc-input font-mono"
            />
          </div>
        </section>

        {/* A8 Declaration & Executive Signature Studio */}
        <section id="a8" className="scroll-mt-24 space-y-6">
          <div className="border-b border-[#E5E5EA] pb-3">
            <h2 className="text-lg font-semibold text-[#1D1D1F]">A8. Declaration &amp; Acceptance</h2>
            <p className="text-xs text-[#6E6E73]">
              Electronic signatures are binding under Clause 20.5 of the Master Subscriber Agreement v2.0.
            </p>
          </div>

          <div className="rounded-xl border border-[#E5E5EA] bg-[#FAFAFA] p-5 space-y-2.5 text-xs leading-relaxed text-[#424245]">
            <p className="font-semibold text-[#1D1D1F]">By signing below, the signatory for the Client confirms that:</p>
            <ol className="list-none space-y-1.5 pl-0">
              <li>(a) the information in this Account Application is true and correct;</li>
              <li>(b) he or she is duly authorised to sign on behalf of the Client, and the resolution referred to in A6 is attached;</li>
              <li>
                (c) the Client has read, understood and agrees to be bound by{' '}
                <button
                  type="button"
                  onClick={onOpenTerms}
                  className="font-medium text-[#EA580C] underline underline-offset-2 hover:text-[#C2410C]"
                >
                  Part B (Master Terms and Conditions), Schedules 1 and 2
                </button>{' '}
                and every Site Order signed under this Agreement;
              </li>
              <li>(d) each Site is subject to a minimum Site Term of <strong>36 months</strong> from its Site Activation Date, unless its Site Order states otherwise; and</li>
              <li>(e) the Client consents to T-Connect carrying out a credit check and obtaining credit information about the Client.</li>
            </ol>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#424245] mb-1.5">
                Signatory Full Name <span className="text-[#EA580C]">*</span>
              </label>
              <input
                type="text"
                required
                disabled={isLocked}
                value={formData.declarantFullName}
                onChange={(e) => updateField('declarantFullName', e.target.value)}
                placeholder="Full legal name"
                className="tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#424245] mb-1.5">Capacity / Role</label>
              <input
                type="text"
                disabled={isLocked}
                value={formData.declarantCapacity}
                onChange={(e) => updateField('declarantCapacity', e.target.value)}
                placeholder="e.g. Managing Director"
                className="tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#424245] mb-1.5">Place</label>
              <input
                type="text"
                disabled={isLocked}
                value={formData.declarationPlace}
                onChange={(e) => updateField('declarationPlace', e.target.value)}
                placeholder="Maseru"
                className="tc-input"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#424245] mb-1.5">Date</label>
              <input
                type="date"
                disabled={isLocked}
                value={formData.declarationDate}
                onChange={(e) => updateField('declarationDate', e.target.value)}
                className="tc-input font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#424245] mb-1.5">Witness Name</label>
              <input
                type="text"
                disabled={isLocked}
                value={formData.declarationWitness}
                onChange={(e) => updateField('declarationWitness', e.target.value)}
                placeholder="Witness full name"
                className="tc-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[2fr_1fr] gap-6">
            <SignatureStudio
              label="Client Authorised Signature"
              signerName={formData.declarantFullName}
              signerRole={formData.declarantCapacity}
              value={clientSignature}
              onChange={setClientSignature}
            />
            <SignatureStudio
              mode="initials"
              label="Client Page Initials"
              signerName={formData.declarantFullName}
              value={clientInitials}
              onChange={setClientInitials}
            />
          </div>

          <div className="space-y-3">
            <label className="flex items-start gap-2.5 text-sm text-[#1D1D1F] cursor-pointer">
              <input
                type="checkbox"
                disabled={isLocked}
                checked={formData.agreedToMasterTerms}
                onChange={(e) => updateField('agreedToMasterTerms', e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#1D1D1F]"
              />
              <span>
                I warrant that I am duly authorised and accept the{' '}
                <button
                  type="button"
                  onClick={onOpenTerms}
                  className="font-medium text-[#EA580C] underline underline-offset-2"
                >
                  T-Connect Master Terms &amp; Conditions (v{TCONNECT_ENTITY.agreementVersion})
                </button>{' '}
                and Schedules 1 &amp; 2.
              </span>
            </label>
            <label className="flex items-start gap-2.5 text-sm text-[#1D1D1F] cursor-pointer">
              <input
                type="checkbox"
                disabled={isLocked}
                checked={formData.agreedToCreditCheck}
                onChange={(e) => updateField('agreedToCreditCheck', e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#1D1D1F]"
              />
              <span>
                I consent to {TCONNECT_ENTITY.legalName} conducting credit verification as part of this application.
              </span>
            </label>
          </div>

          {!isLocked && (
            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#E5E5EA] pt-6">
              <p className="text-xs text-[#6E6E73]">
                Submitting freezes a dated copy of Master Agreement v2.0 and notifies T-Connect immediately.
              </p>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleSaveDraft}
                  disabled={saving}
                  className="tc-btn-secondary"
                >
                  {saving ? 'Saving…' : 'Save Draft'}
                </button>
                <button type="submit" disabled={submitting} className="tc-btn-accent px-6">
                  <Send className="h-4 w-4" />
                  {submitting
                    ? 'Submitting…'
                    : application.status === 'draft'
                    ? 'Sign & Submit Application'
                    : 'Update & Resubmit'}
                </button>
              </div>
            </div>
          )}
        </section>
      </form>

      {/* Private Document Preview Modal */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-3xl rounded-2xl border border-[#D2D2D7] bg-white overflow-hidden shadow-2xl">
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
