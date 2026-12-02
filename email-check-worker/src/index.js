/**
 * QU Student email check (Cloudflare Worker).
 *
 * When the app cannot tell on its own whether an email from Blackboard or a university staff
 * member gives the student homework or a test, and the student allowed it, the app sends that one
 * email here (subject and text, with links, email addresses and phone numbers already removed on
 * the phone). This Worker asks Claude (Anthropic) whether it holds any tasks and returns them.
 * Nothing is stored here. The Anthropic API key lives only here, as a Worker secret.
 *
 * Request:  POST /  { emails: [{ id, source: 'blackboard'|'staff', received (ISO), subject, text, course? }],
 *                     courses: [{ code, name }] }        (at most 5 emails)
 * Response: { ok: true, results: [{ id, tasks: [{ kind, title, date, time, course, confidence }] }
 *                                | { id, error: 'busy'|'failed' }] }
 *           or { ok: false, error }
 *
 * Secret:   ANTHROPIC_API_KEY   (see README.md)
 * Binding:  LIMITER (optional rate limit per IP, set in wrangler.toml)
 */
import Anthropic from '@anthropic-ai/sdk';

import { MODEL, SCHEMA, SYSTEM_PROMPT, cleanTasks, emailPrompt, readRequest } from './check.js';

const MAX_BODY_BYTES = 40_000;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

/** One email to Claude. Never throws: a failure is `{ id, error }`, so the app tries it again later. */
export async function checkEmail(client, email, courses) {
  let response;
  try {
    response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 4096,
      // A refusal in a category the fallback covers is answered by another model in the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: emailPrompt(email, courses) }],
    });
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) return { id: email.id, error: 'busy' };
    if (error instanceof Anthropic.APIConnectionError) {
      console.error('Anthropic connection error', error.message);
      return { id: email.id, error: 'failed' };
    }
    if (error instanceof Anthropic.APIError) {
      console.error('Anthropic error', error.status, error.message);
      return { id: email.id, error: error.status === 529 ? 'busy' : 'failed' };
    }
    console.error('Unexpected error', error);
    return { id: email.id, error: 'failed' };
  }

  // Declined (and not rescued by the fallback): treat the email as holding no task, so it is not sent again.
  if (response.stop_reason === 'refusal') {
    console.warn('Refused', response.stop_details?.category ?? 'unknown');
    return { id: email.id, tasks: [] };
  }
  if (response.stop_reason === 'max_tokens') return { id: email.id, error: 'failed' };

  const text = response.content.find((b) => b.type === 'text')?.text;
  let raw;
  try {
    raw = JSON.parse(text ?? '');
  } catch {
    console.error('Answer was not JSON');
    return { id: email.id, error: 'failed' };
  }
  return { id: email.id, tasks: cleanTasks(raw, email, courses) };
}

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return json({ ok: false, error: 'method' }, 405);

    if (!env.ANTHROPIC_API_KEY) {
      console.error('ANTHROPIC_API_KEY is not set');
      return json({ ok: false, error: 'config' }, 500);
    }

    if (env.LIMITER) {
      const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
      const { success } = await env.LIMITER.limit({ key: ip });
      if (!success) return json({ ok: false, error: 'rate' }, 429);
    }

    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return json({ ok: false, error: 'size' }, 413);
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return json({ ok: false, error: 'json' }, 400);
    }
    const req = readRequest(body);
    if (!req) return json({ ok: false, error: 'invalid' }, 400);

    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 1, timeout: 20_000 });
    const results = await Promise.all(req.emails.map((e) => checkEmail(client, e, req.courses)));
    return json({ ok: true, results });
  },
};
