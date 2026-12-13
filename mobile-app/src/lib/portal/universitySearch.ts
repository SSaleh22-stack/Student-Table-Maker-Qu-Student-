/**
 * The import's university search (components/UniversityPicker.tsx): by the Arabic or English name,
 * or by another name it is known by (its aliases: the colleges on its portal), with that name, so the
 * tile can say why it came up.
 *
 * Runs in plain Node too (the tests).
 */
import { normalizeName } from './plans.ts';
import { QU_ID, type University } from './universities.ts';

/**
 * The picker's order: QU always first (the app's own university), then the one picked last time
 * (tagged «آخر استخدام»), then the rest as listed.
 */
export function pickerOrder(list: University[], lastId: string | null): University[] {
  const qu = list.filter((u) => u.id === QU_ID);
  const last = lastId && lastId !== QU_ID ? list.filter((u) => u.id === lastId) : [];
  return [...qu, ...last, ...list.filter((u) => u.id !== QU_ID && u.id !== lastId)];
}

export interface UniversityHit {
  university: University;
  /** The other name the search matched, when it wasn't the university's own */
  alias?: { name: string; nameEn: string };
}

/** Hamza forms, ta marbuta, alef maqsura and diacritics aside; any case. */
const plain = (s: string): string => normalizeName(s).toLowerCase();

export function searchUniversities(list: University[], query: string): UniversityHit[] {
  const q = plain(query);
  if (!q) return list.map((university) => ({ university }));
  const hits: UniversityHit[] = [];
  for (const university of list) {
    if (plain(university.name).includes(q) || plain(university.nameEn).includes(q)) {
      hits.push({ university });
      continue;
    }
    const alias = university.aliases?.find((a) => plain(a.name).includes(q) || plain(a.nameEn).includes(q));
    if (alias) hits.push({ university, alias });
  }
  return hits;
}
