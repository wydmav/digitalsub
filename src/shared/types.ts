import type { AdHocCharges, RateCardPlan, VolumeTier } from './agreementContent.ts';

export interface ContactPerson {
  name: string;
  position: string;
  telephone: string;
  mobile: string;
  email: string;
}

export interface PartAFormData {
  // A1 Client Details
  existingAccount: 'yes' | 'no';
  existingAccountNumber: string;
  registeredName: string;
  tradingAs: string;
  registrationNo: string;
  tinVatNo: string;
  premises: 'owned' | 'leased';
  entityType: string;
  entityTypeOther: string;
  headOfficeAddress: string;
  postalSameAsHeadOffice: boolean;
  postalAddress: string;
  // A2 Contacts
  companyRep: ContactPerson;
  technicalContact: ContactPerson;
  accountsContact: ContactPerson;
  // A4 Invoicing
  invoiceFormat: 'consolidated_head_office' | 'separate_per_site' | 'grouped_cost_centre';
  poRequired: 'yes' | 'no';
  standingPoNo: string;
  invoiceEmail: string;
  // A5 Debit Order Authority
  bankName: string;
  branchName: string;
  branchCode: string;
  accountType: string;
  accountHolder: string;
  bankAccountNumber: string;
  debitOrderAuthorised: boolean;
  // A6 KYC Checklist
  kycChecklist: string[];
  // A7 Partner / Referrer
  partnerName: string;
  partnerTelephone: string;
  partnerEmail: string;
  partnerCode: string;
  // A8 Client Declaration & Sign-off
  declarantFullName: string;
  declarantCapacity: string;
  declarationDate: string;
  declarationPlace: string;
  declarationWitness: string;
  agreedToMasterTerms: boolean;
  agreedToCreditCheck: boolean;
}

export interface AuthorisedSignatoryItem {
  id?: number;
  fullName: string;
  position: string;
  email: string;
  mobile: string;
  specimenSignature: string | null;
  spendingLimit: string;
}

export interface KycAttachmentSummary {
  id: number;
  documentType: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  uploadedAt: string;
}

export interface CountersignBlock {
  fullName: string;
  capacity: string;
  signatureData: string | null;
  initials: string;
  date: string;
  place: string;
  witness: string;
}

export interface MasterApplicationRecord {
  id: number;
  clientId: number;
  accountNumber: string | null;
  status: 'draft' | 'pending' | 'reviewing' | 'approved' | 'rejected';
  formData: PartAFormData;
  clientInitials: string | null;
  clientSignatureData: string | null;
  clientSignedAt: string | null;
  tconnectCountersign: CountersignBlock | null;
  termsSnapshot: string | null;
  termsVersion: string;
  submittedAt: string | null;
  createdAt: string;
  updatedAt: string;
  clientEmail?: string;
  clientPhone?: string | null;
  clientName?: string;
  signatories: AuthorisedSignatoryItem[];
  kycAttachments: KycAttachmentSummary[];
}

export interface EquipmentLineItem {
  item: string;
  suppliedAs: 'Leased (T-Connect)' | 'Purchased (Client)';
  qty: number;
  serialNo: string;
  clientPrice: number;
}

export interface SiteSignatoryBlock {
  fullName: string;
  position: string;
  signatureData: string | null;
  date: string;
}

export interface SiteOrderRecord {
  id: number;
  applicationId: number;
  siteOrderNo: string;
  status: 'pending_installation' | 'active' | 'suspended' | 'relocated' | 'ended';
  siteName: string;
  physicalAddress: string;
  gpsCoordinates: string;
  district: string;
  buildingName: string;
  floorRoom: string;
  rackEquipmentRoom: string;
  powerSources: string[];
  onsiteContact: { name: string; telephone: string; email: string };
  landlordContact: { company: string; name: string; telephone: string; email: string };
  landlordConsent: 'obtained' | 'pending_survey';
  landlordAcknowledged: boolean;
  planCode: string;
  fairUsageThreshold: string;
  monthlyFeeExclVat: string;
  volumeTierLabel: string;
  volumeDiscountPct: string;
  discountedMonthlyFee: string;
  installationFee: string;
  transportReturnKm: string;
  transportFee: string;
  clientEquipmentTotal: string;
  nonStandardWorkFee: string;
  totalInitialInvoice: string;
  equipmentItems: EquipmentLineItem[];
  siteTermType: string;
  coTerminusOrderNo: string;
  coTerminusEndDate: string;
  adjustedMonthlyFee: string | null;
  billingMode: 'consolidated' | 'separate';
  costCentre: string;
  poNumber: string;
  specialConditions: string;
  clientSignatory: SiteSignatoryBlock;
  tconnectSignatory: SiteSignatoryBlock | null;
  activationDate: string | null;
  activationNoticeSent: boolean;
  activationNoticeDate: string | null;
  siteTermEndsAt: string | null;
  createdAt: string;
  updatedAt: string;
  companyName?: string;
  accountNumber?: string | null;
  hasInstallationReport?: boolean;
}

export interface SpeedTestRow {
  testLabel: string;
  time: string;
  toolUsed: string;
  downloadMbps: string;
  uploadMbps: string;
  latencyMs: string;
  notes: string;
}

export interface WifiCoverageRow {
  location: string;
  distanceM: string;
  band: '2.4 GHz' | '5 GHz' | 'Dual Band';
  signalDbm: string;
  downloadMbps: string;
  uploadMbps: string;
  ok: boolean;
}

