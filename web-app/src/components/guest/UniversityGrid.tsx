/**
 * «اختر جامعتك أو كليتك»: the import's first step, as in the app (components/UniversityPicker.tsx):
 * every university the import can read, as logo tiles with a search box. QU always first, then the
 * one picked last time («آخر استخدام»), then the rest.
 */
import React, { useMemo, useState } from 'react';
import Icon from '../Icon';
import { DARK_LOGOS, LOGOS, pickerOrder, searchUniversities, viaApp, WEB_UNIVERSITIES, type University } from '../../lib/guestImport';
import { useTr } from './words';

export function UniversityLogo({ id, size = 'md' }: { id: string; size?: 'sm' | 'md' }) {
  const src = LOGOS[id];
  return (
    <span className={`gi-logo gi-logo-${size}${DARK_LOGOS.has(id) ? ' is-dark' : ''}`} aria-hidden="true">
      {src ? <img src={src} alt="" /> : <Icon name="university" size={22} />}
    </span>
  );
}

const UniversityGrid: React.FC<{ lastId: string | null; onPick: (u: University) => void }> = ({ lastId, onPick }) => {
  const tr = useTr();
  const [q, setQ] = useState('');
  const hits = useMemo(() => searchUniversities(pickerOrder(WEB_UNIVERSITIES, lastId), q), [lastId, q]);

  return (
    <div className="gi-unis">
      <p className="gi-lead">{tr('اختر جامعتك أو كليتك، ونجلب المقررات المطروحة من موقعها بدون تسجيل الدخول.', 'Choose your university or college, and we bring its offered courses from its website, no sign-in needed.')}</p>
      <label className="gi-search">
        <Icon name="search" size={18} />
        <input
          className="gi-search-input"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={tr('ابحث باسم الجامعة أو الكلية', 'Search by university or college name')}
          aria-label={tr('بحث', 'Search')}
        />
      </label>
      {hits.length === 0 ? (
        <div className="gi-empty-note">{tr('لا توجد جامعة بهذا الاسم', 'No university by that name')}</div>
      ) : (
        <ul className="gi-uni-grid">
          {hits.map(({ university: u, alias }) => (
            <li key={u.id}>
              <button type="button" className="gi-uni" onClick={() => onPick(u)}>
                <UniversityLogo id={u.id} />
                <span className="gi-uni-name">{tr(u.name, u.nameEn)}</span>
                {alias ? <span className="gi-uni-alias">{tr(alias.name, alias.nameEn)}</span> : null}
                {u.id === lastId ? <span className="gi-tag">{tr('آخر استخدام', 'Last used')}</span> : null}
                {viaApp(u) ? <span className="gi-tag is-app">{tr('عبر التطبيق', 'In the app')}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default UniversityGrid;
