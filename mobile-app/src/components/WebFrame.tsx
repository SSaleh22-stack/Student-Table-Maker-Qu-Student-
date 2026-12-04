import { useImperativeHandle, useRef, useState, type ComponentType, type Ref } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import RNWebView, { type WebViewNavigation, type WebViewProps } from 'react-native-webview';

import { AppText } from '@/components/AppText';
import { Icon } from '@/components/Icon';
import { Button } from '@/components/ui';
import { tr } from '@/lib/i18n';
import { colors } from '@/lib/theme';
import { httpsUpgrade } from '@/lib/webNav';

interface WebViewInstance {
  injectJavaScript: (script: string) => void;
  reload: () => void;
  goBack: () => void;
  goForward: () => void;
}

// react-native-webview declares its class with a default generic of `undefined`, which turns
// the props into `never` under TypeScript 6. This alias restores the real props.
const WebView = RNWebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewInstance> }>;

export interface WebFrameHandle {
  inject: (js: string) => void;
  reload: () => void;
  goBack: () => void;
  goForward: () => void;
  load: (url: string) => void;
}

export interface WebFrameNavState {
  url: string;
  canGoBack: boolean;
  canGoForward: boolean;
  loading: boolean;
}

export interface WebFrameProps {
  ref?: Ref<WebFrameHandle>;
  uri: string;
  /** Runs after every page load */
  injectedJavaScript?: string;
  onMessage?: (data: string) => void;
  onNavigation?: (state: WebFrameNavState) => void;
  onProgress?: (progress: number) => void;
  /** Pages allowed inside the frame; anything else opens in the phone's browser. */
  allowUrl: (url: string) => boolean;
  /**
   * When set, pages outside `allowUrl` are not opened at all: this is called instead, so the
   * screen can offer to open them (used for Qeeem, whose ads and redirects should never pull
   * the student out of the app).
   */
  onBlocked?: (url: string) => void;
}

/**
 * A website shown inside the app (portal, Qeeem).
 *
 * The page can die under the app: iOS ends a web view's content process when memory runs low
 * (often while the app sits in the background), which leaves a white frame where nothing runs, and
 * Android can lose its render process. iOS reloads the same page; Android gets a new web view at the
 * last address. A page that fails to load shows a message with a Retry button.
 */
export function WebFrame({
  ref,
  uri,
  injectedJavaScript,
  onMessage,
  onNavigation,
  onProgress,
  allowUrl,
  onBlocked,
}: WebFrameProps) {
  const web = useRef<WebViewInstance>(null);
  /** The last address the frame showed, for a new web view after Android lost the old one. */
  const lastUrl = useRef(uri);
  const [source, setSource] = useState({ uri });
  /** Bumped to replace the web view (Android render process gone). */
  const [generation, setGeneration] = useState(0);

  useImperativeHandle(ref, () => ({
    inject: (js) => web.current?.injectJavaScript(js),
    reload: () => web.current?.reload(),
    goBack: () => web.current?.goBack(),
    goForward: () => web.current?.goForward(),
    load: (url) => web.current?.injectJavaScript(`window.location.href = ${JSON.stringify(url)}; true;`),
  }));

  const onNav = (nav: WebViewNavigation) => {
    if (nav.url && !nav.loading) lastUrl.current = nav.url;
    onNavigation?.({ url: nav.url, canGoBack: nav.canGoBack, canGoForward: nav.canGoForward, loading: nav.loading });
  };

  return (
    <WebView
      key={generation}
      ref={web}
      source={source}
      style={styles.web}
      // The library opens any address outside this list in the phone's browser before
      // onShouldStartLoadWithRequest runs, so http must pass here: the handler below upgrades an
      // allowed http hop (a redirect) to https and sends everything else out itself.
      originWhitelist={['https://*', 'http://*']}
      injectedJavaScript={injectedJavaScript}
      onMessage={(e) => onMessage?.(e.nativeEvent.data)}
      onNavigationStateChange={onNav}
      onLoadProgress={(e) => onProgress?.(e.nativeEvent.progress)}
      onShouldStartLoadWithRequest={(req) => {
        // Frames inside the page (Cloudflare's security check, embeds) load in place: they are
        // part of the page, never a reason to leave the app.
        if (req.isTopFrame === false) return true;
        if (allowUrl(req.url)) return true;
        // An allowed page reached over plain http (a redirect) loads over https, in the frame.
        const secure = httpsUpgrade(req.url, allowUrl);
        if (secure) {
          web.current?.injectJavaScript(`window.location.replace(${JSON.stringify(secure)}); true;`);
          return false;
        }
        if (onBlocked) {
          if (/^https?:/i.test(req.url)) onBlocked(req.url);
          return false;
        }
        // Other websites open in the phone's browser; app links (e.g. the Nafath app, tel:, mailto:)
        // open the matching app. Script and file URLs are never followed.
        if (!/^(javascript|data|file|blob|about|content):/i.test(req.url)) {
          Linking.openURL(req.url).catch(() => {});
        }
        return false;
      }}
      // iOS: the page's process was ended (low memory). Reloading starts a new one on the same page.
      onContentProcessDidTerminate={() => web.current?.reload()}
      // Android: the web view cannot be used again, so a new one opens the last page.
      onRenderProcessGone={() => {
        setSource({ uri: lastUrl.current });
        setGeneration((g) => g + 1);
      }}
      renderError={() => <LoadError onRetry={() => web.current?.reload()} />}
      sharedCookiesEnabled
      javaScriptEnabled
      domStorageEnabled
      setSupportMultipleWindows={false}
      allowsBackForwardNavigationGestures
      pullToRefreshEnabled
    />
  );
}

/** Shown over the frame when a page could not load (offline, the site down). */
function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <View style={styles.error} accessibilityLiveRegion="polite">
      <Icon name="alert" size={28} color={colors.muted} />
      <AppText weight="semibold" size={15} align="center">
        {tr('تعذّر فتح الصفحة', 'The page could not open')}
      </AppText>
      <AppText size={13} color={colors.muted} align="center">
        {tr('تحقق من اتصالك بالإنترنت ثم حاول مرة أخرى.', 'Check your internet connection, then try again.')}
      </AppText>
      <Button label={tr('إعادة المحاولة', 'Try again')} icon="refresh" variant="soft" onPress={onRetry} />
    </View>
  );
}

const styles = StyleSheet.create({
  web: { flex: 1, backgroundColor: '#FFFFFF' },
  error: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    padding: 24,
    backgroundColor: colors.surface,
  },
});
