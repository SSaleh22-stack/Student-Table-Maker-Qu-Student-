import { useEffect } from 'react';

import { EXTRACTOR_BUNDLE } from '@/lib/portal/extractor.generated';

declare global {
  interface Window {
    __quExtract?: (doc: Document) => unknown[];
  }
}

/**
 * Web preview: the browser has a DOM, so the saved page is parsed right here (DOMParser
 * documents are inert: their scripts never run).
 */
export function PageExtractor({ html, onMessage }: { html: string; onMessage: (data: string) => void }) {
  useEffect(() => {
    try {
      if (!window.__quExtract) new Function(EXTRACTOR_BUNDLE)();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      onMessage(JSON.stringify({ type: 'courses', courses: window.__quExtract?.(doc) ?? [] }));
    } catch (e) {
      onMessage(JSON.stringify({ type: 'error', message: String(e) }));
    }
  }, [html, onMessage]);
  return null;
}
