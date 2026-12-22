import React, { useMemo, useState } from 'react';
import { Check, MapPin, Plus, Send } from 'lucide-react';
import { clientApi } from '../../lib/api.ts';
import {
  CONTRACT_TERM_PRESETS,
  LESOTHO_DISTRICTS,
  SITE_POWER_SOURCES,
  calculateVatBreakdown,
  calculateVolumeTier,
  formatContractTermLabel,
  formatMaloti,
} from '../../shared/agreementContent.ts';
import type {
  EquipmentLineItem,
  MasterApplicationRecord,
  RateCardConfigData,
  SiteOrderRecord,
} from '../../shared/types.ts';
import { SignatureStudio } from '../SignatureStudio.tsx';

interface SiteOrderBuilderProps {
  application: MasterApplicationRecord;
  rateCard: RateCardConfigData | null;
  siteOrders: SiteOrderRecord[];
  onOrderCreated: (order: SiteOrderRecord) => void;
}

const DEFAULT_EQUIPMENT: EquipmentLineItem[] = [
  { item: 'Starlink terminal (Standard / Mini / Flat High Performance)', suppliedAs: 'Leased (T-Connect)', qty: 1, serialNo: '', clientPrice: 0 },
  { item: 'Starlink Router', suppliedAs: 'Leased (T-Connect)', qty: 1, serialNo: '', clientPrice: 0 },
  { item: 'Access points', suppliedAs: 'Purchased (Client)', qty: 0, serialNo: '', clientPrice: 0 },
  { item: 'Switches', suppliedAs: 'Purchased (Client)', qty: 0, serialNo: '', clientPrice: 0 },
];

