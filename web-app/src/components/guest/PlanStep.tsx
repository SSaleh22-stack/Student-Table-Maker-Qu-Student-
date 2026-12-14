/**
 * «اختر المقررات»: the import's second step, as in the app (components/PlanPicker.tsx). The major's
 * study plan, one section per level that opens and closes; a level's box ticks all its offered
 * courses at once, and each course can be ticked on its own. Search looks through the whole plan.
 * Nothing ticked imports every offered course.
 *
 * Plan courses not offered this term show greyed («غير مطروح هذا الفصل»). Offered courses the plan
 * doesn't list come last («مقررات أخرى مطروحة»). A major without a published plan lists its offered
 * courses without levels. Courses already in the timetable start ticked and say «في جدولك».
 */
import React, { useMemo, useState } from 'react';
import Icon from '../Icon';
import type { Course } from '../../types';
import { ELECTIVES, levelOrder, normalizeName, planCode, type Plan } from '../../lib/guestImport';
import { coursesCount, hoursText, importLabel, sectionsCount, useTr, type Tr } from './words';

const OTHERS = 'others';
const TIMETABLE = 'timetable';

interface Item {
  /** Without spaces, as plans and offered courses are matched */
  code: string;
  /** As the university writes it («101 عرب»); code when it isn't offered */
  shown?: string;
  name: string;
  hours?: string;
  /** Offered sections this term (none: not offered) */
  sections: number;
}

interface Group {
  key: string;
  title: string | null;
  items: Item[];
}

/** A level's heading: «المستوى الأول» as it is ("Level 1" in English), electives by name. */
const levelTitle = (tr: Tr, level: string): string => {
  if (level === ELECTIVES) return tr('المقررات الاختيارية', 'Electives');
  const n = levelOrder(level);
  if (level.startsWith('المستوى') && n >= 1 && n < 99) return tr(level, `Level ${n}`);
  return level;
};

/** «CS 211» → "CS 211"; codes keep the university's own spacing */
const showCode = (code: string) => code.replace(/\s+/g, ' ').trim();

export interface PlanStepProps {
  major: string;
  termLabel: string;
  /** The term's offered sections (plus the timetable's kept ones) */
  courses: Course[];
  /** The plan; undefined while it loads, null when the major has none */
  plan: Plan | null | undefined;
  /** Codes ticked last time */
  initial: string[];
  /** Codes with a section in the timetable */
  inTimetable: Set<string>;
  /** From the server's backup copy: «قبل 3 أيام» (a banner with «تحديث») */
  savedAgo?: string;
  /** «تحديث»: read QU again; false when it still can't be reached */
  onRefresh?: () => Promise<boolean>;
  /** KSU: the chosen sections' times being read */
  progress?: { done: number; total: number } | null;
  /** KSU: what went wrong reading the times */
  problem?: string | null;
  onImport: (codes: string[]) => void;
}

