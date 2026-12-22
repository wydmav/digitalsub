import crypto from 'node:crypto';
import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, insertReturning, updateReturning } from '../../db/index.ts';
import {
  authorisedSignatories,
  clientAccounts,
  installationPhotos,
  installationReports,
  kycAttachments,
  masterApplications,
  siteOrders,
} from '../../db/schema.ts';
import {
  buildTermsSnapshotText,
  calculateVatBreakdown,
  calculateVolumeTier,
  formatContractTermLabel,
  formatMaloti,
  normalizeLesothoPhone,
} from '../../shared/agreementContent.ts';
import { createEmptyPartAFormData } from '../../shared/types.ts';
import {
  buildTConnectEmailHtml,
  dispatchClientConfirmationEmail,
  dispatchNotificationEmail,
  getPublicAppUrl,
} from '../mailer.ts';
import { getOrCreateRateCard } from '../rateCard.ts';
import {
  ADMIN_EMAIL,
  authRateLimit,
  hashPassword,
  issueSessionToken,
  requireClientAuth,
  verifyPassword,
  type ClientAuthRequest,
} from '../security.ts';

export const clientRouter = Router();

const registerSchema = z.object({
  firstName: z.string().trim().min(1, 'First name is required').max(80),
  lastName: z.string().trim().min(1, 'Last name is required').max(80),
  email: z.string().trim().email('Valid email address required').max(160),
  phone: z.string().trim().optional().default(''),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

const loginSchema = z.object({
  identifier: z.string().trim().min(3, 'Email or Lesotho phone number is required').max(160),
  password: z.string().min(1, 'Password is required').max(128),
});

const signatorySchema = z.object({
  fullName: z.string().trim().min(1).max(140),
  position: z.string().trim().max(120).optional().default(''),
  email: z.string().trim().max(160).optional().default(''),
  mobile: z.string().trim().max(40).optional().default(''),
  specimenSignature: z.string().max(400_000).nullable().optional().default(null),
  spendingLimit: z.string().trim().max(120).optional().default(''),
});

const draftSaveSchema = z.object({
  formData: z.record(z.string(), z.unknown()),
  clientInitials: z.string().max(400_000).nullable().optional(),
  clientSignatureData: z.string().max(400_000).nullable().optional(),
  signatories: z.array(signatorySchema).max(20).optional(),
});

const kycUploadSchema = z.object({
  documentType: z.string().trim().min(1).max(120),
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.enum(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']),
  contentBase64: z.string().min(10).max(11_500_000), // ~8MB decoded
});

const siteOrderCreateSchema = z.object({
  siteName: z.string().trim().min(1, 'Site name is required').max(160),
  physicalAddress: z.string().trim().min(3, 'Physical address is required').max(400),
  gpsCoordinates: z.string().trim().max(120).optional().default(''),
  district: z.string().trim().min(1).max(80),
  buildingName: z.string().trim().max(140).optional().default(''),
  floorRoom: z.string().trim().max(120).optional().default(''),
  rackEquipmentRoom: z.string().trim().max(120).optional().default(''),
  powerSources: z.array(z.string().max(80)).max(10).optional().default([]),
  onsiteContact: z.object({
    name: z.string().trim().min(1, 'On-site contact name is required').max(120),
    telephone: z.string().trim().max(60).optional().default(''),
    email: z.string().trim().max(160).optional().default(''),
  }),
  landlordContact: z.object({
    company: z.string().trim().max(140).optional().default(''),
    name: z.string().trim().max(120).optional().default(''),
    telephone: z.string().trim().max(60).optional().default(''),
    email: z.string().trim().max(160).optional().default(''),
  }),
  landlordConsent: z.enum(['obtained', 'pending_survey']),
  landlordAcknowledged: z.boolean(),
  planCode: z.string().trim().min(1).max(40),
  customEnterpriseFee: z.number().min(0).max(5_000_000).optional(),
  customEnterpriseFup: z.string().trim().max(160).optional(),
  transportReturnKm: z.number().min(0).max(5000).optional().default(0),
  installationFee: z.number().min(0).max(500_000).optional().default(0),
  nonStandardWorkFee: z.number().min(0).max(1_000_000).optional().default(0),
  equipmentItems: z
    .array(
      z.object({
        item: z.string().trim().min(1).max(120),
        suppliedAs: z.enum(['Leased (T-Connect)', 'Purchased (Client)']),
        qty: z.number().int().min(0).max(200),
        serialNo: z.string().trim().max(120).optional().default(''),
        clientPrice: z.number().min(0).max(1_000_000),
      })
    )
    .max(20)
    .optional()
    .default([]),
  siteTermType: z
    .string()
    .trim()
    .refine(
      (val) =>
        ['term_6', 'term_12', 'term_24', 'standard_36', 'co_terminus'].includes(val) ||
        /^custom_([1-9]|[1-9]\d|1[01]\d|120)$/.test(val),
      'Invalid contract term selected'
    ),
  coTerminusOrderNo: z.string().trim().max(80).optional().default(''),
  coTerminusEndDate: z.string().trim().max(40).optional().default(''),
  billingMode: z.enum(['consolidated', 'separate']),
  costCentre: z.string().trim().max(100).optional().default(''),
  poNumber: z.string().trim().max(100).optional().default(''),
  specialConditions: z.string().trim().max(2000).optional().default(''),
  clientSignatory: z.object({
    fullName: z.string().trim().min(1, 'Authorised signatory name is required').max(140),
    position: z.string().trim().min(1, 'Position is required').max(120),
    signatureData: z.string().min(20, 'Digital signature is required').max(400_000),
    date: z.string().trim().min(4).max(30),
  }),
});

const installationAcceptSchema = z.object({
  clientSatisfied: z.boolean(),
  clientComments: z.string().trim().max(2000).optional().default(''),
  nameTitle: z.string().trim().min(2, 'Name and title required').max(140),
  signatureData: z.string().min(20, 'Digital signature required').max(400_000),
  date: z.string().trim().min(4).max(30),
});

// ---------------------------------------------------------------------------
// Public Client Auth Routes
// ---------------------------------------------------------------------------

clientRouter.post('/auth/register', authRateLimit(20), async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
    return;
  }

  const emailLower = parsed.data.email.toLowerCase();
  if (emailLower === ADMIN_EMAIL) {
    res.status(403).json({ error: 'This email is reserved for T-Connect staff administration.' });
    return;
  }

  let normalizedPhone: string | null = null;
  if (parsed.data.phone.trim()) {
    normalizedPhone = normalizeLesothoPhone(parsed.data.phone);
    if (!normalizedPhone) {
      res.status(400).json({ error: 'Enter a valid Lesotho phone number (e.g. 5XXXXXXX or +266 5XXXXXXX).' });
      return;
    }
  }

  try {
    const existing = await db
      .select({ id: clientAccounts.id })
      .from(clientAccounts)
      .where(eq(clientAccounts.email, emailLower))
      .limit(1);

    if (existing.length > 0) {
      res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
      return;
    }

    const passwordHash = hashPassword(parsed.data.password);
    const createdRow = await insertReturning(clientAccounts, {
      email: emailLower,
      phoneE164: normalizedPhone,
      firstName: parsed.data.firstName,
      lastName: parsed.data.lastName,
      passwordHash,
    });
    const created = {
      id: createdRow.id,
      email: createdRow.email,
      firstName: createdRow.firstName,
      lastName: createdRow.lastName,
      phoneE164: createdRow.phoneE164,
    };

    const token = issueSessionToken('client', String(created.id), created.email);
    res.status(201).json({ token, user: created });
  } catch (error) {
    console.error('Client register error:', error);
    res.status(500).json({ error: 'Could not create account. Please try again.' });
  }
});

clientRouter.post('/auth/login', authRateLimit(25), async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid login details.' });
    return;
  }

  const identifier = parsed.data.identifier.trim();
  const isEmail = identifier.includes('@');

  if (isEmail && identifier.toLowerCase() === ADMIN_EMAIL) {
    res.status(403).json({ error: 'Staff accounts must sign in at the Admin portal (/admin).' });
    return;
  }

  try {
    let account;
    if (isEmail) {
      const rows = await db
        .select()
        .from(clientAccounts)
        .where(eq(clientAccounts.email, identifier.toLowerCase()))
        .limit(1);
      account = rows[0];
    } else {
      const normalized = normalizeLesothoPhone(identifier);
      if (!normalized) {
        res.status(400).json({ error: 'Enter your email address or a valid Lesotho phone number (e.g. 5XXXXXXX).' });
        return;
      }
      const rows = await db
        .select()
        .from(clientAccounts)
        .where(eq(clientAccounts.phoneE164, normalized))
        .limit(1);
      account = rows[0];
    }

    if (!account || !verifyPassword(parsed.data.password, account.passwordHash)) {
      res.status(401).json({ error: 'Invalid credentials. Please check your details and try again.' });
      return;
    }

    const token = issueSessionToken('client', String(account.id), account.email);
    res.json({
      token,
      user: {
        id: account.id,
        email: account.email,
        firstName: account.firstName,
        lastName: account.lastName,
        phoneE164: account.phoneE164,
      },
    });
  } catch (error) {
    console.error('Client login error:', error);
    res.status(500).json({ error: 'Sign-in failed. Please try again.' });
  }
});

