import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const adminCredentials = pgTable('admin_credentials', {
  id: serial('id').primaryKey(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash'),
  passwordLocked: boolean('password_locked').notNull().default(false),
  claimedAt: timestamp('claimed_at'),
  lastLoginAt: timestamp('last_login_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const clientAccounts = pgTable('client_accounts', {
  id: serial('id').primaryKey(),
  uid: text('uid').unique(),
  email: text('email').notNull().unique(),
  phoneE164: text('phone_e164'),
  firstName: text('first_name').notNull().default(''),
  lastName: text('last_name').notNull().default(''),
  passwordHash: text('password_hash'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const masterApplications = pgTable('master_applications', {
  id: serial('id').primaryKey(),
  clientId: integer('client_id')
    .references(() => clientAccounts.id, { onDelete: 'cascade' })
    .notNull(),
  accountNumber: text('account_number'),
  status: text('status').notNull().default('draft'),
  formData: jsonb('form_data').notNull().default({}),
  clientInitials: text('client_initials'),
  clientSignatureData: text('client_signature_data'),
  clientSignedAt: timestamp('client_signed_at'),
  tconnectCountersign: jsonb('tconnect_countersign'),
  termsSnapshot: text('terms_snapshot'),
  termsVersion: text('terms_version').notNull().default('2.0'),
  submittedAt: timestamp('submitted_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const authorisedSignatories = pgTable('authorised_signatories', {
  id: serial('id').primaryKey(),
  applicationId: integer('application_id')
    .references(() => masterApplications.id, { onDelete: 'cascade' })
    .notNull(),
  fullName: text('full_name').notNull(),
  position: text('position').notNull().default(''),
  email: text('email').notNull().default(''),
  mobile: text('mobile').notNull().default(''),
  specimenSignature: text('specimen_signature'),
  spendingLimit: text('spending_limit').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const kycAttachments = pgTable('kyc_attachments', {
  id: serial('id').primaryKey(),
  applicationId: integer('application_id')
    .references(() => masterApplications.id, { onDelete: 'cascade' })
    .notNull(),
  documentType: text('document_type').notNull().default('Supporting Document'),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  byteSize: integer('byte_size').notNull(),
  contentBase64: text('content_base64').notNull(),
  uploadedAt: timestamp('uploaded_at').defaultNow().notNull(),
});

export const siteOrders = pgTable('site_orders', {
  id: serial('id').primaryKey(),
  applicationId: integer('application_id')
    .references(() => masterApplications.id, { onDelete: 'cascade' })
    .notNull(),
  siteOrderNo: text('site_order_no').notNull().unique(),
  status: text('status').notNull().default('pending_installation'),
  siteName: text('site_name').notNull(),
  physicalAddress: text('physical_address').notNull().default(''),
  gpsCoordinates: text('gps_coordinates').notNull().default(''),
  district: text('district').notNull().default('Maseru'),
  buildingName: text('building_name').notNull().default(''),
  floorRoom: text('floor_room').notNull().default(''),
  rackEquipmentRoom: text('rack_equipment_room').notNull().default(''),
  powerSources: jsonb('power_sources').notNull().default([]),
  onsiteContact: jsonb('onsite_contact').notNull().default({}),
  landlordContact: jsonb('landlord_contact').notNull().default({}),
  landlordConsent: text('landlord_consent').notNull().default('pending_survey'),
  landlordAcknowledged: boolean('landlord_acknowledged').notNull().default(false),
  planCode: text('plan_code').notNull(),
  fairUsageThreshold: text('fair_usage_threshold').notNull().default(''),
  monthlyFeeExclVat: numeric('monthly_fee_excl_vat', { precision: 12, scale: 2 }).notNull().default('0'),
  volumeTierLabel: text('volume_tier_label').notNull().default('1 - 4 Sites (Standard)'),
  volumeDiscountPct: numeric('volume_discount_pct', { precision: 5, scale: 2 }).notNull().default('0'),
  discountedMonthlyFee: numeric('discounted_monthly_fee', { precision: 12, scale: 2 }).notNull().default('0'),
  installationFee: numeric('installation_fee', { precision: 12, scale: 2 }).notNull().default('0'),
  transportReturnKm: numeric('transport_return_km', { precision: 10, scale: 2 }).notNull().default('0'),
  transportFee: numeric('transport_fee', { precision: 12, scale: 2 }).notNull().default('0'),
  clientEquipmentTotal: numeric('client_equipment_total', { precision: 12, scale: 2 }).notNull().default('0'),
  nonStandardWorkFee: numeric('non_standard_work_fee', { precision: 12, scale: 2 }).notNull().default('0'),
  totalInitialInvoice: numeric('total_initial_invoice', { precision: 12, scale: 2 }).notNull().default('0'),
  equipmentItems: jsonb('equipment_items').notNull().default([]),
  siteTermType: text('site_term_type').notNull().default('standard_36'),
  coTerminusOrderNo: text('co_terminus_order_no').notNull().default(''),
  coTerminusEndDate: text('co_terminus_end_date').notNull().default(''),
  adjustedMonthlyFee: numeric('adjusted_monthly_fee', { precision: 12, scale: 2 }),
  billingMode: text('billing_mode').notNull().default('consolidated'),
  costCentre: text('cost_centre').notNull().default(''),
  poNumber: text('po_number').notNull().default(''),
  specialConditions: text('special_conditions').notNull().default(''),
  clientSignatory: jsonb('client_signatory').notNull().default({}),
  tconnectSignatory: jsonb('tconnect_signatory'),
  activationDate: text('activation_date'),
  activationNoticeSent: boolean('activation_notice_sent').notNull().default(false),
  activationNoticeDate: text('activation_notice_date'),
  siteTermEndsAt: text('site_term_ends_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const installationReports = pgTable('installation_reports', {
  id: serial('id').primaryKey(),
  siteOrderId: integer('site_order_id')
    .references(() => siteOrders.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  status: text('status').notNull().default('draft'),
  installationDate: text('installation_date').notNull().default(''),
  reportDate: text('report_date').notNull().default(''),
  teamLead: text('team_lead').notNull().default(''),
  teamMembers: text('team_members').notNull().default(''),
  clientRepresentative: text('client_representative').notNull().default(''),
  contactNumber: text('contact_number').notNull().default(''),
  equipmentInstalled: jsonb('equipment_installed').notNull().default({}),
  installationDetails: jsonb('installation_details').notNull().default({}),
  speedTests: jsonb('speed_tests').notNull().default([]),
  obstructionPct: text('obstruction_pct').notNull().default(''),
  avgDownloadMbps: text('avg_download_mbps').notNull().default(''),
  avgUploadMbps: text('avg_upload_mbps').notNull().default(''),
  serviceWorkingAtHandover: boolean('service_working_at_handover').notNull().default(true),
  planMatchesSiteOrder: boolean('plan_matches_site_order').notNull().default(true),
  wifiCoverage: jsonb('wifi_coverage').notNull().default([]),
  deviations: text('deviations').notNull().default('None'),
  clientComments: text('client_comments').notNull().default(''),
  clientSatisfied: boolean('client_satisfied'),
  installerSignoff: jsonb('installer_signoff'),
  clientSignoff: jsonb('client_signoff'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const installationPhotos = pgTable('installation_photos', {
  id: serial('id').primaryKey(),
  reportId: integer('report_id')
    .references(() => installationReports.id, { onDelete: 'cascade' })
    .notNull(),
  slotIndex: integer('slot_index').notNull(),
  slotLabel: text('slot_label').notNull(),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  byteSize: integer('byte_size').notNull(),
  contentBase64: text('content_base64').notNull(),
  capturedAt: text('captured_at').notNull().default(''),
  gpsTag: text('gps_tag').notNull().default(''),
  uploadedAt: timestamp('uploaded_at').defaultNow().notNull(),
});

export const rateCardConfig = pgTable('rate_card_config', {
  id: serial('id').primaryKey(),
  version: text('version').notNull().default('2.0'),
  effectiveFrom: text('effective_from').notNull().default('2026-11-01'),
  plans: jsonb('plans').notNull().default([]),
  adHocCharges: jsonb('ad_hoc_charges').notNull().default({}),
  volumeTiers: jsonb('volume_tiers').notNull().default([]),
  updatedBy: text('updated_by').notNull().default('connect@tconnect.africa'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const notificationSettings = pgTable('notification_settings', {
  id: serial('id').primaryKey(),
  recipients: jsonb('recipients').notNull().default(['sales-ls@tconnect.africa', 'connect@tconnect.africa']),
  notifyOnApplication: boolean('notify_on_application').notNull().default(true),
  notifyOnSiteOrder: boolean('notify_on_site_order').notNull().default(true),
  notifyOnInstallationSignoff: boolean('notify_on_installation_signoff').notNull().default(true),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const notificationLogs = pgTable('notification_logs', {
  id: serial('id').primaryKey(),
  eventType: text('event_type').notNull(),
  recipients: jsonb('recipients').notNull().default([]),
  subject: text('subject').notNull(),
  provider: text('provider').notNull().default('log_only'),
  deliveryStatus: text('delivery_status').notNull().default('logged'),
  errorMessage: text('error_message'),
  referenceId: text('reference_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const legacyContracts = pgTable('legacy_contracts', {
  id: serial('id').primaryKey(),
  companyName: text('company_name').notNull(),
  accountNumber: text('account_number').notNull().default(''),
  repName: text('rep_name').notNull().default(''),
  repEmail: text('rep_email').notNull().default(''),
  planSummary: text('plan_summary').notNull().default(''),
  monthlyFee: text('monthly_fee').notNull().default(''),
  serviceTermMonths: text('service_term_months').notNull().default(''),
  signedDate: text('signed_date').notNull().default(''),
  status: text('status').notNull().default('signed'),
  sourceType: text('source_type').notNull().default('pdf_upload'),
  notes: text('notes').notNull().default(''),
  rawMetadata: jsonb('raw_metadata').notNull().default({}),
  pdfFileName: text('pdf_file_name'),
  pdfMimeType: text('pdf_mime_type'),
  pdfByteSize: integer('pdf_byte_size'),
  pdfBase64: text('pdf_base64'),
  importedAt: timestamp('imported_at').defaultNow().notNull(),
});

export const clientAccountsRelations = relations(clientAccounts, ({ many }) => ({
  applications: many(masterApplications),
}));

export const masterApplicationsRelations = relations(masterApplications, ({ one, many }) => ({
  client: one(clientAccounts, {
    fields: [masterApplications.clientId],
    references: [clientAccounts.id],
  }),
  signatories: many(authorisedSignatories),
  kycAttachments: many(kycAttachments),
  siteOrders: many(siteOrders),
}));

export const siteOrdersRelations = relations(siteOrders, ({ one }) => ({
  application: one(masterApplications, {
    fields: [siteOrders.applicationId],
    references: [masterApplications.id],
  }),
  installationReport: one(installationReports),
}));

export const installationReportsRelations = relations(installationReports, ({ one, many }) => ({
  siteOrder: one(siteOrders, {
    fields: [installationReports.siteOrderId],
    references: [siteOrders.id],
  }),
  photos: many(installationPhotos),
}));
