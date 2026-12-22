import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, insertIgnore, insertReturning, updateReturning } from '../../db/index.ts';
import {
  adminCredentials,
  authorisedSignatories,
  clientAccounts,
  installationPhotos,
  installationReports,
  kycAttachments,
  legacyContracts,
  masterApplications,
  notificationLogs,
  notificationSettings,
  rateCardConfig,
  siteOrders,
} from '../../db/schema.ts';
import {
  COMPLETED_HANDOVER_FORM_SLOT,
  PHOTO_RECORD_SLOTS,
  calculateVatBreakdown,
  formatContractTermLabel,
  formatMaloti,
  parseContractTermMonths,
} from '../../shared/agreementContent.ts';
import { createEmptyPartAFormData } from '../../shared/types.ts';
import {
  buildTConnectEmailHtml,
  combineStoredRecipients,
  dispatchClientConfirmationEmail,
  dispatchNotificationEmail,
  getActiveEmailProvider,
  getActiveWhatsAppProvider,
  getOrCreateNotificationSettings,
  getPublicAppUrl,
  normalizeWhatsAppNumber,
  splitStoredRecipients,
} from '../mailer.ts';
import { getOrCreateRateCard } from '../rateCard.ts';
import {
  ADMIN_EMAIL,
  authRateLimit,
  hashPassword,
  issueSessionToken,
  requireAdminAuth,
  sanitizeCsvCell,
  timingSafeStringCompare,
  verifyPassword,
  type AdminAuthRequest,
} from '../security.ts';

export const adminRouter = Router();

const claimPasswordSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(10, 'Admin password must be at least 10 characters').max(128),
  confirmPassword: z.string(),
});

const adminLoginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1, 'Password is required').max(128),
});

const reviewApplicationSchema = z.object({
  status: z.enum(['pending', 'reviewing', 'approved', 'rejected']),
  accountNumber: z.string().trim().max(80).optional(),
  tconnectCountersign: z
    .object({
      fullName: z.string().trim().max(140),
      capacity: z.string().trim().max(120),
      signatureData: z.string().max(400_000).nullable(),
      initials: z.string().max(400_000).optional().default(''),
      date: z.string().trim().max(30),
      place: z.string().trim().max(120),
      witness: z.string().trim().max(120),
    })
    .optional(),
});

const siteOrderAdminUpdateSchema = z.object({
  status: z.enum(['pending_installation', 'active', 'suspended', 'relocated', 'ended']).optional(),
  activationDate: z.string().trim().max(30).nullable().optional(),
  activationNoticeSent: z.boolean().optional(),
  activationNoticeDate: z.string().trim().max(30).nullable().optional(),
  resendActivationNotice: z.boolean().optional(),
  siteTermType: z
    .string()
    .trim()
    .refine(
      (val) =>
        ['term_6', 'term_12', 'term_24', 'standard_36', 'co_terminus'].includes(val) ||
        /^custom_([1-9]|[1-9]\d|1[01]\d|120)$/.test(val),
      'Invalid contract term selected'
    )
    .optional(),
  siteTermEndsAt: z.string().trim().max(30).nullable().optional(),
  specialConditions: z.string().trim().max(2000).optional(),
  equipmentItems: z.array(z.record(z.string(), z.unknown())).optional(),
  tconnectSignatory: z
    .object({
      fullName: z.string().trim().max(140),
      position: z.string().trim().max(120),
      signatureData: z.string().max(400_000).nullable(),
      date: z.string().trim().max(30),
    })
    .nullable()
    .optional(),
});

const installationReportUpsertSchema = z.object({
  siteOrderId: z.number().int().positive(),
  status: z.enum(['draft', 'awaiting_client_signoff', 'accepted']).optional().default('draft'),
  installationDate: z.string().trim().max(30).optional().default(''),
  reportDate: z.string().trim().max(30).optional().default(''),
  teamLead: z.string().trim().max(120).optional().default(''),
  teamMembers: z.string().trim().max(240).optional().default(''),
  clientRepresentative: z.string().trim().max(120).optional().default(''),
  contactNumber: z.string().trim().max(60).optional().default(''),
  equipmentInstalled: z.record(z.string(), z.unknown()).optional().default({}),
  installationDetails: z.record(z.string(), z.unknown()).optional().default({}),
  speedTests: z.array(z.record(z.string(), z.unknown())).max(10).optional().default([]),
  obstructionPct: z.string().trim().max(30).optional().default(''),
  avgDownloadMbps: z.string().trim().max(30).optional().default(''),
  avgUploadMbps: z.string().trim().max(30).optional().default(''),
  serviceWorkingAtHandover: z.boolean().optional().default(true),
  planMatchesSiteOrder: z.boolean().optional().default(true),
  wifiCoverage: z.array(z.record(z.string(), z.unknown())).max(30).optional().default([]),
  deviations: z.string().trim().max(2000).optional().default('None'),
  installerSignoff: z
    .object({
      nameTitle: z.string().trim().max(140),
      signatureData: z.string().max(400_000).nullable(),
      date: z.string().trim().max(30),
    })
    .nullable()
    .optional(),
});

const photoUploadSchema = z.object({
  slotIndex: z.number().int().refine(
    (idx) => PHOTO_RECORD_SLOTS.some((s) => s.index === idx),
    'Invalid photographic record slot'
  ),
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
  contentBase64: z.string().min(10).max(11_500_000),
  capturedAt: z.string().trim().max(60).optional().default(''),
  gpsTag: z.string().trim().max(120).optional().default(''),
});

const completedHandoverFormSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.enum(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']),
  contentBase64: z.string().min(10).max(14_000_000),
});

const rateCardUpdateSchema = z.object({
  version: z.string().trim().min(1).max(40),
  effectiveFrom: z.string().trim().min(4).max(30),
  plans: z.array(
    z.object({
      code: z.string().trim().min(1).max(40),
      name: z.string().trim().min(1).max(100),
      audience: z.string().trim().max(160),
      monthlyFeeExclVat: z.number().min(0).max(5_000_000),
      fairUsageThreshold: z.string().trim().max(160),
      isCustom: z.boolean().optional(),
      pricingNote: z.string().trim().max(240).optional(),
    })
  ),
  adHocCharges: z.object({
    standardInstallationRadiusKm: z.number().min(0).max(500),
    standardInstallationNote: z.string().trim().max(200),
    transportPerKmReturn: z.number().min(0).max(10_000),
    abortedVisitFee: z.number().min(0).max(100_000),
    relocationFee: z.number().min(0).max(100_000),
    reconnectionFee: z.number().min(0).max(100_000),
    contentFilteringFee: z.number().min(0).max(100_000),
  }),
  volumeTiers: z.array(
    z.object({
      label: z.string().trim().min(1).max(60),
      minSites: z.number().int().min(1),
      maxSites: z.number().int().nullable(),
      discountPct: z.number().min(0).max(100),
      description: z.string().trim().max(140),
    })
  ),
});

const notificationSettingsUpdateSchema = z.object({
  recipients: z.array(z.string().trim().email('All recipients must be valid emails')).max(25),
  whatsappRecipients: z.array(z.string().trim().min(7).max(32)).max(25).optional().default([]),
  notifyOnApplication: z.boolean(),
  notifyOnSiteOrder: z.boolean(),
  notifyOnInstallationSignoff: z.boolean(),
});