// Public read-only Rate Card so prospective clients can preview plans
clientRouter.get('/rate-card', async (_req, res) => {
  try {
    const rateCard = await getOrCreateRateCard();
    res.json(rateCard);
  } catch (error) {
    console.error('Client rate card error:', error);
    res.status(500).json({ error: 'Unable to load pricing rate card.' });
  }
});

// ---------------------------------------------------------------------------
// Authenticated Client Routes (Strictly Scoped to req.clientUser.id)
// ---------------------------------------------------------------------------

clientRouter.get('/auth/me', requireClientAuth, (req: ClientAuthRequest, res) => {
  res.json({ user: req.clientUser });
});

async function getOrInitClientApplication(clientId: number, clientUser: ClientAuthRequest['clientUser']) {
  const existing = await db
    .select()
    .from(masterApplications)
    .where(eq(masterApplications.clientId, clientId))
    .orderBy(desc(masterApplications.updatedAt))
    .limit(1);

  if (existing.length > 0) {
    const app = existing[0];
    const [sigs, kycs] = await Promise.all([
      db
        .select()
        .from(authorisedSignatories)
        .where(eq(authorisedSignatories.applicationId, app.id))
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
        .where(eq(kycAttachments.applicationId, app.id))
        .orderBy(desc(kycAttachments.uploadedAt)),
    ]);

    return {
      ...app,
      formData: { ...createEmptyPartAFormData(), ...(app.formData as object) },
      signatories: sigs,
      kycAttachments: kycs,
    };
  }

  const initialForm = createEmptyPartAFormData();
  if (clientUser) {
    const fullName = `${clientUser.firstName} ${clientUser.lastName}`.trim();
    initialForm.companyRep.name = fullName;
    initialForm.companyRep.email = clientUser.email;
    initialForm.companyRep.mobile = clientUser.phoneE164 || '';
    initialForm.invoiceEmail = clientUser.email;
    initialForm.declarantFullName = fullName;
  }

  const created = await insertReturning(masterApplications, {
    clientId,
    status: 'draft',
    formData: initialForm,
    termsVersion: '2.0',
  });

  return {
    ...created,
    formData: initialForm,
    signatories: [],
    kycAttachments: [],
  };
}

