import nodemailer from 'nodemailer';
import { db, insertReturning } from '../db/index.ts';
import { notificationLogs, notificationSettings } from '../db/schema.ts';
import { TCONNECT_ENTITY } from '../shared/agreementContent.ts';

export type NotificationEventType =
  | 'account_application_submitted'
  | 'site_order_submitted'
  | 'installation_report_accepted'
  | 'client_application_confirmation'
  | 'client_site_order_confirmation'
  | 'client_application_approved'
  | 'client_site_activated'
  | 'client_handover_ready'
  | 'test_notification';

export type EmailProviderType = 'microsoft_graph' | 'smtp' | 'resend' | 'log_only';
export type WhatsAppProviderType = 'whatsapp_cloud' | 'twilio_whatsapp' | 'not_configured';

const WHATSAPP_PREFIX = 'whatsapp:';

export function getPublicAppUrl(): string {
  const configured = process.env.PUBLIC_APP_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  return 'https://subscribe.tconnect.co.ls';
}

export function getActiveEmailProvider(): EmailProviderType {
  if (
    process.env.MS_GRAPH_TENANT_ID?.trim() &&
    process.env.MS_GRAPH_CLIENT_ID?.trim() &&
    process.env.MS_GRAPH_CLIENT_SECRET?.trim() &&
    process.env.MS_GRAPH_SENDER?.trim()
  ) {
    return 'microsoft_graph';
  }
  if (process.env.SMTP_HOST?.trim() && process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim()) {
    return 'smtp';
  }
  if (process.env.RESEND_API_KEY?.trim()) {
    return 'resend';
  }
  return 'log_only';
}

export function getActiveWhatsAppProvider(): WhatsAppProviderType {
  if (process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() && process.env.WHATSAPP_ACCESS_TOKEN?.trim()) {
    return 'whatsapp_cloud';
  }
  if (
    process.env.TWILIO_ACCOUNT_SID?.trim() &&
    process.env.TWILIO_AUTH_TOKEN?.trim() &&
    process.env.TWILIO_WHATSAPP_FROM?.trim()
  ) {
    return 'twilio_whatsapp';
  }
  return 'not_configured';
}

/**
 * Normalizes a Lesotho (8-digit) or international phone number into strict E.164 (+XXXXXXXXXXX).
 */
export function normalizeWhatsAppNumber(raw: string): string | null {
  const cleaned = raw.replace(/^whatsapp:/i, '').trim().replace(/[\s\-()]/g, '');
  if (!cleaned) return null;

  let normalized = cleaned;
  if (normalized.startsWith('00')) {
    normalized = '+' + normalized.slice(2);
  } else if (/^[562]\d{7}$/.test(normalized)) {
    normalized = '+266' + normalized;
  } else if (/^266\d{8}$/.test(normalized)) {
    normalized = '+' + normalized;
  } else if (!normalized.startsWith('+') && /^\d{9,15}$/.test(normalized)) {
    normalized = '+' + normalized;
  }

  if (!/^\+\d{8,15}$/.test(normalized)) {
    return null;
  }
  return normalized;
}

export function splitStoredRecipients(raw: unknown): {
  emailRecipients: string[];
  whatsappRecipients: string[];
} {
  const list = Array.isArray(raw) ? raw : [];
  const emailSet = new Set<string>();
  const whatsappSet = new Set<string>();

  for (const item of list) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (trimmed.toLowerCase().startsWith(WHATSAPP_PREFIX)) {
      const normalized = normalizeWhatsAppNumber(trimmed);
      if (normalized) whatsappSet.add(normalized);
    } else if (trimmed.includes('@')) {
      emailSet.add(trimmed.toLowerCase());
    }
  }

  return {
    emailRecipients: Array.from(emailSet),
    whatsappRecipients: Array.from(whatsappSet),
  };
}

