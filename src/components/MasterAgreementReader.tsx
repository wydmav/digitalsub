import React, { useState } from 'react';
import {
  MASTER_TERMS_CLAUSES,
  SLA_CREDITS,
  SLA_ESCALATION_MATRIX,
  SLA_SEVERITY_LEVELS,
  TCONNECT_ENTITY,
  formatMaloti,
} from '../shared/agreementContent.ts';
import type { RateCardConfigData } from '../shared/types.ts';

interface MasterAgreementReaderProps {
  rateCard: RateCardConfigData | null;
}

export const MasterAgreementReader: React.FC<MasterAgreementReaderProps> = ({ rateCard }) => {
  const [section, setSection] = useState<'terms' | 'ratecard' | 'sla'>('terms');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E5E5EA] pb-5">
        <div>
          <p className="text-xs font-medium text-[#6E6E73]">
            {TCONNECT_ENTITY.legalName} · Reg. {TCONNECT_ENTITY.registrationNo} · LCA Licence {TCONNECT_ENTITY.licenceNo}
          </p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight text-[#1D1D1F]">
            Master Subscriber Agreement v{TCONNECT_ENTITY.agreementVersion}
          </h2>
        </div>

        <div className="inline-flex items-center rounded-lg bg-[#F5F5F7] p-1 self-start sm:self-auto">
          {(
            [
              { id: 'terms', label: 'Part B · Master Terms' },
              { id: 'ratecard', label: 'Schedule 1 · Rate Card' },
              { id: 'sla', label: 'Schedule 2 · SLA' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                section === item.id
                  ? 'bg-white text-[#1D1D1F] shadow-xs'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {section === 'terms' && (
        <div className="space-y-8 max-w-3xl">
          <p className="text-sm leading-relaxed text-[#6E6E73]">
            These Master Terms apply to every Site the Client subscribes to under this Agreement, whether ordered at
            signature or added later. Governed by the laws of the Kingdom of Lesotho ({TCONNECT_ENTITY.agreementDate}).
          </p>
          <div className="divide-y divide-[#E5E5EA]">
            {MASTER_TERMS_CLAUSES.map((item) => (
              <section key={item.number} className="py-5 first:pt-0">
                <h3 className="text-base font-semibold text-[#1D1D1F]">
                  {item.number}. {item.title}
                </h3>
                <div className="mt-2.5 space-y-2 text-sm leading-relaxed text-[#424245]">
                  {item.clauses.map((c, idx) => (
                    <p key={idx}>{c}</p>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      )}

      {section === 'ratecard' && rateCard && (
        <div className="space-y-8">
          <div className="flex flex-wrap items-center gap-3 text-xs text-[#6E6E73]">
            <span>Rate Card Version {rateCard.version}</span>
            <span aria-hidden="true">·</span>
            <span>Effective from {rateCard.effectiveFrom}</span>
            <span aria-hidden="true">·</span>
            <span>All amounts in Maloti (M), exclusive of VAT</span>
          </div>

          {/* 1. Monthly Plans */}
          <div className="overflow-x-auto rounded-xl border border-[#E5E5EA]">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F5F5F7] text-xs font-medium text-[#6E6E73]">
                <tr>
                  <th className="px-4 py-3">Plan</th>
                  <th className="px-4 py-3">Designed For</th>
                  <th className="px-4 py-3">Fair Usage Threshold</th>
                  <th className="px-4 py-3 text-right">Monthly Fee (excl. VAT)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E5EA]">
                {rateCard.plans.map((plan) => (
                  <tr key={plan.code} className="hover:bg-[#FAFAFA]">
                    <td className="px-4 py-3.5 font-semibold text-[#1D1D1F]">
                      <div>{plan.name}</div>
                      {plan.pricingNote && (
                        <div className="mt-0.5 text-xs font-normal text-[#EA580C]">{plan.pricingNote}</div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-[#6E6E73]">{plan.audience}</td>
                    <td className="px-4 py-3.5 text-[#424245]">{plan.fairUsageThreshold}</td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums font-medium text-[#1D1D1F]">
                      {plan.isCustom ? 'As per Site Order' : `${formatMaloti(plan.monthlyFeeExclVat)} / mo`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="text-xs text-[#6E6E73]">
            The Starlink terminal and router are supplied at T-Connect&apos;s cost and are leased to the Client as part of
            the Monthly Fee. Access points and switches are purchased by the Client.
          </p>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* 2. Once-off and ad hoc charges */}
            <div className="rounded-xl border border-[#E5E5EA] overflow-hidden">
              <div className="bg-[#F5F5F7] px-4 py-3 text-xs font-semibold text-[#1D1D1F]">
                Once-off and Ad Hoc Charges
              </div>
              <dl className="divide-y divide-[#E5E5EA] text-sm">
                <div className="flex justify-between gap-4 px-4 py-3">
                  <dt className="text-[#424245]">Standard installation (≤ {rateCard.adHocCharges.standardInstallationRadiusKm} km from Maseru)</dt>
                  <dd className="font-medium text-[#15803D]">Included</dd>
                </div>
                <div className="flex justify-between gap-4 px-4 py-3">
                  <dt className="text-[#424245]">Transport beyond {rateCard.adHocCharges.standardInstallationRadiusKm} km</dt>
                  <dd className="font-mono tabular-nums text-[#1D1D1F]">
                    {formatMaloti(rateCard.adHocCharges.transportPerKmReturn)} / km return
                  </dd>
                </div>
                <div className="flex justify-between gap-4 px-4 py-3">
                  <dt className="text-[#424245]">Aborted installation visit (Clause 8.4)</dt>
                  <dd className="font-mono tabular-nums text-[#1D1D1F]">
                    {formatMaloti(rateCard.adHocCharges.abortedVisitFee)}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 px-4 py-3">
                  <dt className="text-[#424245]">Relocation of a Site (Clause 10.2)</dt>
                  <dd className="font-mono tabular-nums text-[#1D1D1F]">
                    {formatMaloti(rateCard.adHocCharges.relocationFee)} + transport
                  </dd>
                </div>
                <div className="flex justify-between gap-4 px-4 py-3">
                  <dt className="text-[#424245]">Reconnection after suspension (Clause 6.6)</dt>
                  <dd className="font-mono tabular-nums text-[#1D1D1F]">
                    {formatMaloti(rateCard.adHocCharges.reconnectionFee)} / Site
                  </dd>
                </div>
                <div className="flex justify-between gap-4 px-4 py-3">
                  <dt className="text-[#424245]">Additional content filtering (Clause 5.5)</dt>
                  <dd className="font-mono tabular-nums text-[#1D1D1F]">
                    {formatMaloti(rateCard.adHocCharges.contentFilteringFee)} / Site
                  </dd>
                </div>
              </dl>
            </div>

            {/* 3. Volume Discount Tiers */}
            <div className="rounded-xl border border-[#E5E5EA] overflow-hidden">
              <div className="bg-[#F5F5F7] px-4 py-3 text-xs font-semibold text-[#1D1D1F]">
                Volume Discount Tiers (Clause 7)
              </div>
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E5E5EA] text-xs text-[#6E6E73]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Active Sites on Account</th>
                    <th className="px-4 py-2.5 font-medium text-right">Monthly Discount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E5EA]">
                  {rateCard.volumeTiers.map((tier) => (
                    <tr key={tier.label}>
                      <td className="px-4 py-3 font-medium text-[#1D1D1F]">{tier.label}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#424245]">
                        {tier.discountPct === 0 ? 'Standard pricing' : `${tier.discountPct}%`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {section === 'sla' && (
        <div className="space-y-8">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-b border-[#E5E5EA] pb-6">
            <div>
              <p className="text-xs text-[#6E6E73]">Availability Target</p>
              <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#1D1D1F]">99.0%</p>
              <p className="text-xs text-[#6E6E73]">Measured separately per Site / month</p>
            </div>
            <div>
              <p className="text-xs text-[#6E6E73]">P1 Critical Initial Response</p>
              <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#1D1D1F]">30 min</p>
              <p className="text-xs text-[#6E6E73]">Target resolution within 2 hours</p>
            </div>
            <div>
              <p className="text-xs text-[#6E6E73]">Support Desk</p>
              <p className="mt-1 text-sm font-semibold text-[#1D1D1F]">{TCONNECT_ENTITY.supportEmail}</p>
              <p className="font-mono text-xs text-[#6E6E73] tabular-nums">
                {TCONNECT_ENTITY.supportPhones.join(' · ')}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-[#E5E5EA] overflow-hidden">
              <div className="bg-[#F5F5F7] px-4 py-3 text-xs font-semibold text-[#1D1D1F]">
                Service Credits (Capped at 15% Monthly Fee)
              </div>
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E5E5EA] text-xs text-[#6E6E73]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Monthly Availability</th>
                    <th className="px-4 py-2.5 font-medium text-right">Service Credit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E5EA]">
                  {SLA_CREDITS.map((row) => (
                    <tr key={row.band}>
                      <td className="px-4 py-3 text-[#1D1D1F]">{row.band}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-[#1D1D1F]">
                        {row.credit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="rounded-xl border border-[#E5E5EA] overflow-hidden">
              <div className="bg-[#F5F5F7] px-4 py-3 text-xs font-semibold text-[#1D1D1F]">
                Automatic Escalation Path (Section 5.2)
              </div>
              <ol className="divide-y divide-[#E5E5EA] text-sm">
                {SLA_ESCALATION_MATRIX.map((item) => (
                  <li key={item.level} className="flex items-center gap-3 px-4 py-3">
                    <span className="font-mono text-xs font-semibold text-[#6E6E73] tabular-nums">
                      L{item.level}
                    </span>
                    <span className="text-[#1D1D1F]">{item.role}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>

          <div className="rounded-xl border border-[#E5E5EA] overflow-hidden">
            <div className="bg-[#F5F5F7] px-4 py-3 text-xs font-semibold text-[#1D1D1F]">
              Fault Response and Target Resolution
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E5E5EA] text-xs text-[#6E6E73]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Severity</th>
                    <th className="px-4 py-2.5 font-medium">Description</th>
                    <th className="px-4 py-2.5 font-medium">Initial Response</th>
                    <th className="px-4 py-2.5 font-medium">Target Resolution</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E5EA]">
                  {SLA_SEVERITY_LEVELS.map((row) => (
                    <tr key={row.severity}>
                      <td className="px-4 py-3 font-semibold text-[#1D1D1F] whitespace-nowrap">{row.severity}</td>
                      <td className="px-4 py-3 text-[#424245]">{row.description}</td>
                      <td className="px-4 py-3 font-mono tabular-nums text-[#1D1D1F] whitespace-nowrap">
                        {row.initialResponse}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-[#1D1D1F] whitespace-nowrap">
                        {row.targetResolution}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