clientRouter.get('/application', requireClientAuth, async (req: ClientAuthRequest, res) => {
  try {
    const app = await getOrInitClientApplication(req.clientUser!.id, req.clientUser);
    res.json(app);
  } catch (error) {
    console.error('Get client application error:', error);
    res.status(500).json({ error: 'Unable to load your application.' });
  }
});

clientRouter.put('/application/draft', requireClientAuth, async (req: ClientAuthRequest, res) => {
  const parsed = draftSaveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid application draft.' });
    return;
  }

  try {
    const current = await getOrInitClientApplication(req.clientUser!.id, req.clientUser);

    if (current.status === 'approved') {
      res.status(400).json({ error: 'Approved master agreements cannot be overwritten. Add a Site Order or contact T-Connect.' });
      return;
    }

    const mergedForm = { ...current.formData, ...parsed.data.formData };
    await db
      .update(masterApplications)
      .set({
        formData: mergedForm,
        clientInitials:
          parsed.data.clientInitials !== undefined ? parsed.data.clientInitials : current.clientInitials,
        clientSignatureData:
          parsed.data.clientSignatureData !== undefined
            ? parsed.data.clientSignatureData
            : current.clientSignatureData,
        updatedAt: new Date(),
      })
      .where(and(eq(masterApplications.id, current.id), eq(masterApplications.clientId, req.clientUser!.id)));

    if (parsed.data.signatories) {
      await db.delete(authorisedSignatories).where(eq(authorisedSignatories.applicationId, current.id));
      if (parsed.data.signatories.length > 0) {
        await db.insert(authorisedSignatories).values(
          parsed.data.signatories.map((s) => ({
            applicationId: current.id,
            fullName: s.fullName,
            position: s.position,
            email: s.email,
            mobile: s.mobile,
            specimenSignature: s.specimenSignature,
            spendingLimit: s.spendingLimit,
          }))
        );
      }
    }

    const updated = await getOrInitClientApplication(req.clientUser!.id, req.clientUser);
    res.json(updated);
  } catch (error) {
    console.error('Draft save error:', error);
    res.status(500).json({ error: 'Failed to save draft. Please try again.' });
  }
});