const legacyPdfUploadSchema = z.object({
  companyName: z.string().trim().min(1, 'Company name is required').max(180),
  accountNumber: z.string().trim().max(80).optional().default(''),
  repName: z.string().trim().max(140).optional().default(''),
  repEmail: z.string().trim().max(160).optional().default(''),
  planSummary: z.string().trim().max(200).optional().default(''),
  monthlyFee: z.string().trim().max(80).optional().default(''),
  serviceTermMonths: z.string().trim().max(40).optional().default(''),
  signedDate: z.string().trim().max(40).optional().default(''),
  status: z.string().trim().max(40).optional().default('signed'),
  notes: z.string().trim().max(2000).optional().default(''),
  pdfFileName: z.string().trim().max(200).optional(),
  pdfMimeType: z.enum(['application/pdf', 'image/png', 'image/jpeg']).optional(),
  pdfBase64: z.string().max(14_000_000).optional(),
});

const legacyBulkImportSchema = z.object({
  sourceType: z.enum(['csv_import', 'json_import']),
  records: z
    .array(
      z.object({
        companyName: z.string().trim().min(1).max(180),
        accountNumber: z.string().trim().max(80).optional().default(''),
        repName: z.string().trim().max(140).optional().default(''),
        repEmail: z.string().trim().max(160).optional().default(''),
        planSummary: z.string().trim().max(200).optional().default(''),
        monthlyFee: z.string().trim().max(80).optional().default(''),
        serviceTermMonths: z.string().trim().max(40).optional().default(''),
        signedDate: z.string().trim().max(40).optional().default(''),
        status: z.string().trim().max(40).optional().default('signed'),
        notes: z.string().trim().max(2000).optional().default(''),
        rawMetadata: z.record(z.string(), z.unknown()).optional().default({}),
      })
    )
    .min(1)
    .max(500),
});

async function getOrInitAdminCredential() {
  const rows = await db
    .select()
    .from(adminCredentials)
    .where(eq(adminCredentials.email, ADMIN_EMAIL))
    .limit(1);

  if (rows.length > 0) return rows[0];

  await insertIgnore(adminCredentials, {
    email: ADMIN_EMAIL,
    passwordHash: null,
    passwordLocked: false,
  });

  const retry = await db
    .select()
    .from(adminCredentials)
    .where(eq(adminCredentials.email, ADMIN_EMAIL))
    .limit(1);
  return retry[0];
}

// ---------------------------------------------------------------------------
// Admin Authentication & One-Time Permanent Password Setup (connect@tconnect.africa)
// ---------------------------------------------------------------------------

adminRouter.get('/auth/status', async (_req, res) => {
  try {
    const envOverrideActive = Boolean(process.env.ADMIN_INITIAL_PASSWORD?.trim());
    const cred = await getOrInitAdminCredential();
    const requiresInitialSetup = !envOverrideActive && !cred.passwordLocked && !cred.passwordHash;

    res.json({
      requiresInitialSetup,
      passwordLocked: cred.passwordLocked || envOverrideActive,
    });
  } catch (error) {
    console.error('Admin status error:', error);
    res.status(500).json({ error: 'Unable to check admin portal status.' });
  }
});

adminRouter.post('/auth/claim-password', authRateLimit(10), async (req, res) => {
  const envPassword = process.env.ADMIN_INITIAL_PASSWORD?.trim();
  if (envPassword) {
    res.status(403).json({ error: 'Admin password is already locked by server configuration.' });
    return;
  }

  const parsed = claimPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password setup input.' });
    return;
  }

  if (parsed.data.email.toLowerCase() !== ADMIN_EMAIL) {
    res.status(403).json({ error: 'Invalid administrator account.' });
    return;
  }
  if (parsed.data.password !== parsed.data.confirmPassword) {
    res.status(400).json({ error: 'Passwords do not match.' });
    return;
  }

  try {
    await getOrInitAdminCredential();
    const passwordHash = hashPassword(parsed.data.password);
    const now = new Date();

    // Atomic compare-and-set so it can only ever be claimed once
    const updated = await updateReturning(
      adminCredentials,
      {
        passwordHash,
        passwordLocked: true,
        claimedAt: now,
        lastLoginAt: now,
      },
      and(eq(adminCredentials.email, ADMIN_EMAIL), eq(adminCredentials.passwordLocked, false))!,
      eq(adminCredentials.email, ADMIN_EMAIL)
    );

    if (updated.length === 0) {
      res.status(403).json({ error: 'The permanent administrator password has already been claimed and locked.' });
      return;
    }

    const token = issueSessionToken('admin', ADMIN_EMAIL, ADMIN_EMAIL);
    res.status(201).json({
      token,
      admin: { email: ADMIN_EMAIL, claimedAt: now.toISOString() },
    });
  } catch (error) {
    console.error('Admin claim password error:', error);
    res.status(500).json({ error: 'Failed to lock admin password. Please try again.' });
  }
});

adminRouter.post('/auth/login', authRateLimit(20), async (req, res) => {
  const parsed = adminLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid login input.' });
    return;
  }

  if (parsed.data.email.toLowerCase() !== ADMIN_EMAIL) {
    res.status(401).json({ error: 'Invalid administrator credentials.' });
    return;
  }

  try {
    const envPassword = process.env.ADMIN_INITIAL_PASSWORD?.trim();
    const cred = await getOrInitAdminCredential();

    let authenticated = false;
    if (envPassword) {
      authenticated = timingSafeStringCompare(parsed.data.password, envPassword);
    } else {
      if (!cred.passwordLocked || !cred.passwordHash) {
        res.status(409).json({
          error: 'Administrator password has not been set yet. Complete initial setup first.',
          requiresInitialSetup: true,
        });
        return;
      }
      authenticated = verifyPassword(parsed.data.password, cred.passwordHash);
    }

    if (!authenticated) {
      res.status(401).json({ error: 'Invalid administrator credentials.' });
      return;
    }

    await db
      .update(adminCredentials)
      .set({ lastLoginAt: new Date() })
      .where(eq(adminCredentials.email, ADMIN_EMAIL));

    const token = issueSessionToken('admin', ADMIN_EMAIL, ADMIN_EMAIL);
    res.json({ token, admin: { email: ADMIN_EMAIL } });
  } catch (error) {
    console.error('Admin login error:', error);
    res.status(500).json({ error: 'Admin sign-in failed.' });
  }
});

adminRouter.get('/auth/me', requireAdminAuth, (req: AdminAuthRequest, res) => {
  res.json({ admin: req.adminUser });
});

// ---------------------------------------------------------------------------
// Protected Admin Operations Routes (Strictly requireAdminAuth)
// ---------------------------------------------------------------------------

adminRouter.get('/overview', requireAdminAuth, async (_req, res) => {
  try {
    const [apps, orders, reports, legacy] = await Promise.all([
      db.select({ id: masterApplications.id, status: masterApplications.status }).from(masterApplications),
      db
        .select({
          id: siteOrders.id,
          status: siteOrders.status,
          discountedMonthlyFee: siteOrders.discountedMonthlyFee,
        })
        .from(siteOrders),
      db.select({ id: installationReports.id, status: installationReports.status }).from(installationReports),
      db.select({ id: legacyContracts.id }).from(legacyContracts),
    ]);

    const submittedApps = apps.filter((a) => a.status !== 'draft');
    const pendingApps = apps.filter((a) => a.status === 'pending' || a.status === 'reviewing');
    const activeSites = orders.filter((o) => o.status === 'active');
    const monthlyRecurringTotal = activeSites.reduce(
      (sum, o) => sum + Number(o.discountedMonthlyFee || 0),
      0
    );

    res.json({
      totalApplications: submittedApps.length,
      pendingApplications: pendingApps.length,
      totalSiteOrders: orders.length,
      activeSites: activeSites.length,
      pendingHandovers: reports.filter((r) => r.status !== 'accepted').length,
      legacyContractsCount: legacy.length,
      activeMonthlyRevenue: monthlyRecurringTotal,
    });
  } catch (error) {
    console.error('Admin overview error:', error);
    res.status(500).json({ error: 'Unable to load dashboard overview.' });
  }
});