const PlanStep: React.FC<PlanStepProps> = ({ major, termLabel, courses, plan, initial, inTimetable, savedAgo, onRefresh, progress, problem, onImport }) => {
  const tr = useTr();
  const offered = useMemo(() => {
    const byCode = new Map<string, { name: string; hours?: string; sections: number; shown: string }>();
    for (const c of courses) {
      const code = planCode(c.code);
      const had = byCode.get(code);
      if (had) had.sections++;
      else byCode.set(code, { name: c.name, hours: c.hours, sections: 1, shown: showCode(c.code) });
    }
    return byCode;
  }, [courses]);

  const groups = useMemo((): Group[] => {
    if (plan === undefined) return [];
    const inPlan = new Set<string>();
    const out: Group[] = [];
    if (plan) {
      const levels = new Map<string, Item[]>();
      for (const c of plan.courses) {
        if (inPlan.has(c.code)) continue;
        inPlan.add(c.code);
        const o = offered.get(c.code);
        const items = levels.get(c.level) ?? [];
        items.push({ code: c.code, shown: o?.shown, name: c.name, hours: c.hours ?? o?.hours, sections: o?.sections ?? 0 });
        levels.set(c.level, items);
      }
      [...levels.keys()]
        .sort((a, b) => levelOrder(a) - levelOrder(b))
        .forEach((level) => out.push({ key: level, title: levelTitle(tr, level), items: levels.get(level)! }));
    }
    const rest = [...offered]
      .filter(([code]) => !inPlan.has(code))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([code, o]) => ({ code, shown: o.shown, name: o.name, hours: o.hours, sections: o.sections }));
    const mine = rest.filter((i) => inTimetable.has(i.code));
    const others = rest.filter((i) => !inTimetable.has(i.code));
    if (mine.length) out.unshift({ key: TIMETABLE, title: tr('في جدولك', 'In your timetable'), items: mine });
    if (others.length) out.push({ key: OTHERS, title: plan || mine.length ? tr('مقررات أخرى مطروحة', 'Other offered courses') : null, items: others });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, offered, inTimetable]);

  const [picked, setPicked] = useState<Set<string>>(() => new Set([...initial, ...inTimetable].filter((c) => offered.has(c))));
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [q, setQ] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [stillDown, setStillDown] = useState(false);
  const busy = !!progress;

  const refresh = async () => {
    if (!onRefresh || refreshing) return;
    setRefreshing(true);
    const ok = await onRefresh();
    setRefreshing(false);
    setStillDown(!ok);
  };

  const query = normalizeName(q).toUpperCase().replace(/\s+/g, ' ');
  const shown = useMemo(() => {
    if (!query) return groups;
    const codeQuery = query.replace(/\s+/g, '');
    return groups
      .map((g) => ({ ...g, items: g.items.filter((i) => i.code.includes(codeQuery) || normalizeName(i.name).toUpperCase().includes(query)) }))
      .filter((g) => g.items.length > 0);
  }, [groups, query]);

  const toggle = (code: string) =>
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });

  const toggleLevel = (g: Group) => {
    const codes = g.items.filter((i) => i.sections > 0).map((i) => i.code);
    const all = codes.every((c) => picked.has(c));
    setPicked((s) => {
      const next = new Set(s);
      for (const c of codes) {
        if (all) next.delete(c);
        else next.add(c);
      }
      return next;
    });
    if (!all) setOpen((s) => new Set(s).add(g.key));
  };

  const toggleOpen = (key: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // A level holding a ticked course starts open (also when coming back to this step).
  const isOpen = (g: Group) => !!query || !g.title || open.has(g.key) || g.items.some((i) => picked.has(i.code));
  const pickedList = [...picked];

  return (
    <>
      <div className="gi-body gi-plan">
        <p className="gi-sub">
          {major}
          {termLabel ? ` · ${termLabel}` : ''}
        </p>
        {savedAgo ? (
          <div className="gi-saved">
            <Icon name="cloud" size={18} />
            <div className="gi-saved-text">
              <strong>{tr(`نسخة محفوظة، آخر تحديث ${savedAgo}`, `Saved copy, last updated ${savedAgo}`)}</strong>
              <span>
                {stillDown
                  ? tr('ما زال موقع الجامعة لا يستجيب. حاول بعد قليل.', 'The university website still isn’t answering. Try again in a moment.')
                  : tr('قد تكون حالة الشعب تغيّرت منذ ذلك الحين', 'Sections may have changed since then')}
              </span>
            </div>
            {onRefresh ? (
              <button type="button" className="qs-btn qs-btn-text qs-btn-sm" onClick={() => void refresh()} disabled={refreshing || busy}>
                <Icon name="refresh" size={16} />
                {refreshing ? tr('جارٍ التحديث…', 'Updating…') : tr('تحديث', 'Update')}
              </button>
            ) : null}
          </div>
        ) : null}

        <label className="gi-search">
          <Icon name="search" size={18} />
          <input
            className="gi-search-input"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={tr('ابحث برمز المقرر أو اسمه', 'Search by course code or name')}
            aria-label={tr('بحث', 'Search')}
          />
        </label>

        {plan === undefined ? (
          <div className="gi-note">
            <span className="gi-spinner" aria-hidden="true" />
            <span>{tr('جارٍ تحميل الخطة الدراسية…', 'Loading the study plan…')}</span>
          </div>
        ) : (
          <>
            {plan === null && !query ? (
              <div className="gi-note">
                <Icon name="info" size={16} />
                <span>
                  {tr(
                    'لم نجد خطة هذا التخصص في موقع الجامعة، فتظهر كل مقرراته المطروحة بلا مستويات.',
                    'We couldn’t find this major’s plan on the university website, so all its offered courses show without levels.',
                  )}
                </span>
              </div>
            ) : null}
            {query ? <div className="gi-results">{shown.length ? tr('النتائج في كل الخطة', 'Results across the whole plan') : tr('لا توجد نتائج', 'No results')}</div> : null}
            <div className="gi-groups">
              {shown.map((g) => {
                const offeredItems = g.items.filter((i) => i.sections > 0);
                const count = offeredItems.filter((i) => picked.has(i.code)).length;
                const all = offeredItems.length > 0 && count === offeredItems.length;
                const opened = isOpen(g);
                return (
                  <section key={g.key} className="gi-group">
                    {g.title ? (
                      <div className="gi-group-head">
                        <input
                          type="checkbox"
                          className="gi-check"
                          checked={all}
                          ref={(el) => {
                            if (el) el.indeterminate = count > 0 && !all;
                          }}
                          disabled={!offeredItems.length || busy}
                          onChange={() => toggleLevel(g)}
                          aria-label={tr(`كل مقررات ${g.title}`, `All of ${g.title}`)}
                        />
                        <button type="button" className="gi-group-toggle" onClick={() => toggleOpen(g.key)} aria-expanded={opened}>
                          <span className="gi-group-title">{g.title}</span>
                          <span className="gi-group-count">{count ? tr(`${count} من ${g.items.length}`, `${count} of ${g.items.length}`) : coursesCount(tr, g.items.length)}</span>
                          <Icon name={opened ? 'chevronUp' : 'chevronDown'} size={18} />
                        </button>
                      </div>
                    ) : null}
                    {opened ? (
                      <ul className="gi-items">
                        {g.items.map((item) => {
                          const off = item.sections === 0;
                          const hours = hoursText(tr, item.hours);
                          const meta = off
                            ? [hours, tr('غير مطروح هذا الفصل', 'Not offered this term')].filter(Boolean).join(' · ')
                            : [hours, sectionsCount(tr, item.sections)].filter(Boolean).join(' · ');
                          return (
                            <li key={item.code}>
                              <label className={`gi-item${off ? ' is-off' : ''}`}>
                                <input type="checkbox" className="gi-check" checked={picked.has(item.code)} disabled={off || busy} onChange={() => toggle(item.code)} />
                                <span className="gi-code" dir="ltr">
                                  {item.shown ?? item.code}
                                </span>
                                <span className="gi-item-text">
                                  <span className="gi-item-name">{item.name}</span>
                                  <span className="gi-item-meta">{meta}</span>
                                </span>
                                {inTimetable.has(item.code) && !off ? <span className="gi-tag">{tr('في جدولك', 'In your timetable')}</span> : null}
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    ) : null}
                  </section>
                );
              })}
            </div>
          </>
        )}
      </div>

      <div className="gi-footer">
        {progress ? (
          <div className="gi-progress" aria-live="polite">
            <div className="gi-progress-row">
              <span className="gi-spinner" aria-hidden="true" />
              <span>
                {progress.total > 0
                  ? tr(`قراءة أوقات الشعب: ${progress.done} من ${progress.total}`, `Reading the section times: ${progress.done} of ${progress.total}`)
                  : tr('قراءة أوقات الشعب…', 'Reading the section times…')}
              </span>
            </div>
            <div className="gi-bar">
              <div className="gi-bar-fill" style={{ width: `${progress.total ? Math.round((progress.done / progress.total) * 100) : 0}%` }} />
            </div>
            <span className="gi-footer-hint">
              {tr('هذه الجامعة تعطي وقت كل شعبة على حدة، فنقرأ أوقات مقرراتك المختارة فقط.', 'This university gives each section’s time on its own, so we read only your chosen courses’ times.')}
            </span>
          </div>
        ) : (
          <>
            {problem ? (
              <div className="gi-note is-danger">
                <Icon name="alert" size={16} />
                <span>{problem}</span>
              </div>
            ) : null}
            <span className="gi-footer-hint">
              {pickedList.length === 0
                ? tr('لم تختر مقررات، فنستورد كل المقررات المطروحة', 'Nothing chosen, so we import all the offered courses')
                : pickedList
                    .slice(0, 5)
                    .map((c) => offered.get(c)?.shown ?? c)
                    .join(' · ') + (pickedList.length > 5 ? tr(` و${pickedList.length - 5} أخرى`, ` and ${pickedList.length - 5} more`) : '')}
            </span>
            <button type="button" className="qs-btn qs-btn-primary qs-btn-lg gi-main-btn" onClick={() => onImport(pickedList)} disabled={plan === undefined}>
              <Icon name="download" size={20} />
              {problem
                ? tr('إعادة المحاولة', 'Try again')
                : pickedList.length === 0
                  ? tr(`استيراد كل المقررات (${offered.size})`, `Import all courses (${offered.size})`)
                  : importLabel(tr, pickedList.length)}
            </button>
          </>
        )}
      </div>
    </>
  );
};

export default PlanStep;
