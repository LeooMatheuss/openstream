import nodemailer from 'nodemailer';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  resetState,
  createTestContext,
  registerVerified,
  type TestContext,
} from '../../test/helpers.js';
import { testConfig } from '../../test/helpers.js';
import { MailOutboxHandler } from '../mail/mail.service.js';
import { OutboxProcessor } from './outbox.processor.js';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestContext();
  await resetState(ctx);
});
afterAll(() => ctx.close());

describe('OutboxProcessor', () => {
  it('envia e-mails pendentes e descarta dados sensíveis após o envio', async () => {
    await registerVerified(ctx, 'ana@exemplo.org', 'Ana');
    const transport = nodemailer.createTransport({ jsonTransport: true });
    const send = vi.spyOn(transport, 'sendMail');
    const processor = new OutboxProcessor(ctx.db, [new MailOutboxHandler(testConfig(), transport)]);

    expect(await processor.processBatch()).toBe(1);
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0]![0]).toMatchObject({
      to: 'ana@exemplo.org',
      subject: 'Confirme seu e-mail',
    });

    const event = await ctx.db.selectFrom('outbox_events').selectAll().executeTakeFirstOrThrow();
    expect(event.processed_at).not.toBeNull();
    expect(event.payload).toEqual({ template: 'verify-email', sent: true });
    expect(await processor.processBatch()).toBe(0);
  });

  it('reagenda com backoff quando o envio falha', async () => {
    await resetState(ctx);
    await ctx.db
      .insertInto('outbox_events')
      .values({ type: 'desconhecido', payload: JSON.stringify({}) })
      .execute();
    const processor = new OutboxProcessor(ctx.db, []);
    await processor.processBatch();
    const event = await ctx.db.selectFrom('outbox_events').selectAll().executeTakeFirstOrThrow();
    expect(event).toMatchObject({ attempts: 1, processed_at: null });
    expect(event.available_at.getTime()).toBeGreaterThan(Date.now());
    expect(event.last_error).toMatch(/Sem handler/);
  });
});