adminRouter.get('/applications', requireAdminAuth, async (_req, res) => {
  try {
    const rows = await db
      .select({
        app: masterApplications,
        clientEmail: clientAccounts.email,
        clientPhone: clientAccounts.phoneE164,
        firstName: clientAccounts.firstName,
        lastName: clientAccounts.lastName,
      })
      .from(masterApplications)
      .innerJoin(clientAccounts, eq(masterApplications.clientId, clientAccounts.id))
      .orderBy(desc(masterApplications.updatedAt));

    const results = await Promise.all(
      rows.map(async (r) => {
        const [sigs, kycs] = await Promise.all([
          db
            .select()
            .from(authorisedSignatories)
            .where(eq(authorisedSignatories.applicationId, r.app.id))
            .orderBy(authorisedSignatories.id),
          db
            .select({
              id: kycAttachments.id,
              documentType: kycAttachments.documentType,
              fileName: kycAttachments.fileName,
              mimeType: kycAttachments.mimeType,
              byteSize: kycAttachments.byteSize,
              uploadedAt: kycAttachments.uploadedAt,
            })
            .from(kycAttachments)
            .where(eq(kycAttachments.applicationId, r.app.id)),
        ]);

        return {
          ...r.app,
          formData: { ...createEmptyPartAFormData(), ...(r.app.formData as object) },
          clientEmail: r.clientEmail,
          clientPhone: r.clientPhone,
          clientName: `${r.firstName} ${r.lastName}`.trim(),
          signatories: sigs,
          kycAttachments: kycs,
        };
      })
    );

    res.json(results);
  } catch (error) {
    console.error('Admin applications list error:', error);
    res.status(500).json({ error: 'Unable to load applications.' });
  }
});

adminRouter.patch('/applications/:id/review', requireAdminAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid application ID.' });
    return;
  }

  const parsed = reviewApplicationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid review payload.' });
    return;
  }

  try {
    const [existingBefore] = await db
      .select({
        status: masterApplications.status,
        clientId: masterApplications.clientId,
      })
      .from(masterApplications)
      .where(eq(masterApplications.id, id))
      .limit(1);

    if (!existingBefore) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }

    const updateValues: Record<string, unknown> = {
      status: parsed.data.status,
      updatedAt: new Date(),
    };
    if (parsed.data.accountNumber !== undefined) {
      updateValues.accountNumber = parsed.data.accountNumber;
    }
    if (parsed.data.tconnectCountersign !== undefined) {
      updateValues.tconnectCountersign = parsed.data.tconnectCountersign;
    }

    const [updated] = await updateReturning(
      masterApplications,
      updateValues,
      eq(masterApplications.id, id)
    );

    if (!updated) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }

    // Notify client automatically when their Master Application is approved
    if (parsed.data.status === 'approved' && existingBefore.status !== 'approved') {
      const [clientRow] = await db
        .select({
          email: clientAccounts.email,
          firstName: clientAccounts.firstName,
        })
        .from(clientAccounts)
        .where(eq(clientAccounts.id, existingBefore.clientId))
        .limit(1);

      if (clientRow?.email) {
        const fd = (updated.formData || {}) as Record<string, unknown>;
        const companyName = String(fd.registeredName || '').trim() || clientRow.email;
        const primaryContactEmail = String(fd.primaryContactEmail || '').trim();
        const accountNo = updated.accountNumber || `APP-${updated.id}`;
        const countersignName = parsed.data.tconnectCountersign?.fullName || 'T-Connect Authorised Signatory';
        const appUrl = getPublicAppUrl();
        const greeting = clientRow.firstName || 'Valued Client';

        await dispatchClientConfirmationEmail({
          eventType: 'client_application_approved',
          to: [clientRow.email, ...(primaryContactEmail ? [primaryContactEmail] : [])],
          subject: `Application Approved — ${accountNo} (${companyName})`,
          textBody: [
            `Dear ${greeting},`,
            '',
            `Great news — your T-Connect Master Subscriber Application for ${companyName} has been approved and countersigned.`,
            '',
            `Account Reference: ${accountNo}`,
            `Registered Entity: ${companyName}`,
            `Countersigned By: ${countersignName}`,
            '',
            `You can now sign in to the Client Portal to download your executed Master Agreement PDF and submit Annexure A Site Orders for your sites.`,
            '',
            `Open Client Portal: ${appUrl}`,
          ].join('\n'),
          htmlBody: buildTConnectEmailHtml({
            eyebrow: 'Account Approved',
            title: 'Your Master Agreement is Approved',
            intro: `Dear ${greeting}, your T-Connect Business Internet Master Subscriber Application for ${companyName} has been approved and countersigned.`,
            rows: [
              { label: 'Account Reference', value: accountNo, mono: true, strong: true },
              { label: 'Registered Entity', value: companyName, strong: true },
              { label: 'Countersigned By', value: countersignName },
              { label: 'Status', value: 'Approved & Active', strong: true },
            ],
            nextSteps: [
              'Sign in to the Client Portal to view or print your countersigned Master Subscriber Agreement.',
              'Submit Annexure A Site Orders for each branch or office to schedule installation.',
            ],
            ctaLabel: 'Order Your First Site',
            ctaUrl: `${appUrl}/portal/sites`,
          }),
          referenceId: accountNo,
        });
      }
    }

    res.json(updated);
  } catch (error) {
    console.error('Admin review application error:', error);
    res.status(500).json({ error: 'Failed to update application.' });
  }
});

