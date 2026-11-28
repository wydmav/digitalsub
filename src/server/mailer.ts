import nodemailer from 'nodemailer';
import { db } from '../db/index.ts';
import { notificationLogs, notificationSettings } from '../db/schema.ts';

export type NotificationEventType =
  | 'account_application_submitted'
  | 'site_order_submitted'
  | 'installation_report_accepted'
  | 'test_notification';

export function getActiveEmailProvider(): 'resend' | 'smtp' | 'log_only' {
  if (process.env.RESEND_API_KEY && process.env.RESEND_API_KEY.trim().length > 0) {
    return 'resend';
  }
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    return 'smtp';
  }
  return 'log_only';
}

export async function getOrCreateNotificationSettings() {
  try {
    const rows = await db.select().from(notificationSettings).limit(1);
    if (rows.length > 0) {
      return rows[0];
    }
    const [inserted] = await db
      .insert(notificationSettings)
      .values({
        recipients: ['sales-ls@tconnect.africa', 'connect@tconnect.africa'],
        notifyOnApplication: true,
        notifyOnSiteOrder: true,
        notifyOnInstallationSignoff: true,
      })
      .returning();
    return inserted;
  } catch (error) {
    console.error('Failed to load notification settings:', error);
    throw new Error('Unable to load notification settings.', { cause: error });
  }
}

export async function dispatchNotificationEmail(params: {
  eventType: NotificationEventType;
  subject: string;
  textBody: string;
  htmlBody: string;
  referenceId?: string;
}): Promise<{ status: string; provider: string; recipients: string[]; error?: string }> {
  const settings = await getOrCreateNotificationSettings();
  const recipients = Array.isArray(settings.recipients)
    ? (settings.recipients as string[]).filter((e) => typeof e === 'string' && e.includes('@'))
    : [];

  if (
    (params.eventType === 'account_application_submitted' && !settings.notifyOnApplication) ||
    (params.eventType === 'site_order_submitted' && !settings.notifyOnSiteOrder) ||
    (params.eventType === 'installation_report_accepted' && !settings.notifyOnInstallationSignoff)
  ) {
    return { status: 'skipped_disabled', provider: getActiveEmailProvider(), recipients };
  }

  if (recipients.length === 0) {
    await db.insert(notificationLogs).values({
      eventType: params.eventType,
      recipients: [],
      subject: params.subject,
      provider: getActiveEmailProvider(),
      deliveryStatus: 'skipped_no_recipients',
      errorMessage: 'No recipient email addresses configured in Admin settings.',
      referenceId: params.referenceId ?? null,
    });
    return { status: 'skipped_no_recipients', provider: getActiveEmailProvider(), recipients: [] };
  }

  const provider = getActiveEmailProvider();
  const fromAddress = process.env.EMAIL_FROM?.trim() || 'T-Connect <no-reply@tconnect.africa>';

  let deliveryStatus = 'logged';
  let errorMessage: string | null = null;

  if (provider === 'resend') {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddress,
          to: recipients,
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
  } else if (provider === 'smtp') {
    try {
      const port = Number(process.env.SMTP_PORT || 587);
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure: port === 465,
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS,
        },
      });
      await transporter.sendMail({
        from: fromAddress,
        to: recipients.join(', '),
        subject: params.subject,
        text: params.textBody,
        html: params.htmlBody,
      });
      deliveryStatus = 'sent';
    } catch (err) {
      deliveryStatus = 'failed';
      errorMessage = err instanceof Error ? err.message : 'SMTP dispatch error';
    }
  } else {
    deliveryStatus = 'queued_no_provider';
    errorMessage =
      'Configure RESEND_API_KEY or SMTP_* secrets in server environment to enable live outbound email.';
  }

  try {
    await db.insert(notificationLogs).values({
      eventType: params.eventType,
      recipients,
      subject: params.subject,
      provider,
      deliveryStatus,
      errorMessage,
      referenceId: params.referenceId ?? null,
    });
  } catch (logErr) {
    console.error('Failed to write notification log:', logErr);
  }

  return {
    status: deliveryStatus,
    provider,
    recipients,
    error: errorMessage ?? undefined,
  };
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
