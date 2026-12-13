const MAILPIT = process.env.MAILPIT_URL ?? 'http://localhost:8025';

interface MessageSummary {
  ID: string;
  Subject: string;
}

/** Aguarda o e-mail chegar ao Mailpit (enviado pelo worker via outbox) e retorna o primeiro link. */
export async function waitForMailLink(
  to: string,
  subject: string,
  timeoutMs = 20_000,
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`);
    const { messages } = (await res.json()) as { messages: MessageSummary[] };
    const match = messages.find((m) => m.Subject === subject);
    if (match) {
      const message = (await (await fetch(`${MAILPIT}/api/v1/message/${match.ID}`)).json()) as {
        Text: string;
      };
      const link = message.Text.match(/https?:\/\/\S+#token=[\w-]+/)?.[0];
      if (link) return link;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`E-mail "${subject}" para ${to} não chegou em ${timeoutMs} ms`);
}

/** Aguarda um e-mail sem link (ex.: resultado de denúncia) e retorna o texto. */
export async function waitForMail(
  to: string,
  subject: string,
  timeoutMs = 20_000,
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`);
    const { messages } = (await res.json()) as { messages: MessageSummary[] };
    const match = messages.find((m) => m.Subject === subject);
    if (match) {
      const message = (await (await fetch(`${MAILPIT}/api/v1/message/${match.ID}`)).json()) as {
        Text: string;
      };
      return message.Text;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`E-mail "${subject}" para ${to} não chegou em ${timeoutMs} ms`);
}
