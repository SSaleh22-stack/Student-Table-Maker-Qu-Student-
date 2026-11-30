import { useRef, type ComponentType, type Ref } from 'react';
import { StyleSheet, View } from 'react-native';
import RNWebView, { type WebViewProps } from 'react-native-webview';

import { EXTRACTOR_BUNDLE } from '@/lib/portal/extractor.generated';

interface WebViewInstance {
  injectJavaScript: (script: string) => void;
}

// Same alias as WebFrame: restores the props TypeScript 6 loses on react-native-webview's class.
const WebView = RNWebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewInstance> }>;

const BLANK = '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body></body></html>';

const POST_FN = `function __quPost(m){try{window.ReactNativeWebView.postMessage(JSON.stringify(m));}catch(e){}}`;

/** Defines the extractor in the blank page, then says it is ready. */
const READY_SCRIPT = `(function(){
  ${POST_FN}
  try { ;${EXTRACTOR_BUNDLE}; __quPost({ type: 'ready' }); }
  catch (e) { __quPost({ type: 'error', message: String((e && e.message) || e) }); }
})(); true;`;

/**
 * Parses the saved page with DOMParser: the result is an inert document (its scripts never run
 * and nothing it links to loads), and the extractor reads its table like the live page.
 */
const extractScript = (html: string) => `(function(){
  ${POST_FN}
  try {
    var doc = new DOMParser().parseFromString(${JSON.stringify(html)}, 'text/html');
    __quPost({ type: 'courses', courses: window.__quExtract(doc) });
  } catch (e) {
    __quPost({ type: 'error', message: String((e && e.message) || e) });
  }
})(); true;`;

/**
 * Reads the sections out of a saved copy of the offered courses page, in a hidden web view
 * (React Native has no DOM). Answers once through onMessage with the same messages as the
 * portal import ({type:'courses'} or {type:'error'}), checked by parsePortalMessage.
 */
export function PageExtractor({ html, onMessage }: { html: string; onMessage: (data: string) => void }) {
  const web = useRef<WebViewInstance>(null);
  const sent = useRef(false);

  return (
    <View style={styles.hidden} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <WebView
        ref={web}
        source={{ html: BLANK }}
        originWhitelist={['about:*']}
        injectedJavaScript={READY_SCRIPT}
        onMessage={(e) => {
          const data = e.nativeEvent.data;
          if (!sent.current && data.includes('"ready"')) {
            sent.current = true;
            web.current?.injectJavaScript(extractScript(html));
            return;
          }
          onMessage(data);
        }}
        // Nothing ever navigates: the blank page is all this web view shows.
        onShouldStartLoadWithRequest={(req) => req.url === 'about:blank' || req.url.startsWith('data:')}
        javaScriptEnabled
        domStorageEnabled={false}
        incognito
        setSupportMultipleWindows={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' },
});
