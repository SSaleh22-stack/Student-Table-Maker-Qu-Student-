/**
 * The AI check's pure side: which emails go to it, what of them is sent, and how its answers
 * become items (the sending is in aiCheck.ts, and happens only when the student allowed it).
 *
 * The app's own rules (mailItems.ts) read Blackboard's emails. An email goes to the AI check only
 * when the rules cannot decide:
 * - a Blackboard email in a layout the rules do not know, that mentions a test or an assignment;
 * - an instructor's announcement that has a date but no word saying what it is about, or that is
 *   about a test or an assignment but gives no date the rules can read ("next Sunday");
 * - a "due soon" email without a due date the rules can read;
 * - an email from university staff (an @qu.edu.sa address that is not a student's own number)
 *   that mentions a test or an assignment. Replies are left out: they are conversations.
 *
 * Before sending, links, email addresses, phone numbers and long numbers (university numbers),
 * the greeting line, the signature and any quoted earlier email are removed, and the text is cut
 * to 2000 characters. The sender's name and address are never sent.
 *
 * No app imports, so the tests can run it in Node.
 */
import { kindOf, matchCourse, type CourseRef } from './items.ts';
import { blackboardCourse, isBlackboardMail, parseBlackboardEmail, type MailMessage } from './mailItems.ts';
import { normalizeTitle, type FoundItem, type ItemKind } from './merge.ts';

/** One email as it is sent to the AI check (and kept on the phone until it was checked). */
export interface AiEmail {
  /** Outlook's id for the message. */
  id: string;
  source: 'blackboard' | 'staff';
  /** ms */
  received: number;
  subject: string;
  text: string;
  /** Blackboard's code for the course ('CS211'), when the email has one. */
  course?: string;
}

/** A task the AI check found in one email (already checked by the Worker). */
export interface AiTask {
  kind: ItemKind;
  title: string;
  /** 'YYYY-MM-DD', the day it is due or held. */
  date: string | null;
  /** 'HH:MM', Saudi time. */
  time: string | null;
  /** The student's course code it is for. */
  course: string | null;
  confidence: 'high' | 'medium' | 'low';
}

const MAX_TEXT = 2000;
const MAX_SUBJECT = 200;
const SAUDI_OFFSET_MIN = 180;

/** Any address at the university (qu.edu.sa or one of its subdomains). */
const QU_ADDRESS = /^([^@\s]+)@(?:[a-z0-9-]+\.)*qu\.edu\.sa$/i;

/**
 * From a member of university staff: a qu.edu.sa address that is not a student's (their address
 * is their university number), not an automatic sender, and not the student's own.
 */
export const isStaffMail = (m: Pick<MailMessage, 'from'>, own?: string | null): boolean => {
  const from = m.from.trim().toLowerCase();
  const local = QU_ADDRESS.exec(from)?.[1];
  if (!local) return false;
  if (/^\d+$/.test(local)) return false;
  if (/no-?reply|do-?not-?reply|blackboard|^lms|mailer-daemon|postmaster/.test(local)) return false;
  return !own || from !== own.trim().toLowerCase();
};

/** 'RE: Quiz', 'رد: الواجب': part of a conversation, not an announcement. */
const isReply = (subject: string) => /^\s*(?:re|aw|sv|رد|الرد)\s*[:：]/i.test(subject);

/** A Blackboard email the rules in mailItems.ts could not decide about. */
const blackboardUnclear = (m: MailMessage): boolean => {
  const p = parseBlackboardEmail(m);
  if (!p) return kindOf(`${m.subject}\n${m.body}`) !== 'other';
  if (p.header.kind === 'announcement') {
    const about = kindOf(`${p.title}\n${m.body}`) !== 'other';
    // About a test or an assignment but no date, or a date but no word saying what it is.
    return about !== !!p.due;
  }
  return p.header.kind === 'due' && !p.due;
};

/** Links, email addresses, phone numbers and long numbers out of one line. */
const scrubLine = (l: string) =>
  l
    .replace(/<(?:https?|mailto):[^>]*>/gi, ' ')
    .replace(/(?:https?:\/\/|www\.)\S+/gi, ' ')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, ' ')
    .replace(/\[(?:image|cid)[^\]]*\]/gi, ' ')
    // Saudi mobile and landline numbers, with or without spaces and dashes.
    .replace(/(?:\+?966[\s-]?|0)5\d(?:[\s-]?\d){7}/g, ' ')
    .replace(/(?:\+?966[\s-]?|0)1\d(?:[\s-]?\d){7}/g, ' ')
    // Other international numbers, and any run of 7 or more digits (university numbers, IDs).
    .replace(/\+\d{1,3}(?:[\s-]?\d){7,}/g, ' ')
    .replace(/\d{7,}/g, ' ')
    .replace(/[ \t ]+/g, ' ')
    .trim();

// (\b does not see Arabic letters as word letters, so Arabic words end at a space or mark instead.)
const AR_END = '(?=\\s|$|[,،.:!])';
const GREETING = new RegExp(
  `^(?:(?:dear|hi|hello|hey|good (?:morning|afternoon|evening))\\b|(?:عزيزي|عزيزتي|أعزائي|اعزائي|أخي|اخي|أختي|اختي)${AR_END})`,
  'i',
);
const SIGN_OFF = new RegExp(
  `^(?:(?:(?:best|kind|warm)\\s+)?regards|(?:many\\s+)?thanks|thank you|sincerely|cheers)\\b|^(?:مع (?:خالص )?(?:التحية|التحيات|الشكر)|تحياتي|وتقبلوا|شكرا|شكراً|والسلام)${AR_END}`,
  'i',
);
const QUOTE_START = /^(?:-{2,}\s*original message|_{8,}|from:\s|sent:\s|من:\s|مرسل:\s|أرسل:\s|on .+ wrote:\s*$)/i;

