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
  calculateVolumeTier,
  formatMaloti,
  normalizeLesothoPhone,
} from '../../shared/agreementContent.ts';
import { createEmptyPartAFormData } from '../../shared/types.ts';
import { adminFirebaseAuth } from '../../lib/firebase-admin.ts';
import { dispatchNotificationEmail, escapeHtml } from '../mailer.ts';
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
  powerSources: z.array(z.string().max(40)).max(10).optional().default([]),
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
  siteTermType: z.enum(['standard_36', 'co_terminus']),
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

const googleAuthSchema = z.object({
  idToken: z.string().min(20, 'Valid Google ID token is required').max(16_000),
});

clientRouter.post('/auth/google', authRateLimit(25), async (req, res) => {
  const parsed = googleAuthSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid Google sign-in token.' });
    return;
  }

  try {
    const decoded = await adminFirebaseAuth.verifyIdToken(parsed.data.idToken);
    if (!decoded.email) {
      res.status(401).json({ error: 'Your Google account must have a verified email address.' });
      return;
    }

    const emailLower = decoded.email.toLowerCase();
    if (emailLower === ADMIN_EMAIL) {
      res.status(403).json({ error: 'Staff accounts must sign in at the Admin portal (/admin).' });
      return;
    }

    const nameParts = (decoded.name || '').trim().split(/\s+/).filter(Boolean);
    const firstName = nameParts[0] || '';
    const lastName = nameParts.slice(1).join(' ');

    const existingRows = await db
      .select()
      .from(clientAccounts)
      .where(eq(clientAccounts.email, emailLower))
      .limit(1);

    let accountRow;
    if (existingRows.length > 0) {
      const updatedRows = await updateReturning(
        clientAccounts,
        {
          uid: decoded.uid,
          firstName: existingRows[0].firstName || firstName,
          lastName: existingRows[0].lastName || lastName,
          updatedAt: new Date(),
        },
        eq(clientAccounts.id, existingRows[0].id)
      );
      accountRow = updatedRows[0] ?? existingRows[0];
    } else {
      accountRow = await insertReturning(clientAccounts, {
        uid: decoded.uid,
        email: emailLower,
        firstName,
        lastName,
      });
    }

    const token = issueSessionToken('client', String(accountRow.id), accountRow.email);
    res.json({
      token,
      user: {
        id: accountRow.id,
        email: accountRow.email,
        firstName: accountRow.firstName,
        lastName: accountRow.lastName,
        phoneE164: accountRow.phoneE164,
      },
    });
  } catch (error) {
    console.error('Google Sign-In verification error:', error);
    res.status(401).json({
      error: 'Google Sign-In verification failed. Please try again or sign in with email and password.',
    });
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

    // Dispatch email notification to configured T-Connect recipients
    const subject = `New Master Subscriber Application — ${registeredName} (${accountNumber})`;
    const textBody = [
      `A new T-Connect Master Subscriber Agreement (Part A) has been signed and submitted.`,
      '',
      `Client: ${registeredName}`,
      `Account No: ${accountNumber}`,
      `Signatory: ${declarantFullName}`,
      `Submitted by: ${req.clientUser!.email}`,
      `Date: ${now.toISOString()}`,
      '',
      `Log in to the T-Connect Admin Portal (/admin) to review KYC documents and countersign.`,
    ].join('\n');
    const htmlBody = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, sans-serif; color: #1d1d1f; max-width: 600px;">
        <h2 style="margin: 0 0 12px;">New Master Subscriber Application</h2>
        <p style="color: #6e6e73; margin: 0 0 16px;">A client has digitally signed and submitted Part A of the T-Connect Master Subscriber Agreement v2.0.</p>
        <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
          <tr><td style="padding: 8px 0; color: #6e6e73;">Registered Name</td><td style="padding: 8px 0; font-weight: 600;">${escapeHtml(registeredName)}</td></tr>
          <tr><td style="padding: 8px 0; color: #6e6e73;">Account Reference</td><td style="padding: 8px 0; font-family: monospace;">${escapeHtml(accountNumber)}</td></tr>
          <tr><td style="padding: 8px 0; color: #6e6e73;">Signatory</td><td style="padding: 8px 0;">${escapeHtml(declarantFullName)}</td></tr>
          <tr><td style="padding: 8px 0; color: #6e6e73;">Account Email</td><td style="padding: 8px 0;">${escapeHtml(req.clientUser!.email)}</td></tr>
        </table>
      </div>
    `;

    await dispatchNotificationEmail({
      eventType: 'account_application_submitted',
      subject,
      textBody,
      htmlBody,
      referenceId: accountNumber,
    });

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

    const companyName =
      String((current.formData as Record<string, unknown>).registeredName || '').trim() || req.clientUser!.email;

    await dispatchNotificationEmail({
      eventType: 'site_order_submitted',
      subject: `New Site Order ${siteOrderNo} — ${parsed.data.siteName} (${companyName})`,
      textBody: [
        `A new Annexure A Site Order Form has been signed and submitted.`,
        '',
        `Site Order No: ${siteOrderNo}`,
        `Client: ${companyName}`,
        `Site Name: ${parsed.data.siteName}`,
        `District: ${parsed.data.district}`,
        `Plan: ${selectedPlan.code} (${formatMaloti(discountedMonthly)}/mo excl. VAT)`,
        `Initial Invoice Estimate: ${formatMaloti(totalInitialInvoice)}`,
        `Signed by: ${parsed.data.clientSignatory.fullName} (${parsed.data.clientSignatory.position})`,
      ].join('\n'),
      htmlBody: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, sans-serif; color: #1d1d1f; max-width: 600px;">
          <h2 style="margin: 0 0 12px;">New Site Order Submitted</h2>
          <p style="color: #6e6e73; margin: 0 0 16px;">Annexure A — Site Order Form concluded under the Master Subscriber Agreement v2.0.</p>
          <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
            <tr><td style="padding: 8px 0; color: #6e6e73;">Site Order No</td><td style="padding: 8px 0; font-family: monospace; font-weight: 600;">${escapeHtml(siteOrderNo)}</td></tr>
            <tr><td style="padding: 8px 0; color: #6e6e73;">Client</td><td style="padding: 8px 0;">${escapeHtml(companyName)}</td></tr>
            <tr><td style="padding: 8px 0; color: #6e6e73;">Site</td><td style="padding: 8px 0;">${escapeHtml(parsed.data.siteName)} (${escapeHtml(parsed.data.district)})</td></tr>
            <tr><td style="padding: 8px 0; color: #6e6e73;">Plan & Monthly Fee</td><td style="padding: 8px 0;">${escapeHtml(selectedPlan.code)} · ${escapeHtml(formatMaloti(discountedMonthly))} excl. VAT</td></tr>
            <tr><td style="padding: 8px 0; color: #6e6e73;">Initial Invoice</td><td style="padding: 8px 0; font-family: monospace;">${escapeHtml(formatMaloti(totalInitialInvoice))}</td></tr>
          </table>
        </div>
      `,
      referenceId: siteOrderNo,
    });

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
        physicalAddress: siteOrders.physicalAddress,
        gpsCoordinates: siteOrders.gpsCoordinates,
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
            physicalAddress: r.physicalAddress,
            gpsCoordinates: r.gpsCoordinates,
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
      ]
        .filter(Boolean)
        .join('\n'),
      htmlBody: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, sans-serif; color: #1d1d1f; max-width: 600px;">
          <h2 style="margin: 0 0 12px;">Schedule 4 Handover Signed</h2>
          <p style="color: #6e6e73;">Site <strong>${escapeHtml(row.siteName)}</strong> (${escapeHtml(row.siteOrderNo)}) has been signed by ${escapeHtml(parsed.data.nameTitle)}.</p>
          <p>Satisfied with installation: <strong>${parsed.data.clientSatisfied ? 'Yes' : 'No'}</strong></p>
          ${parsed.data.clientComments ? `<p>Comments: ${escapeHtml(parsed.data.clientComments)}</p>` : ''}
        </div>
      `,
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
    res.setHeader('Content-Type', row.photo.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${row.photo.fileName.replace(/"/g, '')}"`);
    res.send(buf);
  } catch (error) {
    console.error('Client photo fetch error:', error);
    res.status(500).json({ error: 'Unable to load installation photo.' });
  }
});
