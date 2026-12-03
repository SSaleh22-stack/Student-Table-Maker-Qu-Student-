/**
 * Reads recent emails from the student's Outlook inbox over Microsoft Graph. They are read on the
 * phone, turned into items (mailItems.ts) and dropped. The only exception is the AI check, when
 * the student allowed it: an email the rules cannot decide about is sent to it, cleaned of personal
 * details first (aiPick.ts, aiCheck.ts).
 */
import type { MailMessage } from './mailItems.ts';

const GRAPH = 'https://graph.microsoft.com/v1.0';
/** At most this many emails per check (4 pages of 50). */
const MAX_PAGES = 4;
const TIMEOUT_MS = 20_000;

export type MailFetchError = 'offline' | 'signed-out' | 'denied' | 'server';

interface GraphMessage {
  id?: string;
  subject?: string | null;
  receivedDateTime?: string;
  from?: { emailAddress?: { address?: string | null; name?: string | null } } | null;
  body?: { content?: string | null; contentType?: string } | null;
}

const withTimeout = async (url: string, init: RequestInit): Promise<Response> => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
};

/** Emails received since `sinceMs`, newest first, as plain text. */
export async function fetchMailSince(token: string, sinceMs: number): Promise<MailMessage[] | { error: MailFetchError }> {
  const since = new Date(sinceMs).toISOString();
  const query = [
    `$filter=${encodeURIComponent(`receivedDateTime ge ${since}`)}`,
    `$orderby=${encodeURIComponent('receivedDateTime desc')}`,
    '$top=50',
    '$select=id,subject,from,receivedDateTime,body',
  ].join('&');
  let url: string | null = `${GRAPH}/me/messages?${query}`;
  const out: MailMessage[] = [];
  for (let page = 0; url && page < MAX_PAGES; page++) {
    let res: Response;
    try {
      res = await withTimeout(url, {
        headers: { Authorization: `Bearer ${token}`, Prefer: 'outlook.body-content-type="text"' },
      });
    } catch {
      return { error: 'offline' };
    }
    if (res.status === 401) return { error: 'signed-out' };
    if (res.status === 403) return { error: 'denied' };
    if (!res.ok) return { error: 'server' };
    let data: { value?: GraphMessage[]; '@odata.nextLink'?: string };
    try {
      data = (await res.json()) as typeof data;
    } catch {
      return { error: 'server' };
    }
    for (const m of data.value ?? []) {
      if (!m.id) continue;
      const received = Date.parse(m.receivedDateTime ?? '');
      out.push({
        id: m.id,
        subject: m.subject ?? '',
        from: m.from?.emailAddress?.address ?? '',
        fromName: m.from?.emailAddress?.name ?? '',
        received: Number.isFinite(received) ? received : Date.now(),
        body: m.body?.content ?? '',
      });
    }
    const next = data['@odata.nextLink'];
    url = typeof next === 'string' && next.startsWith(GRAPH) ? next : null;
  }
  return out;
}
