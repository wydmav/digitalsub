export interface RateCardPlan {
  code: string;
  name: string;
  audience: string;
  monthlyFeeExclVat: number;
  fairUsageThreshold: string;
  isCustom?: boolean;
  pricingNote?: string;
}

export interface VolumeTier {
  label: string;
  minSites: number;
  maxSites: number | null;
  discountPct: number;
  description: string;
}

export interface AdHocCharges {
  standardInstallationRadiusKm: number;
  standardInstallationNote: string;
  transportPerKmReturn: number;
  abortedVisitFee: number;
  relocationFee: number;
  reconnectionFee: number;
  contentFilteringFee: number;
}

export const TCONNECT_ENTITY = {
  legalName: 'Tangerine Connect (Pty) Ltd',
  registrationNo: '92594',
  tradingAs: 'T-Connect',
  licenceAuthority: 'Lesotho Communications Authority',
  licenceNo: 'LSO/2025/RG01/1',
  address: '209 Maloti Road, Maseru West, Maseru 100, Lesotho',
  salesEmail: 'sales-ls@tconnect.africa',
  supportEmail: 'connect@tconnect.africa',
  supportPhones: ['+266 52017346', '+266 59016794'],
  websiteUrl: 'https://www.tconnect.africa',
  websiteDisplay: 'www.tconnect.africa',
  agreementVersion: '2.0',
  agreementDate: 'November 2026',
} as const;

export const ENTITY_TYPES = [
  'Public Co',
  '(Pty) Ltd',
  'Partnership',
  'Sole Proprietor',
  'Government',
  'Parastatal',
  'NGO',
  'Trust',
  'Other',
] as const;

export const INVOICE_FORMATS = [
  {
    value: 'consolidated_head_office',
    label: 'One consolidated head-office invoice, itemised per Site',
  },
  {
    value: 'separate_per_site',
    label: 'Separate invoice per Site',
  },
  {
    value: 'grouped_cost_centre',
    label: 'Grouped by cost centre',
  },
] as const;

export const KYC_DOCUMENT_TYPES = [
  'Certificate of Incorporation',
  'Company resolution authorising signatories',
  'Certified ID of director / member',
  'Proof of address of director / member',
  'Copy of VAT / TIN certificate',
  'Business letterhead',
  'Purchase Order (if applicable)',
  'Proof of name change (if applicable)',
] as const;

export const LESOTHO_DISTRICTS = [
  'Maseru',
  'Berea',
  'Leribe',
  'Botha-Bothe',
  'Mokhotlong',
  'Thaba-Tseka',
  'Qacha\'s Nek',
  'Quthing',
  'Mohale\'s Hoek',
  'Mafeteng',
] as const;

export const LESOTHO_VAT_RATE = 0.15;

export function calculateVatBreakdown(amountExclVat: number): {
  exclVat: number;
  vatAmount: number;
  inclVat: number;
} {
  const exclVat = Number.isFinite(amountExclVat) ? Number(amountExclVat.toFixed(2)) : 0;
  const vatAmount = Number((exclVat * LESOTHO_VAT_RATE).toFixed(2));
  const inclVat = Number((exclVat + vatAmount).toFixed(2));
  return { exclVat, vatAmount, inclVat };
}

export const SITE_POWER_SOURCES = [
  'Regular mains electricity (LEC)',
  'Backup generator',
  'Solar power system',
  'Battery backup / inverter (UPS)',
] as const;

export const CONTRACT_TERM_PRESETS = [
  { value: 'term_6', label: '6 months', months: 6 },
  { value: 'term_12', label: '12 months', months: 12 },
  { value: 'term_24', label: '24 months', months: 24 },
] as const;

export function parseContractTermMonths(siteTermType: string | null | undefined): number | null {
  if (!siteTermType) return null;
  if (siteTermType === 'standard_36') return 36;
  const preset = CONTRACT_TERM_PRESETS.find((p) => p.value === siteTermType);
  if (preset) return preset.months;
  const customMatch = /^custom_(\d+)$/.exec(siteTermType);
  if (customMatch) {
    const months = Number(customMatch[1]);
    return Number.isInteger(months) && months >= 1 && months <= 120 ? months : null;
  }
  return null;
}

