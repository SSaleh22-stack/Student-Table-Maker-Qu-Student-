/**
 * Which universities' portals the installed app's Safari extension works on (iPhone / iPad).
 *
 * The extension (targets/safari) is built into the app, so a new portal reaches it only with a new
 * App Store build, while an over-the-air update can bring the import's screens to an older install
 * whose extension knows QU's stu-gate only. So the import offers «من Safari» for another university
 * only when the installed extension lists its portal: its manifest.json sits inside the app, at
 * PlugIns/<extension>.appex/manifest.json.
 *
 * Empty off iOS, in Expo Go (no extension), or when the manifest can't be read.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import { hostsInManifest } from './extensionHosts';

let hosts: Promise<Set<string>> | null = null;

export function safariExtensionHosts(): Promise<Set<string>> {
  hosts ??= readHosts();
  return hosts;
}

async function readHosts(): Promise<Set<string>> {
  if (Platform.OS !== 'ios') return new Set();
  try {
    const plugIns = new Directory(Paths.bundle, 'PlugIns');
    if (!plugIns.exists) return new Set();
    for (const item of plugIns.list()) {
      // The share-sheet action is an .appex too, without a manifest.
      if (!(item instanceof Directory) || !item.name.endsWith('.appex')) continue;
      const manifest = new File(item, 'manifest.json');
      if (manifest.exists) return new Set(hostsInManifest(await manifest.text()));
    }
  } catch {
    // Nothing to read: «من Safari» stays for QU only.
  }
  return new Set();
}
