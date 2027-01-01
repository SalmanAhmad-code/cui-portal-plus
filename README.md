# CUI Portal+ · v0.5.8.7

A complete visual makeover for the COMSATS Abbottabad student portal at https://sis.cuiatd.edu.pk/ . This version follows the public ComsatsHub design direction: soft lavender surfaces, royal blue actions, Space Grotesk headings, IBM Plex Sans body text, clean white cards, and generous spacing.

## Install or update

Install from the [Chrome Web Store](https://chromewebstore.google.com/detail/dgbojecmlofgdbebmcdpgjologbbomeg) for automatic updates.

To install manually instead:

1. Extract the ZIP to a folder you will keep on your computer.
2. Open `chrome://extensions`, enable **Developer mode**, and choose **Load unpacked**.
3. Select this project's **extension** folder, containing `manifest.json`.
4. For an existing installation, replace its files and click **Reload** on its extension card.
5. Refresh the SIS tab after installation or updates.
6. Open the CUI Portal+ popup and choose **Reset defaults** to get the new ComsatsHub palette and typography. Existing saved preferences otherwise remain in effect.

Keep the extracted folder; Chrome loads the extension files from it. No build step, backend, API key, or separate account is needed.

## What's new

- Attendance planner (contributed by Qasim Shabir): on the attendance page, a per-course panel shows current percentage against the 75% target, how many classes in a row are needed to reach 75% when below it, and how many classes can be missed while staying at or above 75%. Calculated locally from the visible table; nothing is saved or submitted.
- New marks & uploads tracker (contributed by Qasim Shabir): on marks/result and course-contents pages, the first visit quietly saves a local baseline. On later visits, new or changed marks and newly uploaded course files are highlighted with NEW/CHANGED badges and summarized in a panel, and the highlights stay until you click **Mark all seen** (a **Reset tracker** button starts a fresh baseline). Only hashed item identities and fingerprints are stored locally, scoped per student; actual mark values and file names are never saved and nothing is sent anywhere.
- CGPA predictor on result/transcript pages (by Qasim Shabir): calculates current CGPA from completed semesters' GPA and credit hours when shown, then lets you pick an expected grade for each current-semester subject on the result card to see semester GPA and predicted CGPA, with change, credit-hour totals and an optional target-CGPA check. Manual entry fallback; nothing is saved or sent.
- Clean grade forecast with correct COMSATS component logic (by Qasim Shabir): theory Quiz 15% + Assignment 10% + Mid 25% + Final 50%, lab assignments 25% + lab mid 25% + final lab 50%, combined by credit hours (3+1 = 75/25, 2+1 = 2/3 + 1/3). Compact cards show secured %, each component, expected final theory/lab marks dropdowns (/50), expected total/grade/grade points, and pass/target needs split separately for final theory and final lab instead of one combined number. Exact grade bands stay in code (D 50-53/1.00 minimum pass, .5 rounds up); no long criteria text in the UI.
- Appearance studio accordion (Quick start, Look & feel, Identity, Components, Colors, Danger zone); live preview removed; ready-made color palettes.
- Course contents multi-select and bulk ZIP download (files by Title; archive by selected course).
- Cleaner login (marketing copy removed).
- Redesigned shell, profile, tables, dark surfaces, chart theming, and appearance controls as in prior releases.

The portal still draws its own CanvasJS or ECharts charts. Their canvas backgrounds, axis labels, legends, grid, tooltip and toolbar follow the extension theme. Course colors, series, values, formatters and interactions remain original.

## Original functionality and restoration

The visual layout module adds decorative elements and moves existing visual wrappers within their existing form ancestry. It never creates a replacement login form. Changes use reversible markers so turning off **Portal makeover** removes the added layout and returns the original wrappers to their previous positions. Existing field identity, values, validation messages, and form handlers are retained.

Hidden navigation links and role-specific items stay controlled by the university portal. The extension does not set visibility on navigation links or intercept postbacks. It does not change accounts, records, grades, attendance, fees, credentials, security checks, or authentication behavior. After uninstalling, refresh the portal to return to a fresh original document.

Verification pages are excluded by known titles/selectors. CAPTCHA and reCAPTCHA elements are untouched.

## Privacy and permissions

The only API permission is `storage`. Static content scripts match only `https://sis.cuiatd.edu.pk/*`, including matching same-origin frames. Bundled font resources are exposed only to this site. Chrome may describe site access as reading and changing the site because visual DOM work requires a content script.

The extension stores normalized appearance preferences in `chrome.storage.local`. The new marks & uploads tracker also stores, in `chrome.storage.local`, hashed identities and hashed fingerprints of the mark rows and course files visible on those pages, scoped by the hashed enrollment below, so it can highlight what changed since the last visit; actual mark values and file names are not stored. The CGPA predictor reads only the GPA/credit-hour values already displayed on the result page, locally, and saves none of them. It does not read input values, passwords, cookies, or tokens. It includes no analytics, remote scripts, backend, telemetry, or remote API calls. The one network action is user-initiated: when you select course files and choose bulk download, the extension fetches those selected files from the portal itself (with your existing session) to build the ZIP on your device. Nothing is sent anywhere else. Existing portal links and forms continue to make their normal requests directly to their original destinations.

Only static branding text is inspected to recognize the old login heading. Structural DOM selectors identify the existing controls. Student details are not copied into new components, apart from the tracker panel naming the new/changed items already visible on the page. The one stored exception is account binding for the custom profile picture: the signed-in enrollment is hashed locally (salted SHA-256) and only that hash is saved, as metadata on the picture, so one student's picture is never shown to another student who signs in on the same browser. The enrollment number itself is never stored. The profile disclosure wraps the original details element.

## Validation and practical limits

The public ComsatsHub design was inspected in the cloud browser on 26 October 2026. The actual SIS login hierarchy and field IDs were also inspected after its verification page cleared. The dashboard, summary, attendance navigation, Colorbox structure, and legacy CSS conflicts were inspected during earlier iterations.

Settings normalization is covered by the Node tests in `tests/` (`npm test`). Earlier local Chromium rendering checks covered theme changes, persistence, restore, forms, contrast, mobile layout, and the login redesign; those browser fixtures are not part of this repository.

**The installed extension has not been tested against live SIS authentication.** The cloud browser explicitly blocks `chrome://extensions`, so it cannot load this unpacked extension. Local browser rendering uses fictional fixtures and is reported separately from the live original-portal inspections. The installed MV3 smoke test is included but was skipped in the Headless Shell run. Results/fee/settings pages and future portal DOM changes may need additional adapters.

## Development

Runtime: plain JavaScript, CSS, and Manifest V3. No runtime dependencies.

```sh
npm test
```

Project files:

- `extension/settings.js`: validated local preferences.
- `extension/content.js`: appearance tokens and theme application.
- `extension/layout.js`: reversible login and workspace structure.
- `extension/portal.css`, `sis.css`, `redesign.css`: generic, legacy-adapter, and ComsatsHub-inspired design layers.
- `extension/popup.*`, `fonts.css`: appearance controls.
- `extension/fonts/`: bundled fonts and licenses.
- `tests/`: Node tests for settings normalization.

Unofficial student extension. Not affiliated with or endorsed by COMSATS University. Inspired by ComsatsHub's public design; no ComsatsHub service integration or account access is added.

## v0.5.8.4

- Course marks page: GPA forecast & targets panel — internal marks, forecast grade, and final-exam marks needed for each target grade.
- Appearance studio: no inner scrollbar — the studio grows to its full height and the page scrolls as one. Compact header (no hero), Quick start first, theme collection below, accordion descriptions, styled theme import, consistent theme icons, slider resets, and leaked portal script text hidden while the studio is open.

## v0.5.8.3

- Assignments Summary: course filter chips with counts, title search, status filter (Pending / Submitted / Not submitted), collapsible course groups ordered by nearest deadline, due badges (Due today / tomorrow / in N days / Missed), and a next-deadline strip. Last course/status filter is remembered locally. Original rows, links, and upload flow are untouched.

## v0.5.8.2

- Login: tighter composition, "Sign in" card heading, roll number composed as one identity field, roll/password placeholders and autocomplete hints, themed reCAPTCHA badge, consistent announcement heading colors and close button.
- Profile picture is now bound to the signed-in account (hashed-enrollment metadata, stored per account): another student signing in on the same browser keeps their own university photo, and the owner gets their picture back when they return. Pictures saved before this version have no owner metadata, so they are no longer displayed until re-uploaded.
- Repo hygiene: Chrome Web Store install link, honest bulk-download privacy wording, version numbers unified, settings tests restored, ComsatsHub footer link now points to comsatshub.me.

## v0.5.8.1

Appearance studio redesign:

- Single-column accordion: Quick start, Look & feel, Identity, Components, Colors, Danger zone
- Live preview removed
- Ready-made color palettes: Default, Midnight, Ocean, Rose, Sand, Slate
- Non-midnight palettes: button text matches main text; Midnight keeps white button text

## v0.5.7

- Login: marketing/slop copy removed (logo + form only)
- Course contents: multi-select artifacts and bulk download as ZIP
- ZIP entry names use each file's Title; archive name uses the selected course

## v0.3.3 requested corrections

University identity is retained. The sidebar reuses the original logo element; login moves the original university heading without cloning it and shows the bundled university seal. Extension credit appears only as “Powered by ComsatsHub” in the portal footer. The login navbar and workspace welcome banner are removed. Original greeting and action links are moved into compact sections while preserving their nodes and handlers. Announcement contrast overrides work even when Colorbox moves the notice outside cboxLoadedContent, and beat legacy important heading/link colors. Theme selection for login is available from the extension popup.
