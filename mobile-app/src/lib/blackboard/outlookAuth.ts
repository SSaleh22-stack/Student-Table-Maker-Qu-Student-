/**
 * Microsoft sign-in for reading Blackboard's emails in the student's university Outlook (iOS and
 * Android). Same app registration and the same PKCE flow as the OneDrive backup
 * (notebook/backup/oneDriveAuth.ts), but its own sign-in: the student may back up to a personal
 * OneDrive and read mail from their @qu.edu.sa account.
 *
 * - Scopes: Mail.Read (read the mailbox; only emails from Blackboard are looked at, on the phone),
 *   User.Read (the account name shown on the Blackboard screen), offline_access (a refresh token,
 *   so the background check works without signing in again).
 * - The university's Microsoft admins can stop students from giving apps mail access. Microsoft
 *   then answers the sign-in with an error and `signIn` reports 'denied'.
 * - Redirect: qustudent://onedrive, the URI already registered for the app. It only carries the
 *   code back to the app, so both sign-ins can share it.
 * - Tokens are kept in the keychain / keystore readable after the first unlock, so the background
 *   check can use them while the phone is locked.
 */
import {
  AuthRequest,
  ResponseType,
  exchangeCodeAsync,
  refreshAsync,
  type DiscoveryDocument,
} from 'expo-auth-session';
import * as SecureStore from 'expo-secure-store';

import { onedriveClientId, onedriveRedirectUri } from '@/notebook/backup/oneDriveAuth';

export const OUTLOOK_SCOPES = ['Mail.Read', 'User.Read', 'offline_access'];

const DISCOVERY: DiscoveryDocument = {
  authorizationEndpoint: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
  tokenEndpoint: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
};

const REFRESH_KEY = 'qu-student.outlook.refresh';
const ACCOUNT_KEY = 'qu-student.outlook.account';
const STORE_OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

/** Refresh the access token this long before it expires (ms). */
const EARLY_MS = 2 * 60_000;

export type OutlookFailure = 'unavailable' | 'signed-out' | 'revoked' | 'denied' | 'network';

let access: { token: string; expiresAt: number } | null = null;

const textOf = (e: unknown): string =>
  e instanceof Error ? `${(e as { code?: string }).code ?? ''} ${e.message}` : String(e);

function failureOf(e: unknown): OutlookFailure {
  const t = textOf(e);
  // AADSTS65001 / 90094 / 90095: consent needed from an admin, or user consent turned off.
  if (/AADSTS(65001|90094|90095|65004)|admin|consent/i.test(t) && !/invalid_grant/i.test(t)) return 'denied';
  if (/invalid_grant|interaction_required/i.test(t)) return 'revoked';
  if (/network|timed? ?out|timeout|failed to fetch|offline|ENOTFOUND|UnknownHost/i.test(t)) return 'network';
  return 'signed-out';
}

const saveRefresh = async (token: string | undefined) => {
  if (token) await SecureStore.setItemAsync(REFRESH_KEY, token, STORE_OPTIONS);
};

async function fetchAccount(token: string): Promise<string> {
  try {
    const res = await fetch('https://graph.microsoft.com/v1.0/me?$select=userPrincipalName,mail,displayName', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return 'Outlook';
    const me = (await res.json()) as { mail?: string | null; userPrincipalName?: string | null; displayName?: string | null };
    return me.mail || me.userPrincipalName || me.displayName || 'Outlook';
  } catch {
    return 'Outlook';
  }
}

export const outlookAvailable = (): boolean => !!onedriveClientId();

/** Interactive sign-in in the system browser (Microsoft's account page). */
export async function signInOutlook(): Promise<
  { ok: true; account: string } | { ok: false; error: OutlookFailure | 'cancelled'; message?: string }
> {
  const clientId = onedriveClientId();
  if (!clientId) return { ok: false, error: 'unavailable' };
  const redirectUri = onedriveRedirectUri();
  try {
    const req = new AuthRequest({
      clientId,
      scopes: OUTLOOK_SCOPES,
      redirectUri,
      responseType: ResponseType.Code,
      usePKCE: true,
      extraParams: { prompt: 'select_account' },
    });
    const res = await req.promptAsync(DISCOVERY);
    if (res.type === 'error') {
      const why = `${res.params?.error ?? ''} ${res.params?.error_description ?? ''}`;
      return { ok: false, error: failureOf(new Error(why)), message: why.trim().slice(0, 300) };
    }
    if (res.type !== 'success' || !res.params.code) return { ok: false, error: 'cancelled' };
    const tokens = await exchangeCodeAsync(
      { clientId, code: res.params.code, redirectUri, extraParams: req.codeVerifier ? { code_verifier: req.codeVerifier } : undefined },
      DISCOVERY,
    );
    access = { token: tokens.accessToken, expiresAt: Date.now() + (tokens.expiresIn ?? 3600) * 1000 };
    await saveRefresh(tokens.refreshToken);
    const account = await fetchAccount(tokens.accessToken);
    await SecureStore.setItemAsync(ACCOUNT_KEY, account, STORE_OPTIONS);
    return { ok: true, account };
  } catch (e) {
    return { ok: false, error: failureOf(e), message: textOf(e).slice(0, 300) };
  }
}

/** An access token for Graph, or why there is none. */
export async function outlookToken(): Promise<string | { error: OutlookFailure }> {
  const clientId = onedriveClientId();
  if (!clientId) return { error: 'unavailable' };
  if (access && access.expiresAt - EARLY_MS > Date.now()) return access.token;
  access = null;
  let refreshToken: string | null = null;
  try {
    refreshToken = await SecureStore.getItemAsync(REFRESH_KEY, STORE_OPTIONS);
  } catch {
    refreshToken = null;
  }
  if (!refreshToken) return { error: 'signed-out' };
  try {
    const tokens = await refreshAsync({ clientId, refreshToken, scopes: OUTLOOK_SCOPES }, DISCOVERY);
    access = { token: tokens.accessToken, expiresAt: Date.now() + (tokens.expiresIn ?? 3600) * 1000 };
    // Microsoft rotates refresh tokens: keep the newest.
    await saveRefresh(tokens.refreshToken);
    return tokens.accessToken;
  } catch (e) {
    return { error: failureOf(e) };
  }
}

export async function outlookAccount(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(ACCOUNT_KEY, STORE_OPTIONS);
  } catch {
    return null;
  }
}

export async function signOutOutlook(): Promise<void> {
  access = null;
  await SecureStore.deleteItemAsync(REFRESH_KEY, STORE_OPTIONS).catch(() => {});
  await SecureStore.deleteItemAsync(ACCOUNT_KEY, STORE_OPTIONS).catch(() => {});
}
