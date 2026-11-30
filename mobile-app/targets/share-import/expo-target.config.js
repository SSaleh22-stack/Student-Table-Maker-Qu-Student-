/**
 * Share-sheet action (iPhone / iPad, Safari): "استيراد إلى QU Student". On the offered courses page
 * in Safari (where the student signed in themselves), Share → this action reads the sections and
 * hands them to the app, with no sign-in inside the app. Linked into the Xcode project by
 * @bacons/apple-targets on prebuild.
 *
 * - index.js: the JavaScript preprocessing file Safari runs in the page (generated from
 *   extensions/share-action.ts by `npm run build:extractor`).
 * - ActionRequestHandler.swift: receives the sections and leaves them in the App Group, where
 *   the app reads them (src/lib/portal/sharedImport.ts).
 * - Info.plist: shows the action for Safari web pages only.
 *
 * @type {import('@bacons/apple-targets/app.plugin').ConfigFunction}
 */
module.exports = (config) => ({
  type: 'action',
  name: 'ShareImport',
  displayName: 'استيراد إلى QU Student',
  bundleIdentifier: '.share-import',
  // The share sheet masks the icon to a glyph: a transparent picture, not the app icon.
  icon: './action-icon.png',
  deploymentTarget: '16.0',
  frameworks: ['UniformTypeIdentifiers'],
  entitlements: {
    'com.apple.security.application-groups': config.ios.entitlements['com.apple.security.application-groups'],
  },
});