adminRouter.get('/kyc/:id/download', requireAdminAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid KYC file ID.' });
    return;
  }

  try {
    const [file] = await db.select().from(kycAttachments).where(eq(kycAttachments.id, id)).limit(1);
    if (!file) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    const buf = Buffer.from(file.contentBase64, 'base64');
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${file.fileName.replace(/"/g, '')}"`);
    res.send(buf);
  } catch (error) {
    console.error('Admin KYC download error:', error);
    res.status(500).json({ error: 'Unable to retrieve KYC file.' });
  }
});

// ---------------------------------------------------------------------------
// Admin Site Orders & Schedule 3 Register
// ---------------------------------------------------------------------------

adminRouter.get('/site-orders', requireAdminAuth, async (_req, res) => {
  try {
    const rows = await db
      .select({
        order: siteOrders,
        accountNumber: masterApplications.accountNumber,
        formData: masterApplications.formData,
      })
      .from(siteOrders)
      .innerJoin(masterApplications, eq(siteOrders.applicationId, masterApplications.id))
      .orderBy(desc(siteOrders.createdAt));

    const reports = await db
      .select({ siteOrderId: installationReports.siteOrderId })
      .from(installationReports);
    const reportSet = new Set(reports.map((r) => r.siteOrderId));

    res.json(
      rows.map((r) => ({
        ...r.order,
        accountNumber: r.accountNumber,
        companyName: String((r.formData as Record<string, unknown>)?.registeredName || 'Unnamed Client'),
        hasInstallationReport: reportSet.has(r.order.id),
      }))
    );
  } catch (error) {
    console.error('Admin site orders error:', error);
    res.status(500).json({ error: 'Unable to load Site Orders.' });
  }
});

adminRouter.patch('/site-orders/:id', requireAdminAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid Site Order ID.' });
    return;
  }

  const parsed = siteOrderAdminUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid Site Order update.' });
    return;
  }

  try {
    const [existing] = await db.select().from(siteOrders).where(eq(siteOrders.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Site Order not found.' });
      return;
    }

    const effectiveTermType = parsed.data.siteTermType ?? existing.siteTermType;
    const termMonths = parseContractTermMonths(effectiveTermType);
    let computedEndDate = parsed.data.siteTermEndsAt;
    if (parsed.data.activationDate && !computedEndDate && termMonths !== null) {
      const start = new Date(parsed.data.activationDate);
      if (!Number.isNaN(start.getTime())) {
        start.setMonth(start.getMonth() + termMonths);
        computedEndDate = start.toISOString().split('T')[0];
      }
    }

    const shouldSendActivationEmail =
      parsed.data.activationNoticeSent === true &&
      (!existing.activationNoticeSent || parsed.data.resendActivationNotice === true);

    const effectiveNoticeDate =
      parsed.data.activationNoticeSent === true
        ? parsed.data.activationNoticeDate || existing.activationNoticeDate || new Date().toISOString().split('T')[0]
        : parsed.data.activationNoticeDate;

    const [updated] = await updateReturning(
      siteOrders,
      {
        ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
        ...(parsed.data.activationDate !== undefined ? { activationDate: parsed.data.activationDate } : {}),
        ...(parsed.data.activationNoticeSent !== undefined
          ? { activationNoticeSent: parsed.data.activationNoticeSent }
          : {}),
        ...(effectiveNoticeDate !== undefined ? { activationNoticeDate: effectiveNoticeDate } : {}),
        ...(parsed.data.siteTermType !== undefined ? { siteTermType: parsed.data.siteTermType } : {}),
        ...(computedEndDate !== undefined ? { siteTermEndsAt: computedEndDate } : {}),
        ...(parsed.data.specialConditions !== undefined
          ? { specialConditions: parsed.data.specialConditions }
          : {}),
        ...(parsed.data.equipmentItems !== undefined ? { equipmentItems: parsed.data.equipmentItems } : {}),
        ...(parsed.data.tconnectSignatory !== undefined
          ? { tconnectSignatory: parsed.data.tconnectSignatory }
          : {}),
        updatedAt: new Date(),
      },
      eq(siteOrders.id, id)
    );

    let activationEmailRecipients: string[] = [];
    if (shouldSendActivationEmail && updated) {
      const [ownerInfo] = await db
        .select({
          clientEmail: clientAccounts.email,
          clientFirstName: clientAccounts.firstName,
          formData: masterApplications.formData,
          accountNumber: masterApplications.accountNumber,
        })
        .from(masterApplications)
        .innerJoin(clientAccounts, eq(masterApplications.clientId, clientAccounts.id))
        .where(eq(masterApplications.id, updated.applicationId))
        .limit(1);

      if (ownerInfo?.clientEmail) {
        const fd = (ownerInfo.formData || {}) as Record<string, unknown>;
        const companyName = String(fd.registeredName || '').trim() || ownerInfo.clientEmail;
        const primaryContactEmail = String(fd.primaryContactEmail || '').trim();
        const onsiteEmail = String((updated.onsiteContact as Record<string, unknown>)?.email || '').trim();
        const recipients = Array.from(
          new Set(
            [ownerInfo.clientEmail, primaryContactEmail, onsiteEmail]
              .map((e) => e.trim().toLowerCase())
              .filter(Boolean)
          )
        );
        activationEmailRecipients = recipients;

        const greeting = ownerInfo.clientFirstName || 'Valued Client';
        const appUrl = getPublicAppUrl();
        const monthlyVat = calculateVatBreakdown(Number(updated.discountedMonthlyFee || 0));
        const termDisplay = formatContractTermLabel(updated.siteTermType);
        const activationDateDisplay = updated.activationDate || new Date().toISOString().split('T')[0];

        await dispatchClientConfirmationEmail({
          eventType: 'client_site_activated',
          to: recipients,
          subject: `Service Activation Notice — ${updated.siteName} (${updated.siteOrderNo})`,
          textBody: [
            `Dear ${greeting},`,
            '',
            `Your T-Connect Business Internet service at ${updated.siteName} is now active.`,
            '',
            `Site Order No: ${updated.siteOrderNo}`,
            `Client: ${companyName}`,
            `Site: ${updated.siteName} (${updated.district})`,
            `Plan: ${updated.planCode}`,
            `Contract Term: ${termDisplay}`,
            `Site Activation Date: ${activationDateDisplay}`,
            ...(updated.siteTermEndsAt ? [`Contract End Date: ${updated.siteTermEndsAt}`] : []),
            `Monthly Fee (Incl. 15% VAT): ${formatMaloti(monthlyVat.inclVat)} (${formatMaloti(monthlyVat.exclVat)} excl. VAT)`,
            '',
            `Under Clause 4.3 of the Master Terms, please notify us in writing within 2 Business Days if the Service is not working as expected at this Site.`,
            '',
            `View your live Site Register & Handover Report: ${appUrl}/portal/register`,
          ].join('\n'),
          htmlBody: buildTConnectEmailHtml({
            eyebrow: 'Service Activation Notice',
            title: `${updated.siteName} is Now Active`,
            intro: `Dear ${greeting}, your T-Connect Starlink Business Internet service at ${updated.siteName} has been activated. Your official activation details are recorded below.`,
            rows: [
              { label: 'Site Order No', value: updated.siteOrderNo, mono: true, strong: true },
              { label: 'Client Entity', value: companyName, strong: true },
              { label: 'Site & District', value: `${updated.siteName} (${updated.district})` },
              { label: 'Service Plan', value: updated.planCode },
              { label: 'Contract Term', value: termDisplay },
              { label: 'Activation Date', value: activationDateDisplay, mono: true, strong: true },
              ...(updated.siteTermEndsAt
                ? [{ label: 'Contract End Date', value: updated.siteTermEndsAt, mono: true }]
                : []),
              {
                label: 'Monthly Fee (Incl. 15% VAT)',
                value: `${formatMaloti(monthlyVat.inclVat)} (${formatMaloti(monthlyVat.exclVat)} excl. VAT)`,
                mono: true,
                strong: true,
              },
            ],
            nextSteps: [
              'Review and sign your Schedule 4 Handover Report in the Client Portal if not yet completed.',
              'Under Clause 4.3, please contact connect@tconnect.africa within 2 Business Days if anything requires adjustment.',
            ],
            ctaLabel: 'Open Client Portal',
            ctaUrl: `${appUrl}/portal/register`,
            footnote: 'Support: connect@tconnect.africa · +266 52017346 / +266 59016794',
          }),
          referenceId: updated.siteOrderNo,
        });
      }
    }

    res.json({
      ...updated,
      activationEmailSent: shouldSendActivationEmail && activationEmailRecipients.length > 0,
      activationEmailRecipients,
    });
  } catch (error) {
    console.error('Admin update site order error:', error);
    res.status(500).json({ error: 'Failed to update Site Order.' });
  }
});

// ---------------------------------------------------------------------------
// Admin Schedule 4 Installation Reports & 8-Slot Photo Record
// ---------------------------------------------------------------------------

adminRouter.get('/installation-reports', requireAdminAuth, async (_req, res) => {
  try {
    const rows = await db
      .select({
        report: installationReports,
        siteOrderNo: siteOrders.siteOrderNo,
        siteName: siteOrders.siteName,
        district: siteOrders.district,
        physicalAddress: siteOrders.physicalAddress,
        gpsCoordinates: siteOrders.gpsCoordinates,
        onsiteContact: siteOrders.onsiteContact,
        planCode: siteOrders.planCode,
        formData: masterApplications.formData,
      })
      .from(installationReports)
      .innerJoin(siteOrders, eq(installationReports.siteOrderId, siteOrders.id))
      .innerJoin(masterApplications, eq(siteOrders.applicationId, masterApplications.id))
      .orderBy(desc(installationReports.updatedAt));

    const results = await Promise.all(
      rows.map(async (r) => {
        const photos = await db
          .select({
            id: installationPhotos.id,
            reportId: installationPhotos.reportId,
            slotIndex: installationPhotos.slotIndex,
            slotLabel: installationPhotos.slotLabel,
            fileName: installationPhotos.fileName,
            mimeType: installationPhotos.mimeType,
            byteSize: installationPhotos.byteSize,
            capturedAt: installationPhotos.capturedAt,
            gpsTag: installationPhotos.gpsTag,
            uploadedAt: installationPhotos.uploadedAt,
          })
          .from(installationPhotos)
          .where(eq(installationPhotos.reportId, r.report.id))
          .orderBy(installationPhotos.slotIndex);

        return {
          ...r.report,
          siteOrderNo: r.siteOrderNo,
          siteName: r.siteName,
          district: r.district,
          physicalAddress: r.physicalAddress,
          gpsCoordinates: r.gpsCoordinates,
          onsiteContact: r.onsiteContact,
          planCode: r.planCode,
          companyName: String((r.formData as Record<string, unknown>)?.registeredName || 'Unnamed Client'),
          photos,
        };
      })
    );

    res.json(results);
  } catch (error) {
    console.error('Admin installation reports error:', error);
    res.status(500).json({ error: 'Unable to load installation reports.' });
  }
});

adminRouter.post('/installation-reports', requireAdminAuth, async (req, res) => {
  const parsed = installationReportUpsertSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid installation report.' });
    return;
  }

  try {
    const existingReport = await db
      .select({ id: installationReports.id, status: installationReports.status })
      .from(installationReports)
      .where(eq(installationReports.siteOrderId, parsed.data.siteOrderId))
      .limit(1);

    const previousStatus = existingReport[0]?.status ?? null;

    const payload = {
      status: parsed.data.status,
      installationDate: parsed.data.installationDate,
      reportDate: parsed.data.reportDate,
      teamLead: parsed.data.teamLead,
      teamMembers: parsed.data.teamMembers,
      clientRepresentative: parsed.data.clientRepresentative,
      contactNumber: parsed.data.contactNumber,
      equipmentInstalled: parsed.data.equipmentInstalled,
      installationDetails: parsed.data.installationDetails,
      speedTests: parsed.data.speedTests,
      obstructionPct: parsed.data.obstructionPct,
      avgDownloadMbps: parsed.data.avgDownloadMbps,
      avgUploadMbps: parsed.data.avgUploadMbps,
      serviceWorkingAtHandover: parsed.data.serviceWorkingAtHandover,
      planMatchesSiteOrder: parsed.data.planMatchesSiteOrder,
      wifiCoverage: parsed.data.wifiCoverage,
      deviations: parsed.data.deviations,
      installerSignoff: parsed.data.installerSignoff ?? null,
    };

    const upserted =
      existingReport.length > 0
        ? (
            await updateReturning(
              installationReports,
              { ...payload, updatedAt: new Date() },
              eq(installationReports.id, existingReport[0].id)
            )
          )[0]
        : await insertReturning(installationReports, {
            siteOrderId: parsed.data.siteOrderId,
            ...payload,
            clientComments: '',
          });

    // Notify client when a Schedule 4 Handover Report is published for their sign-off
    if (parsed.data.status === 'awaiting_client_signoff' && previousStatus !== 'awaiting_client_signoff') {
      const [siteInfo] = await db
        .select({
          siteOrderNo: siteOrders.siteOrderNo,
          siteName: siteOrders.siteName,
          onsiteContact: siteOrders.onsiteContact,
          clientEmail: clientAccounts.email,
          clientFirstName: clientAccounts.firstName,
        })
        .from(siteOrders)
        .innerJoin(masterApplications, eq(siteOrders.applicationId, masterApplications.id))
        .innerJoin(clientAccounts, eq(masterApplications.clientId, clientAccounts.id))
        .where(eq(siteOrders.id, parsed.data.siteOrderId))
        .limit(1);

      if (siteInfo?.clientEmail) {
        const appUrl = getPublicAppUrl();
        const greeting = siteInfo.clientFirstName || 'Valued Client';
        const onsiteEmail = String((siteInfo.onsiteContact as Record<string, unknown>)?.email || '').trim();
        const speedSummary =
          parsed.data.avgDownloadMbps || parsed.data.avgUploadMbps
            ? `${parsed.data.avgDownloadMbps || '—'} Mbps down / ${parsed.data.avgUploadMbps || '—'} Mbps up`
            : 'Recorded in report';

        await dispatchClientConfirmationEmail({
          eventType: 'client_handover_ready',
          to: [siteInfo.clientEmail, ...(onsiteEmail ? [onsiteEmail] : [])],
          subject: `Handover Report Ready for Sign-Off — ${siteInfo.siteName} (${siteInfo.siteOrderNo})`,
          textBody: [
            `Dear ${greeting},`,
            '',
            `Your T-Connect installation at ${siteInfo.siteName} (${siteInfo.siteOrderNo}) is complete and the Schedule 4 Installation & Acceptance Report is ready for your digital sign-off.`,
            '',
            `Site Order No: ${siteInfo.siteOrderNo}`,
            `Site Name: ${siteInfo.siteName}`,
            `Installation Team Lead: ${parsed.data.teamLead || 'T-Connect Field Engineering'}`,
            `Measured Speeds: ${speedSummary}`,
            '',
            `Review photos & sign off here: ${appUrl}/portal/handover`,
          ].join('\n'),
          htmlBody: buildTConnectEmailHtml({
            eyebrow: 'Handover Ready',
            title: `Installation Report Ready for Sign-Off`,
            intro: `Dear ${greeting}, installation at ${siteInfo.siteName} is complete. Please review the site photos, speed test results, and equipment serials in the Client Portal and add your digital sign-off.`,
            rows: [
              { label: 'Site Order No', value: siteInfo.siteOrderNo, mono: true, strong: true },
              { label: 'Site Name', value: siteInfo.siteName, strong: true },
              { label: 'Installation Team Lead', value: parsed.data.teamLead || 'T-Connect Field Engineering' },
              { label: 'Measured Speeds', value: speedSummary, mono: true },
            ],
            ctaLabel: 'Review & Sign Handover Report',
            ctaUrl: `${appUrl}/portal/handover`,
          }),
          referenceId: siteInfo.siteOrderNo,
        });
      }
    }

    res.json(upserted);
  } catch (error) {
    console.error('Upsert installation report error:', error);
    res.status(500).json({ error: 'Failed to save installation report.' });
  }
});

adminRouter.post('/installation-reports/:id/photos', requireAdminAuth, async (req, res) => {
  const reportId = Number(req.params.id);
  if (!Number.isInteger(reportId) || reportId <= 0) {
    res.status(400).json({ error: 'Invalid report ID.' });
    return;
  }

  const parsed = photoUploadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid photo upload.' });
    return;
  }

  try {
    const [reportRow] = await db
      .select({
        id: installationReports.id,
        siteOrderNo: siteOrders.siteOrderNo,
      })
      .from(installationReports)
      .innerJoin(siteOrders, eq(installationReports.siteOrderId, siteOrders.id))
      .where(eq(installationReports.id, reportId))
      .limit(1);

    if (!reportRow) {
      res.status(404).json({ error: 'Installation report not found.' });
      return;
    }

    const rawBase64 = parsed.data.contentBase64.replace(/^data:[^;]+;base64,/, '');
    const buf = Buffer.from(rawBase64, 'base64');
    if (buf.byteLength > 8 * 1024 * 1024) {
      res.status(400).json({ error: 'Photo exceeds 8 MB limit.' });
      return;
    }

    const slot = PHOTO_RECORD_SLOTS.find((s) => s.index === parsed.data.slotIndex);
    const ext = parsed.data.mimeType.split('/')[1] || 'jpg';
    const canonicalFileName = `${reportRow.siteOrderNo}_0${parsed.data.slotIndex}.${ext}`;

    // Replace any existing photo in this slot
    await db
      .delete(installationPhotos)
      .where(and(eq(installationPhotos.reportId, reportId), eq(installationPhotos.slotIndex, parsed.data.slotIndex)));

    const insertedRow = await insertReturning(installationPhotos, {
      reportId,
      slotIndex: parsed.data.slotIndex,
      slotLabel: slot?.label || `Photo ${parsed.data.slotIndex}`,
      fileName: canonicalFileName,
      mimeType: parsed.data.mimeType,
      byteSize: buf.byteLength,
      contentBase64: rawBase64,
      capturedAt: parsed.data.capturedAt || new Date().toISOString(),
      gpsTag: parsed.data.gpsTag,
    });

    res.status(201).json({
      id: insertedRow.id,
      reportId: insertedRow.reportId,
      slotIndex: insertedRow.slotIndex,
      slotLabel: insertedRow.slotLabel,
      fileName: insertedRow.fileName,
      mimeType: insertedRow.mimeType,
      byteSize: insertedRow.byteSize,
      capturedAt: insertedRow.capturedAt,
      gpsTag: insertedRow.gpsTag,
      uploadedAt: insertedRow.uploadedAt,
    });
  } catch (error) {
    console.error('Upload installation photo error:', error);
    res.status(500).json({ error: 'Failed to upload installation photo.' });
  }
});

adminRouter.post('/installation-reports/:id/completed-form', requireAdminAuth, async (req, res) => {
  const reportId = Number(req.params.id);
  if (!Number.isInteger(reportId) || reportId <= 0) {
    res.status(400).json({ error: 'Invalid report ID.' });
    return;
  }

  const parsed = completedHandoverFormSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid handover form file.' });
    return;
  }

  try {
    const [reportRow] = await db
      .select({
        id: installationReports.id,
        siteOrderNo: siteOrders.siteOrderNo,
      })
      .from(installationReports)
      .innerJoin(siteOrders, eq(installationReports.siteOrderId, siteOrders.id))
      .where(eq(installationReports.id, reportId))
      .limit(1);

    if (!reportRow) {
      res.status(404).json({ error: 'Installation report not found.' });
      return;
    }

    const rawBase64 = parsed.data.contentBase64.replace(/^data:[^;]+;base64,/, '');
    const buf = Buffer.from(rawBase64, 'base64');
    if (buf.byteLength > 10 * 1024 * 1024) {
      res.status(400).json({ error: 'Completed handover form exceeds 10 MB limit.' });
      return;
    }

    const cleanName = parsed.data.fileName.replace(/[^\w.\-() ]+/g, '_');

    await db
      .delete(installationPhotos)
      .where(
        and(
          eq(installationPhotos.reportId, reportId),
          eq(installationPhotos.slotIndex, COMPLETED_HANDOVER_FORM_SLOT)
        )
      );

    const insertedRow = await insertReturning(installationPhotos, {
      reportId,
      slotIndex: COMPLETED_HANDOVER_FORM_SLOT,
      slotLabel: 'Completed Handover Form',
      fileName: cleanName || `${reportRow.siteOrderNo}_handover_form.pdf`,
      mimeType: parsed.data.mimeType,
      byteSize: buf.byteLength,
      contentBase64: rawBase64,
      capturedAt: new Date().toISOString(),
      gpsTag: '',
    });

    res.status(201).json({
      id: insertedRow.id,
      reportId: insertedRow.reportId,
      slotIndex: insertedRow.slotIndex,
      slotLabel: insertedRow.slotLabel,
      fileName: insertedRow.fileName,
      mimeType: insertedRow.mimeType,
      byteSize: insertedRow.byteSize,
      capturedAt: insertedRow.capturedAt,
      gpsTag: insertedRow.gpsTag,
      uploadedAt: insertedRow.uploadedAt,
    });
  } catch (error) {
    console.error('Upload completed handover form error:', error);
    res.status(500).json({ error: 'Failed to upload completed handover form.' });
  }
});

adminRouter.get('/installation-photos/:photoId', requireAdminAuth, async (req, res) => {
  const photoId = Number(req.params.photoId);
  if (!Number.isInteger(photoId) || photoId <= 0) {
    res.status(400).json({ error: 'Invalid photo ID.' });
    return;
  }

  try {
    const [photo] = await db
      .select()
      .from(installationPhotos)
      .where(eq(installationPhotos.id, photoId))
      .limit(1);
    if (!photo) {
      res.status(404).json({ error: 'Photo not found.' });
      return;
    }
    const buf = Buffer.from(photo.contentBase64, 'base64');
    const disposition = req.query.download === '1' ? 'attachment' : 'inline';
    res.setHeader('Content-Type', photo.mimeType);
    res.setHeader('Content-Disposition', `${disposition}; filename="${photo.fileName.replace(/"/g, '')}"`);
    res.send(buf);
  } catch (error) {
    console.error('Admin photo view error:', error);
    res.status(500).json({ error: 'Unable to load photo.' });
  }
});

