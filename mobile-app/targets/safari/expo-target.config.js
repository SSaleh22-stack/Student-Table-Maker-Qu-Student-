/**
 * Safari web extension (iPhone / iPad): "استيراد إلى QU Student". On the offered courses page in
 * Safari (where the student signed in themselves), a button hands the sections to the app, with no
 * sign-in inside the app. Linked into the Xcode project by @bacons/apple-targets on prebuild.
 *
 * - assets/: the web extension (manifest.json, background.js, popup.*, images/). content.js is
 *   generated from extensions/safari-content.ts by `npm run build:extractor`.
 * - SafariWebExtensionHandler.swift: receives the sections (native messaging) and leaves them in
 *   the App Group, where the app reads them (src/lib/portal/sharedImport.ts).
 *
 * @type {import('@bacons/apple-targets/app.plugin').ConfigFunction}
 */
module.exports = (config) => ({
  type: 'safari',
  name: 'SafariImport',
  displayName: 'QU Student',
  bundleIdentifier: '.safari-import',
  deploymentTarget: '16.0',
  frameworks: ['SafariServices'],
  entitlements: {
    'com.apple.security.application-groups': config.ios.entitlements['com.apple.security.application-groups'],
  },
});