export function formatContractTermLabel(siteTermType: string | null | undefined): string {
  if (!siteTermType) return 'Standard term';
  if (siteTermType === 'co_terminus') return 'Co-terminus with existing Site Order';
  if (siteTermType === 'standard_36') return '36 months (standard)';
  const months = parseContractTermMonths(siteTermType);
  if (months !== null) return `${months} month${months === 1 ? '' : 's'}`;
  return siteTermType;
}

export const SITE_STATUSES = [
  { value: 'pending_installation', label: 'Pending installation' },
  { value: 'active', label: 'Active' },
  { value: 'suspended', label: 'Suspended' },
  { value: 'relocated', label: 'Relocated' },
  { value: 'ended', label: 'Ended' },
] as const;

export const HANDOVER_WORK_TYPES = [
  'New Installation',
  'Terminal / Equipment Replacement',
  'Handover',
  'Upgrade',
] as const;

export const STARLINK_TERMINAL_MODELS = [
  'Starlink Mini Terminal',
  'Starlink Standard Terminal',
  'Starlink High Performance Kit',
] as const;

export const OTHER_EQUIPMENT_PRESETS = [
  'Router / Access Point',
  'Network Switch',
  'UPS / Surge Protection',
  'PoE Injector / Power Adapter',
  'Outdoor Pole / Wall Mount',
  'Other Equipment',
] as const;

export const EQUIPMENT_CONDITIONS = ['New', 'Good', 'Replaced', 'Used / Existing'] as const;

export const COMPLETED_HANDOVER_FORM_SLOT = 99;

export const PHOTO_RECORD_SLOTS = [
  { index: 2, label: 'Dish on mount (wide shot)' },
  { index: 3, label: 'Mount fixings (close-up)' },
  { index: 4, label: 'Cable route and entry point' },
  { index: 5, label: 'Router placement and power' },
  { index: 7, label: 'Starlink app: obstruction map' },
  { index: 8, label: 'Speed test screenshot' },
] as const;

export const DEFAULT_RATE_CARD_PLANS: RateCardPlan[] = [
  {
    code: 'Lite',
    name: 'Connect Lite',
    audience: 'Small offices & single branches',
    monthlyFeeExclVat: 1995,
    fairUsageThreshold: '100 GB / month',
  },
  {
    code: 'Core',
    name: 'Connect Core',
    audience: 'Growing teams & commercial offices',
    monthlyFeeExclVat: 3800,
    fairUsageThreshold: '500 GB / month',
  },
  {
    code: 'Mobility',
    name: 'Connect Mobility',
    audience: 'Field units, fleets & roaming operations',
    monthlyFeeExclVat: 1995,
    fairUsageThreshold: '500 GB / month (in-motion)',
    pricingNote: 'Rental options of up to 3 days available · 30 days: M 1,995.00',
  },
  {
    code: 'Ultra',
    name: 'Connect Ultra',
    audience: 'High-throughput headquarters & depots',
    monthlyFeeExclVat: 5300,
    fairUsageThreshold: '1 TB / month',
  },
  {
    code: 'Impact',
    name: 'Connect Impact',
    audience: 'Schools, clinics, hospitals & community hubs',
    monthlyFeeExclVat: 3800,
    fairUsageThreshold: '2 TB / month',
  },
  {
    code: 'Enterprise',
    name: 'Connect Enterprise',
    audience: 'Multi-site institutions & bespoke SLAs',
    monthlyFeeExclVat: 0,
    fairUsageThreshold: 'Custom, per Site Order',
    isCustom: true,
  },
];