export function combineStoredRecipients(emailRecipients: string[], whatsappRecipients: string[]): string[] {
  const emails = Array.from(
    new Set(emailRecipients.map((e) => e.trim().toLowerCase()).filter((e) => e.includes('@')))
  );
  const whatsapps = Array.from(
    new Set(
      whatsappRecipients
        .map((n) => normalizeWhatsAppNumber(n))
        .filter((n): n is string => Boolean(n))
        .map((n) => `${WHATSAPP_PREFIX}${n}`)
    )
  );
  return [...emails, ...whatsapps];
}

function resolveEnvWhatsAppRecipients(): string[] {
  const envRaw = process.env.WHATSAPP_RECIPIENTS?.trim() || '';
  if (!envRaw) return [];
  return Array.from(
    new Set(
      envRaw
        .split(',')
        .map((part) => normalizeWhatsAppNumber(part))
        .filter((n): n is string => Boolean(n))
    )
  );
}

export async function getOrCreateNotificationSettings() {
  try {
    const rows = await db.select().from(notificationSettings).limit(1);
    if (rows.length > 0) {
      return rows[0];
    }
    const inserted = await insertReturning(notificationSettings, {
      recipients: ['connect@tconnect.africa'],
      notifyOnApplication: true,
      notifyOnSiteOrder: true,
      notifyOnInstallationSignoff: true,
    });
    return inserted;
  } catch (error) {
    console.error('Failed to load notification settings:', error);
    throw new Error('Unable to load notification settings.', { cause: error });
  }
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface EmailSummaryRow {
  label: string;
  value: string;
  mono?: boolean;
  strong?: boolean;
}

/**
 * Clean T-Connect branded HTML email layout matching subscribe.tconnect.co.ls
 * (safe inline styles for Outlook, Microsoft 365, Apple Mail, and Gmail).
 */
export function buildTConnectEmailHtml(options: {
  eyebrow: string;
  title: string;
  intro: string;
  rows: EmailSummaryRow[];
  nextSteps?: string[];
  ctaLabel?: string;
  ctaUrl?: string;
  footnote?: string;
}): string {
  const safeCtaUrl =
    options.ctaUrl && /^https?:\/\//i.test(options.ctaUrl) ? escapeHtml(options.ctaUrl) : '';

  const rowsHtml = options.rows
    .map(
      (row) => `
      <tr>
        <td style="padding:10px 0;border-bottom:1px solid #E5E5EA;color:#6E6E73;font-size:13px;width:40%;vertical-align:top;">
          ${escapeHtml(row.label)}
        </td>
        <td style="padding:10px 0;border-bottom:1px solid #E5E5EA;color:#1D1D1F;font-size:13px;${
          row.strong ? 'font-weight:600;' : ''
        }${row.mono ? 'font-family:ui-monospace,SFMono-Regular,Menlo,monospace;' : ''}vertical-align:top;">
          ${escapeHtml(row.value)}
        </td>
      </tr>`
    )
    .join('');

  const nextStepsHtml =
    options.nextSteps && options.nextSteps.length > 0
      ? `
      <div style="margin-top:22px;padding:16px 18px;background-color:#F5F5F7;border-radius:10px;border:1px solid #E5E5EA;">
        <p style="margin:0 0 8px;font-size:12px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:#1D1D1F;">
          What Happens Next
        </p>
        <ul style="margin:0;padding-left:18px;color:#424245;font-size:13px;line-height:1.6;">
          ${options.nextSteps.map((step) => `<li style="margin:4px 0;">${escapeHtml(step)}</li>`).join('')}
        </ul>
      </div>`
      : '';

  const ctaHtml =
    options.ctaLabel && safeCtaUrl
      ? `
      <div style="margin-top:24px;">
        <a href="${safeCtaUrl}" style="display:inline-block;background-color:#1D1D1F;color:#FFFFFF;text-decoration:none;font-size:13px;font-weight:600;padding:11px 22px;border-radius:999px;">
          ${escapeHtml(options.ctaLabel)}
        </a>
      </div>`
      : '';

  const footnoteHtml = options.footnote
    ? `<p style="margin:18px 0 0;font-size:12px;line-height:1.5;color:#6E6E73;">${escapeHtml(options.footnote)}</p>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:24px 12px;background-color:#F5F5F7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1D1D1F;">
  <div style="max-width:600px;margin:0 auto;background-color:#FFFFFF;border:1px solid #E5E5EA;border-radius:16px;overflow:hidden;">
    <div style="height:4px;background-color:#EA580C;"></div>
    <div style="padding:26px 28px 20px;border-bottom:1px solid #E5E5EA;">
      <table style="width:100%;border-collapse:collapse;">
        <tr>
          <td style="font-size:17px;font-weight:700;letter-spacing:0.18em;color:#1D1D1F;">
            T-CONNECT<span style="color:#EA580C;">&#9679;</span>
          </td>
          <td style="text-align:right;font-size:11px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#6E6E73;">
            ${escapeHtml(options.eyebrow)}
          </td>
        </tr>
      </table>
    </div>
    <div style="padding:28px;">
      <h1 style="margin:0 0 10px;font-size:21px;font-weight:600;line-height:1.25;color:#1D1D1F;">
        ${escapeHtml(options.title)}
      </h1>
      <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#424245;">
        ${escapeHtml(options.intro)}
      </p>
      <table style="width:100%;border-collapse:collapse;">
        ${rowsHtml}
      </table>
      ${nextStepsHtml}
      ${ctaHtml}
      ${footnoteHtml}
    </div>
    <div style="padding:18px 28px;background-color:#F5F5F7;border-top:1px solid #E5E5EA;font-size:11px;line-height:1.6;color:#6E6E73;">
      <strong style="color:#1D1D1F;">${escapeHtml(TCONNECT_ENTITY.legalName)}</strong> · Reg. ${escapeHtml(TCONNECT_ENTITY.registrationNo)} · LCA Licence ${escapeHtml(TCONNECT_ENTITY.licenceNo)}<br />
      ${escapeHtml(TCONNECT_ENTITY.address)}<br />
      ${escapeHtml(TCONNECT_ENTITY.supportEmail)} · ${escapeHtml(TCONNECT_ENTITY.supportPhones.join(' / '))}
    </div>
  </div>
</body>
</html>`;
}

async function sendViaMicrosoftGraph(params: {
  recipients: string[];
  subject: string;
  htmlBody: string;
}): Promise<{ ok: boolean; error?: string }> {
  const tenantId = process.env.MS_GRAPH_TENANT_ID!.trim();
  const clientId = process.env.MS_GRAPH_CLIENT_ID!.trim();
  const clientSecret = process.env.MS_GRAPH_CLIENT_SECRET!.trim();
  const sender = process.env.MS_GRAPH_SENDER!.trim();

  const tokenBody = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    scope: 'https://graph.microsoft.com/.default',
    grant_type: 'client_credentials',
  });

  const tokenRes = await fetch(
    `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenBody.toString(),
    }
  );

  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    return { ok: false, error: `Microsoft OAuth HTTP ${tokenRes.status}: ${errText.slice(0, 220)}` };
  }

  const tokenJson = (await tokenRes.json()) as { access_token?: string };
  if (!tokenJson.access_token) {
    return { ok: false, error: 'Microsoft OAuth did not return an access token.' };
  }

  const sendRes = await fetch(
    `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(sender)}/sendMail`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenJson.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: {
          subject: params.subject,
          body: {
            contentType: 'HTML',
            content: params.htmlBody,
          },
          toRecipients: params.recipients.map((address) => ({
            emailAddress: { address },
          })),
        },
        saveToSentItems: true,
      }),
    }
  );

  if (!sendRes.ok) {
    const errText = await sendRes.text();
    return { ok: false, error: `Microsoft Graph HTTP ${sendRes.status}: ${errText.slice(0, 220)}` };
  }

  return { ok: true };
}

async function deliverEmailToRecipients(params: {
  eventType: NotificationEventType;
  recipients: string[];
  subject: string;
  textBody: string;
  htmlBody: string;
  referenceId?: string;
}): Promise<{ status: string; provider: EmailProviderType; recipients: string[]; error?: string }> {
  const emailProvider = getActiveEmailProvider();
  const validRecipients = Array.from(
    new Set(
      params.recipients
        .map((r) => r.trim().toLowerCase())
        .filter((r) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r))
    )
  );

  if (validRecipients.length === 0) {
    await db.insert(notificationLogs).values({
      eventType: params.eventType,
      recipients: [],
      subject: params.subject,
      provider: emailProvider,
      deliveryStatus: 'skipped_no_recipients',
      errorMessage: 'No valid recipient email addresses provided.',
      referenceId: params.referenceId ?? null,
    });
    return { status: 'skipped_no_recipients', provider: emailProvider, recipients: [] };
  }

  const fromAddress =
    process.env.EMAIL_FROM?.trim() ||
    (process.env.SMTP_USER?.trim()
      ? `T-Connect <${process.env.SMTP_USER.trim()}>`
      : 'T-Connect <connect@tconnect.africa>');

  let deliveryStatus = 'logged';
  let errorMessage: string | null = null;

  if (emailProvider === 'microsoft_graph') {
    try {
      const res = await sendViaMicrosoftGraph({
        recipients: validRecipients,
        subject: params.subject,
        htmlBody: params.htmlBody,
      });
      if (res.ok) {
        deliveryStatus = 'sent';
      } else {
        deliveryStatus = 'failed';
        errorMessage = res.error ?? 'Microsoft Graph sendMail failed.';
      }
    } catch (err) {
      deliveryStatus = 'failed';
      errorMessage = err instanceof Error ? err.message : 'Microsoft Graph dispatch error';
    }
  } else if (emailProvider === 'smtp') {
    try {
      const port = Number(process.env.SMTP_PORT || 587);
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST!.trim(),
        port,
        secure: port === 465,
        requireTLS: port === 587,
        tls: { minVersion: 'TLSv1.2' },
        auth: {
          user: process.env.SMTP_USER!.trim(),
          pass: process.env.SMTP_PASS!.trim(),
        },
      });
      await transporter.sendMail({
        from: fromAddress,
        to: validRecipients.join(', '),
        subject: params.subject,
        text: params.textBody,
        html: params.htmlBody,
      });
      deliveryStatus = 'sent';
    } catch (err) {
      deliveryStatus = 'failed';
      errorMessage = err instanceof Error ? err.message : 'SMTP dispatch error';
    }
  } else if (emailProvider === 'resend') {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddress,
          to: validRecipients,
          subject: params.subject,
          text: params.textBody,
          html: params.htmlBody,
        }),
      });
      if (response.ok) {
        deliveryStatus = 'sent';
      } else {
        const errText = await response.text();
        deliveryStatus = 'failed';
        errorMessage = `Resend HTTP ${response.status}: ${errText.slice(0, 240)}`;
      }
    } catch (err) {
      deliveryStatus = 'failed';
      errorMessage = err instanceof Error ? err.message : 'Resend dispatch error';
    }
  } else {
    deliveryStatus = 'queued_no_provider';
    errorMessage =
      'Configure Microsoft 365 (MS_GRAPH_* or SMTP_*) or RESEND_API_KEY in server .env to enable live outbound email.';
  }

  try {
    await db.insert(notificationLogs).values({
      eventType: params.eventType,
      recipients: validRecipients,
      subject: params.subject,
      provider: emailProvider,
      deliveryStatus,
      errorMessage,
      referenceId: params.referenceId ?? null,
    });
  } catch (logErr) {
    console.error('Failed to write email notification log:', logErr);
  }

  return {
    status: deliveryStatus,
    provider: emailProvider,
    recipients: validRecipients,
    error: errorMessage ?? undefined,
  };
}

async function sendViaWhatsAppCloud(params: {
  recipients: string[];
  subject: string;
  textBody: string;
}): Promise<{ ok: boolean; error?: string }> {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID!.trim();
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN!.trim();
  const templateName = process.env.WHATSAPP_TEMPLATE_NAME?.trim() || '';

  const errors: string[] = [];
  const messageText = `*${params.subject}*\n\n${params.textBody}`.slice(0, 3800);

  for (const recipient of params.recipients) {
    const toDigits = recipient.replace(/^\+/, '');
    let payload: Record<string, unknown>;

    if (templateName) {
      const isHelloWorld = templateName === 'hello_world';
      payload = {
        messaging_product: 'whatsapp',
        to: toDigits,
        type: 'template',
        template: isHelloWorld
          ? { name: templateName, language: { code: 'en_US' } }
          : {
              name: templateName,
              language: { code: 'en' },
              components: [
                {
                  type: 'body',
                  parameters: [
                    { type: 'text', text: params.subject.slice(0, 120) },
                    { type: 'text', text: params.textBody.replace(/\s+/g, ' ').trim().slice(0, 500) },
                  ],
                },
              ],
            },
      };
    } else {
      payload = {
        messaging_product: 'whatsapp',
        to: toDigits,
        type: 'text',
        text: { preview_url: false, body: messageText },
      };
    }

    const res = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      }
    );

    if (!res.ok) {
      const errText = await res.text();
      errors.push(`${recipient}: HTTP ${res.status} ${errText.slice(0, 160)}`);
    }
  }

  if (errors.length > 0) {
    return { ok: false, error: errors.join(' | ').slice(0, 260) };
  }
  return { ok: true };
}

async function sendViaTwilioWhatsApp(params: {
  recipients: string[];
  subject: string;
  textBody: string;
}): Promise<{ ok: boolean; error?: string }> {
  const accountSid = process.env.TWILIO_ACCOUNT_SID!.trim();
  const authToken = process.env.TWILIO_AUTH_TOKEN!.trim();
  const rawFrom = process.env.TWILIO_WHATSAPP_FROM!.trim();
  const fromValue = rawFrom.startsWith('whatsapp:') ? rawFrom : `whatsapp:${rawFrom}`;
  const authHeader = 'Basic ' + Buffer.from(`${accountSid}:${authToken}`).toString('base64');
  const messageText = `*${params.subject}*\n\n${params.textBody}`.slice(0, 1500);

  const errors: string[] = [];

  for (const recipient of params.recipients) {
    const body = new URLSearchParams({
      From: fromValue,
      To: `whatsapp:${recipient}`,
      Body: messageText,
    });

    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`,
      {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
      }
    );

    if (!res.ok) {
      const errText = await res.text();
      errors.push(`${recipient}: HTTP ${res.status} ${errText.slice(0, 160)}`);
    }
  }

  if (errors.length > 0) {
    return { ok: false, error: errors.join(' | ').slice(0, 260) };
  }
  return { ok: true };
}

