import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as tls from 'tls';

export interface EmailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly configService: ConfigService) {}

  /**
   * Send Email using HTTPS Email Provider (Resend / Brevo) with Gmail SMTPS (Port 465) fallback
   */
  async sendMail(options: EmailOptions): Promise<{ success: boolean; messageId?: string; error?: string }> {
    const providerPref = (this.configService.get<string>('EMAIL_PROVIDER') || process.env.EMAIL_PROVIDER || '').trim().toLowerCase();
    const resendApiKey = (this.configService.get<string>('RESEND_API_KEY') || process.env.RESEND_API_KEY || '').trim();
    const brevoApiKey = (this.configService.get<string>('BREVO_API_KEY') || process.env.BREVO_API_KEY || '').trim();
    const user = (this.configService.get<string>('EMAIL_USER') || process.env.EMAIL_USER || '').trim();
    const pass = (this.configService.get<string>('EMAIL_APP_PASSWORD') || process.env.EMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
    const host = this.configService.get<string>('EMAIL_HOST') || process.env.EMAIL_HOST || 'smtp.gmail.com';
    const port = 465; // Always use direct SSL 465 for smtp.gmail.com
    const fromName = this.configService.get<string>('EMAIL_FROM_NAME') || 'AquaPro Services';
    const fromAddr = (this.configService.get<string>('EMAIL_FROM_ADDRESS') || process.env.EMAIL_FROM_ADDRESS || user || 'onboarding@resend.dev').trim();

    this.logger.log(`[AquaPro Mailer] Initiating email delivery to: ${options.to} | Subject: "${options.subject}"`);

    if ((providerPref === 'resend' || (!providerPref && resendApiKey)) && resendApiKey) {
      return this.deliverViaResend({
        apiKey: resendApiKey,
        from: `${fromName} <${fromAddr}>`,
        to: options.to.trim(),
        subject: options.subject,
        html: options.html,
        text: options.text,
      });
    }

    if ((providerPref === 'brevo' || (!providerPref && brevoApiKey)) && brevoApiKey) {
      return this.deliverViaBrevo({
        apiKey: brevoApiKey,
        fromName,
        fromEmail: fromAddr,
        to: options.to.trim(),
        subject: options.subject,
        html: options.html,
        text: options.text,
      });
    }

    if (!user || !pass) {
      this.logger.warn(`[AquaPro Mailer] No email provider credentials configured (RESEND_API_KEY, BREVO_API_KEY, or EMAIL_USER/EMAIL_APP_PASSWORD).`);
      return {
        success: false,
        error: 'Email provider credentials not configured',
      };
    }

    try {
      await this.deliverViaDirectSmtps({
        host,
        port,
        user,
        pass,
        from: `"${fromName}" <${fromAddr}>`,
        to: options.to.trim(),
        subject: options.subject,
        html: options.html,
      });

      this.logger.log(`[AquaPro Mailer] Email dispatched successfully to: ${options.to}`);
      return { success: true, messageId: `msg-${Date.now()}` };
    } catch (err: any) {
      this.logger.error(`[AquaPro Mailer] SMTP Transmission Error: ${err.message}`);
      return { success: false, error: err.message };
    }
  }

  private async deliverViaResend(params: {
    apiKey: string;
    from: string;
    to: string;
    subject: string;
    html: string;
    text?: string;
  }): Promise<{ success: boolean; messageId?: string; error?: string }> {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 15000);
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: params.from,
          to: [params.to],
          subject: params.subject,
          html: params.html,
          ...(params.text ? { text: params.text } : {}),
        }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const msg = data?.message || data?.error || `Resend API error (${res.status})`;
        this.logger.error(`[AquaPro Mailer] Resend Error: ${msg}`);
        return { success: false, error: msg };
      }

      this.logger.log(`[AquaPro Mailer] Resend email dispatched to: ${params.to} (id=${data?.id})`);
      return { success: true, messageId: data?.id || `resend-${Date.now()}` };
    } catch (err: any) {
      const msg = err?.name === 'AbortError' ? 'Resend API request timed out' : (err?.message || 'Resend API request failed');
      this.logger.error(`[AquaPro Mailer] Resend Exception: ${msg}`);
      return { success: false, error: msg };
    }
  }

  private async deliverViaBrevo(params: {
    apiKey: string;
    fromName: string;
    fromEmail: string;
    to: string;
    subject: string;
    html: string;
    text?: string;
  }): Promise<{ success: boolean; messageId?: string; error?: string }> {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 15000);
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': params.apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          sender: { name: params.fromName, email: params.fromEmail },
          to: [{ email: params.to }],
          subject: params.subject,
          htmlContent: params.html,
          ...(params.text ? { textContent: params.text } : {}),
        }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const msg = data?.message || data?.code || `Brevo API error (${res.status})`;
        this.logger.error(`[AquaPro Mailer] Brevo Error: ${msg}`);
        return { success: false, error: msg };
      }

      this.logger.log(`[AquaPro Mailer] Brevo email dispatched to: ${params.to} (id=${data?.messageId})`);
      return { success: true, messageId: data?.messageId || `brevo-${Date.now()}` };
    } catch (err: any) {
      const msg = err?.name === 'AbortError' ? 'Brevo API request timed out' : (err?.message || 'Brevo API request failed');
      this.logger.error(`[AquaPro Mailer] Brevo Exception: ${msg}`);
      return { success: false, error: msg };
    }
  }

  /**
   * Direct SMTPS (Port 465) TLS Socket client
   */
  private deliverViaDirectSmtps(params: {
    host: string;
    port: number;
    user: string;
    pass: string;
    from: string;
    to: string;
    subject: string;
    html: string;
  }): Promise<void> {
    return new Promise((resolve, reject) => {
      this.logger.log(`[SMTPS 465] Connecting directly to ${params.host}:${params.port} ...`);

      const socket = tls.connect(
        {
          host: params.host,
          port: params.port,
          rejectUnauthorized: false,
        },
        () => {
          this.logger.log(`[SMTPS 465] Established secure TLS connection to ${params.host}`);
        }
      );

      socket.setTimeout(15000, () => {
        socket.destroy();
        reject(new Error('Gmail SMTP connection timed out after 15 seconds'));
      });

      let step = 0;
      const send = (cmd: string) => socket.write(cmd + '\r\n');

      socket.on('data', (data) => {
        const line = data.toString();

        if (step === 0 && line.startsWith('220')) {
          step = 1;
          send('EHLO localhost');
        } else if (step === 1 && (line.includes('250 AUTH') || line.includes('250-AUTH') || line.includes('250 '))) {
          step = 2;
          send('AUTH LOGIN');
        } else if (step === 2 && line.startsWith('334')) {
          step = 3;
          send(Buffer.from(params.user).toString('base64'));
        } else if (step === 3 && line.startsWith('334')) {
          step = 4;
          send(Buffer.from(params.pass).toString('base64'));
        } else if (step === 4 && line.startsWith('235')) {
          this.logger.log(`[SMTPS 465] Authenticated successfully as ${params.user}`);
          step = 5;
          send(`MAIL FROM:<${params.user}>`);
        } else if (step === 5 && line.startsWith('250')) {
          step = 6;
          send(`RCPT TO:<${params.to}>`);
        } else if (step === 6 && line.startsWith('250')) {
          step = 7;
          send('DATA');
        } else if (step === 7 && line.startsWith('354')) {
          step = 8;
          const msg = [
            `From: ${params.from}`,
            `To: <${params.to}>`,
            `Subject: ${params.subject}`,
            `MIME-Version: 1.0`,
            `Content-Type: text/html; charset=UTF-8`,
            `Date: ${new Date().toUTCString()}`,
            ``,
            params.html,
            `.`,
          ].join('\r\n');
          send(msg);
        } else if (step === 8 && line.startsWith('250')) {
          this.logger.log(`[SMTPS 465] Email successfully accepted by Gmail for: ${params.to}`);
          send('QUIT');
          socket.end();
          resolve();
        } else if (line.startsWith('5') || line.startsWith('4')) {
          socket.end();
          this.logger.error(`[SMTPS Error Step ${step}]: ${line.trim()}`);
          reject(new Error(`Gmail SMTP Error: ${line.trim()}`));
        }
      });

      socket.on('error', (err) => {
        this.logger.error(`[SMTPS Socket Error]: ${err.message}`);
        reject(err);
      });
    });
  }

  /**
   * Professional AquaPro Branded HTML Email Template
   */
  getAquaProTemplate(title: string, greeting: string, bodyContent: string, actionButton?: { text: string; url: string }): string {
    return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #F8FAFC; margin: 0; padding: 20px; color: #1E293B; }
    .container { max-width: 580px; margin: 0 auto; background: #FFFFFF; border-radius: 14px; border: 1px solid #E2E8F0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05); }
    .header { background: #1976D2; padding: 28px 24px; text-align: center; color: #FFFFFF; }
    .brand-title { font-size: 26px; font-weight: 800; letter-spacing: 0.5px; margin: 0; }
    .brand-sub { font-size: 13px; color: #BFDBFE; margin-top: 4px; font-weight: 500; }
    .content { padding: 32px 28px; }
    .title { font-size: 20px; font-weight: 700; color: #0F172A; margin-top: 0; margin-bottom: 12px; }
    .greeting { font-size: 15px; color: #475569; margin-bottom: 20px; font-weight: 600; }
    .body-text { font-size: 15px; line-height: 1.6; color: #334155; margin-bottom: 24px; }
    .btn-container { text-align: center; margin: 30px 0; }
    .btn { display: inline-block; background-color: #1976D2; color: #FFFFFF !important; font-size: 15px; font-weight: 700; text-decoration: none; padding: 13px 28px; border-radius: 8px; box-shadow: 0 4px 10px rgba(25, 118, 210, 0.25); }
    .otp-code { display: inline-block; background: #EFF6FF; border: 2px dashed #3B82F6; color: #1D4ED8; font-size: 32px; font-weight: 900; letter-spacing: 6px; padding: 12px 24px; border-radius: 10px; margin: 16px 0; }
    .footer { background: #F1F5F9; padding: 20px 24px; text-align: center; font-size: 12px; color: #64748B; border-top: 1px solid #E2E8F0; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1 class="brand-title">🌊 AquaPro</h1>
      <div class="brand-sub">Professional Plumbing Services at Your Doorstep</div>
    </div>
    <div class="content">
      <h2 class="title">${title}</h2>
      <div class="greeting">${greeting}</div>
      <div class="body-text">
        ${bodyContent}
      </div>
      ${
        actionButton
          ? `
      <div class="btn-container">
        <a href="${actionButton.url}" target="_blank" class="btn">${actionButton.text} →</a>
      </div>`
          : ''
      }
    </div>
    <div class="footer">
      <p style="margin: 0 0 6px 0;">Need immediate assistance? Call our toll-free 24/7 Helpline: <strong>1800-120-AQUA</strong></p>
      <p style="margin: 0;">AquaPro Services India Pvt. Ltd. • All rights reserved.</p>
    </div>
  </div>
</body>
</html>
    `;
  }
}
