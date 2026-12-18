/**
 * Each university's logo for the import's university picker (components/UniversityPicker.tsx),
 * taken from the university's own website or portal in December 2026 (assets/universities).
 * Jeddah International College's logo is white: it sits on a dark tile (`dark`).
 */
/** A bundled image (require() gives its asset id). */
type Asset = number;

export const UNIVERSITY_LOGOS: Record<string, { source: Asset; dark?: boolean }> = {
  qu: { source: require('../../../assets/universities/qu.webp') },
  iu: { source: require('../../../assets/universities/iu.png') },
  psau: { source: require('../../../assets/universities/psau.svg') },
  psu: { source: require('../../../assets/universities/psu.png') },
  bu: { source: require('../../../assets/universities/bu.svg') },
  ub: { source: require('../../../assets/universities/ub.svg') },
  ut: { source: require('../../../assets/universities/ut.svg') },
  mu: { source: require('../../../assets/universities/mu.png') },
  uom: { source: require('../../../assets/universities/uom.png') },
  um: { source: require('../../../assets/universities/um.webp') },
  kku: { source: require('../../../assets/universities/kku.svg') },
  ksu: { source: require('../../../assets/universities/ksu.png') },
  vision: { source: require('../../../assets/universities/vision.svg') },
  amc: { source: require('../../../assets/universities/amc.png') },
  aec: { source: require('../../../assets/universities/aec.svg') },
  gc: { source: require('../../../assets/universities/gc.png') },
  inaya: { source: require('../../../assets/universities/inaya.jpg') },
  fayha: { source: require('../../../assets/universities/fayha.png') },
  jic: { source: require('../../../assets/universities/jic.png'), dark: true },
  rcjy: { source: require('../../../assets/universities/rcjy.png') },
};