export const DEFAULT_AD_HOC_CHARGES: AdHocCharges = {
  standardInstallationRadiusKm: 20,
  standardInstallationNote: 'Included within 20 km of T-Connect\'s Maseru office',
  transportPerKmReturn: 8.0,
  abortedVisitFee: 1200,
  relocationFee: 2500,
  reconnectionFee: 650,
  contentFilteringFee: 450,
};

export const DEFAULT_VOLUME_TIERS: VolumeTier[] = [
  { label: '1 - 4 Sites', minSites: 1, maxSites: 4, discountPct: 0, description: 'Standard pricing' },
  { label: '5 - 9 Sites', minSites: 5, maxSites: 9, discountPct: 5, description: '5% discount on all active Sites' },
  { label: '10 - 24 Sites', minSites: 10, maxSites: 24, discountPct: 7.5, description: '7.5% discount on all active Sites' },
  { label: '25 or more Sites', minSites: 25, maxSites: null, discountPct: 10, description: '10%, or as negotiated' },
];

export const SLA_CREDITS = [
  { band: '99.0% or higher', credit: 'None' },
  { band: '98.0% to below 99.0%', credit: '5%' },
  { band: '95.0% to below 98.0%', credit: '10%' },
  { band: 'Below 95.0%', credit: '15%' },
] as const;

export const SLA_SEVERITY_LEVELS = [
  {
    severity: 'Critical (P1)',
    description: 'Total service outage affecting business operations',
    initialResponse: '30 minutes',
    targetResolution: '2 hours',
  },
  {
    severity: 'High (P2)',
    description: 'Significant degradation of service, intermittent connectivity',
    initialResponse: '1 hour',
    targetResolution: '4 hours',
  },
  {
    severity: 'Medium (P3)',
    description: 'Partial issue, performance below expectation',
    initialResponse: '4 hours',
    targetResolution: '8 hours',
  },
  {
    severity: 'Low (P4)',
    description: 'Minor issues, general enquiries or configuration requests',
    initialResponse: '8 hours',
    targetResolution: '3 Business Days',
  },
] as const;

export const SLA_ESCALATION_MATRIX = [
  { level: 1, role: 'Technical Support (first line)' },
  { level: 2, role: 'Tier 2 Technical Support' },
  { level: 3, role: 'Account Manager' },
  { level: 4, role: 'Technology Lead — Network Infrastructure' },
  { level: 5, role: 'Executive Director / Managing Director' },
] as const;

