# «تبديل الشعب» (swap sections) Figma design

A local Figma plugin that draws the swap-sections screens in Arabic (RTL), in the app's colours, on the page "Swap sections" of the Figma file "QU Student — Swap sections" (Drafts).

## Run it

1. In the Figma desktop app: quick actions (Ctrl+/) → **Import plugin from manifest…** → `manifest.json` in this folder (once).
2. Run **QU Swap Screens** from Plugins → Development. **Ctrl+Alt+P** reruns it.

Each run deletes everything on the page "Swap sections" and draws it again, so don't hand-edit that page.

## Edit it

Change `code.src.js`, run `node build.cjs` (it writes `code.js` with the app icon and QU's logo embedded as base64), then rerun the plugin. `qu.png` is `mobile-app/assets/universities/qu.webp` converted to PNG (Figma can't read WebP).

## What it draws

A read-me board (flow, matching rules, contact, open points) and 12 phone screens in four rows: get in (home tile, university, campus), browse (swap list, search with no results), add a request (empty form, section picker, manual entry, filled form), and my requests and matches («طلباتي», the «تم التبديل» confirmation, the match notification).