async function dispatchWhatsAppAlerts(params: {
  eventType: NotificationEventType;
  subject: string;
  textBody: string;
  recipients: string[];
  referenceId?: string;
}): Promise<{ status: string; provider: WhatsAppProviderType; recipients: string[]; error?: string }> {
  const provider = getActiveWhatsAppProvider();
  const recipients = Array.from(new Set([...params.recipients, ...resolveEnvWhatsAppRecipients()]));

  if (recipients.length === 0) {
    return { status: 'skipped_no_recipients', provider, recipients: [] };
  }

  let deliveryStatus = 'logged';
  let errorMessage: string | null = null;

  if (provider === 'whatsapp_cloud') {
    try {
      const res = await sendViaWhatsAppCloud({
        recipients,
        subject: params.subject,
        textBody: params.textBody,
      });
      if (res.ok) {
        deliveryStatus = 'sent';
      } else {
        deliveryStatus = 'failed';
        errorMessage = res.error ?? 'WhatsApp Cloud API dispatch failed.';
      }
    } catch (err) {
      deliveryStatus = 'failed';
      errorMessage = err instanceof Error ? err.message : 'WhatsApp Cloud API error';
    }
  } else if (provider === 'twilio_whatsapp') {
    try {
      const res = await sendViaTwilioWhatsApp({
        recipients,
        subject: params.subject,
        textBody: params.textBody,
      });
      if (res.ok) {
        deliveryStatus = 'sent';
      } else {
        deliveryStatus = 'failed';
        errorMessage = res.error ?? 'Twilio WhatsApp dispatch failed.';
      }
    } catch (err) {
      deliveryStatus = 'failed';
      errorMessage = err instanceof Error ? err.message : 'Twilio WhatsApp error';
    }
  } else {
    deliveryStatus = 'queued_no_provider';
    errorMessage =
      'Configure WHATSAPP_PHONE_NUMBER_ID + WHATSAPP_ACCESS_TOKEN (or TWILIO_* secrets) in server .env to send live WhatsApp alerts.';
  }

  try {
    await db.insert(notificationLogs).values({
      eventType: params.eventType,
      recipients: recipients.map((r) => `WhatsApp ${r}`),
      subject: params.subject,
      provider,
      deliveryStatus,
      errorMessage,
      referenceId: params.referenceId ?? null,
    });
  } catch (logErr) {
    console.error('Failed to write WhatsApp notification log:', logErr);
  }

  return {
    status: deliveryStatus,
    provider,
    recipients,
    error: errorMessage ?? undefined,
  };
}

