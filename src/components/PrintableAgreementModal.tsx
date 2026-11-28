import React from 'react';
import { Printer, X } from 'lucide-react';
import { BrandMark } from './BrandMark.tsx';
import {
  INVOICE_FORMATS,
  TCONNECT_ENTITY,
  formatMaloti,
} from '../shared/agreementContent.ts';
import type { MasterApplicationRecord, SiteOrderRecord } from '../shared/types.ts';

interface PrintableAgreementModalProps {
  application: MasterApplicationRecord;
  siteOrders?: SiteOrderRecord[];
  onClose: () => void;
}

export const PrintableAgreementModal: React.FC<PrintableAgreementModalProps> = ({
  application,
  siteOrders = [],
  onClose,
}) => {
  const fd = application.formData;
  const invoiceLabel =
    INVOICE_FORMATS.find((i) => i.value === fd.invoiceFormat)?.label || fd.invoiceFormat;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 backdrop-blur-xs p-4 sm:p-8">
      <div className="print-sheet relative w-full max-w-4xl rounded-2xl border border-[#D2D2D7] bg-white shadow-2xl overflow-hidden">
        {/* Non-printable action bar */}
        <div className="no-print sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-[#E5E5EA] bg-[#F5F5F7]/95 backdrop-blur-md px-6 py-3.5">
          <div>
            <p className="text-sm font-semibold text-[#1D1D1F]">
              Master Subscriber Agreement v{application.termsVersion}
            </p>
            <p className="text-xs text-[#6E6E73]">
              {fd.registeredName || 'Draft Application'} · {application.accountNumber || 'Unassigned Account'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => window.print()} className="tc-btn-primary text-xs py-2 px-3.5">
              <Printer className="h-3.5 w-3.5" />
              Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close agreement preview"
              className="rounded-lg p-2 text-[#6E6E73] hover:bg-white hover:text-[#1D1D1F] transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Printable Document Content */}
        <div className="p-8 sm:p-10 space-y-8 text-sm text-[#1D1D1F]">
          {/* Letterhead */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b-2 border-[#EA580C] pb-5">
            <div>
              <BrandMark />
              <h1 className="mt-3 text-xl font-bold tracking-tight text-[#1D1D1F]">
                MASTER SUBSCRIBER AGREEMENT
              </h1>
              <p className="text-xs text-[#6E6E73]">
                Starlink Priority Business Internet Service Subscription · Version {application.termsVersion}
              </p>
            </div>
            <div className="text-xs text-[#6E6E73] sm:text-right space-y-0.5">
              <p className="font-medium text-[#1D1D1F]">{TCONNECT_ENTITY.legalName}</p>
              <p>Reg. No. {TCONNECT_ENTITY.registrationNo} · Licence {TCONNECT_ENTITY.licenceNo}</p>
              <p>{TCONNECT_ENTITY.address}</p>
              <p>{TCONNECT_ENTITY.salesEmail} · {TCONNECT_ENTITY.websiteDisplay}</p>
            </div>
          </div>

          {/* Account Summary Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 rounded-xl bg-[#F5F5F7] p-4 text-xs">
            <div>
              <span className="text-[#6E6E73] block">Account Number</span>
              <span className="font-mono font-semibold text-[#1D1D1F]">{application.accountNumber || 'Pending'}</span>
            </div>
            <div>
              <span className="text-[#6E6E73] block">Status</span>
              <span className="font-semibold capitalize text-[#1D1D1F]">{application.status}</span>
            </div>
            <div>
              <span className="text-[#6E6E73] block">Submitted</span>
              <span className="font-mono tabular-nums text-[#1D1D1F]">
                {application.submittedAt ? new Date(application.submittedAt).toLocaleDateString() : 'Draft'}
              </span>
            </div>
            <div>
              <span className="text-[#6E6E73] block">Agreement Version</span>
              <span className="font-mono text-[#1D1D1F]">v{application.termsVersion}</span>
            </div>
          </div>

          {/* Part A1 */}
          <section className="space-y-3">
            <h2 className="text-xs font-semibold tracking-wide text-[#EA580C] uppercase">
              Part A1 — Client Details
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 border-t border-[#E5E5EA] pt-3 text-xs">
              <div className="flex justify-between py-1 border-b border-[#F0F0F3]">
                <span className="text-[#6E6E73]">Registered Name</span>
                <span className="font-medium">{fd.registeredName || '—'}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-[#F0F0F3]">
                <span className="text-[#6E6E73]">Trading As</span>
                <span className="font-medium">{fd.tradingAs || '—'}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-[#F0F0F3]">
                <span className="text-[#6E6E73]">Registration No.</span>
                <span className="font-mono">{fd.registrationNo || '—'}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-[#F0F0F3]">
                <span className="text-[#6E6E73]">TIN / VAT No.</span>
                <span className="font-mono">{fd.tinVatNo || '—'}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-[#F0F0F3]">
                <span className="text-[#6E6E73]">Entity Type</span>
                <span>{fd.entityType === 'Other' ? fd.entityTypeOther || 'Other' : fd.entityType}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-[#F0F0F3]">
                <span className="text-[#6E6E73]">Premises</span>
                <span className="capitalize">{fd.premises}</span>
              </div>
              <div className="sm:col-span-2 flex justify-between py-1 border-b border-[#F0F0F3]">
                <span className="text-[#6E6E73]">Head Office Address</span>
                <span className="text-right">{fd.headOfficeAddress || '—'}</span>
              </div>
              <div className="sm:col-span-2 flex justify-between py-1 border-b border-[#F0F0F3]">
                <span className="text-[#6E6E73]">Postal Address</span>
                <span className="text-right">
                  {fd.postalSameAsHeadOffice ? 'Same as head office' : fd.postalAddress || '—'}
                </span>
              </div>
            </div>
          </section>

          {/* Part A2 */}
          <section className="space-y-3">
            <h2 className="text-xs font-semibold tracking-wide text-[#EA580C] uppercase">
              Part A2 — Contacts
            </h2>
            <div className="overflow-x-auto border border-[#E5E5EA] rounded-lg">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F5F5F7] text-[#6E6E73]">
                  <tr>
                    <th className="px-3 py-2">Role</th>
                    <th className="px-3 py-2">Name</th>
                    <th className="px-3 py-2">Position</th>
                    <th className="px-3 py-2">Mobile / Tel</th>
                    <th className="px-3 py-2">Email</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E5EA]">
                  {[
                    { role: 'Company Representative', c: fd.companyRep },
                    { role: 'Technical Contact', c: fd.technicalContact },
                    { role: 'Accounts Contact', c: fd.accountsContact },
                  ].map((row) => (
                    <tr key={row.role}>
                      <td className="px-3 py-2 font-medium">{row.role}</td>
                      <td className="px-3 py-2">{row.c?.name || '—'}</td>
                      <td className="px-3 py-2">{row.c?.position || '—'}</td>
                      <td className="px-3 py-2 font-mono">{row.c?.mobile || row.c?.telephone || '—'}</td>
                      <td className="px-3 py-2">{row.c?.email || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Part A3 Authorised Signatories */}
          {application.signatories.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-xs font-semibold tracking-wide text-[#EA580C] uppercase">
                Part A3 — Authorised Signatories for Site Orders
              </h2>
              <div className="overflow-x-auto border border-[#E5E5EA] rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F5F5F7] text-[#6E6E73]">
                    <tr>
                      <th className="px-3 py-2">Full Name</th>
                      <th className="px-3 py-2">Position</th>
                      <th className="px-3 py-2">Email / Mobile</th>
                      <th className="px-3 py-2">Limit</th>
                      <th className="px-3 py-2">Specimen Signature</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E5EA]">
                    {application.signatories.map((s, idx) => (
                      <tr key={s.id ?? idx}>
                        <td className="px-3 py-2 font-medium">{s.fullName}</td>
                        <td className="px-3 py-2">{s.position || '—'}</td>
                        <td className="px-3 py-2">{s.email || s.mobile || '—'}</td>
                        <td className="px-3 py-2">{s.spendingLimit || 'No limit'}</td>
                        <td className="px-3 py-2">
                          {s.specimenSignature ? (
                            <img src={s.specimenSignature} alt={`${s.fullName} specimen`} className="h-8 object-contain" />
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* A4 & A5 Invoicing + Debit Order */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <section className="space-y-2">
              <h2 className="text-xs font-semibold tracking-wide text-[#EA580C] uppercase">Part A4 — Invoicing</h2>
              <div className="rounded-lg border border-[#E5E5EA] p-4 text-xs space-y-1.5">
                <p><span className="text-[#6E6E73]">Format:</span> {invoiceLabel}</p>
                <p><span className="text-[#6E6E73]">Invoice Email:</span> {fd.invoiceEmail || '—'}</p>
                <p>
                  <span className="text-[#6E6E73]">PO Required:</span>{' '}
                  {fd.poRequired === 'yes' ? `Yes (${fd.standingPoNo || 'Per order'})` : 'No'}
                </p>
              </div>
            </section>

            <section className="space-y-2">
              <h2 className="text-xs font-semibold tracking-wide text-[#EA580C] uppercase">
                Part A5 — Debit Order Authority
              </h2>
              <div className="rounded-lg border border-[#E5E5EA] p-4 text-xs space-y-1.5">
                <p><span className="text-[#6E6E73]">Bank:</span> {fd.bankName || '—'} ({fd.branchName || '—'})</p>
                <p>
                  <span className="text-[#6E6E73]">Branch Code / Type:</span>{' '}
                  <span className="font-mono">{fd.branchCode || '—'}</span> · {fd.accountType || '—'}
                </p>
                <p><span className="text-[#6E6E73]">Account Holder:</span> {fd.accountHolder || '—'}</p>
                <p>
                  <span className="text-[#6E6E73]">Account Number:</span>{' '}
                  <span className="font-mono">{fd.bankAccountNumber || '—'}</span>
                </p>
                <p className="text-[11px] text-[#6E6E73] pt-1">
                  Authorised for debit on the 1st of each month under Clause 6.5:{' '}
                  <strong>{fd.debitOrderAuthorised ? 'Yes' : 'Pending'}</strong>
                </p>
              </div>
            </section>
          </div>

          {/* A8 Signatures */}
          <section className="space-y-3 border-t border-[#E5E5EA] pt-6">
            <h2 className="text-xs font-semibold tracking-wide text-[#EA580C] uppercase">
              Part A8 — Declaration &amp; Signatures
            </h2>
            <p className="text-xs text-[#424245] leading-relaxed">
              The Client confirms that the information in this Account Application is true and correct, that the
              signatory is duly authorised, that the Client agrees to be bound by Part B (Master Terms and Conditions),
              Schedules 1 and 2 and every Site Order signed under this Agreement (36-month minimum Site Term per Site),
              and consents to T-Connect conducting a credit check.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-2">
              <div className="rounded-xl border border-[#D2D2D7] p-4 space-y-3 text-xs">
                <p className="font-semibold text-[#1D1D1F]">Signed for and on behalf of the CLIENT</p>
                <div className="h-20 flex items-center justify-center rounded-lg bg-[#FAFAFA] border border-[#E5E5EA] p-2">
                  {application.clientSignatureData ? (
                    <img
                      src={application.clientSignatureData}
                      alt="Client signature"
                      className="max-h-16 object-contain"
                    />
                  ) : (
                    <span className="text-[#86868B]">Unsigned</span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div><span className="text-[#6E6E73]">Full name:</span> {fd.declarantFullName || '—'}</div>
                  <div><span className="text-[#6E6E73]">Capacity:</span> {fd.declarantCapacity || '—'}</div>
                  <div><span className="text-[#6E6E73]">Date:</span> {fd.declarationDate || '—'}</div>
                  <div><span className="text-[#6E6E73]">Place:</span> {fd.declarationPlace || '—'}</div>
                  <div className="col-span-2"><span className="text-[#6E6E73]">Witness:</span> {fd.declarationWitness || '—'}</div>
                </div>
              </div>

              <div className="rounded-xl border border-[#D2D2D7] p-4 space-y-3 text-xs">
                <p className="font-semibold text-[#1D1D1F]">Signed for and on behalf of T-CONNECT</p>
                <div className="h-20 flex items-center justify-center rounded-lg bg-[#FAFAFA] border border-[#E5E5EA] p-2">
                  {application.tconnectCountersign?.signatureData ? (
                    <img
                      src={application.tconnectCountersign.signatureData}
                      alt="T-Connect countersignature"
                      className="max-h-16 object-contain"
                    />
                  ) : (
                    <span className="text-[#86868B]">Awaiting T-Connect countersignature</span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div><span className="text-[#6E6E73]">Full name:</span> {application.tconnectCountersign?.fullName || '—'}</div>
                  <div><span className="text-[#6E6E73]">Capacity:</span> {application.tconnectCountersign?.capacity || '—'}</div>
                  <div><span className="text-[#6E6E73]">Date:</span> {application.tconnectCountersign?.date || '—'}</div>
                  <div><span className="text-[#6E6E73]">Place:</span> {application.tconnectCountersign?.place || '—'}</div>
                  <div className="col-span-2"><span className="text-[#6E6E73]">Witness:</span> {application.tconnectCountersign?.witness || '—'}</div>
                </div>
              </div>
            </div>
          </section>

          {/* Schedule 3 Summary of Sites if present */}
          {siteOrders.length > 0 && (
            <section className="print-break-before space-y-3 border-t border-[#E5E5EA] pt-6">
              <h2 className="text-xs font-semibold tracking-wide text-[#EA580C] uppercase">
                Schedule 3 — Schedule of Sites ({siteOrders.length})
              </h2>
              <div className="overflow-x-auto border border-[#E5E5EA] rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F5F5F7] text-[#6E6E73]">
                    <tr>
                      <th className="px-3 py-2">Site Order</th>
                      <th className="px-3 py-2">Site Name</th>
                      <th className="px-3 py-2">District</th>
                      <th className="px-3 py-2">Plan</th>
                      <th className="px-3 py-2 text-right">Monthly Fee</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E5EA]">
                    {siteOrders.map((o) => (
                      <tr key={o.id}>
                        <td className="px-3 py-2 font-mono">{o.siteOrderNo}</td>
                        <td className="px-3 py-2 font-medium">{o.siteName}</td>
                        <td className="px-3 py-2">{o.district}</td>
                        <td className="px-3 py-2">{o.planCode}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {formatMaloti(o.discountedMonthlyFee)}
                        </td>
                        <td className="px-3 py-2 capitalize">{o.status.replace(/_/g, ' ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Footer with Initials */}
          <div className="flex items-center justify-between border-t border-[#E5E5EA] pt-4 text-[11px] text-[#6E6E73]">
            <div className="flex items-center gap-6">
              <div className="flex items-center gap-2">
                <span>Client initials:</span>
                {application.clientInitials ? (
                  <img src={application.clientInitials} alt="Client initials" className="h-6 object-contain" />
                ) : (
                  <span>________</span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span>T-Connect initials:</span>
                {application.tconnectCountersign?.initials ? (
                  <img
                    src={application.tconnectCountersign.initials}
                    alt="T-Connect initials"
                    className="h-6 object-contain"
                  />
                ) : (
                  <span>________</span>
                )}
              </div>
            </div>
            <span>Master Subscriber Agreement v{application.termsVersion}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