export interface InstallationPhotoMeta {
  id: number;
  reportId: number;
  slotIndex: number;
  slotLabel: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  capturedAt: string;
  gpsTag: string;
  uploadedAt: string;
}

export interface InstallationReportRecord {
  id: number;
  siteOrderId: number;
  siteOrderNo?: string;
  siteName?: string;
  district?: string;
  physicalAddress?: string;
  gpsCoordinates?: string;
  onsiteContact?: { name?: string; telephone?: string; email?: string };
  companyName?: string;
  planCode?: string;
  status: 'draft' | 'awaiting_client_signoff' | 'accepted';
  installationDate: string;
  reportDate: string;
  teamLead: string;
  teamMembers: string;
  clientRepresentative: string;
  contactNumber: string;
  equipmentInstalled: {
    starlinkTerminal?: {
      model: string;
      quantity: number;
      serialNumbers: string[];
      condition: string;
    };
    additionalEquipment?: Array<{
      category: string;
      description: string;
      quantity: number;
      serialNumbers: string[];
      condition: string;
    }>;
    // Legacy flat fields preserved for previously submitted reports
    starlinkKitType?: string;
    kitSerialNo?: string;
    dishSerial?: string;
    routerSerial?: string;
    serviceLineNo?: string;
    plan?: string;
    accessPoints?: string;
    switches?: string;
    upsSurgeProtection?: string;
    otherEquipment?: string;
  };
  installationDetails: {
    workTypes?: string[];
    weatherproofingDone: boolean;
    earthingGrounding: boolean;
    // Legacy physical spec fields preserved for older reports
    mountType?: string;
    mountHeightM?: string;
    mountingSurface?: string;
    cableLengthM?: string;
    cableEntryMethod?: string;
    powerSource?: string;
  };
  speedTests: SpeedTestRow[];
  obstructionPct: string;
  avgDownloadMbps: string;
  avgUploadMbps: string;
  serviceWorkingAtHandover: boolean;
  planMatchesSiteOrder: boolean;
  wifiCoverage: WifiCoverageRow[];
  deviations: string;
  clientComments: string;
  clientSatisfied: boolean | null;
  installerSignoff: { nameTitle: string; signatureData: string | null; date: string } | null;
  clientSignoff: { nameTitle: string; signatureData: string | null; date: string } | null;
  photos: InstallationPhotoMeta[];
  createdAt: string;
  updatedAt: string;
}

export interface RateCardConfigData {
  id?: number;
  version: string;
  effectiveFrom: string;
  plans: RateCardPlan[];
  adHocCharges: AdHocCharges;
  volumeTiers: VolumeTier[];
  updatedBy?: string;
  updatedAt?: string;
}

export interface NotificationSettingsData {
  recipients: string[];
  whatsappRecipients: string[];
  notifyOnApplication: boolean;
  notifyOnSiteOrder: boolean;
  notifyOnInstallationSignoff: boolean;
  providerStatus: 'microsoft_graph' | 'smtp' | 'resend' | 'log_only';
  whatsappProviderStatus: 'whatsapp_cloud' | 'twilio_whatsapp' | 'not_configured';
  updatedAt?: string;
}

export interface NotificationLogItem {
  id: number;
  eventType: string;
  recipients: string[];
  subject: string;
  provider: string;
  deliveryStatus: string;
  errorMessage: string | null;
  referenceId: string | null;
  createdAt: string;
}

export interface LegacyContractRecord {
  id: number;
  companyName: string;
  accountNumber: string;
  repName: string;
  repEmail: string;
  planSummary: string;
  monthlyFee: string;
  serviceTermMonths: string;
  signedDate: string;
  status: string;
  sourceType: 'csv_import' | 'json_import' | 'pdf_upload';
  notes: string;
  rawMetadata: Record<string, unknown>;
  pdfFileName: string | null;
  pdfMimeType: string | null;
  pdfByteSize: number | null;
  importedAt: string;
}

export function createEmptyPartAFormData(): PartAFormData {
  return {
    existingAccount: 'no',
    existingAccountNumber: '',
    registeredName: '',
    tradingAs: '',
    registrationNo: '',
    tinVatNo: '',
    premises: 'leased',
    entityType: '(Pty) Ltd',
    entityTypeOther: '',
    headOfficeAddress: '',
    postalSameAsHeadOffice: true,
    postalAddress: '',
    companyRep: { name: '', position: '', telephone: '', mobile: '', email: '' },
    technicalContact: { name: '', position: '', telephone: '', mobile: '', email: '' },
    accountsContact: { name: '', position: '', telephone: '', mobile: '', email: '' },
    invoiceFormat: 'consolidated_head_office',
    poRequired: 'no',
    standingPoNo: '',
    invoiceEmail: '',
    bankName: '',
    branchName: '',
    branchCode: '',
    accountType: 'Business Cheque',
    accountHolder: '',
    bankAccountNumber: '',
    debitOrderAuthorised: false,
    kycChecklist: [],
    partnerName: '',
    partnerTelephone: '',
    partnerEmail: '',
    partnerCode: '',
    declarantFullName: '',
    declarantCapacity: '',
    declarationDate: new Date().toISOString().split('T')[0],
    declarationPlace: 'Maseru',
    declarationWitness: '',
    agreedToMasterTerms: false,
    agreedToCreditCheck: false,
  };
}
