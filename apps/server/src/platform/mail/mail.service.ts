import { Inject, Injectable } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import type { DbExecutor } from '../database/database.js';
import { OutboxService } from '../outbox/outbox.service.js';
import type { OutboxHandler } from '../outbox/outbox.processor.js';
import { renderMail, type MailTemplate } from './templates.js';

export const MAIL_TRANSPORT = Symbol('MAIL_TRANSPORT');
const MAIL_EVENT = 'mail.send';

/** Agenda e-mails na outbox (mesma transação da operação que os origina). */
@Injectable()
export class MailService {
  constructor(private readonly outbox: OutboxService) {}

  async enqueue(db: DbExecutor, to: string, mail: MailTemplate): Promise<void> {
    await this.outbox.publish(db, MAIL_EVENT, { to, ...mail });
  }
}

/** Envia os e-mails agendados. Executado somente pelo worker. */
@Injectable()
export class MailOutboxHandler implements OutboxHandler {
  readonly type = MAIL_EVENT;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(MAIL_TRANSPORT) private readonly transport: Transporter,
  ) {}

  async handle(payload: Record<string, unknown>): Promise<void> {
    const { to, ...mail } = payload as { to: string } & MailTemplate;
    const rendered = renderMail(mail);
    await this.transport.sendMail({ from: this.config.MAIL_FROM, to, ...rendered });
  }

  /** Após o envio, descarta destinatário e dados (podem conter links com tokens). */
  redact(payload: Record<string, unknown>): Record<string, unknown> {
    return { template: payload.template, sent: true };
  }
}

export function createMailTransport(config: AppConfig): Transporter {
  return nodemailer.createTransport(config.SMTP_URL);
}