clientRouter.post('/application/submit', requireClientAuth, async (req: ClientAuthRequest, res) => {
  const parsed = draftSaveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid submission data.' });
    return;
  }

  try {
    const current = await getOrInitClientApplication(req.clientUser!.id, req.clientUser);
    const mergedForm = { ...current.formData, ...parsed.data.formData } as Record<string, unknown>;

    const registeredName = String(mergedForm.registeredName || '').trim();
    const declarantFullName = String(mergedForm.declarantFullName || '').trim();
    const agreedToMasterTerms = Boolean(mergedForm.agreedToMasterTerms);
    const agreedToCreditCheck = Boolean(mergedForm.agreedToCreditCheck);
    const signature = parsed.data.clientSignatureData ?? current.clientSignatureData;
    const initials = parsed.data.clientInitials ?? current.clientInitials;

    if (!registeredName) {
      res.status(400).json({ error: 'Registered company name (A1) is required before submitting.' });
      return;
    }
    if (!declarantFullName) {
      res.status(400).json({ error: 'Signatory full name (A8) is required before submitting.' });
      return;
    }
    if (!agreedToMasterTerms || !agreedToCreditCheck) {
      res.status(400).json({ error: 'You must accept the Master Terms & Conditions and credit verification consent.' });
      return;
    }
    if (!signature || signature.length < 20) {
      res.status(400).json({ error: 'Please sign the agreement using the Signature Studio before submitting.' });
      return;
    }

    const accountNumber =
      current.accountNumber ||
      (String(mergedForm.existingAccount) === 'yes' && String(mergedForm.existingAccountNumber || '').trim()
        ? String(mergedForm.existingAccountNumber).trim()
        : `TC-${new Date().getFullYear()}-${String(current.id).padStart(4, '0')}`);

    const termsSnapshot = buildTermsSnapshotText();
    const now = new Date();

    await db
      .update(masterApplications)
      .set({
        accountNumber,
        status: 'pending',
        formData: mergedForm,
        clientInitials: initials,
        clientSignatureData: signature,
        clientSignedAt: now,
        termsSnapshot,
        termsVersion: '2.0',
        submittedAt: now,
        updatedAt: now,
      })
      .where(and(eq(masterApplications.id, current.id), eq(masterApplications.clientId, req.clientUser!.id)));

    if (parsed.data.signatories) {
      await db.delete(authorisedSignatories).where(eq(authorisedSignatories.applicationId, current.id));
      if (parsed.data.signatories.length > 0) {
        await db.insert(authorisedSignatories).values(
          parsed.data.signatories.map((s) => ({
            applicationId: current.id,
            fullName: s.fullName,
            position: s.position,
            email: s.email,
            mobile: s.mobile,
            specimenSignature: s.specimenSignature,
            spendingLimit: s.spendingLimit,
          }))
        );
      }
    }

    // Gather KYC upload count & contact details for staff + client notifications
    const kycRows = await db
      .select({ id: kycAttachments.id })
      .from(kycAttachments)
      .where(eq(kycAttachments.applicationId, current.id));
    const kycCount = kycRows.length;

    const appUrl = getPublicAppUrl();
    const adminUrl = `${appUrl}/admin`;
    const primaryContactPhone =
      String(mergedForm.primaryContactPhone || '').trim() || req.clientUser!.phoneE164 || 'Not provided';
    const primaryContactEmail = String(mergedForm.primaryContactEmail || '').trim();
    const submittedDateDisplay = now.toISOString().split('T')[0];

    const staffSubject = `New Master Subscriber Application — ${registeredName} (${accountNumber})`;
    const staffTextBody = [
      `A new T-Connect Master Subscriber Agreement (Part A) has been signed and submitted.`,
      '',
      `Client: ${registeredName}`,
      `Account No: ${accountNumber}`,
      `Signatory: ${declarantFullName}`,
      `Email: ${req.clientUser!.email}`,
      `Phone: ${primaryContactPhone}`,
      `KYC Files Uploaded: ${kycCount}`,
      `Date: ${submittedDateDisplay}`,
      '',
      `Review & countersign: ${adminUrl}`,
    ].join('\n');

    const staffHtmlBody = buildTConnectEmailHtml({
      eyebrow: 'Staff Operations Alert',
      title: 'New Master Subscriber Application',
      intro:
        'A client has digitally signed and submitted Part A of the T-Connect Master Subscriber Agreement v2.0. Review their KYC attachments and countersign in the Staff Portal.',
      rows: [
        { label: 'Registered Name', value: registeredName, strong: true },
        { label: 'Account Reference', value: accountNumber, mono: true, strong: true },
        { label: 'Authorised Signatory', value: declarantFullName },
        { label: 'Account Email', value: req.clientUser!.email },
        { label: 'Contact Phone', value: primaryContactPhone, mono: true },
        { label: 'KYC Uploads Attached', value: `${kycCount} file${kycCount === 1 ? '' : 's'}` },
        { label: 'Submitted Date', value: submittedDateDisplay, mono: true },
      ],
      ctaLabel: 'Open Staff Portal',
      ctaUrl: adminUrl,
    });

    const clientGreetingName =
      req.clientUser!.firstName || declarantFullName.split(/\s+/)[0] || 'Valued Client';
    const clientRecipients = [req.clientUser!.email, ...(primaryContactEmail ? [primaryContactEmail] : [])];
    const clientSubject = `Application Received — ${accountNumber} (${registeredName})`;
    const clientTextBody = [
      `Dear ${clientGreetingName},`,
      '',
      `Thank you for submitting your T-Connect Business Internet Master Subscriber Application for ${registeredName}.`,
      '',
      `Account Reference: ${accountNumber}`,
      `Company: ${registeredName}`,
      `Signatory: ${declarantFullName}`,
      `KYC Documents Attached: ${kycCount}`,
      `Date Submitted: ${submittedDateDisplay}`,
      '',
      `What Happens Next:`,
      `1. Our compliance and onboarding team will review your application and KYC documents.`,
      `2. Once approved and countersigned by T-Connect, you will receive an email confirmation and can download your signed Master Agreement from the portal.`,
      `3. You can also submit Annexure A Site Orders for your branches directly from the portal.`,
      '',
      `Open Client Portal: ${appUrl}`,
    ].join('\n');

    const clientHtmlBody = buildTConnectEmailHtml({
      eyebrow: 'Application Received',
      title: `We've received your application`,
      intro: `Dear ${clientGreetingName}, thank you for submitting your T-Connect Business Internet Master Subscriber Application for ${registeredName}. Your reference details are below.`,
      rows: [
        { label: 'Account Reference', value: accountNumber, mono: true, strong: true },
        { label: 'Registered Entity', value: registeredName, strong: true },
        { label: 'Authorised Signatory', value: declarantFullName },
        { label: 'KYC Documents Attached', value: `${kycCount} file${kycCount === 1 ? '' : 's'}` },
        { label: 'Date Submitted', value: submittedDateDisplay, mono: true },
      ],
      nextSteps: [
        'Our onboarding team will review your company details and uploaded KYC documents.',
        'Once approved and countersigned by T-Connect, we will email you so you can download your executed Master Agreement.',
        'You may submit Annexure A Site Orders for each office or branch directly inside the Client Portal.',
      ],
      ctaLabel: 'Open Client Portal',
      ctaUrl: appUrl,
      footnote: 'Need assistance? Reply to this email or contact connect@tconnect.africa.',
    });

    await Promise.all([
      dispatchNotificationEmail({
        eventType: 'account_application_submitted',
        subject: staffSubject,
        textBody: staffTextBody,
        htmlBody: staffHtmlBody,
        referenceId: accountNumber,
      }),
      dispatchClientConfirmationEmail({
        eventType: 'client_application_confirmation',
        to: clientRecipients,
        subject: clientSubject,
        textBody: clientTextBody,
        htmlBody: clientHtmlBody,
        referenceId: accountNumber,
      }),
    ]);

    const updated = await getOrInitClientApplication(req.clientUser!.id, req.clientUser);
    res.json(updated);
  } catch (error) {
    console.error('Submit application error:', error);
    res.status(500).json({ error: 'Unable to submit application. Please try again.' });
  }
});