/**
 * Sends internal staff alerts (Email to configured recipients + WhatsApp to configured staff phones).
 */
export async function dispatchNotificationEmail(params: {
  eventType: NotificationEventType;
  subject: string;
  textBody: string;
  htmlBody: string;
  referenceId?: string;
}): Promise<{
  status: string;
  provider: string;
  recipients: string[];
  error?: string;
  whatsapp?: { status: string; provider: string; recipients: string[]; error?: string };
}> {
  const settings = await getOrCreateNotificationSettings();
  const { emailRecipients, whatsappRecipients } = splitStoredRecipients(settings.recipients);

  if (
    (params.eventType === 'account_application_submitted' && !settings.notifyOnApplication) ||
    (params.eventType === 'site_order_submitted' && !settings.notifyOnSiteOrder) ||
    (params.eventType === 'installation_report_accepted' && !settings.notifyOnInstallationSignoff)
  ) {
    return { status: 'skipped_disabled', provider: getActiveEmailProvider(), recipients: emailRecipients };
  }

  const [emailResult, whatsappResult] = await Promise.all([
    deliverEmailToRecipients({
      eventType: params.eventType,
      recipients: emailRecipients,
      subject: params.subject,
      textBody: params.textBody,
      htmlBody: params.htmlBody,
      referenceId: params.referenceId,
    }),
    dispatchWhatsAppAlerts({
      eventType: params.eventType,
      subject: params.subject,
      textBody: params.textBody,
      recipients: whatsappRecipients,
      referenceId: params.referenceId,
    }),
  ]);

  return {
    ...emailResult,
    whatsapp: whatsappResult,
  };
}

/**
 * Sends a branded confirmation or status update email directly to the client's email address(es).
 * Never throws so outbound mail issues never interrupt client or admin submissions.
 */
export async function dispatchClientConfirmationEmail(params: {
  eventType:
    | 'client_application_confirmation'
    | 'client_site_order_confirmation'
    | 'client_application_approved'
    | 'client_site_activated'
    | 'client_handover_ready';
  to: string[];
  subject: string;
  textBody: string;
  htmlBody: string;
  referenceId?: string;
}): Promise<void> {
  try {
    await deliverEmailToRecipients({
      eventType: params.eventType,
      recipients: params.to,
      subject: params.subject,
      textBody: params.textBody,
      htmlBody: params.htmlBody,
      referenceId: params.referenceId,
    });
  } catch (err) {
    console.error(`Client confirmation email (${params.eventType}) error:`, err);
  }
}