adminRouter.delete('/installation-photos/:photoId', requireAdminAuth, async (req, res) => {
  const photoId = Number(req.params.photoId);
  if (!Number.isInteger(photoId) || photoId <= 0) {
    res.status(400).json({ error: 'Invalid photo ID.' });
    return;
  }
  try {
    await db.delete(installationPhotos).where(eq(installationPhotos.id, photoId));
    res.json({ deleted: true });
  } catch (error) {
    console.error('Delete photo error:', error);
    res.status(500).json({ error: 'Unable to delete photo.' });
  }
});

// ---------------------------------------------------------------------------
// Schedule 1 Rate Card & Notification Settings
// ---------------------------------------------------------------------------

adminRouter.get('/rate-card', requireAdminAuth, async (_req, res) => {
  try {
    const config = await getOrCreateRateCard();
    res.json(config);
  } catch (error) {
    console.error('Admin get rate card error:', error);
    res.status(500).json({ error: 'Unable to load Rate Card.' });
  }
});

adminRouter.put('/rate-card', requireAdminAuth, async (req, res) => {
  const parsed = rateCardUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid Rate Card configuration.' });
    return;
  }

  try {
    const current = await getOrCreateRateCard();
    const [updated] = await updateReturning(
      rateCardConfig,
      {
        version: parsed.data.version,
        effectiveFrom: parsed.data.effectiveFrom,
        plans: parsed.data.plans,
        adHocCharges: parsed.data.adHocCharges,
        volumeTiers: parsed.data.volumeTiers,
        updatedBy: ADMIN_EMAIL,
        updatedAt: new Date(),
      },
      eq(rateCardConfig.id, current.id!)
    );

    res.json(updated);
  } catch (error) {
    console.error('Admin update rate card error:', error);
    res.status(500).json({ error: 'Failed to save Rate Card.' });
  }
});