// KYC Document Uploads (Strictly owned by client's application)
clientRouter.post('/application/kyc', requireClientAuth, async (req: ClientAuthRequest, res) => {
  const parsed = kycUploadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid KYC document upload.' });
    return;
  }

  try {
    const current = await getOrInitClientApplication(req.clientUser!.id, req.clientUser);
    const rawBase64 = parsed.data.contentBase64.replace(/^data:[^;]+;base64,/, '');
    const buf = Buffer.from(rawBase64, 'base64');
    if (buf.byteLength > 8 * 1024 * 1024) {
      res.status(400).json({ error: 'File exceeds the 8 MB maximum size limit.' });
      return;
    }

    const insertedRow = await insertReturning(kycAttachments, {
      applicationId: current.id,
      documentType: parsed.data.documentType,
      fileName: parsed.data.fileName.replace(/[^\w.\-() ]+/g, '_'),
      mimeType: parsed.data.mimeType,
      byteSize: buf.byteLength,
      contentBase64: rawBase64,
    });

    res.status(201).json({
      id: insertedRow.id,
      documentType: insertedRow.documentType,
      fileName: insertedRow.fileName,
      mimeType: insertedRow.mimeType,
      byteSize: insertedRow.byteSize,
      uploadedAt: insertedRow.uploadedAt,
    });
  } catch (error) {
    console.error('KYC upload error:', error);
    res.status(500).json({ error: 'Failed to upload KYC document.' });
  }
});