export const SiteOrderBuilder: React.FC<SiteOrderBuilderProps> = ({
  application,
  rateCard,
  siteOrders,
  onOrderCreated,
}) => {
  const [showForm, setShowForm] = useState(siteOrders.length === 0);
  const [siteName, setSiteName] = useState('');
  const [physicalAddress, setPhysicalAddress] = useState('');
  const [gpsCoordinates, setGpsCoordinates] = useState('');
  const [district, setDistrict] = useState<string>(LESOTHO_DISTRICTS[0]);
  const [buildingName, setBuildingName] = useState('');
  const [floorRoom, setFloorRoom] = useState('');
  const [rackEquipmentRoom, setRackEquipmentRoom] = useState('');
  const [powerSources, setPowerSources] = useState<string[]>([SITE_POWER_SOURCES[0]]);
  const [onsiteName, setOnsiteName] = useState(application.formData.technicalContact?.name || '');
  const [onsiteTel, setOnsiteTel] = useState(application.formData.technicalContact?.mobile || '');
  const [onsiteEmail, setOnsiteEmail] = useState(application.formData.technicalContact?.email || '');
  const [landlordCompany, setLandlordCompany] = useState('');
  const [landlordName, setLandlordName] = useState('');
  const [landlordTel, setLandlordTel] = useState('');
  const [landlordEmail, setLandlordEmail] = useState('');
  const [landlordConsent, setLandlordConsent] = useState<'obtained' | 'pending_survey'>('pending_survey');
  const [landlordAcknowledged, setLandlordAcknowledged] = useState(false);

  const plans = rateCard?.plans ?? [];
  const [planCode, setPlanCode] = useState<string>(plans[1]?.code || 'Core');
  const [customEnterpriseFee, setCustomEnterpriseFee] = useState<string>('');
  const [customEnterpriseFup, setCustomEnterpriseFup] = useState<string>('');
  const [equipmentItems, setEquipmentItems] = useState<EquipmentLineItem[]>(DEFAULT_EQUIPMENT);

  const [termSelection, setTermSelection] = useState<'term_6' | 'term_12' | 'term_24' | 'custom'>('term_12');
  const [customTermMonths, setCustomTermMonths] = useState<string>('36');
  const [billingMode, setBillingMode] = useState<'consolidated' | 'separate'>('consolidated');
  const [costCentre, setCostCentre] = useState('');
  const [poNumber, setPoNumber] = useState(application.formData.standingPoNo || '');
  const [specialConditions, setSpecialConditions] = useState('');

  const [signatoryName, setSignatoryName] = useState(application.formData.declarantFullName || '');
  const [signatoryPosition, setSignatoryPosition] = useState(application.formData.declarantCapacity || '');
  const [signatoryDate, setSignatoryDate] = useState(new Date().toISOString().split('T')[0]);
  const [signatureData, setSignatureData] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const pricing = useMemo(() => {
    const activeCountAfterAdd = siteOrders.filter((s) => s.status !== 'ended').length + 1;
    const plan = plans.find((p) => p.code === planCode);
    const baseMonthly = plan?.isCustom
      ? Number(customEnterpriseFee || 0)
      : Number(plan?.monthlyFeeExclVat || 0);
    const tier = calculateVolumeTier(activeCountAfterAdd, rateCard?.volumeTiers);
    const discountedMonthly = Number((baseMonthly * (1 - tier.discountPct / 100)).toFixed(2));
    const clientEquip = equipmentItems
      .filter((e) => e.suppliedAs === 'Purchased (Client)')
      .reduce((sum, e) => sum + e.qty * e.clientPrice, 0);
    const totalInitialExclVat = Number((discountedMonthly + clientEquip).toFixed(2));
    const monthlyVat = calculateVatBreakdown(discountedMonthly);
    const initialVat = calculateVatBreakdown(totalInitialExclVat);
    return {
      plan,
      tier,
      baseMonthly,
      discountedMonthly,
      clientEquip,
      totalInitialExclVat,
      monthlyVat,
      initialVat,
    };
  }, [siteOrders, plans, planCode, customEnterpriseFee, rateCard, equipmentItems]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!landlordAcknowledged) {
      setError('Please confirm Section 3 (Landlord & Hardware Ownership Acknowledgement).');
      return;
    }
    if (!signatureData) {
      setError('Please sign Section 9 using the Signature Studio before submitting the Site Order.');
      return;
    }

    const parsedCustomMonths = Number(customTermMonths);
    if (
      termSelection === 'custom' &&
      (!Number.isInteger(parsedCustomMonths) || parsedCustomMonths < 1 || parsedCustomMonths > 120)
    ) {
      setError('Enter a valid custom contract length between 1 and 120 months in Section 6.');
      return;
    }

    const resolvedTermType =
      termSelection === 'custom' ? `custom_${parsedCustomMonths}` : termSelection;

    setSubmitting(true);
    try {
      const created = await clientApi.post<SiteOrderRecord>('/site-orders', {
        siteName,
        physicalAddress,
        gpsCoordinates,
        district,
        buildingName,
        floorRoom,
        rackEquipmentRoom,
        powerSources,
        onsiteContact: { name: onsiteName, telephone: onsiteTel, email: onsiteEmail },
        landlordContact: {
          company: landlordCompany,
          name: landlordName,
          telephone: landlordTel,
          email: landlordEmail,
        },
        landlordConsent,
        landlordAcknowledged,
        planCode,
        customEnterpriseFee: pricing.plan?.isCustom ? Number(customEnterpriseFee || 0) : undefined,
        customEnterpriseFup: pricing.plan?.isCustom ? customEnterpriseFup : undefined,
        transportReturnKm: 0,
        installationFee: 0,
        nonStandardWorkFee: 0,
        equipmentItems,
        siteTermType: resolvedTermType,
        coTerminusOrderNo: '',
        coTerminusEndDate: '',
        billingMode,
        costCentre,
        poNumber,
        specialConditions,
        clientSignatory: {
          fullName: signatoryName,
          position: signatoryPosition,
          signatureData,
          date: signatoryDate,
        },
      });
      onOrderCreated(created);
      setSuccess(
        `Site Order ${created.siteOrderNo} signed and submitted. Need another branch or office connected? Click "Order New Site" to log additional sites.`
      );
      setSiteName('');
      setPhysicalAddress('');
      setGpsCoordinates('');
      setSignatureData(null);
      setShowForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit Site Order.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E5EA] pb-5">
        <div>
          <p className="text-xs text-[#6E6E73]">Annexure A · Concluded under Master Subscriber Agreement v2.0</p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-[#1D1D1F]">
            Site Order Forms
          </h1>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className={showForm ? 'tc-btn-secondary' : 'tc-btn-primary'}
        >
          <Plus className="h-4 w-4" />
          {showForm ? 'View Submitted Orders' : 'Order New Site'}
        </button>
      </div>

      <div className="rounded-xl border border-[#E5E5EA] bg-[#F5F5F7] px-4 py-3 text-xs leading-relaxed text-[#424245]">
        <strong className="font-semibold text-[#1D1D1F]">Ordering for multiple sites?</strong> Submit one Site Order per
        branch or location. After submitting your first site, you can click{' '}
        <span className="font-medium text-[#1D1D1F]">Order New Site</span> again to add more sites — multi-site volume
        discounts apply automatically as your active sites grow.
        {siteOrders.length > 0 && (
          <span className="ml-2 font-mono font-medium text-[#1D1D1F]">
            ({siteOrders.length} {siteOrders.length === 1 ? 'site' : 'sites'} logged)
          </span>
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

      {showForm ? (
        <form onSubmit={handleSubmit} className="space-y-8">
          {/* 1. Site Details */}
          <section className="space-y-4">
            <h2 className="text-base font-semibold text-[#1D1D1F] border-b border-[#E5E5EA] pb-2">
              1. Site Details
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#424245] mb-1.5">
                  Site Name / Branch Code <span className="text-[#EA580C]">*</span>
                </label>
                <input
                  required
                  value={siteName}
                  onChange={(e) => setSiteName(e.target.value)}
                  placeholder="e.g. Maseru HQ / Leribe Branch"
                  className="tc-input"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#424245] mb-1.5">District</label>
                <select value={district} onChange={(e) => setDistrict(e.target.value)} className="tc-input">
                  {LESOTHO_DISTRICTS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#424245] mb-1.5">GPS Coordinates</label>
                <input
                  value={gpsCoordinates}
                  onChange={(e) => setGpsCoordinates(e.target.value)}
                  placeholder="-29.3167, 27.4833"
                  className="tc-input font-mono"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block text-xs font-medium text-[#424245] mb-1.5">
                  Physical Address <span className="text-[#EA580C]">*</span>
                </label>
                <input
                  required
                  value={physicalAddress}
                  onChange={(e) => setPhysicalAddress(e.target.value)}
                  placeholder="Street, plot number, landmark"
                  className="tc-input"
                />
              </div>
              <input
                value={buildingName}
                onChange={(e) => setBuildingName(e.target.value)}
                placeholder="Building name"
                className="tc-input"
              />
              <input
                value={floorRoom}
                onChange={(e) => setFloorRoom(e.target.value)}
                placeholder="Floor / room"
                className="tc-input"
              />
              <input
                value={rackEquipmentRoom}
                onChange={(e) => setRackEquipmentRoom(e.target.value)}
                placeholder="Rack / equipment room"
                className="tc-input"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#424245] mb-1">
                What power is available at this site?
              </label>
              <p className="text-xs text-[#6E6E73] mb-2.5">
                Tick all electricity options currently available at this location.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {SITE_POWER_SOURCES.map((src) => (
                  <label
                    key={src}
                    className={`flex items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm cursor-pointer transition-colors ${
                      powerSources.includes(src)
                        ? 'border-[#1D1D1F] bg-[#F5F5F7] text-[#1D1D1F] font-medium'
                        : 'border-[#E5E5EA] bg-white text-[#424245] hover:border-[#D2D2D7]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={powerSources.includes(src)}
                      onChange={(e) =>
                        setPowerSources((prev) =>
                          e.target.checked ? [...prev, src] : prev.filter((p) => p !== src)
                        )
                      }
                      className="h-4 w-4 accent-[#1D1D1F]"
                    />
                    {src}
                  </label>
                ))}
              </div>
            </div>
          </section>

          {/* 2 & 3. Site Contacts & Landlord */}
          <section className="space-y-4">
            <h2 className="text-base font-semibold text-[#1D1D1F] border-b border-[#E5E5EA] pb-2">
              2 &amp; 3. Site Contacts &amp; Landlord Acknowledgement
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="rounded-xl border border-[#E5E5EA] bg-[#FAFAFA] p-4 space-y-3">
                <h3 className="text-sm font-semibold text-[#1D1D1F]">On-Site Contact</h3>
                <input
                  required
                  value={onsiteName}
                  onChange={(e) => setOnsiteName(e.target.value)}
                  placeholder="Full name *"
                  className="tc-input"
                />
                <input
                  value={onsiteTel}
                  onChange={(e) => setOnsiteTel(e.target.value)}
                  placeholder="Telephone / Mobile"
                  className="tc-input font-mono"
                />
                <input
                  type="email"
                  value={onsiteEmail}
                  onChange={(e) => setOnsiteEmail(e.target.value)}
                  placeholder="Email"
                  className="tc-input"
                />
              </div>
              <div className="rounded-xl border border-[#E5E5EA] bg-[#FAFAFA] p-4 space-y-3">
                <h3 className="text-sm font-semibold text-[#1D1D1F]">Landlord / Managing Agent</h3>
                <input
                  value={landlordCompany}
                  onChange={(e) => setLandlordCompany(e.target.value)}
                  placeholder="Managing company (if applicable)"
                  className="tc-input"
                />
                <input
                  value={landlordName}
                  onChange={(e) => setLandlordName(e.target.value)}
                  placeholder="Contact name"
                  className="tc-input"
                />
                <div className="grid grid-cols-2 gap-3">
                  <input
                    value={landlordTel}
                    onChange={(e) => setLandlordTel(e.target.value)}
                    placeholder="Phone"
                    className="tc-input font-mono"
                  />
                  <input
                    type="email"
                    value={landlordEmail}
                    onChange={(e) => setLandlordEmail(e.target.value)}
                    placeholder="Email"
                    className="tc-input"
                  />
                </div>
                <div className="flex items-center gap-4 pt-1 text-xs">
                  <span className="text-[#6E6E73]">Landlord consent:</span>
                  {(['obtained', 'pending_survey'] as const).map((status) => (
                    <label key={status} className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="landlordConsent"
                        checked={landlordConsent === status}
                        onChange={() => setLandlordConsent(status)}
                        className="accent-[#1D1D1F]"
                      />
                      <span>{status === 'obtained' ? 'Obtained' : 'Pending survey'}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <label className="flex items-start gap-3 rounded-xl border border-[#E5E5EA] bg-[#F5F5F7] p-4 cursor-pointer">
              <input
                type="checkbox"
                checked={landlordAcknowledged}
                onChange={(e) => setLandlordAcknowledged(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#1D1D1F]"
              />
              <span className="text-xs leading-relaxed text-[#424245]">
                The Client is responsible for obtaining all landlord and third-party consents needed for the survey,
                installation and use of the Service at this Site, and confirms it has informed the landlord that the
                Starlink Hardware remains the property of T-Connect (Clause 9.1).
              </span>
            </label>
          </section>

          {/* 4. Service & Live Volume Pricing */}
          <section className="space-y-4">
            <h2 className="text-base font-semibold text-[#1D1D1F] border-b border-[#E5E5EA] pb-2">
              4. Service Plan &amp; Pricing
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {plans.map((p) => {
                const selected = planCode === p.code;
                return (
                  <button
                    key={p.code}
                    type="button"
                    onClick={() => setPlanCode(p.code)}
                    className={`text-left rounded-xl border p-4 transition-all ${
                      selected
                        ? 'border-[#1D1D1F] bg-[#F5F5F7] ring-1 ring-[#1D1D1F]'
                        : 'border-[#E5E5EA] bg-white hover:border-[#D2D2D7]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display font-semibold text-sm text-[#1D1D1F]">{p.name}</span>
                      {selected && <Check className="h-4 w-4 text-[#EA580C]" />}
                    </div>
                    <p className="mt-1 text-xs text-[#6E6E73]">{p.audience}</p>
                    <div className="mt-3 flex items-baseline justify-between gap-2 pt-2 border-t border-[#E5E5EA]">
                      <span className="text-xs text-[#424245]">{p.fairUsageThreshold}</span>
                      <span className="font-mono text-sm font-semibold tabular-nums text-[#1D1D1F]">
                        {p.isCustom ? 'Custom' : `${formatMaloti(p.monthlyFeeExclVat)}/mo`}
                      </span>
                    </div>
                    {p.pricingNote && (
                      <p className="mt-1.5 text-[11px] font-medium text-[#EA580C]">{p.pricingNote}</p>
                    )}
                  </button>
                );
              })}
            </div>

            {pricing.plan?.isCustom && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#424245] mb-1.5">
                    Quoted Enterprise Monthly Fee (M, excl. VAT)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={customEnterpriseFee}
                    onChange={(e) => setCustomEnterpriseFee(e.target.value)}
                    placeholder="0.00"
                    className="tc-input font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#424245] mb-1.5">
                    Agreed Enterprise Fair Usage Threshold
                  </label>
                  <input
                    value={customEnterpriseFup}
                    onChange={(e) => setCustomEnterpriseFup(e.target.value)}
                    placeholder="e.g. 5 TB Priority / month"
                    className="tc-input"
                  />
                </div>
              </div>
            )}

            {/* Live Pricing Summary Strip (Real-Time 15% VAT Inclusive) */}
            <div className="rounded-xl border border-[#D2D2D7] bg-[#F5F5F7] p-5 space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <span className="text-xs text-[#6E6E73] block">Volume Tier Applied</span>
                  <span className="mt-0.5 text-sm font-semibold text-[#1D1D1F]">
                    {pricing.tier.label} ({pricing.tier.discountPct}% off)
                  </span>
                </div>
                <div>
                  <span className="text-xs text-[#6E6E73] block">Monthly Fee (Excl. VAT)</span>
                  <span className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[#1D1D1F]">
                    {formatMaloti(pricing.monthlyVat.exclVat)}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-[#6E6E73] block">Lesotho VAT (15%)</span>
                  <span className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[#1D1D1F]">
                    {formatMaloti(pricing.monthlyVat.vatAmount)}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-[#6E6E73] block">Monthly Price (Incl. 15% VAT)</span>
                  <span className="mt-0.5 font-mono text-base font-bold tabular-nums text-[#EA580C]">
                    {formatMaloti(pricing.monthlyVat.inclVat)}
                  </span>
                </div>
              </div>
              {pricing.clientEquip > 0 && (
                <div className="border-t border-[#E5E5EA] pt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#424245]">
                  <span>
                    Purchased client equipment (excl. VAT):{' '}
                    <strong className="font-mono text-[#1D1D1F]">{formatMaloti(pricing.clientEquip)}</strong>
                  </span>
                  <span>
                    Estimated initial invoice (incl. 15% VAT):{' '}
                    <strong className="font-mono text-[#1D1D1F]">{formatMaloti(pricing.initialVat.inclVat)}</strong>
                  </span>
                </div>
              )}
            </div>
          </section>

          {/* 5. Equipment */}
          <section className="space-y-4">
            <h2 className="text-base font-semibold text-[#1D1D1F] border-b border-[#E5E5EA] pb-2">
              5. Equipment Allocation
            </h2>
            <div className="overflow-x-auto rounded-xl border border-[#E5E5EA]">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#F5F5F7] text-xs text-[#6E6E73]">
                  <tr>
                    <th className="px-4 py-2.5">Item</th>
                    <th className="px-4 py-2.5">Supplied As</th>
                    <th className="px-4 py-2.5 w-24">Qty</th>
                    <th className="px-4 py-2.5 w-36 text-right">Unit Price (M)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E5EA]">
                  {equipmentItems.map((eq, idx) => (
                    <tr key={idx}>
                      <td className="px-4 py-2.5 text-[#1D1D1F]">{eq.item}</td>
                      <td className="px-4 py-2.5 text-xs text-[#6E6E73]">{eq.suppliedAs}</td>
                      <td className="px-4 py-2.5">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={eq.qty}
                          onChange={(e) =>
                            setEquipmentItems((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, qty: Number(e.target.value) } : row))
                            )
                          }
                          className="tc-input font-mono py-1.5 text-xs"
                        />
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {eq.suppliedAs === 'Leased (T-Connect)' ? (
                          <span className="text-xs font-medium text-[#15803D]">Included</span>
                        ) : (
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={eq.clientPrice}
                            onChange={(e) =>
                              setEquipmentItems((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, clientPrice: Number(e.target.value) } : row
                                )
                              )
                            }
                            className="tc-input font-mono py-1.5 text-xs text-right"
                          />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 6, 7 & 8. Site Term, Billing, Special Conditions */}
          <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-3">
              <h2 className="text-base font-semibold text-[#1D1D1F] border-b border-[#E5E5EA] pb-2">
                6. Contract Term
              </h2>
              <p className="text-xs text-[#6E6E73]">
                Choose a contract duration starting from the Site Activation Date.
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {CONTRACT_TERM_PRESETS.map((preset) => (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => setTermSelection(preset.value)}
                    className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                      termSelection === preset.value
                        ? 'border-[#1D1D1F] bg-[#1D1D1F] text-white'
                        : 'border-[#E5E5EA] bg-white text-[#424245] hover:border-[#D2D2D7]'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setTermSelection('custom')}
                  className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    termSelection === 'custom'
                      ? 'border-[#1D1D1F] bg-[#1D1D1F] text-white'
                      : 'border-[#E5E5EA] bg-white text-[#424245] hover:border-[#D2D2D7]'
                  }`}
                >
                  Custom
                </button>
              </div>
              {termSelection === 'custom' && (
                <div className="flex items-center gap-3 pt-1">
                  <div className="w-40">
                    <label className="block text-xs text-[#6E6E73] mb-1">Custom Term (months)</label>
                    <input
                      type="number"
                      min={1}
                      max={120}
                      required
                      value={customTermMonths}
                      onChange={(e) => setCustomTermMonths(e.target.value)}
                      placeholder="e.g. 18"
                      className="tc-input font-mono"
                    />
                  </div>
                  <p className="text-xs text-[#6E6E73] pt-5">months from Site Activation Date</p>
                </div>
              )}
            </div>

            <div className="space-y-3">
              <h2 className="text-base font-semibold text-[#1D1D1F] border-b border-[#E5E5EA] pb-2">
                7. Billing &amp; 8. Special Conditions
              </h2>
              <div className="flex items-center gap-5 text-sm">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="billingMode"
                    checked={billingMode === 'consolidated'}
                    onChange={() => setBillingMode('consolidated')}
                    className="accent-[#1D1D1F]"
                  />
                  Consolidated Account invoice
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="billingMode"
                    checked={billingMode === 'separate'}
                    onChange={() => setBillingMode('separate')}
                    className="accent-[#1D1D1F]"
                  />
                  Separate Site invoice
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input
                  value={costCentre}
                  onChange={(e) => setCostCentre(e.target.value)}
                  placeholder="Cost centre (optional)"
                  className="tc-input"
                />
                <input
                  value={poNumber}
                  onChange={(e) => setPoNumber(e.target.value)}
                  placeholder="PO number (optional)"
                  className="tc-input font-mono"
                />
              </div>
              <textarea
                rows={2}
                value={specialConditions}
                onChange={(e) => setSpecialConditions(e.target.value)}
                placeholder="Site-specific special conditions (if any)"
                className="tc-input"
              />
            </div>
          </section>

          {/* 9. Signatures */}
          <section className="space-y-4">
            <h2 className="text-base font-semibold text-[#1D1D1F] border-b border-[#E5E5EA] pb-2">
              9. Authorised Signatory Execution
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <input
                required
                value={signatoryName}
                onChange={(e) => setSignatoryName(e.target.value)}
                placeholder="Authorised Signatory Full Name *"
                className="tc-input"
              />
              <input
                required
                value={signatoryPosition}
                onChange={(e) => setSignatoryPosition(e.target.value)}
                placeholder="Position / Title *"
                className="tc-input"
              />
              <input
                type="date"
                required
                value={signatoryDate}
                onChange={(e) => setSignatoryDate(e.target.value)}
                className="tc-input font-mono"
              />
            </div>
            <SignatureStudio
              label="Client Authorised Signatory (Annexure A)"
              signerName={signatoryName}
              signerRole={signatoryPosition}
              value={signatureData}
              onChange={setSignatureData}
            />
            <div className="flex justify-end gap-3 pt-2">
              <button type="button" onClick={() => setShowForm(false)} className="tc-btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={submitting} className="tc-btn-accent px-6">
                <Send className="h-4 w-4" />
                {submitting ? 'Submitting Site Order…' : 'Sign & Submit Site Order'}
              </button>
            </div>
          </section>
        </form>
      ) : (
        <div className="space-y-4">
          {siteOrders.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D2D2D7] bg-[#FAFAFA] py-12 px-6 text-center space-y-3">
              <MapPin className="h-6 w-6 mx-auto text-[#86868B]" />
              <p className="text-sm font-medium text-[#1D1D1F]">No Site Orders submitted yet</p>
              <p className="text-xs text-[#6E6E73] max-w-md mx-auto">
                Each branch, office, depot, school, or clinic receives its own Annexure A Site Order under your Master Agreement.
              </p>
              <button type="button" onClick={() => setShowForm(true)} className="tc-btn-primary">
                <Plus className="h-4 w-4" />
                Create First Site Order
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#E5E5EA] rounded-xl border border-[#E5E5EA] bg-white">
              {siteOrders.map((order) => {
                const monthlyVat = calculateVatBreakdown(Number(order.discountedMonthlyFee || 0));
                return (
                  <div key={order.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#6E6E73]">
                        <span className="font-mono font-semibold text-[#1D1D1F]">{order.siteOrderNo}</span>
                        <span aria-hidden="true">·</span>
                        <span>{order.district}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatContractTermLabel(order.siteTermType)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize font-medium text-[#1D1D1F]">
                          {order.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <h3 className="text-base font-semibold text-[#1D1D1F]">{order.siteName}</h3>
                      <p className="text-xs text-[#6E6E73]">{order.physicalAddress}</p>
                    </div>
                    <div className="sm:text-right space-y-1 shrink-0">
                      <p className="font-mono text-sm font-semibold tabular-nums text-[#1D1D1F]">
                        {formatMaloti(monthlyVat.inclVat)} / mo{' '}
                        <span className="text-[11px] font-normal text-[#6E6E73]">incl. 15% VAT</span>
                      </p>
                      <p className="text-xs text-[#6E6E73]">
                        Plan: {order.planCode} · Excl. VAT: {formatMaloti(monthlyVat.exclVat)}
                      </p>
                      {order.activationDate && (
                        <p className="text-xs text-[#15803D] font-mono">
                          Active since {order.activationDate}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
