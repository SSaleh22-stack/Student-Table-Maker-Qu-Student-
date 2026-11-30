/**
 * iPhone / iPad: opens the import screen when Safari left courses for the app (the Safari
 * extension or the share-sheet action, lib/portal/sharedImport.ts) and the app was opened some
 * other way than its qustudent://import-shared link (Safari did not offer to open it, or the
 * student tapped the app icon instead). Mounted once in the root layout; renders nothing.
 */
import { router, usePathname } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';

import { hasSafariImport } from '@/lib/portal/sharedImport';

/** Lets the app's own link reach /import-shared first, so the screen is never opened twice. */
const SETTLE_MS = 800;

export function SharedImportWatcher() {
  if (Platform.OS !== 'ios') return null;
  return <Watch />;
}

function Watch() {
  const pathname = usePathname();
  const path = useRef(pathname);
  useEffect(() => {
    path.current = pathname;
  }, [pathname]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (path.current !== '/import-shared' && hasSafariImport()) router.push('/import-shared');
      }, SETTLE_MS);
    };
    check();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') check();
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, []);

  return null;
}