clientRouter.get('/application/kyc/:id/download', requireClientAuth, async (req: ClientAuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid file identifier.' });
    return;
  }

  try {
    const [row] = await db
      .select({
        attachment: kycAttachments,
        clientId: masterApplications.clientId,
      })
      .from(kycAttachments)
      .innerJoin(masterApplications, eq(kycAttachments.applicationId, masterApplications.id))
      .where(eq(kycAttachments.id, id))
      .limit(1);

    if (!row || row.clientId !== req.clientUser!.id) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }

    const buf = Buffer.from(row.attachment.contentBase64, 'base64');
    res.setHeader('Content-Type', row.attachment.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${row.attachment.fileName.replace(/"/g, '')}"`);
    res.send(buf);
  } catch (error) {
    console.error('KYC download error:', error);
    res.status(500).json({ error: 'Unable to retrieve document.' });
  }
});

clientRouter.delete('/application/kyc/:id', requireClientAuth, async (req: ClientAuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid file identifier.' });
    return;
  }

  try {
    const [row] = await db
      .select({ id: kycAttachments.id, clientId: masterApplications.clientId })
      .from(kycAttachments)
      .innerJoin(masterApplications, eq(kycAttachments.applicationId, masterApplications.id))
      .where(eq(kycAttachments.id, id))
      .limit(1);

    if (!row || row.clientId !== req.clientUser!.id) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }

    await db.delete(kycAttachments).where(eq(kycAttachments.id, id));
    res.json({ deleted: true });
  } catch (error) {
    console.error('KYC delete error:', error);
    res.status(500).json({ error: 'Failed to remove document.' });
  }
});

// ---------------------------------------------------------------------------
// Annexure A — Client Site Orders & Schedule 3 View
// ---------------------------------------------------------------------------

clientRouter.get('/site-orders', requireClientAuth, async (req: ClientAuthRequest, res) => {
  try {
    const current = await getOrInitClientApplication(req.clientUser!.id, req.clientUser);
    const orders = await db
      .select()
      .from(siteOrders)
      .where(eq(siteOrders.applicationId, current.id))
      .orderBy(desc(siteOrders.createdAt));

    const reports = await db
      .select({ siteOrderId: installationReports.siteOrderId, status: installationReports.status })
      .from(installationReports);
    const reportMap = new Map(reports.map((r) => [r.siteOrderId, r.status]));

    res.json(
      orders.map((o) => ({
        ...o,
        hasInstallationReport: reportMap.has(o.id),
      }))
    );
  } catch (error) {
    console.error('Get client site orders error:', error);
    res.status(500).json({ error: 'Unable to load your Site Orders.' });
  }
});

clientRouter.post('/site-orders', requireClientAuth, async (req: ClientAuthRequest, res) => {
  const parsed = siteOrderCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid Site Order data.' });
    return;
  }
  if (!parsed.data.landlordAcknowledged) {
    res.status(400).json({ error: 'You must acknowledge Section 3 (Landlord & Hardware property ownership).' });
    return;
  }

  try {
    const current = await getOrInitClientApplication(req.clientUser!.id, req.clientUser);
    const rateCard = await getOrCreateRateCard();
    const existingOrders = await db
      .select({ id: siteOrders.id, status: siteOrders.status })
      .from(siteOrders)
      .where(eq(siteOrders.applicationId, current.id));

    const activeCountAfterAdd =
      existingOrders.filter((o) => o.status !== 'ended').length + 1;

    const selectedPlan = rateCard.plans.find((p) => p.code === parsed.data.planCode);
    if (!selectedPlan) {
      res.status(400).json({ error: 'Selected plan is not in the active Rate Card.' });
      return;
    }

    const baseMonthly = selectedPlan.isCustom
      ? Number(parsed.data.customEnterpriseFee || 0)
      : Number(selectedPlan.monthlyFeeExclVat);
    const fairUsage = selectedPlan.isCustom
      ? parsed.data.customEnterpriseFup?.trim() || selectedPlan.fairUsageThreshold
      : selectedPlan.fairUsageThreshold;

    const tier = calculateVolumeTier(activeCountAfterAdd, rateCard.volumeTiers);
    const discountedMonthly = Number((baseMonthly * (1 - tier.discountPct / 100)).toFixed(2));
    const transportRate = Number(rateCard.adHocCharges.transportPerKmReturn || 8);
    const transportFee = Number((parsed.data.transportReturnKm * transportRate).toFixed(2));

    const clientEquipmentTotal = parsed.data.equipmentItems
      .filter((item) => item.suppliedAs === 'Purchased (Client)')
      .reduce((sum, item) => sum + item.qty * item.clientPrice, 0);

    const totalInitialInvoice = Number(
      (
        discountedMonthly +
        parsed.data.installationFee +
        transportFee +
        clientEquipmentTotal +
        parsed.data.nonStandardWorkFee
      ).toFixed(2)
    );

    const shortCode = crypto.randomBytes(2).toString('hex').toUpperCase();
    const siteOrderNo = `SO-${new Date().getFullYear()}-${String(existingOrders.length + 1).padStart(2, '0')}-${shortCode}`;

    const created = await insertReturning(siteOrders, {
      applicationId: current.id,
      siteOrderNo,
      status: 'pending_installation',
      siteName: parsed.data.siteName,
      physicalAddress: parsed.data.physicalAddress,
      gpsCoordinates: parsed.data.gpsCoordinates,
      district: parsed.data.district,
      buildingName: parsed.data.buildingName,
      floorRoom: parsed.data.floorRoom,
      rackEquipmentRoom: parsed.data.rackEquipmentRoom,
      powerSources: parsed.data.powerSources,
      onsiteContact: parsed.data.onsiteContact,
      landlordContact: parsed.data.landlordContact,
      landlordConsent: parsed.data.landlordConsent,
      landlordAcknowledged: parsed.data.landlordAcknowledged,
      planCode: selectedPlan.code,
      fairUsageThreshold: fairUsage,
      monthlyFeeExclVat: baseMonthly.toFixed(2),
      volumeTierLabel: `${tier.label} (${tier.discountPct}%)`,
      volumeDiscountPct: tier.discountPct.toFixed(2),
      discountedMonthlyFee: discountedMonthly.toFixed(2),
      installationFee: parsed.data.installationFee.toFixed(2),
      transportReturnKm: parsed.data.transportReturnKm.toFixed(2),
      transportFee: transportFee.toFixed(2),
      clientEquipmentTotal: clientEquipmentTotal.toFixed(2),
      nonStandardWorkFee: parsed.data.nonStandardWorkFee.toFixed(2),
      totalInitialInvoice: totalInitialInvoice.toFixed(2),
      equipmentItems: parsed.data.equipmentItems,
      siteTermType: parsed.data.siteTermType,
      coTerminusOrderNo: parsed.data.coTerminusOrderNo,
      coTerminusEndDate: parsed.data.coTerminusEndDate,
      billingMode: parsed.data.billingMode,
      costCentre: parsed.data.costCentre,
      poNumber: parsed.data.poNumber,
      specialConditions: parsed.data.specialConditions,
      clientSignatory: parsed.data.clientSignatory,
    });

    const appFormData = current.formData as Record<string, unknown>;
    const companyName = String(appFormData.registeredName || '').trim() || req.clientUser!.email;
    const onsiteContact = (parsed.data.onsiteContact || {}) as { phone?: string; email?: string };
    const clientPhone =
      String(onsiteContact.phone || '').trim() ||
      String(appFormData.primaryContactPhone || '').trim() ||
      req.clientUser!.phoneE164 ||
      'Not provided';
    const siteContactEmail = String(onsiteContact.email || '').trim();
    const appUrl = getPublicAppUrl();
    const adminUrl = `${appUrl}/admin`;
    const planLabel = `${selectedPlan.name} (${selectedPlan.code})`;
    const monthlyVat = calculateVatBreakdown(discountedMonthly);
    const initialVat = calculateVatBreakdown(totalInitialInvoice);
    const contractTermDisplay = formatContractTermLabel(parsed.data.siteTermType);
    const monthlyRateDisplay = selectedPlan.isCustom
      ? 'Custom quote (per Site Order)'
      : `${formatMaloti(monthlyVat.inclVat)} / month incl. 15% VAT (${formatMaloti(discountedMonthly)} excl. VAT${
          tier.discountPct > 0 ? ` · ${tier.discountPct}% multi-site discount` : ''
        })`;

    const staffOrderSubject = `New Site Order ${siteOrderNo} — ${parsed.data.siteName} (${companyName})`;
    const staffOrderText = [
      `A new Annexure A Site Order Form has been signed and submitted.`,
      '',
      `Site Order No: ${siteOrderNo}`,
      `Client: ${companyName}`,
      `Site Name: ${parsed.data.siteName}`,
      `District: ${parsed.data.district}`,
      `Address: ${parsed.data.physicalAddress || 'Not specified'}`,
      `Plan: ${planLabel}`,
      `Contract Term: ${contractTermDisplay}`,
      `Monthly Rate: ${monthlyRateDisplay}`,
      `Initial Invoice Estimate (incl. 15% VAT): ${formatMaloti(initialVat.inclVat)}`,
      `Contact Phone: ${clientPhone}`,
      `Signed by: ${parsed.data.clientSignatory.fullName} (${parsed.data.clientSignatory.position})`,
      '',
      `Open Staff Portal: ${adminUrl}`,
    ].join('\n');

    const staffOrderHtml = buildTConnectEmailHtml({
      eyebrow: 'Staff Operations Alert',
      title: `New Site Order — ${siteOrderNo}`,
      intro:
        'A client has signed and submitted a new Annexure A Site Order Form under the Master Subscriber Agreement v2.0.',
      rows: [
        { label: 'Site Order No', value: siteOrderNo, mono: true, strong: true },
        { label: 'Client Entity', value: companyName, strong: true },
        { label: 'Site Name & District', value: `${parsed.data.siteName} (${parsed.data.district})` },
        { label: 'Physical Address', value: parsed.data.physicalAddress || 'Not specified' },
        { label: 'Selected Plan', value: planLabel },
        { label: 'Contract Term', value: contractTermDisplay },
        { label: 'Monthly Fee', value: monthlyRateDisplay },
        { label: 'Initial Invoice (Incl. 15% VAT)', value: formatMaloti(initialVat.inclVat), mono: true, strong: true },
        { label: 'Site / Client Phone', value: clientPhone, mono: true },
        {
          label: 'Signed By',
          value: `${parsed.data.clientSignatory.fullName} (${parsed.data.clientSignatory.position})`,
        },
      ],
      ctaLabel: 'Open Staff Portal',
      ctaUrl: adminUrl,
    });

    const clientGreetingName =
      req.clientUser!.firstName || parsed.data.clientSignatory.fullName.split(/\s+/)[0] || 'Valued Client';
    const orderClientRecipients = [
      req.clientUser!.email,
      ...(siteContactEmail ? [siteContactEmail] : []),
    ];
    const clientOrderSubject = `Site Order Confirmed — ${siteOrderNo} (${parsed.data.siteName})`;
    const clientOrderText = [
      `Dear ${clientGreetingName},`,
      '',
      `Your Annexure A Site Order for ${parsed.data.siteName} has been received by T-Connect.`,
      '',
      `Site Order No: ${siteOrderNo}`,
      `Client: ${companyName}`,
      `Site: ${parsed.data.siteName} (${parsed.data.district})`,
      `Plan: ${planLabel}`,
      `Contract Term: ${contractTermDisplay}`,
      `Monthly Rate: ${monthlyRateDisplay}`,
      `Initial Invoice Estimate (incl. 15% VAT): ${formatMaloti(initialVat.inclVat)}`,
      '',
      `What Happens Next:`,
      `1. Our operations team will review your site requirements and confirm hardware availability.`,
      `2. We will contact you to schedule installation at ${parsed.data.siteName}.`,
      `3. After installation, you will receive a Schedule 4 Handover Report in the portal for digital sign-off.`,
      '',
      `Track your sites in the Client Portal: ${appUrl}`,
    ].join('\n');

    const clientOrderHtml = buildTConnectEmailHtml({
      eyebrow: 'Site Order Confirmed',
      title: `Site Order Received — ${siteOrderNo}`,
      intro: `Dear ${clientGreetingName}, thank you for submitting your Annexure A Site Order for ${parsed.data.siteName}. Here is a summary for your records.`,
      rows: [
        { label: 'Site Order No', value: siteOrderNo, mono: true, strong: true },
        { label: 'Client Entity', value: companyName, strong: true },
        { label: 'Site Name & District', value: `${parsed.data.siteName} (${parsed.data.district})` },
        { label: 'Selected Plan', value: planLabel },
        { label: 'Contract Term', value: contractTermDisplay },
        { label: 'Monthly Fee', value: monthlyRateDisplay },
        { label: 'Initial Invoice (Incl. 15% VAT)', value: formatMaloti(initialVat.inclVat), mono: true, strong: true },
      ],
      nextSteps: [
        'Our provisioning team will review your site details and confirm equipment allocation.',
        `Our installations team will reach out to schedule on-site deployment at ${parsed.data.siteName}.`,
        'Once installed, your Schedule 4 Handover Report will be available in the portal for sign-off.',
      ],
      ctaLabel: 'View Site Register',
      ctaUrl: `${appUrl}/portal/register`,
      footnote: 'Questions about your installation? Reply to this email or contact connect@tconnect.africa.',
    });

    await Promise.all([
      dispatchNotificationEmail({
        eventType: 'site_order_submitted',
        subject: staffOrderSubject,
        textBody: staffOrderText,
        htmlBody: staffOrderHtml,
        referenceId: siteOrderNo,
      }),
      dispatchClientConfirmationEmail({
        eventType: 'client_site_order_confirmation',
        to: orderClientRecipients,
        subject: clientOrderSubject,
        textBody: clientOrderText,
        htmlBody: clientOrderHtml,
        referenceId: siteOrderNo,
      }),
    ]);

    res.status(201).json(created);
  } catch (error) {
    console.error('Create site order error:', error);
    res.status(500).json({ error: 'Unable to submit Site Order. Please try again.' });
  }
});

// ---------------------------------------------------------------------------
// Schedule 4 — Client Handover & Installation Acceptance Reports
// ---------------------------------------------------------------------------

clientRouter.get('/installation-reports', requireClientAuth, async (req: ClientAuthRequest, res) => {
  try {
    const current = await getOrInitClientApplication(req.clientUser!.id, req.clientUser);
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
      })
      .from(installationReports)
      .innerJoin(siteOrders, eq(installationReports.siteOrderId, siteOrders.id))
      .where(eq(siteOrders.applicationId, current.id))
      .orderBy(desc(installationReports.updatedAt));

    const results = await Promise.all(
      rows
        .filter((r) => r.report.status !== 'draft')
        .map(async (r) => {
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
            photos,
          };
        })
    );

    res.json(results);
  } catch (error) {
    console.error('Client installation reports error:', error);
    res.status(500).json({ error: 'Unable to load installation reports.' });
  }
});

clientRouter.post('/installation-reports/:id/accept', requireClientAuth, async (req: ClientAuthRequest, res) => {
  const reportId = Number(req.params.id);
  if (!Number.isInteger(reportId) || reportId <= 0) {
    res.status(400).json({ error: 'Invalid report identifier.' });
    return;
  }

  const parsed = installationAcceptSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid handover sign-off.' });
    return;
  }

  try {
    const [row] = await db
      .select({
        report: installationReports,
        siteOrderNo: siteOrders.siteOrderNo,
        siteName: siteOrders.siteName,
        clientId: masterApplications.clientId,
      })
      .from(installationReports)
      .innerJoin(siteOrders, eq(installationReports.siteOrderId, siteOrders.id))
      .innerJoin(masterApplications, eq(siteOrders.applicationId, masterApplications.id))
      .where(eq(installationReports.id, reportId))
      .limit(1);

    if (!row || row.clientId !== req.clientUser!.id) {
      res.status(404).json({ error: 'Installation report not found.' });
      return;
    }

    const [updated] = await updateReturning(
      installationReports,
      {
        status: 'accepted',
        clientSatisfied: parsed.data.clientSatisfied,
        clientComments: parsed.data.clientComments,
        clientSignoff: {
          nameTitle: parsed.data.nameTitle,
          signatureData: parsed.data.signatureData,
          date: parsed.data.date,
        },
        updatedAt: new Date(),
      },
      eq(installationReports.id, reportId)
    );

    const adminUrl = `${getPublicAppUrl()}/admin`;
    await dispatchNotificationEmail({
      eventType: 'installation_report_accepted',
      subject: `Schedule 4 Handover Signed — ${row.siteName} (${row.siteOrderNo})`,
      textBody: [
        `The Client Representative has digitally signed the Schedule 4 Installation & Acceptance Report.`,
        '',
        `Site Order: ${row.siteOrderNo}`,
        `Site Name: ${row.siteName}`,
        `Client Satisfied: ${parsed.data.clientSatisfied ? 'Yes' : 'No'}`,
        `Signed by: ${parsed.data.nameTitle} on ${parsed.data.date}`,
        parsed.data.clientComments ? `Comments: ${parsed.data.clientComments}` : '',
        '',
        `Open Staff Portal: ${adminUrl}`,
      ]
        .filter(Boolean)
        .join('\n'),
      htmlBody: buildTConnectEmailHtml({
        eyebrow: 'Staff Operations Alert',
        title: `Schedule 4 Handover Signed`,
        intro: `The Client Representative has digitally counter-signed the Installation & Acceptance Report for ${row.siteName}.`,
        rows: [
          { label: 'Site Order No', value: row.siteOrderNo, mono: true, strong: true },
          { label: 'Site Name', value: row.siteName, strong: true },
          { label: 'Client Representative', value: parsed.data.nameTitle },
          { label: 'Signed Date', value: parsed.data.date, mono: true },
          { label: 'Client Satisfied', value: parsed.data.clientSatisfied ? 'Yes' : 'No', strong: true },
          ...(parsed.data.clientComments
            ? [{ label: 'Client Comments', value: parsed.data.clientComments }]
            : []),
        ],
        ctaLabel: 'Open Staff Portal',
        ctaUrl: adminUrl,
      }),
      referenceId: row.siteOrderNo,
    });

    res.json(updated);
  } catch (error) {
    console.error('Accept installation report error:', error);
    res.status(500).json({ error: 'Failed to sign installation report.' });
  }
});

clientRouter.get('/installation-photos/:photoId', requireClientAuth, async (req: ClientAuthRequest, res) => {
  const photoId = Number(req.params.photoId);
  if (!Number.isInteger(photoId) || photoId <= 0) {
    res.status(400).json({ error: 'Invalid photo ID.' });
    return;
  }

  try {
    const [row] = await db
      .select({
        photo: installationPhotos,
        clientId: masterApplications.clientId,
      })
      .from(installationPhotos)
      .innerJoin(installationReports, eq(installationPhotos.reportId, installationReports.id))
      .innerJoin(siteOrders, eq(installationReports.siteOrderId, siteOrders.id))
      .innerJoin(masterApplications, eq(siteOrders.applicationId, masterApplications.id))
      .where(eq(installationPhotos.id, photoId))
      .limit(1);

    if (!row || row.clientId !== req.clientUser!.id) {
      res.status(404).json({ error: 'Photo not found.' });
      return;
    }

    const buf = Buffer.from(row.photo.contentBase64, 'base64');
    const disposition = req.query.download === '1' ? 'attachment' : 'inline';
    res.setHeader('Content-Type', row.photo.mimeType);
    res.setHeader('Content-Disposition', `${disposition}; filename="${row.photo.fileName.replace(/"/g, '')}"`);
    res.send(buf);
  } catch (error) {
    console.error('Client photo fetch error:', error);
    res.status(500).json({ error: 'Unable to load installation photo.' });
  }
});