adminRouter.get('/notifications', requireAdminAuth, async (_req, res) => {
  try {
    const [settings, logs] = await Promise.all([
      getOrCreateNotificationSettings(),
      db.select().from(notificationLogs).orderBy(desc(notificationLogs.createdAt)).limit(50),
    ]);

    const { emailRecipients, whatsappRecipients } = splitStoredRecipients(settings.recipients);

    res.json({
      settings: {
        recipients: emailRecipients,
        whatsappRecipients,
        notifyOnApplication: settings.notifyOnApplication,
        notifyOnSiteOrder: settings.notifyOnSiteOrder,
        notifyOnInstallationSignoff: settings.notifyOnInstallationSignoff,
        providerStatus: getActiveEmailProvider(),
        whatsappProviderStatus: getActiveWhatsAppProvider(),
        updatedAt: new Date(settings.updatedAt).toISOString(),
      },
      logs,
    });
  } catch (error) {
    console.error('Admin get notifications error:', error);
    res.status(500).json({ error: 'Unable to load notification settings.' });
  }
});

adminRouter.put('/notifications', requireAdminAuth, async (req, res) => {
  const parsed = notificationSettingsUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid notification settings.' });
    return;
  }

  // Validate every WhatsApp number before storing
  const normalizedWhatsApp: string[] = [];
  for (const rawPhone of parsed.data.whatsappRecipients) {
    const normalized = normalizeWhatsAppNumber(rawPhone);
    if (!normalized) {
      res.status(400).json({
        error: `Invalid WhatsApp phone number "${rawPhone}". Use Lesotho format (e.g. +26652017346 or 52017346).`,
      });
      return;
    }
    normalizedWhatsApp.push(normalized);
  }

  try {
    const current = await getOrCreateNotificationSettings();
    const combinedRecipients = combineStoredRecipients(parsed.data.recipients, normalizedWhatsApp);

    const [updated] = await updateReturning(
      notificationSettings,
      {
        recipients: combinedRecipients,
        notifyOnApplication: parsed.data.notifyOnApplication,
        notifyOnSiteOrder: parsed.data.notifyOnSiteOrder,
        notifyOnInstallationSignoff: parsed.data.notifyOnInstallationSignoff,
        updatedAt: new Date(),
      },
      eq(notificationSettings.id, current.id)
    );

    const split = splitStoredRecipients(updated.recipients);

    res.json({
      recipients: split.emailRecipients,
      whatsappRecipients: split.whatsappRecipients,
      notifyOnApplication: updated.notifyOnApplication,
      notifyOnSiteOrder: updated.notifyOnSiteOrder,
      notifyOnInstallationSignoff: updated.notifyOnInstallationSignoff,
      providerStatus: getActiveEmailProvider(),
      whatsappProviderStatus: getActiveWhatsAppProvider(),
      updatedAt: new Date(updated.updatedAt).toISOString(),
    });
  } catch (error) {
    console.error('Admin update notifications error:', error);
    res.status(500).json({ error: 'Failed to update notification settings.' });
  }
});