/** The email's text as it is sent: personal details, greeting, signature and quoted emails cut out. */
export const scrub = (body: string): string => {
  const lines = body.split(/\r?\n/).map(scrubLine);
  // Quoted earlier emails, then the signature.
  let end = lines.findIndex((l, i) => i > 0 && QUOTE_START.test(l));
  if (end < 0) end = lines.length;
  const sign = lines.findIndex((l, i) => i >= 2 && i < end && l.length <= 40 && SIGN_OFF.test(l));
  if (sign >= 0) end = sign;
  const kept = lines.slice(0, end).filter((l, i) => !(i < 3 && l.length <= 60 && GREETING.test(l)));
  return kept
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_TEXT);
};

/**
 * The emails to ask the AI check about (see the top of this file). `own`: the student's address,
 * so their own emails are left out.
 */
export const unclearMail = (messages: readonly MailMessage[], own?: string | null): AiEmail[] => {
  const out: AiEmail[] = [];
  for (const m of messages) {
    if (isReply(m.subject)) continue;
    let source: AiEmail['source'];
    let course: string | undefined;
    if (isBlackboardMail(m)) {
      if (!blackboardUnclear(m)) continue;
      source = 'blackboard';
      course = blackboardCourse(m.body);
    } else if (isStaffMail(m, own) && kindOf(`${m.subject}\n${m.body}`) !== 'other') {
      source = 'staff';
    } else continue;
    const subject = scrubLine(m.subject).slice(0, MAX_SUBJECT);
    const text = scrub(m.body);
    if (!subject && !text) continue;
    out.push({ id: m.id, source, received: m.received, subject, text, ...(course ? { course } : {}) });
  }
  return out;
};

const KINDS: readonly ItemKind[] = ['assignment', 'test', 'other'];
const LEVELS = ['high', 'medium', 'low'] as const;

/** One task from the Worker's answer, or null when it is not in the agreed shape. */
const readTask = (v: unknown): AiTask | null => {
  if (!v || typeof v !== 'object') return null;
  const t = v as Record<string, unknown>;
  if (!KINDS.includes(t.kind as ItemKind) || !LEVELS.includes(t.confidence as AiTask['confidence'])) return null;
  if (typeof t.title !== 'string' || !t.title.trim()) return null;
  const date = typeof t.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.date) ? t.date : null;
  return {
    kind: t.kind as ItemKind,
    title: t.title.trim().slice(0, 80),
    date,
    time: date && typeof t.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t.time) ? t.time : null,
    course: typeof t.course === 'string' && t.course ? t.course : null,
    confidence: t.confidence as AiTask['confidence'],
  };
};

/**
 * The Worker's answer: for each email id, its tasks (checked, so it is done) or 'retry' (the
 * Worker could not check it this time). Null when the answer is not the Worker's.
 */
export const readAiAnswer = (json: unknown): Map<string, AiTask[] | 'retry'> | null => {
  if (!json || typeof json !== 'object' || (json as { ok?: unknown }).ok !== true) return null;
  const results = (json as { results?: unknown }).results;
  if (!Array.isArray(results)) return null;
  const out = new Map<string, AiTask[] | 'retry'>();
  for (const r of results) {
    if (!r || typeof r !== 'object' || typeof (r as { id?: unknown }).id !== 'string') continue;
    const { id, tasks } = r as { id: string; tasks?: unknown };
    out.set(id, Array.isArray(tasks) ? tasks.map(readTask).filter((t): t is AiTask => !!t) : 'retry');
  }
  return out;
};

/**
 * The tasks the AI check is sure of, as items. They are keyed like the rules' mail items, so the
 * same homework found both ways stays one; and they are "loose" like announcements, since their
 * titles are the email's own words.
 */
export const itemsFromAi = (email: AiEmail, tasks: readonly AiTask[], courses: readonly CourseRef[]): FoundItem[] => {
  const out: FoundItem[] = [];
  for (const t of tasks) {
    if (t.confidence !== 'high' || !t.title) continue;
    let due: number | null = null;
    let allDay = false;
    if (t.date) {
      const [y, mo, d] = t.date.split('-').map(Number);
      if (t.time) {
        const [h, mi] = t.time.split(':').map(Number);
        due = Date.UTC(y, mo - 1, d, h, mi) - SAUDI_OFFSET_MIN * 60000;
      } else {
        due = new Date(y, mo - 1, d).getTime();
        allDay = true;
      }
    }
    const course = (t.course ? matchCourse(t.course, courses) : undefined) ?? (email.course ? matchCourse(email.course, courses) : undefined);
    const courseCode = course?.code ?? t.course ?? email.course;
    const day = due !== null ? new Date(due + SAUDI_OFFSET_MIN * 60000).toISOString().slice(0, 10) : 'nodate';
    const key = `mail:${courseCode ?? '-'}:${normalizeTitle(t.title)}:${day}`;
    if (out.some((i) => i.key === key)) continue;
    out.push({
      key,
      title: t.title,
      courseCode,
      courseName: course?.name || undefined,
      due,
      allDay,
      kind: t.kind,
      received: email.received,
      loose: true,
    });
  }
  return out;
};
