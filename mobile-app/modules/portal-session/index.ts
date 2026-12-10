import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

type PortalSessionModule = {
  getCookiesAsync(url: string): Promise<string>;
};

// Missing on web, in Expo Go and in builds made before this module was added.
const native = Platform.OS === 'web' ? null : requireOptionalNativeModule<PortalSessionModule>('PortalSession');

/** Whether this build can hand the portal session to the server watch. */
export const canReadPortalSession = (): boolean => !!native;

/** The cookies the app's web views hold for `url` ("name=value; …"); "" when none or not available. */
export async function readPortalCookies(url: string): Promise<string> {
  if (!native) return '';
  try {
    return (await native.getCookiesAsync(url)) ?? '';
  } catch {
    return '';
  }
}