adminRouter.post('/notifications/test', requireAdminAuth, async (_req, res) => {
  try {
    const appUrl = getPublicAppUrl();
    const result = await dispatchNotificationEmail({
      eventType: 'test_notification',
      subject: 'T-Connect Portal — Test Real-Time Alert',
      textBody: [
        'This is a verification alert from the T-Connect Master Subscriber Platform v2.0.',
        'Submission alerts are routed to your configured Microsoft 365 email and WhatsApp recipients.',
        '',
        `Open Staff Portal: ${appUrl}/admin`,
      ].join('\n'),
      htmlBody: buildTConnectEmailHtml({
        eyebrow: 'Connection Verified',
        title: 'T-Connect Real-Time Alerts Active',
        intro:
          'This confirms your T-Connect Master Subscriber Platform email and WhatsApp notification workflow is live and connected.',
        rows: [
          { label: 'Active Email Provider', value: getActiveEmailProvider(), mono: true },
          { label: 'Active WhatsApp Provider', value: getActiveWhatsAppProvider(), mono: true },
          { label: 'Portal URL', value: appUrl, mono: true },
        ],
        ctaLabel: 'Open Staff Portal',
        ctaUrl: `${appUrl}/admin`,
      }),
      referenceId: 'TEST',
    });
    res.json(result);
  } catch (error) {
    console.error('Test notification error:', error);
    res.status(500).json({ error: 'Failed to dispatch test notification.' });
  }
});

// ---------------------------------------------------------------------------
// Legacy Signed Contracts Archive (CSV / JSON Import & Signed PDF Uploads)
// ---------------------------------------------------------------------------

adminRouter.get('/legacy-contracts', requireAdminAuth, async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: legacyContracts.id,
        companyName: legacyContracts.companyName,
        accountNumber: legacyContracts.accountNumber,
        repName: legacyContracts.repName,
        repEmail: legacyContracts.repEmail,
        planSummary: legacyContracts.planSummary,
        monthlyFee: legacyContracts.monthlyFee,
        serviceTermMonths: legacyContracts.serviceTermMonths,
        signedDate: legacyContracts.signedDate,
        status: legacyContracts.status,
        sourceType: legacyContracts.sourceType,
        notes: legacyContracts.notes,
        rawMetadata: legacyContracts.rawMetadata,
        pdfFileName: legacyContracts.pdfFileName,
        pdfMimeType: legacyContracts.pdfMimeType,
        pdfByteSize: legacyContracts.pdfByteSize,
        importedAt: legacyContracts.importedAt,
      })
      .from(legacyContracts)
      .orderBy(desc(legacyContracts.importedAt));

    res.json(rows);
  } catch (error) {
    console.error('Get legacy contracts error:', error);
    res.status(500).json({ error: 'Unable to load legacy signed contracts.' });
  }
});