export const MASTER_TERMS_CLAUSES: Array<{ number: string; title: string; clauses: string[] }> = [
  {
    number: '1',
    title: 'Definitions and Interpretation',
    clauses: [
      '1.1 "Account" means the Client\'s master account with T-Connect, under which all of its Sites are held and billed. "Agreement" means Part A, these Master Terms, the Schedules and every Site Order, read together. "Hardware" means the Starlink terminal and router, with their standard mount and cabling, supplied by T-Connect at its own cost for use at a Site. "Site Term" means, for each Site, 36 (thirty-six) months from its Site Activation Date, unless the Site Order states a different period.',
      '1.2 Headings are for convenience only. The singular includes the plural and the other way around.',
      '1.3 Conflict precedence: (a) special conditions in a Site Order (for that Site only); (b) these Master Terms; (c) the Schedules; and (d) the Account Application.',
    ],
  },
  {
    number: '2',
    title: 'Structure of This Agreement',
    clauses: [
      '2.1 This Agreement is a master framework under which the Client may subscribe to the Service at one or more Sites, at the Client\'s discretion, for as long as the Agreement remains in force.',
      '2.2 Each Site Order, once signed by both parties, incorporates these Master Terms and forms a separate contract for that Site. Expiry, suspension or termination of one Site Order does not affect any other Site Order, except under clause 6.6 or clause 15.5.',
      '2.3 Signing the Account Application does not by itself oblige the Client to order any Site, or oblige T-Connect to supply the Service at any location, until a Site Order has been signed.',
      '2.4 The Client\'s first Site or Sites are recorded in Site Orders signed together with the Account Application. T-Connect keeps the Schedule of Sites (Schedule 3) up to date as Sites are added, activated, relocated or ended.',
    ],
  },
  {
    number: '3',
    title: 'Adding Sites',
    clauses: [
      '3.1 The Client may request the Service at an additional Site at any time by submitting a Site Order request stating the Site address, preferred plan and on-site contact (or emailing sales-ls@tconnect.africa).',
      '3.2 Within 5 (five) Business Days, T-Connect carries out a desktop or physical site survey and issues a Site Order with a quotation based on the current Rate Card and applicable volume discount under clause 7.',
      '3.4 A Site Order becomes binding when signed by an Authorised Signatory and by T-Connect, including by electronic signature or exchange of signed copies.',
      '3.5 T-Connect schedules installation once (a) the Site Order is signed, (b) the initial invoice is paid in full, and (c) landlord consent and Site access are provided, targeting completion within 7 (seven) Business Days.',
      '3.6 The Client may add, remove or replace Authorised Signatories by written notice signed by a director or the Company Representative.',
    ],
  },
  {
    number: '4',
    title: 'Term',
    clauses: [
      '4.1 This Agreement starts when both parties have signed the Account Application and continues for as long as any Site Order remains in force, unless terminated earlier under clause 15.',
      '4.2 Each Site Order runs for its Site Term (36 months standard), starting on its Site Activation Date.',
      '4.3 The Client may dispute an Activation Notice in writing within 2 (two) Business Days if the Service is not working at the Site. A signed Installation Report (Schedule 4) confirms the Service was installed and working at handover.',
      '4.4 Upon expiry of a Site Term, the Site Order continues month to month at the current Rate Card price until either party gives at least 30 days\' written notice or signs a renewal Site Order.',
      '4.5 Co-termination: a new Site Order may align its end date with an existing Site Order provided the Site Term is not shorter than 12 (twelve) months.',
    ],
  },
  {
    number: '5',
    title: 'The Service',
    clauses: [
      '5.1 T-Connect supplies the Service at each Site in accordance with the Site Order plan and Schedule 2 (SLA).',
      '5.2 The Service is delivered over the Starlink satellite network. Speed, latency and availability depend on satellite coverage, network capacity, weather and factors outside T-Connect\'s control. Speed tests in Schedule 4 confirm working handover and are not a guaranteed speed.',
      '5.3 Plan upgrades take effect from the next billing month; downgrades are permitted after the first 12 months of a Site Term and not more than once per six-month period.',
      '5.4 The Client shall use the Service only for lawful business purposes in compliance with Lesotho law and Starlink\'s acceptable use policy, and shall not resell, share or extend the Service beyond the Site without written consent.',
      '5.5–5.6 Default unlawful-content filtering applies. Reaching a plan\'s fair usage threshold may reduce speeds during peak periods for the remainder of the billing month without disconnection.',
    ],
  },
  {
    number: '6',
    title: 'Fees, Invoicing and Payment',
    clauses: [
      '6.1–6.2 For each Site, the Client pays the once-off installation fee, any transport fee, Client Equipment, and the first Monthly Fee in advance before installation or Hardware allocation.',
      '6.3 Monthly Fees are invoiced in advance and due on the 1st day of each month (paid on time if received by the 5th). Part months are billed pro rata.',
      '6.5 Monthly Fees are collected by debit order under section A5 (covering all Sites on the Account, including later Sites), or by EFT where agreed in writing.',
      '6.6 Non-payment results in automatic suspension of the affected Site 5 days after due date, and suspension of all Sites on the Account if unpaid after 30 days, plus applicable reconnection fees. Monthly Fees remain payable during suspension.',
      '6.8 Annual Rate Card adjustments on 30 days\' written notice are capped at Lesotho CPI + 2%, or pass-through of Starlink/FX (>5% LSL/USD)/regulatory changes (Client may terminate without Early Termination Fee if a pass-through exceeds 10% in 12 months). All amounts are exclusive of VAT.',
    ],
  },
  {
    number: '7',
    title: 'Volume Pricing',
    clauses: [
      '7.1–7.4 Volume discounts (1–4 Sites: standard; 5–9 Sites: 5%; 10–24 Sites: 7.5%; 25+ Sites: 10% or negotiated) apply to Monthly Fees of all active Sites from the first full billing month after reaching a tier. Trial, rental and event services do not count.',
    ],
  },
  {
    number: '8',
    title: 'Installation',
    clauses: [
      '8.1–8.2 Standard installation is included within a 20 km radius of T-Connect\'s Maseru office; beyond 20 km, return transport applies at M8.00 per km.',
      '8.3–8.5 The Client must obtain landlord consents, safe business-hours access, suitable power supply, clear-sky mounting location, and on-site contact availability. Non-standard work (masts, trenching, long cable runs) is quoted separately in the Site Order.',
    ],
  },
  {
    number: '9',
    title: 'Hardware and Client Equipment',
    clauses: [
      '9.1–9.3 Starlink Hardware is leased to the Client and remains the property of T-Connect at all times. Risk passes on delivery; the Client is liable for loss, theft, vandalism or damage beyond fair wear and tear and must not tamper with or move Hardware without written approval.',
      '9.4–9.6 T-Connect repairs or replaces faulty Hardware at its own cost (where not attributable to Client) and collects Hardware within 30 days of expiry or termination.',
      '9.7 Client Equipment (access points, switches) is purchased by the Client and becomes Client property once paid in full.',
    ],
  },
  {
    number: '10',
    title: 'Relocation of a Site',
    clauses: [
      '10.1–10.4 Relocations require 14 Business Days\' written notice, feasibility assessment, and payment of the Rate Card relocation fee. Relocation does not restart the Site Term.',
    ],
  },
  {
    number: '11',
    title: 'Service Levels (SLA)',
    clauses: [
      '11.1 T-Connect provides the Service under Schedule 2 (99.0% monthly availability target per Site). Service credits (capped at 15% of monthly fee) are the Client\'s sole financial remedy without limiting termination rights under clause 15.3.',
    ],
  },
  {
    number: '12',
    title: 'Data Protection and Security',
    clauses: [
      '12.1–12.3 Both parties comply with the Data Protection Act, 2011 of Lesotho. T-Connect processes contact personal information solely to supply, support, bill, verify credit and comply with law. The Client secures its own internal networks and credentials.',
    ],
  },
  {
    number: '13',
    title: 'Liability and Indemnity',
    clauses: [
      '13.1–13.4 Neither party is liable for indirect or consequential loss. T-Connect\'s total 12-month liability per Site is capped at the prior 3 months\' Monthly Fees paid for that Site (excluding fraud or wilful misconduct).',
    ],
  },
  {
    number: '14',
    title: 'Force Majeure',
    clauses: [
      '14.1–14.2 Neither party is liable for events beyond reasonable control. If force majeure prevents Service at a Site for >30 consecutive days, either party may terminate that Site Order without Early Termination Fee (Hardware obligations continue).',
    ],
  },
  {
    number: '15',
    title: 'Suspension, Cancellation and Termination',
    clauses: [
      '15.1–15.3 Early cancellation of a Site Order requires 30 days\' written notice and payment of the Early Termination Fee, except if SLA availability falls below 95% for 3 consecutive months (clause 15.3).',
      '15.4 The Early Termination Fee is 25% of the Monthly Fees that would have been payable for the remainder of the Site Term (no Hardware cost payable if Hardware is returned undamaged).',
      '15.5–15.8 Non-payment continuing 60 days after suspension or material breach entitles T-Connect to terminate affected Site Orders with Early Termination Fees payable.',
    ],
  },
  {
    number: '16',
    title: 'Changes to These Master Terms',
    clauses: [
      '16.1–16.2 T-Connect may amend Master Terms on 30 days\' written notice (Client may object to materially prejudicial non-regulatory changes for existing Site Orders). Any other variation requires written signature by both parties.',
    ],
  },
  {
    number: '17',
    title: 'Assignment and Subcontracting',
    clauses: [
      '17.1–17.3 Client requires prior written consent to assign; T-Connect may cede payment rights or assign to an affiliate/successor on written notice and remains responsible for subcontractors.',
    ],
  },
  {
    number: '18',
    title: 'Notices and Domicilium',
    clauses: [
      '18.1–18.3 Domicilium is the Client\'s section A1 head office address and T-Connect\'s Maseru West address (209 Maloti Road). Operational notices may be emailed; notices of breach, suspension or termination require email plus hand/courier delivery.',
    ],
  },
  {
    number: '19',
    title: 'Dispute Resolution',
    clauses: [
      '19.1–19.4 Disputes escalate from Account Manager (5 Business Days) to senior executives (10 Business Days), then binding arbitration in Maseru in English under the Arbitration Act, 1980 (Law Society of Lesotho). Undisputed amounts remain payable.',
    ],
  },
  {
    number: '20',
    title: 'General',
    clauses: [
      '20.1–20.7 Governed by the laws of the Kingdom of Lesotho. Entire agreement; valid in counterparts and by electronic signature (clause 20.5). Overdue recovery costs payable on attorney-and-own-client scale.',
    ],
  },
];

