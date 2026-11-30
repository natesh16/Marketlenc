import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';

export interface DeliveryResult {
  delivered: boolean;
  note: string;
}

export async function deliverAlertEmail(subject: string, text: string, html?: string): Promise<DeliveryResult> {
  if (!env.ALERT_EMAIL_ENABLED) return { delivered: false, note: 'Email alerts disabled by configuration' };
  if (!env.RESEND_API_KEY || !env.RESEND_FROM_EMAIL || !env.ALERT_EMAIL_TO) {
    return { delivered: false, note: 'Email transport not configured (RESEND_API_KEY / RESEND_FROM_EMAIL / ALERT_EMAIL_TO)' };
  }
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.RESEND_FROM_EMAIL,
        to: env.ALERT_EMAIL_TO.split(',').map((item) => item.trim()).filter(Boolean),
        subject,
        text,
        ...(html ? { html } : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 200);
      logger.warn('alert_email_failed', { status: response.status, detail });
      return { delivered: false, note: `Email provider returned HTTP ${response.status}` };
    }
    return { delivered: true, note: 'Delivered via Resend' };
  } catch (error) {
    logger.warn('alert_email_error', { error: String(error) });
    return { delivered: false, note: 'Email delivery failed' };
  }
}