adminRouter.post('/legacy-contracts/upload-pdf', requireAdminAuth, async (req, res) => {
  const parsed = legacyPdfUploadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid contract archive entry.' });
    return;
  }

  try {
    let rawBase64: string | null = null;
    let byteSize: number | null = null;
    if (parsed.data.pdfBase64) {
      rawBase64 = parsed.data.pdfBase64.replace(/^data:[^;]+;base64,/, '');
      const buf = Buffer.from(rawBase64, 'base64');
      if (buf.byteLength > 10 * 1024 * 1024) {
        res.status(400).json({ error: 'PDF exceeds 10 MB size limit.' });
        return;
      }
      byteSize = buf.byteLength;
    }

    const createdRow = await insertReturning(legacyContracts, {
      companyName: parsed.data.companyName,
      accountNumber: parsed.data.accountNumber,
      repName: parsed.data.repName,
      repEmail: parsed.data.repEmail,
      planSummary: parsed.data.planSummary,
      monthlyFee: parsed.data.monthlyFee,
      serviceTermMonths: parsed.data.serviceTermMonths,
      signedDate: parsed.data.signedDate,
      status: parsed.data.status,
      sourceType: 'pdf_upload',
      notes: parsed.data.notes,
      rawMetadata: {},
      pdfFileName: parsed.data.pdfFileName?.replace(/[^\w.\-() ]+/g, '_') ?? null,
      pdfMimeType: parsed.data.pdfMimeType ?? null,
      pdfByteSize: byteSize,
      pdfBase64: rawBase64,
    });

    res.status(201).json({
      id: createdRow.id,
      companyName: createdRow.companyName,
      accountNumber: createdRow.accountNumber,
      repName: createdRow.repName,
      repEmail: createdRow.repEmail,
      planSummary: createdRow.planSummary,
      monthlyFee: createdRow.monthlyFee,
      serviceTermMonths: createdRow.serviceTermMonths,
      signedDate: createdRow.signedDate,
      status: createdRow.status,
      sourceType: createdRow.sourceType,
      notes: createdRow.notes,
      rawMetadata: createdRow.rawMetadata,
      pdfFileName: createdRow.pdfFileName,
      pdfMimeType: createdRow.pdfMimeType,
      pdfByteSize: createdRow.pdfByteSize,
      importedAt: createdRow.importedAt,
    });
  } catch (error) {
    console.error('Upload legacy PDF error:', error);
    res.status(500).json({ error: 'Failed to archive signed contract.' });
  }
});

adminRouter.post('/legacy-contracts/import', requireAdminAuth, async (req, res) => {
  const parsed = legacyBulkImportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid import payload.' });
    return;
  }

  try {
    await db.insert(legacyContracts).values(
      parsed.data.records.map((rec) => ({
        companyName: rec.companyName,
        accountNumber: rec.accountNumber,
        repName: rec.repName,
        repEmail: rec.repEmail,
        planSummary: rec.planSummary,
        monthlyFee: rec.monthlyFee,
        serviceTermMonths: rec.serviceTermMonths,
        signedDate: rec.signedDate,
        status: rec.status,
        sourceType: parsed.data.sourceType,
        notes: rec.notes,
        rawMetadata: rec.rawMetadata,
      }))
    );

    res.status(201).json({ importedCount: parsed.data.records.length });
  } catch (error) {
    console.error('Bulk import legacy contracts error:', error);
    res.status(500).json({ error: 'Failed to import legacy contracts.' });
  }
});

adminRouter.get('/legacy-contracts/:id/download', requireAdminAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid contract ID.' });
    return;
  }

  try {
    const [contract] = await db
      .select()
      .from(legacyContracts)
      .where(eq(legacyContracts.id, id))
      .limit(1);

    if (!contract || !contract.pdfBase64) {
      res.status(404).json({ error: 'Archived file not found.' });
      return;
    }

    const buf = Buffer.from(contract.pdfBase64, 'base64');
    res.setHeader('Content-Type', contract.pdfMimeType || 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${(contract.pdfFileName || 'legacy-contract.pdf').replace(/"/g, '')}"`
    );
    res.send(buf);
  } catch (error) {
    console.error('Download legacy PDF error:', error);
    res.status(500).json({ error: 'Unable to download archived contract.' });
  }
});

adminRouter.delete('/legacy-contracts/:id', requireAdminAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid contract ID.' });
    return;
  }
  try {
    await db.delete(legacyContracts).where(eq(legacyContracts.id, id));
    res.json({ deleted: true });
  } catch (error) {
    console.error('Delete legacy contract error:', error);
    res.status(500).json({ error: 'Unable to remove archived contract.' });
  }
});

// ---------------------------------------------------------------------------
// Safe CSV Exports (Formula-Injection Hardened)
// ---------------------------------------------------------------------------

adminRouter.get('/export/schedule-of-sites.csv', requireAdminAuth, async (_req, res) => {
  try {
    const rows = await db
      .select({
        order: siteOrders,
        accountNumber: masterApplications.accountNumber,
        formData: masterApplications.formData,
      })
      .from(siteOrders)
      .innerJoin(masterApplications, eq(siteOrders.applicationId, masterApplications.id))
      .orderBy(desc(siteOrders.createdAt));

    const header = [
      'Site Order No',
      'Account No',
      'Client',
      'Site Name / Branch',
      'Physical Address',
      'District',
      'Plan',
      'Discounted Monthly Fee (M)',
      'Activation Date',
      'Site Term Ends',
      'Status',
    ];

    const lines = [
      header.map(sanitizeCsvCell).join(','),
      ...rows.map((r) =>
        [
          r.order.siteOrderNo,
          r.accountNumber || '',
          String((r.formData as Record<string, unknown>)?.registeredName || ''),
          r.order.siteName,
          r.order.physicalAddress,
          r.order.district,
          r.order.planCode,
          r.order.discountedMonthlyFee,
          r.order.activationDate || '',
          r.order.siteTermEndsAt || '',
          r.order.status,
        ]
          .map(sanitizeCsvCell)
          .join(',')
      ),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="tconnect-schedule-of-sites.csv"');
    res.send(lines.join('\n'));
  } catch (error) {
    console.error('Export schedule CSV error:', error);
    res.status(500).json({ error: 'Failed to export Schedule of Sites CSV.' });
  }
});

adminRouter.get('/export/applications.csv', requireAdminAuth, async (_req, res) => {
  try {
    const rows = await db
      .select({
        app: masterApplications,
        email: clientAccounts.email,
      })
      .from(masterApplications)
      .innerJoin(clientAccounts, eq(masterApplications.clientId, clientAccounts.id))
      .orderBy(desc(masterApplications.updatedAt));

    const header = [
      'Account No',
      'Registered Name',
      'Trading As',
      'Registration No',
      'Entity Type',
      'Status',
      'Client Email',
      'Representative',
      'Invoice Format',
      'Submitted At',
    ];

    const lines = [
      header.map(sanitizeCsvCell).join(','),
      ...rows.map((r) => {
        const fd = (r.app.formData || {}) as Record<string, unknown>;
        const rep = (fd.companyRep || {}) as Record<string, unknown>;
        return [
          r.app.accountNumber || '',
          fd.registeredName || '',
          fd.tradingAs || '',
          fd.registrationNo || '',
          fd.entityType || '',
          r.app.status,
          r.email,
          rep.name || '',
          fd.invoiceFormat || '',
          r.app.submittedAt ? r.app.submittedAt.toISOString() : '',
        ]
          .map(sanitizeCsvCell)
          .join(',');
      }),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="tconnect-applications.csv"');
    res.send(lines.join('\n'));
  } catch (error) {
    console.error('Export applications CSV error:', error);
    res.status(500).json({ error: 'Failed to export Applications CSV.' });
  }
});