export function calculateVolumeTier(totalSites: number, tiers: VolumeTier[] = DEFAULT_VOLUME_TIERS): VolumeTier {
  const count = Math.max(1, totalSites);
  for (const tier of tiers) {
    if (count >= tier.minSites && (tier.maxSites === null || count <= tier.maxSites)) {
      return tier;
    }
  }
  return tiers[0];
}

export function formatMaloti(amount: number | string | null | undefined): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount ?? 0);
  if (Number.isNaN(num)) return 'M 0.00';
  return `M ${num.toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function normalizeLesothoPhone(input: string): string | null {
  const digits = input.replace(/\D/g, '');
  let local = '';
  if (digits.startsWith('266') && digits.length === 11) {
    local = digits.slice(3);
  } else if (digits.length === 8) {
    local = digits;
  } else {
    return null;
  }
  return /^[256]\d{7}$/.test(local) ? `+266${local}` : null;
}

export function rateWifiSignal(dbmInput: string | number): { label: string; tone: 'excellent' | 'good' | 'weak' | 'poor' | 'none' } {
  const val = typeof dbmInput === 'string' ? parseFloat(dbmInput) : dbmInput;
  if (Number.isNaN(val)) return { label: '—', tone: 'none' };
  const normalized = val > 0 ? -val : val;
  if (normalized >= -60) return { label: 'Excellent', tone: 'excellent' };
  if (normalized >= -70) return { label: 'Good', tone: 'good' };
  if (normalized >= -80) return { label: 'Weak', tone: 'weak' };
  return { label: 'Poor', tone: 'poor' };
}

export function buildTermsSnapshotText(): string {
  const lines: string[] = [
    `${TCONNECT_ENTITY.legalName} (Reg. No. ${TCONNECT_ENTITY.registrationNo}) t/a ${TCONNECT_ENTITY.tradingAs}`,
    `Master Subscriber Agreement v${TCONNECT_ENTITY.agreementVersion} (${TCONNECT_ENTITY.agreementDate})`,
    `Licence No. ${TCONNECT_ENTITY.licenceNo} | ${TCONNECT_ENTITY.address}`,
    '',
    'PART B — MASTER TERMS AND CONDITIONS',
    '',
  ];
  for (const section of MASTER_TERMS_CLAUSES) {
    lines.push(`${section.number}. ${section.title.toUpperCase()}`);
    for (const c of section.clauses) {
      lines.push(c);
    }
    lines.push('');
  }
  lines.push('SCHEDULE 2 — SERVICE LEVEL AGREEMENT');
  lines.push('Availability Target: 99.0% per Site per calendar month.');
  lines.push('Support: connect@tconnect.africa | +266 52017346 | +266 59016794');
  return lines.join('\n');
}
