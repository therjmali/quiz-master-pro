# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [20.0.0] - 2027-01-01

**Expanded Landscape Flashcards Studio, Ultra-Refined Filter Console & Device-Local UI Preferences.**

### Added & Changed (`FlashcardScreen.tsx`, `FlashcardStats.tsx`, `sections.ts`, `syncEngine.ts`, `index.css`)
- **Expanded Landscape & Tablet Flashcards Workspace:** Removed the narrow `max-w-2xl` column cap on Flashcards & Flashcard Stats, introducing a full-width responsive `.qmp-fc-workspace` matching Quiz Attempt — 2-column studio split on tablet/landscape (`Smart Deck Filters` + telemetry on left, wide roomy 3D Flashcard on right) with one-tap **Filters** collapse for full-width focus mode.
- **Refined Flashcard Filters & Scroll Fix:** Separated Source Deck, Difficulty, Mastery Progress, Scope/Time dropdowns, and Smart Priority modes (`AI Priority`, `Most Wrong`, `Due Today` with live count badge + clickable SRS bar) with an active filter count & **Reset Filters** button; fixed top-edge answer clipping via top-safe `.qmp-fc-card-scroll` (`my-auto` + `scrollTop = 0` reset on card flip/advance).
- **Strictly Device-Local Preferences Sync:** Kept text size (`qmp_font_size`), home-screen widget customization/pins (`qmp_widget_config_v1`, `qmp_widget_subjects_v1`), reminder schedules (`qmp_study_reminder`, `qmp_study_reminders`), and profile visual styling (`cardDensity`, `accentColor`) alongside clock style & themes strictly per-device so changing appearance on one device never affects another, while syncing essential quiz/study data.

## [19.0.0] - 2027-01-01

**Android Release Compilation Fix (`MainActivity.java`) & Flashcards / Unified Exit APK Release.**

### Fixed (`MainActivity.java`, `verify-repo.mjs`)
- Fixed `MainActivity.onSaveInstanceState(Bundle)` override visibility (`public` matching Capacitor `BridgeActivity`) so session-locked theme persistence (`qmp_session_boot_theme`) compiles cleanly during Android release APK builds (`assembleRelease`).
- Added repository integrity verification in `scripts/verify-repo.mjs` ensuring `MainActivity.onSaveInstanceState` remains `public`.

## [18.0.0] - 2027-01-01

**HeroClock Flashcards Status Tile (4-Button Responsive Grid) & Hardware Back Exit Confirmation / Draft Auto-Save Parity.**

### Added & Changed (`HeroClock.tsx`, `flashcardSummary.ts`, `DashboardScreen.tsx`, `QuizScreen.tsx`, `useQuizSession.ts`, `App.tsx`, `index.css`)
- **Easy-Access Flashcards Hero Button:** Added a live **Flashcards** status button (`dueNow` / total deck count + known count) next to the Watch (`onOpenFlashcards` → opens Flashcards directly) and readjusted all 4 HeroClock buttons (**Streak**, **Today**, **Flashcards**, **Progress**) across mobile portrait (`1×4` compact stack), phone landscape / tablet portrait (`2×2`), and wide tablet landscape (`1×4` full-width bar).
- **Unified Quiz Exit & Mobile Back Workflow:** Pressing mobile hardware Back (or predictive swipe-back) once during a quiz now invokes the exact same workflow as the header **Exit** button — closing open dialogs/sheets first, otherwise pausing the timer and opening the **"Leave this quiz?"** confirmation dialog (`Continue` / `Save & exit`), with `handleExitQuiz()` recording active question time and saving progress cleanly into **Drafts** (`up to 50 saved drafts`).

## [17.0.0] - 2027-01-01

**Larger Landscape HeroClock Status Tiles, Live Streak 🔥 & Floating Embers Fix, and Session-Locked Themes Across Background Resume.**

### Changed (`HeroClock.tsx`, `DashboardScreen.tsx`, `App.tsx`, `theme.ts`, `MainActivity.java`, `android-prepare.sh`, `index.css`)
- **Balanced Landscape HeroClock & Bigger Status Tiles:** Upgraded landscape & tablet HeroClock layout to a proportional 2-column grid (`.qmp-hero-layout`) filling the entire hero card cleanly with zero empty gaps, expanding **Streak**, **Today**, and **Progress** cards in width, height, font scale, and subtitle labels (`View history`, `Calendar`, `Progress board`).
- **Fixed Missing Streak 🔥 & Ember Animations:** Removed the `html.qmp-perf-low` `display: none` rule that hid `.qmp-live-fire` and `.streak-embers` on 4GB / perf-low tablets, upgraded `.qmp-hero-fire` + 4 staggered compositor-animated rising flames (`.qmp-hero-embers`), and added live glow to Daily Practice's active streak flame.
- **Session-Stable Theme Protection:** Removed resume/visibility/appStateChange theme rotation from `App.tsx` so backgrounding via Home button (mid-paste, mid-quiz, or on any screen) never switches the theme; locked fresh-launch theme rotation to the open session via `sessionStorage` + Android `onSaveInstanceState` + full `android:configChanges` flags so themes only rotate when launching fresh after closing the previous session.

## [16.0.0] - 2027-01-01

**Watch-Left / Telemetry-Right HeroClock, Direct Tap-to-Flip, Live Streak Fire Embers & Quick Navigation Redirects.**

### Changed (`HeroClock.tsx`, `DashboardScreen.tsx`, `LibraryScreen.tsx`, `App.tsx`, `index.css`)
- **Watch Left & Status Right:** Placed the Watch on the left and the 3 interactive Status Buttons (**Streak**, **Today**, **Progress**) on the right — stacked vertically in portrait and arranged horizontally in phone landscape & tablets without shrinking the Watch.
- **Direct Tap-to-Flip:** Restored direct tapping on the Watch to cycle `Digital` → `Flip` → `Analog` smoothly without opening a popup window, and kept all `"Tap card to switch style"` hint text removed.
- **Live Streak Fire & Redirects:** Added floating `.streak-embers` fire particles + glowing flame to the **Streak** tile and wired direct redirects: **Streak 🔥** → Library **History**, **Today** → Stats **Calendar**, and **Progress** → **Combined Progress** board.

## [15.0.0] - 2026-12-31

**P0 Saved Quiz Session Identity, Unified Matching, 3-State Folder Cards, Practice Mistakes Parentage, Backup Date & Title Repair, and P1 Stability/Layout Polish Release.**

### Fixed (P0 Identity, Links, Dates & Practice Flow)
- **Saved-Quiz Session Starter (`savedQuizSession.ts`, `App.tsx`, `FileManager.tsx`, `useQuizSession.ts`, `QuizProvider.tsx`):**
  - Added `buildSavedQuizStartPlan()` so opening a saved quiz applies the card's title, subject, and saved rules (else active default template rules) — never inheriting leftover session titles, subjects, or mock flags — while stamping `sourceFileId` and `quizHash` across sessions, drafts, and completed attempts without duplicating folder cards.
- **Folder Date Preservation & 3-State Cards (`FileManager.tsx`, `savedQuizSession.ts`):**
  - Added `deriveSavedCardState()` showing `Not started` (`Added DD/MM/YYYY` from `createdAt`), `In progress · x/N` (`Saved DD/MM/YYYY` and draft progress ring), and `Completed` / `Retake · x/N` (latest attempt `%`, Pass/Fail, attempt count, and latest attempt date) — never displaying `node.updatedAt` for linked quizzes.
  - Pre-filled the Organizer `Edit Details` dialog from linked attempt metadata and delegated unchanged timestamps cleanly through `resolveEditedTimestamp()` + `<DmyDateInput>`, preventing unrelated edits from zeroing or overwriting attempt dates.
- **Unified Linking & Drafts (`historyLink.ts`, `drafts.ts`, `useQuizSession.ts`):**
  - Unified `resolveLinkedResults()` matching order (`id / sourceTimestamp` -> `sourceFileId` -> `quizHash` across summary & full records -> retake family -> conservative legacy rules).
  - Raised `MAX_DRAFTS` from `5` to `50` and persisted `sourceFileId`, `quizHash`, and `practiceMeta` on active sessions and drafts so interrupted practice/retake runs resume cleanly.
- **Practice Mistakes Parentage (`savedQuizSession.ts`, `QuizProvider.tsx`, `LibraryScreen.tsx`, `App.tsx`):**
  - Unified "Practice mistakes" across Results, Library History, and Folders via `buildPracticeMistakesPlan()` / `startPracticeFromResult()`, always recording `attemptType: 'practice'`, `parentQuizId`, `parentQuizTimestamp`, parent title, and parent subject.

### Added (Section 4 Data Self-Check & Repair)
- **Backup Overwritten-Date & Leftover-Title Recovery (`backup/engine.ts`, `historyRepair.ts`, `sectionsPlatform.tsx`):**
  - Added `readBackupSections()`, `scanBackupDateConflicts()`, and `findLeftoverTitleRepairs()` to preview earlier backup timestamps (matched by `id`) and mismatched leftover titles (matched by `quizHash` to saved files) alongside orphan & folder-link repairs, paired with one-tap `Safety backup JSON` export.

### Fixed (P1 Crashes, Charts, Typography & Layout Polish)
- **Crash & Normalization Hardening (`WeakTopicsSummary.tsx`, `historyStore.ts`, `useHistorySync.ts`, `useQuestionFix.tsx`):**
  - Guarded missing `q.difficulty` in `WeakTopicsSummary.tsx`, added `normalizeLoadedQuestion()` / `normalizeLoadedResult()` defaults on history load, and recomputed `quizHash` when "Apply to all" updates saved files.
- **Charts, Cards, Typography & Responsive Polish (`FolderStatsBar.tsx`, `FileManager.tsx`, `textMotion.ts`, `OverflowText.tsx`, `SummaryStatsStrip.tsx`, `LibraryScreen.tsx`, `StudyCalendar.tsx`, `Navbar.tsx`, `index.css`, `HeroClock.tsx`, `DashboardScreen.tsx`, `PremiumHeader.tsx`, `LibraryToolbar.tsx`):**
  - Rendered circular CSS dot markers over non-scaling SVG Score Trend curves in `FolderStatsBar` (no oval distortion), removed duplicate percentage/question counts on folder cards, wired folder Trash directly to Delete confirmation, and aligned folder subject tags with `getSubjectColors()`.
  - Defaulted long titles to a readable 2-line wrap (`mode: 'static'`), unified `"This Week"` boundaries via `resolveStatsRangeBounds('week')`, clarified `~.../active day` in `StudyCalendar`, strengthened the `.qmp-navbar` scrim against scrolled bleed-through, populated `HeroClock` landscape telemetry, and bumped `⋯` menu status text to `>= 12px`.

## [13.1.0] - 2026-12-31

**Download Report `Book Answer (Correct Answer)` Include Control & Pro Max Monochrome Exam Paper Layout.**

### Added & Refined
- **Include -> `Book answer (Correct answer)` Toggle (`ReportPreviewPage.tsx`, `types.ts`, `model.ts`, `cardModel.ts`, `masterTemplate.ts`, `masterHtml.ts`, `formats.ts`):**
  - Added **Book answer (Correct answer)** inside the Report Studio `Include` modal across Full Report (`all`, `correct`, `wrong`, `skipped`) and Paper Mode (`exam`).
  - Defaults **ON** in Full Report/Result views and **OFF** in Exam Paper (`Paper mode`) so test sheets remain clean and blank until toggled ON or `After each` is chosen; also surfaces `Your answer` on attempted Exam Paper sessions (OFF by default).
  - Turning Book Answer ON in Full Report renders soft rounded highlight pills behind winning options and handles direct-answer / non-option questions (`options: []`); turning it OFF hides all correct-option checkmarks and highlights without hiding rationales or user wrong picks.
  - Trimmed the `Include` popup subtitle (`Choose what to show per item`) so mobile modal headers no longer clip.
- **Ultra-Premium Strictly Monochrome Pro Max Exam Paper Layout (`layout.ts`, `formats.ts`, `ReportPreviewPage.tsx`):**
  - Upgraded the PDF, Preview SVG, Offline HTML, Word (`.doc`), and Plain Text Exam Paper engine while strictly preserving pure B&W ink-saver grayscale output: architectural monochrome masthead banner, 4-tile Specification Strip (`QUESTIONS`, `MAX MARKS`, `ORDER`, `ANSWER KEY`), vector-lined Candidate Write-In Strip (`Name`, `Roll / ID`, `Score`), General Instructions bar, running headers on pages 2+, pill-anchored `Q#` stems, hollow/filled OMR option circles with optional 2x2 single-column grids, framed `Ans. -` callout boxes when Book Answer is active, and a structured multi-cell OMR `Answer Key` matrix.
  - Added unit tests in `tests/examPaperAndBookAnswer.test.ts` covering Full Report & Exam Paper `showBookAnswer` toggles, B&W color purity, HTML/Word/Text parity, real PDF output, and UI wiring.

## [13.0.0] - 2026-12-31

**P0–P2 Data Integrity, Scoring Accuracy, Live Quiz Status Menu Card, Results Explainer, Data Self-Check & NORCET Preset Release.**

### Fixed (P0 Data, Folders, Timestamps & Scoring)
- **Folder Filing & Full-Quiz Deduplication (`quizHash.ts`, `fileTree.ts`, `quizFolders.ts`, `FolderPickerSheet.tsx`, `LibraryScreen.tsx`):**
  - Replaced partial `[0, mid, len-1]` question sampling with order-insensitive 53-bit `quizHashFor()` across all questions.
  - Replaced the duplicate picker inside `LibraryScreen` with the single unified `FolderPickerSheet` using `fileQuizInFolder()` and `ORGANIZER_CHANGED_EVENT`, disallowed saving directly into root `Home`, and linked multiple attempts sharing the same questions to their filed folder automatically (including IDB `quizHash` backfill on load).
- **Timestamps, Unified Edits, Notes Preservation & Cloud Shards (`dateFormat.ts`, `historyEdit.ts`, `historyRepair.ts`, `cloud/sections.ts`, `App.tsx`, `ResultsScreen.tsx`, `OverviewTab.tsx`):**
  - Added `resolveEditedTimestamp()` to keep untouched timestamps bit-exact (seconds/ms preserved) when editing titles, folders, subjects, or notes, and padded `formatDateTimeDMY()` consistently (`DD/MM/YYYY, hh:mm AM/PM`) across Hero, History/Overview, Share cards, and Library cards.
  - Consolidated `App.tsx`, `ResultsScreen.tsx`, `LibraryScreen.tsx`, and `OverviewTab.tsx` edits onto one immutable path (`applyHistoryEdit` -> `withoutHistoryTrash` -> `migrateResultKeys` -> `syncFolderLinksAfterEdit` -> cloud `updateQuizMeta`), preserving quiz notes and Organizer links.
  - Deduplicated cross-month stale cloud shards by result `id` inside `unshardHistory()`.
- **Scoring Math, Exact Pass/Perfect, Weighted Totals & ⅓ Preset (`scoring.ts`, `ScoreHero.tsx`, `StudyCalendar.tsx`, `DailyQuizLog.tsx`, `SummaryStatsStrip.tsx`, `DashboardScreen.tsx`, `StatsScreen.tsx`, `quizTemplates.ts`):**
  - Fixed `ScoreHero` Raw Score to calculate `gain / maxScore` (`47%` for `9/19`) instead of `netScore / maxScore` (`42%`), separated exact unrounded pass (`isExactPass`) and perfect (`isExactPerfect`) checks (`49.75%` fails `50%`; `199/200` is not `Perfect Score`), and labeled floored zero net scores (`0 (floor)`).
  - Replaced `0.33` presets across Setup, Quiz Settings, and Negative Marking Simulators with exact `1 / 3` (`−⅓`) preserved by `sanitizeRules()`.
  - Unified summary/chart/calendar averages on question-weighted `weightedAveragePct()` (`Σnet / Σmax`), aligned `StudyCalendar` on net score % with semantic tier colors, aligned `DailyQuizLog` high chip label (`≥80%`) and `% of time` slot subtitle, and fixed hardcoded green text on `< 80%` averages.

### Improved & Added (P1–P2, Sec 6–7)
- **Live Quiz Status Card in `⋯` Menu & Badge Parity (`PremiumHeader.tsx`, `ResultsScreen.tsx`):**
  - Added a wrapping full-title status card inside the `⋯` menu (`[data-testid="menu-quiz-status"]`) showing subject chip, progress ring (`Q n/N`), attempted/left/skipped/bookmark/flag counts (hiding right/wrong counts in Exam mode), elapsed/remaining time, mode, marking (`+m / −⅓`), and pass mark.
- **Score Explainer, Settings Data Self-Check & Repair & NORCET Preset (`ScoreHero.tsx`, `sectionsPlatform.tsx`, `quizTemplates.ts`, `TemplatesTab.tsx`, `SettingsPanel.tsx`):**
  - Added an interactive tap-to-expand Score Explainer on `ScoreHero`, non-destructive self-check + safety JSON backup + `repairHistoryData()` in Settings → Data, and one-tap **NORCET (`+1, −⅓`)** scoring/template preset.
- **UI Polish & Performance (`ResultsScreen.tsx`, `PremiumSpeedometer.tsx`, `BottomNav.tsx`, `Navbar.tsx`, `index.css`, `useQuizSession.ts`):**
  - Removed the `400/2000/2400/2800ms` staged results locks for instant rendering, added fast local crash-recovery snapshots in `useQuizSession`, fixed `BottomNav` `resultOrigin` highlight & scroll restoration, fixed `ScoreHero` headline descender clipping (`leading-[1.22]`), unified `getSubjectColors` across Library/Results/Drafts, replaced `➖🎯` with `Negative Marking`, normalized whitespace on saved titles, changed `"Motivated"` mood to `💪` (with `🔥` read compatibility), and improved sticky header/footer scrims and toast offsets.
  - Added unit/scale suites (`v13P0Folders`, `v13P0DatesAndEdits`, `v13P0Scoring`, `v13Wave4UiAndFeatures`, `v13ScalePerf`) and Playwright regression `scripts/ui-qa-v13.mjs`.

## [12.2.0] - 2026-12-29

**Unified Merged Quiz Header Capsule, Right-Corner Expand Control, In-Quiz Restart Option, Per-Device Themes & Instant Cross-Device Drafts.**

### Added & Fixed
- **Unified Merged Quiz Header Hub (`HeaderQuestionDock.tsx`, `PremiumHeader.tsx`, `index.css`):**
  - Merged the progress circle / `Q#/#` status summary (`.qh-lead`) and horizontal scrollable question strip into one cohesive frosted glass capsule (`.qh-nav-hub`) with a single clean non-duplicated status indicator (`●attempted · ○left` or `✓correct · ✕wrong · ○left` plus bookmark/flag badges when active).
  - Removed the left-side uncollapse chevron from `Q#/#` and anchored the expand/collapse grid trigger (`[data-testid="dock-expand-btn"]`) cleanly inside the **right-hand corner of the horizontal question pill bar**.
  - Tapping the left `Q#/#` counter smoothly re-centers the horizontal pill scroller on the current question, while the right-corner button expands/collapses the full multi-row `PremiumQuestionNav` grid; slimmed `<SegmentedProgress>` down to a 6px hairline bar.
- **Restart Quiz Option Inside 3-Dot `⋯` Menu (`PremiumHeader.tsx`, `QuizScreen.tsx`, `useQuizSession.ts`, `QuizProvider.tsx`):**
  - Added **Restart quiz** (`[data-testid="menu-restart"]`) inside the `⋯` menu with a pause-safe confirmation dialog (`Restart this quiz?` -> `Restart Fresh`) that resets answers, flags, expired locks, elapsed/per-question/total clocks, and active session/draft cleanly back to Q1 while keeping the exact same quiz questions, settings, and details.
- **Device-Local Themes & Zero-Prompt Cross-Device Drafts (`cloud/sections.ts`, `DraftsRail.tsx`):**
  - Removed all theme, wallpaper, accent, glass, and quiz-skin keys (`qmp_antigem_theme_v1`, `qmp_theme`, `qmp_quiz_skin*`, etc.) from `LS_SECTIONS` in `cloud/sections.ts` and documented them under `DEVICE_ONLY_ITEMS` so each device maintains its own independent theme without device-to-device syncing.
  - Removed the confirmation prompt when resuming another device's draft in `DraftsRail.tsx` so drafts made on any device open immediately on tap.

## [12.1.0] - 2026-12-29

**Pro Max Unified Top-Bar Question Dock & Ultra-Compact Single-Row Action Footer (`HeaderQuestionDock`, `PremiumHeader`, `PremiumFooter`, `index.css`).**

### Added & Redesigned
- **Shifted Horizontal Question Scroller Into Top Header Capsule (`HeaderQuestionDock.tsx`, `PremiumHeader.tsx`, `index.css`):**
  - Moved the O(1) virtualized horizontal question number scroller (`1, 2, 3...`, up to 10,000 questions) out of the bottom footer and into a frosted recessed glass dock (`data-testid="header-question-dock"`) inside `PremiumHeader`.
  - Anchored the question navigator chevron (`⌄`) right beside `Q#/#` (eliminating the dead empty middle stretch on wide tablets/landscape) and placed the horizontal pill dock directly into that inline middle slot at `@media (min-width: 720px)` with **zero extra header height**, wrapping cleanly to a compact top sub-row on narrow portrait phones (`< 720px`).
  - Added compact mode-aware telemetry micro-counters (`✓/✕/○` in Instant mode, `●/○` in Exam mode, plus `🔖` / `🚩` counts when non-zero), smooth left/right gradient edge masks when scrollable, `ResizeObserver`-backed responsive layout & centering, mouse-wheel horizontal panning, and a slimmed 8px `SegmentedProgress` hairline edge.
- **Single-Row Action Footer (`PremiumFooter.tsx`, `index.css`):**
  - Stripped redundant duplicate footer status counters, secondary progress line, and bottom pill row so `PremiumFooter` renders a single compact action row (`Previous`, `Submit All` with inline `answered/total` counter chip, and `Next` / `Finish`), reclaiming significant vertical canvas for quiz questions and improving paused disabled opacity balance.

## [12.0.0] - 2026-12-28

**Complete Pro Max Report Redesign Across Report Hub (`ReportDownloadPanel`), Preview Studio (`ReportPreviewPage`), Vector PDF Engine (`masterTemplate.ts`) & Offline Web HTML (`masterHtml.ts`).**

### Added & Redesigned
- **6 Pro Max Report Layout Themes (`reportThemes.ts`, `types.ts`, `reportPrefs.ts`):**
  - Added selectable layout editions shared identically by PDF exports and Web HTML: **Match App (`theme`, default — dynamically synced to your active AntiGem theme)**, **Executive Obsidian**, **Clinical Emerald**, **Royal Sapphire**, **Editorial Ivory** (warm archival cream paper `#FFFDF8`), and **Classic Purple**, persisted in `qm-report-prefs-v1`.
- **Reimagined Master PDF & Web HTML Architecture (`masterTemplate.ts`, `masterHtml.ts`):**
  - Redesigned the report masthead with layered geometric facets, a top metallic crown bar, trophy emblem bezel, tier verdict badge (`Distinction / Great Attempt / Good Effort`), ascending telemetry bars, and a proportional Mastery Distribution Bar (Correct / Wrong / Skipped).
  - Upgraded the 6-cell Telemetry Stats Bar with top accent indicator bars, added a compact Diagnostic Insights Strip (`Attempted % · Pace · Scope`), and added crisp vertical status accent rails inside question cards and refreshed Performance Summary banners while keeping all offline `cardModel` & exam-paper guarantees intact.
  - Normalized all vector PDF colors in `masterTemplate.ts` to 6-digit hex + explicit `opacity` so `pdfWriter.ts` renders true vector translucency matching SVG preview.
- **Pro Max Report Launch Hub & Preview Studio (`ReportDownloadPanel.tsx`, `ReportPreviewPage.tsx`, `sectionsReports.tsx`):**
  - Redesigned `ReportDownloadPanel` with a prismatic studio header, live accuracy & mastery bar, inline Report Style swatch selector, frosted 4×2 Bento action tiles, and elevated Saved Reports drawer while keeping existing filter/grid accessibility & QA selectors intact.
  - Upgraded `ReportPreviewPage` with a frosted Pro Max Studio top bar, active style indicator pill, interactive 6-style Document Style picker inside `Layout`, studio desk spotlight stage, and 2×2 Export & Share format cards (`PDF Edition`, `Web Page HTML`, `Word Document`, `Plain Text`).

## [11.0.0] - 2026-12-27

**Deep Root-Cause Fix for Automatic Theme Application (`--primary` Override Removal), Procedural Ambient Aura Backdrops for All 44+ Themes, Harmonized Theme Gradients & Auto Mode Preservation.**

### Fixed & Added
- **Root-Cause Fix: Eliminated `--primary` Crimson Override After Theme Application (`useProfileStore.ts`):**
  - Removed the legacy `applyAccentColor()` side effect in `useProfileStore` that wrote `ACCENT_HSL` (`351 81% 49%` Crimson) to `document.documentElement.style` during React initialization and updates—previously overwriting Dark/Light AntiGem `--primary` colors (`Amber Night`, `Deep Ocean`, etc.) right after `main.tsx` painted the rotated theme and on every route mount.
- **Clean Full-Spectrum Mode State Without Overwriting `Auto` (`theme.ts`):**
  - Separated transient rotation darkness (`OVERRIDE_DARK_MAP`) from stored `state.mode`, so `Auto (Light & Dark)` remains accurately selected in `ThemeQuickPanel` and `ThemeGallery` while dark/light themes apply on open & resume.
  - Upgraded legacy unconfigured pre-v10.1.0 `{ mode: 'light', autoRotate: false }` payloads cleanly to `{ mode: 'system', autoRotate: true, autoRotateScope: 'all' }`, and synchronized `setColorMode('light' | 'dark' | 'system')` with `autoRotateScope`.
- **Ambient Silk Aura Backdrop for All 26 Non-Scenic Palette Themes (`WallpaperBackdrop.tsx`, `theme.ts`, `index.css`):**
  - Added a procedural theme-colored Ambient Silk Aura layer (`data-ag-ambient="on"`, `data-ag-backdrop="ambient"`) for all non-scenic built-in and custom palettes (`Amber Night`, `Deep Ocean`, `Linen`, `Discord`, `Dracula`, `Aurora`, `Sakura`, `Mint`, etc.) paired with frosted translucent cards so every single theme open/resume visibly transforms the entire canvas.
- **Harmonized Partner Gradients (`antigemThemes.ts`, `index.css`, `ProgressGoalsShelf.tsx`, `Navbar.tsx`, `StatusStrip.tsx`):**
  - Exported `--ag-partner` from each theme's paired `secondary` palette token so the dock active pill, `+ Create` FAB, dock glow, Navbar aura, `StatusStrip` hairline, and `Progress & Goals Shelf` hero blend each theme's true companion hues instead of clashing third-accent colors.

## [10.1.0] - 2026-12-27

**Complete Theme & Appearance Transformation on Every Open & App Resume, Frosted Translucent Wallpaper Surfaces & Narrow-Screen Navbar Overlap Fix.**

### Added & Changed
- **Full-Spectrum Auto-Rotate on Cold Launch & Android/PWA Resume (`theme.ts`, `App.tsx`, `ThemeGallery.tsx`, `ThemeQuickPanel.tsx`):**
  - Enabled theme auto-rotation by default (`autoRotate: true`, `autoRotateScope: 'all'`) and auto-upgraded unconfigured v10.0.0 saved theme payloads once so every fresh open and background-to-foreground resume transitions across Light and Dark AntiGem worlds without writing synced storage (`ANTIGEM_THEME_KEY`) or triggering cloud ping-pong.
  - Added `rotateThemeOnResume` wired cleanly into `visibilitychange` (`visible`) and Capacitor `appStateChange` (`isActive`) when returning from background (`>= 600ms` away, coalesced within `1200ms`, skipped during active quizzes or Theme Studio/quick panel editing) with `.theme-transitioning` crossfade.
  - Added device-local recent-theme tracking (`qmp_auto_rotate_history_v1`) so consecutive opens and resumes never repeat the same theme, plus `All (Light & Dark)` / `Light only` / `Dark only` / `Match OS` rotation controls in both `ThemeGallery` and `ThemeQuickPanel`.
  - Fixed `selectTheme` so selecting a Dark or Light theme while in `system` mode switches the effective palette immediately.
- **Vivid Frosted Glass & Tinted Surface Contrast (`index.css`, `HeroClock.tsx`):**
  - Reduced wallpaper-active glass opacity (`0.72` Light / `0.70` Dark) with primary/accent gradient sheen and primary-tinted borders so scenic backgrounds shine through cards instead of white boxes, and strengthened `.qmp-app-root` ambient meshes and `HeroClock` glass layering.
- **Navbar `PRO` / Sync Spinner Overlap Fix (`Navbar.tsx`, `index.css`):**
  - Excluded `.qmp-navbar` and `.qmp-pill-btn` buttons from `@media (max-width: 430px)` forced `44px` minimum dimensions and added `flex-1 min-w-0 overflow-hidden` + wordmark truncation so `Quiz Master`, `PRO`, and `SyncBadge` never collide on `360px`–`430px` phone screens.

## [10.0.0] - 2026-12-27

**Global Theme-Reactive UI Cascade (Buttons, Quiz Skins, Option Tiles, Graphs, Charts, Calendar & Glass Surfaces), New Titanium Hex App Icon Pack, Ultra-Premium System Telemetry Status UI & Light-Mode Contrast Fixes.**

### Added & Changed
- **Full Theme Propagation Across Buttons, Skins, Quiz Windows & Surfaces (`index.css`, `liquid-glass.css`, `antigemThemes.ts`, `App.tsx`, `QuizScreen.tsx`):**
  - Replaced hardcoded Crimson/Blue/Violet ambient aura and static white glass highlights in `liquid-glass.css` with theme-driven `hsl(var(--primary))`, `hsl(var(--accent))`, and `hsl(var(--chart-2))` refraction tokens, plus cheap theme-tinted shell background washes on mobile & desktop (`html[data-ag-theme]:not([data-ag-wallpaper="on"]) .qmp-app-root`).
  - Removed static `.skin-exam-hall`, `.skin-night-owl`, `.prem-paper-item`, `.prem-option-btn`, `.option-btn`, `.glass-prismatic`, `.zoom-*`, `.q-ball`, `.profile-tab`, `[role="listbox"]`, and `[data-qskin]` overrides (`#f5f5f0`, `#030308`, `#141417`, `#ffffff`, `#3b82f6 !important`, `#f0a500`) that blocked AntiGem themes from styling active quizzes and controls; all quiz backgrounds, paper cards, headers, footers, option buttons, and letter badges now adapt cleanly to all 44 Light/Dark themes and custom palettes.
  - Exported `--ag-secondary-hex`, `--ag-accent-hex`, and `--ag-accent-ink-hex` in `computeThemeCssVars` and eliminated legacy `BG_THEMES` override precedence when an AntiGem theme is active.
- **Theme-Reactive Calendar, Heatmaps, Recharts Graphs & Action Controls:**
  - Updated `StudyCalendar.tsx`, `DailyQuizLog.tsx`, and `StreakHeatmap.tsx` to use dynamic `primary` / `accent` / `primary-foreground` tokens instead of static indigo gradients or emerald-only heatmap cells.
  - Rewired Recharts and SVG analytics (`StatsScreen.tsx`, `OverviewTab.tsx`, `AnalyticsTab.tsx`, `RadarSubjectChart.tsx`, `TimeOfDayChart.tsx`, `ResultsCharts.tsx`, `PracticeProgressChart.tsx`, `RjChartsReport.tsx`, `ScoreHero.tsx`, `CountdownCircle.tsx`, `FlashcardStats.tsx`) to use `hsl(var(--primary))`, `hsl(var(--accent))`, and `hsl(var(--chart-1..5))` while preserving safe opacity/color-mix rendering and semantic pass/fail/difficulty cues.
  - Replaced hardcoded blue/violet/indigo/purple classes on buttons, filter pills, badges, banners, and popovers (`RationaleControlsButton.tsx`, `ShuffleControlsButton.tsx`, `ReportOrderControls.tsx`, `StatusFilterBar.tsx`, `TimeFilterPills.tsx`, `SetupScreen.tsx`, `SettingsPanel.tsx`, `ResultStatsPanel.tsx`, `TimingBreakdown.tsx`, `ReviewCard.tsx`, `DisputeModal.tsx`, `HomeOverview.tsx`, `SpacedRepetitionBanner.tsx`, `NotesTab.tsx`, `HistoryList.tsx`, `InlineFeedbackPanel.tsx`, `QuizScreen.tsx`, `ReportDownloadPanel.tsx`, `FlashcardScreen.tsx`, `SpeedImprovementCard.tsx`) and fixed light-mode unreadable `text-violet-200` / `text-purple-300` AI explanation & breakdown copy.
- **Ultra-Premium System Status Telemetry Card (`StatusStrip.tsx`):**
  - Redesigned `StatusStrip` into a theme-adaptive `glass-prismatic` telemetry card with top accent hairline, system readiness badge (`X/4 Ready`), live 4-segment health meter, icon-badged interactive subsystem cards (`Account`, `Backup`, `Storage`, `App`), animated live-sync pulse indicators, hover navigation arrows, and storage capacity micro-bar.
- **New App Icon Pack — Titanium Hex Default (`iconStyles.json`, `AppIconMark.tsx`, `index.html`, `public/`, `android-res/`, `assets/icon-art/`):**
  - Installed **Titanium Hex** (`9`) from the RJ QUIZ icon pack as the default launcher, header mark, web splash, favicon, and PWA icon, adding 10 layered RJ QUIZ icon styles (11 entries including `Default`) selectable in **Settings → App icon** plus Android 13 monochrome adaptive icons.

## [9.1.0] - 2026-12-27

**Horizontal Auto-Scrolling Footer Navigator, Non-Blocking Top Bookmark Status, Modal Quiz Preview, Redesigned Create Flow & Uncollapsed Categorized Settings, and 2,000-Quiz / 10,000-Question Scale Hardening.**

### Added & Changed
- **Always-Visible Horizontal Footer Navigator & Mode-Aware Status (`PremiumFooter.tsx`, `PremiumQuestionNav.tsx`, `SegmentedProgress.tsx`, `quizNav.ts`):**
  - Replaced collapsed-only footer bar with an always-open horizontal scrolling numbered question strip right above `Previous | Submit All | Next`, paired with a live progress track that smoothly auto-scrolls to keep the active question centered.
  - Enforced mode-aware status indicators: Instant Feedback (`live`) displays emerald ✅ correct and crimson ❌ wrong results per question, while Classic Exam (`submit`) shows neutral primary attempted vs unattempted indicators with zero premature answer leak.
  - Virtualized horizontal pill windows (`getVisiblePillWindow`) and grid pagination (`100` per page) keep navigation instantaneous even on 10,000-question quizzes.
- **Non-Blocking Bookmark Feedback on Top Chrome (`QuizScreen.tsx`, `PremiumHeader.tsx`, `SegmentedProgress.tsx`, `index.css`):**
  - Removed question-covering top-center Bookmark toast popups during quizzes and surfaced bookmark state directly on the top header badge, top horizontal `SegmentedProgress` bar, and footer question pills.
- **Create Quiz Layout, Auto-Clear & Separate Preview Modal (`SetupScreen.tsx`, `QuizPreview.tsx`, `App.tsx`):**
  - Added a direct `✕` clear button on the Quiz Name field and preserved `Quiz Name` after attempting/finishing a quiz while automatically clearing the pasted/uploaded questions box (`qmp_input`).
  - Placed `Preview` directly alongside `Upload · Editor · Paste · Clear`; tapping `Preview` now opens a dedicated `Overlay` modal window with incremental 25-item paging and Q# jump instead of cluttering the form inline.
  - Organized the Create flow cleanly: `Quiz Name` -> `Upload · Preview · Editor · Paste · Clear` -> `Questions Paste Box + Image/URL/Visual` -> `More options` -> `Settings & Rules`.
- **Redesigned Uncollapsed Settings & Rules (`SettingsPanel.tsx`, `SetupScreen.tsx`):**
  - Removed the redundant outer `[Hide]` toggle and accordion friction; all categories (`Mode & Difficulty` on top as most used, `Timer & Pacing`, `Scoring & Marks`, `Theme & Wallpaper`) render uncollapsed by default with 1-tap segmented controls.
- **Big-Data Scale (`2,000 quizzes` & `10,000+ questions`) (`SetupScreen.tsx`, `QuizPreview.tsx`, `AppGlobalSearch.tsx`, `loadFull.ts`, `CloudDataManager.tsx`, `OverviewTab.tsx`):**
  - Removed 200-record truncation caps on history import/restore paths, indexed `AppGlobalSearch` once per snapshot with lowercase fast-paths, added concurrency batching in `loadFullResults`, added IndexedDB overflow persistence for massive drafts, and verified 10,000-MCQ parsing & 2,000-quiz history metrics in automated tests.

## [9.0.0] - 2026-12-26

**Full AntiGem Theme & Auto-Rotate fix across cards/text/buttons, Category Settings navigation, working Search redirect, Navbar brand visibility fix, clean Calendar selection contrast & unobstructed Hero Clock.**

### Changed & Fixed
- **Themes, Auto-Rotate & Contrast Cascade (`index.css`, `ProgressGoalsShelf.tsx`, `Navbar.tsx`, `ThemeGallery.tsx`, `sectionsA.tsx`):**
  - Scoped base fallback tokens under `html.app-light:not([data-ag-theme])` and `html.app-dark:not([data-ag-theme])` so AntiGem palette and text/button/card CSS variables set on `<html>` are never shadowed inside `.qmp-app-root`.
  - Updated `ProgressGoalsShelf`, `.glass-header`, `.stat-card`, `.option-btn`, and floating bars to derive surfaces, borders, text, and skin buttons cleanly from the active theme, plus added one-tap theme shuffle alongside `Auto-change theme on launch`.
  - Attached real `#setting-quizSkin` and `#setting-skinAutoRotate` containers inside `ThemeGallery`.
- **Single-Level Category Settings & Working Search Redirect (`SettingsTab.tsx`, `domHighlight.ts`, `index.css`):**
  - Replaced nested accordion shelves with clean top-level Category Cards (`Profile & Cloud Sync`, `Quiz & Study Targets`, `Themes, Wallpapers & Display`, `Notifications & Gestures`, `AI, Widgets & App Icon`, `Backups, Library & Trash`, `Updates & Preferences`) that drill into dedicated sub-views with a Back bar.
  - Upgraded search jumps (`goTo`, `pendingScroll`, `scrollAndHighlightMatches`) with mount polling, keyboard-dismiss settle re-centering, and matching `.setting-flash` / `.settings-flash` highlight animation.
- **Navbar Brand Fix, Calendar Contrast & Unobstructed Hero Clock (`Navbar.tsx`, `HeroClock.tsx`, `StudyCalendar.tsx`, `DailyQuizLog.tsx`):**
  - Fixed top navbar brand clipping (`Quiz Master PRO`) by keeping the app title static with responsive sizing instead of marquee scrolling.
  - Styled the selected calendar tile and Day Inspector mini-calendar box with a distinct contrasting cobalt-indigo palette, removed noisy `Today` / `TODAY · ACTIVE` / `SELECTED` text pills, and removed the floating `tap to choose` label from `HeroClock`.

## [8.2.0] - 2026-12-26

**Landscape split-pane calendar, larger current date boxes, rounded calendar hours, unmistakable active selection, and universal `DD/MM/YYYY` formatting.**

### Changed & Fixed
- **Responsive Landscape Split Calendar & Day Hero (`StatsScreen.tsx`, `StudyCalendar.tsx`, `DailyQuizLog.tsx`, `index.css`):**
  - Added `.qmp-cal-split` responsive layout: keeps single-column vertical flow in portrait and switches to a 2-column split inspector on tablet and mobile landscape viewports with larger `.qmp-cal-day` tiles.
  - Defaulted `StudyCalendar` active selection to Today with high-contrast solid `primary` fill, halo ring, active underline bar, `TODAY` micro-tag, and an editorial Day Hero header inside `DailyQuizLog`.
  - Calendar day cells now display rounded hours (`3h`, `4h`, `<30m` exact) via `fmtRoundedHours` while keeping exact `fmtHours` / `fmtDuration` totals in weekly rows, KPI summary tiles, and daily logs.
- **`DD/MM/YYYY` Date Consistency (`statsHelpers.ts`, `DmyDateInput.tsx`, `TimeFilterPills.tsx`, `DailyQuizLog.tsx`, `StudyCalendar.tsx`, `ResultsScreen.tsx`, `OverviewTab.tsx`, `EditQuizDialog.tsx`, `ProgressFilterSheet.tsx`, `QuizSwitcherSheet.tsx`, `RjChartsReport.tsx`, `StudyDataManager.tsx`, `ExamDatesManager.tsx`):**
  - Included full `DD/MM/YYYY` (`13/12/2026`) on `Best Day` summary cards, standardized day-first `en-GB` date labels across stats/calendar views, and added `DmyDateInput` so date inputs visibly show `DD/MM/YYYY` regardless of device locale.

## [8.1.0] - 2026-12-26

**Deep data-integrity, scoring & negative-marking parity, timezone-safe streak/calendar math, unambiguous filter-link controls, chart clarity, and safe-area polish.**

### Fixed
- **Scoring & Negative Marking Parity (`negativeMarkingStore.ts`, `useHistorySync.ts`, `ResultsScreen.tsx`, `sections.ts`, `backupUtils.ts`):**
  - Negative marking recalculation now delegates directly to `calculateScore` (using `questionMarks` for multi-answer/match/sequence/partial-marking questions) and preserves/restores original `scoring` metadata on toggle removal.
  - Added `qmp_nm_config` to cloud sync (`sections.ts`) and full backup payloads (`backupUtils.ts`), and inferred missing `scoring` schemes on lightweight cloud summary records (`useHistorySync.ts`).
- **Timezone & Midnight Calendar Accuracy (`dateFormat.ts`, `dailyChallenge.ts`, `StudyCalendar.tsx`, `DailyQuizLog.tsx`, `DashboardScreen.tsx`, `LibraryScreen.tsx`, `AnalyticsTrends.tsx`, `bookmarkStore.ts`, `fileTree.ts`, `useTodos.ts`, `useHistoryFilters.ts`, `studyNudges.ts`, `OverviewTab.tsx`, `CloudDataManager.tsx`, `BackupSection.tsx`, `QuizExportImportModal.tsx`, `NotesTab.tsx`, `RevisionNotesModal.tsx`, `PdfControlsModal.tsx`, `RevisionSheetModal.tsx`, `generateBookmarksPdf.ts`):**
  - Eliminated UTC `.toISOString().split('T')[0]` / `.toDateString()` midnight shifts around `00:00–05:29 IST` in favor of local calendar date keys (`toLocalDateISO`, `getLocalDateKey`) while preserving backward-compatible mood lookups.
- **Streak, Duration Rounding & Calendar Metrics (`scoring.ts`, `StatsScreen.tsx`, `StudyCalendar.tsx`):**
  - `Personal Records → Best Streak` now computes `calculateBestStreak` instead of showing the active streak; both `calculateStreak` and `calculateBestStreak` normalize epoch seconds, ISO timestamps, and ignore future dates.
  - Calendar weekly rows (`fmtHours`) and `fmtDuration` round to nearest minute rather than flooring seconds down per row.
- **Clear Filter Link, Subject Labels, Semantic Colors & Chart Readability (`StatsScreen.tsx`, `StudyCalendar.tsx`, `RjChartsReport.tsx`, `DailyQuizLog.tsx`, `index.css`, `ProgressScreen.tsx`, `SettingsScreen.tsx`):**
  - Renamed the ambiguous `Synced` / `Sync off` calendar period toggle to `Filter linked` / `Filter link: Off` (`Calendar Period Link`) so it never conflicts with Cloud Sync status.
  - Removed misleading `0/1 subjects` fallback when quizzes lack subject tags (`StatsScreen.tsx`).
  - Disambiguated repeated quiz titles on `Score Trend`, widened `Subject Report` axis labels with an explicit color legend, unified `>=80%` / `60–79%` / `<60%` semantic colors across calendar tiles and day panels, and increased bottom-nav safe-area clearance across screens.
- **Tests:** Added `tests/auditIntegrity.test.ts` validating timezone safety, multi-answer negative marking round-trips, best/current streak logic, duration rounding, unified semantic color thresholds, sync coverage, and bottom-nav clearance.

## [8.0.0] - 2026-12-25

**Badge-free 1×1 Home-Screen Photo App Icon Widget with automatic gallery photo sync.**

### Added
- **Live 1×1 Home-Screen Photo App Icon (`PhotoWidgetProvider.java`, `rj_widget_photo_icon.xml`, `rj_photo_widget_info.xml`, `MainActivity.java`, `QmNativePlugin.java`, `appIcon.ts`, `sectionsPlatform.tsx`):**
  - Saving or activating a custom gallery photo in **Settings → App Icon & Device** now persists the cropped bitmap natively (`qm_custom_icon.png`) and automatically prompts Android's **Add to Home screen** sheet (`requestPinAppWidget`) with a rounded-squircle preview of your uploaded photo.
  - Any subsequent gallery photo upload or built-in icon style change automatically updates every placed 1×1 Home-Screen Photo App Icon live in place with zero corner shortcut badge.
- **Tests:** extended `tests/v48ParityAndSearch.test.ts` validating `PhotoWidgetProvider.java`, `rj_widget_photo_icon.xml` RemoteViews safety, manifest declaration, `MainActivity` native bridge hooks, and `v3.31` shortcut-free compliance.

## [4.8.0] - 2026-12-25

**Strict Bookmarks separation, faceted Subject/Folder/Quiz search, smooth OverflowText title marquee & swipe, custom gallery app icon & splash sync, single monochrome notifications, and toast/profile polish.**

### Added
- **Faceted Search & Navigation Across App (`AppGlobalSearch.tsx`, `LibraryScreen.tsx`, `FileManager.tsx`, `App.tsx`):**
  - Search now indexes Subjects, Nested Folders & Subfolders, Custom Quiz files, Saved Bookmarks, Mistakes, Questions, and Settings with Scope tabs (`All | Subjects | Folders | Quizzes | Questions | Saved | Mistakes | Settings`) plus simultaneous **Subject-wise**, **Folder-wise**, and **Quiz-wise** faceted cross-filters.
  - Clicking a Subject opens Library filtered to that Subject; clicking any Folder/Subfolder jumps directly inside that folder in the Organizer (`qm-open-subject`, `qm-open-folder-id`, `qm:library-jump`).
- **Overflowing Name Marquee & Touch Swipe (`textMotion.ts`, `OverflowText.tsx`, `index.css`, `Navbar.tsx`, `LibraryScreen.tsx`, `FileManager.tsx`, `DashboardScreen.tsx`, `StatsScreen.tsx`, `sectionsA.tsx`, `settingsSearch.ts`):**
  - Single-line quiz titles, brand text, and folder names that overflow now glide smoothly right-to-left continuously (`Auto Slide`) or scrub smoothly via horizontal touch swipe (`Manual Swipe`), configurable with Speed (`Slow / Balanced / Fast`) and live preview under **Appearance → Long title & name motion**.
- **Custom Gallery App Icon, Splash Screen Sync & Profile Lightbox (`appIcon.ts`, `splashTheme.ts`, `index.html`, `main.tsx`, `MainActivity.java`, `rj_splash_styles.xml`, `sectionsPlatform.tsx`, `SettingsScreen.tsx`, `WidgetHtmlPreview.tsx`):**
  - Gallery photo upload now supports up to 12 MB (`image/*` with `<img>` decoding fallback), preserves a reusable **My Photo** slot when switching icon styles, extracts adaptive edge colors, renders an instant animated web + Android splash screen (`setSplashStyle`, `QmLaunch_*` / `QmField_*`), syncs Android recent-apps `TaskDescription` (`setCustomIconMeta`), displays in Widget Studio preview, and adds a profile cover banner + tap-to-preview photo lightbox on Settings.
- **Single Monochrome Notifications & Nightly Progress Summary (`ic_stat_qm.xml`, `capacitor.config.ts`, `planner.ts`, `notifier.ts`, `reportFiles.ts`, `sectionsPlatform.tsx`):**
  - Notifications now render ONE clean white monochrome graduation-cap status-bar icon tinted dynamically to the active app icon color (zero duplicate badge icons), plus a unified Notification Permission card, 1-tap Test Notification button, and configurable **Nightly progress summary** with live daily stats preview.

### Fixed
- **Bookmarks Excluded from Quiz Subjects & Folders (`fileTree.ts`, `quizFolders.ts`, `subjects.ts`, `FolderPickerSheet.tsx`, `LibraryScreen.tsx`, `FileManager.tsx`):** Fixed `Bookmarks` and nested bookmark subject folders leaking into quiz subject dropdowns, organizer folder pickers, and global organizer searches; `addFolder` now rejects creating reserved `Bookmarks` folders while Bookmarks browsing/search inside Bookmarks itself stays intact.
- **Toast Header Clearance (`App.tsx`):** Raised Sonner toaster top offset (`74px` / `76px` in quiz mode) so filing confirmations never cover top Navbar action buttons.

### Tests
- `tests/v48ParityAndSearch.test.ts`: covers Bookmarks separation across `fileTree` / `quizFolders` / `subjects` / `searchTree`, `textMotion` snapshot stability, custom gallery icon persistence & splash theme mapping, `nightlySummary` notification planning & ID isolation, `settingsSearch` entries, and Android single-icon / bridge contracts.

## [4.7.0] - 2026-12-20

**Unified full-context AI Tutor, 1-tap external AI sharing across progress/backups/custom quizzes, auto-hiding scroll chrome, and distraction-free status bar.**

### Added
- **Unified Full-Context AI Tutor (`AIChatbot.tsx`, `platform/aiHub/*`, `platform/ai/*`):**
  - Replaced hardcoded Gemini labels and guest upsells with a single personalized study coach calibrated to your active provider key (Gemini, Claude, OpenAI, or Cohere), ephemeral prompt caching (`contextBlock`), and an inline **Add an AI key** manager.
  - Compiles a redacted, byte-budgeted **Study Context Pack** (`Compact` / `Smart` / `Full`) spanning subjects, weak topics, active mistakes, exam countdowns, bookmarks, recent question-level review, saved quizzes, and notes wrapped inside `<student_data>` injection fences, with an interactive **My study data** preview sheet and context toggle.
  - Asking AI about a reviewed question (`openQuestionInAiChat`) copies the full question, corrected options/answer, and rationale to clipboard while prefilling the composer with the question and options only.
- **1-Tap Share to External AI Apps (`ShareToAiSheet.tsx`, `MainActivity.java`, `scripts/android-prepare.sh`):**
  - Share `.md` digests, structured JSON, redacted progress/backup snapshots, custom quiz drafts/notes (`QuizPreview`), library exports (`QuizExportImportModal`), or completed quiz dashboards (`ScoreHero` / `ResultsScreen` / `ProgressScreen` / `BackupSection`) directly into Claude (`com.anthropic.claude`), Gemini (`com.google.android.apps.bard`), or the OS share sheet via Android `FileProvider`.
  - Redaction pipeline strips API keys, JWTs, auth headers, emails, and oversized base64 images before context enters prompts or leaves the device.
- **Auto-Hiding Header & Footer on Scroll + Status Pills (`scrollChrome.ts`, `Navbar.tsx`, `BottomNav.tsx`, `ReportPreviewPage.tsx`, `ResultsScreen.tsx`):**
  - Smooth compositor-driven auto-hide for global header and dock footer while scrolling downward, revealing cleanly on upward scroll, top of page, focus, or overlays, with `--qmp-sticky-top` keeping review filter bars aligned.
  - Internal scroll auto-hide for the Report Preview top bar/tabs/options and floating page/zoom footer with a translucent **Reading Status Pill**, plus a floating **Quiz Status Pill** with score badges, quick Share to AI, and back-to-top on the Results Dashboard.
- **Native Immersive Status Bar (`MainActivity.java`, `immersive.ts`):** Hides the Android system status bar from `onCreate`, `onResume`, and `onWindowFocusChanged` when mode is `always` with transient swipe-to-peek (`BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE`).

### Tests
- `tests/aiHub.test.ts`: covers context tier budgets at 20,000-question scale, secret & `<student_data>` fence redaction, custom quiz packs, question composer vs clipboard separation, scroll hysteresis, Anthropic `cache_control` injection, and Android status-bar/share bridge contracts; extended `scripts/verify-repo.mjs` for `v4.7`.

## [4.6.0] - 2026-12-19

**Background sync that never restarts the app, and a calm cloud.**

### Fixed
- **The app restarted from scratch after every cloud sync (`runtime.ts`).** Any data that arrived from another device ended in `location.reload()` (except during a quiz), so an open result, an AI chat, a half-typed quiz or the scroll position were lost. Remote data is now applied **in place** by the new `platform/softRefresh.ts`: App state (history, settings, AI and rationale preferences) re-reads storage, settings hooks get a `storage` event, the Library tree its own event, and the read-only screens (Home, Practice, Stats, Progress) are re-mounted in place with the scroll position kept and no fade-in replay. Anything the person is working in (a quiz, a popup or sheet, an AI chat, a focused text field, Create, Results, Library, Settings) is never re-mounted: it is refreshed when they leave or close it, and a screen change always mounts fresh. Restore / "Use the cloud copy" started by the person still restart the app once, on purpose.
- **Endless sync ping-pong between two devices (`theme.ts`).** "Change theme on every open" wrote the random theme into the synced `qmp_antigem_theme_v1` on every start; the other device synced it, reloaded, rotated again and wrote it back (the live project showed a theme change every ~30 s and 430+ versions for one account). The pick is now only *shown* on this device and never stored; a forced "change now" or choosing a theme still stores (and syncs) it.
- **A cloud version every ~45 s during a quiz (`useQuizSession.ts`, `drafts.ts`).** The draft was re-saved with a new time stamp even when nothing had changed (1,800+ versions on the live project, each with a ~1.3 MB restore snapshot). Automatic saves now happen at most every 90 s and only when answers, flags or position changed (`draftSaveDue`); leaving the quiz or backgrounding the app still always saves.
- **Three syncs per resume (`App.tsx`).** The App started its own immediate sync on every focus / visibility / app-state event on top of the engine's. It now uses the engine's coalesced `requestForegroundSync`.
- **"The server took too long to answer" shown as a red error (`syncEngine.ts`, `remote.ts`, `http.ts`).** Pull and push now get one automatic second attempt (45 s each); a timeout, gateway error (502 / 503 / 504 / 546) or cancelled slow statement (57014) shows the badge as *waiting* with no red error, and the engine retries on its own after 5, 10, 20, 40, then 60 s. Offline errors now get the *Offline* phase (the check looked for a code that is never produced) and a successful sync marks the device online again.

### Changed
- **Server (`supabase/quiz_schema.sql`, applied to the live project):** `quiz_sync_push` answers with the sections' metadata only (`_quiz_sync_sections_meta`) instead of building the full payload (every section's data, aggregated and sized) and discarding it. Measured on 1.5 MB of account data, server time per push went from 932 / 451 / 369 / 390 ms to 202 / 201 / 152 / 217 ms. The `sections` object is identical to before (checked), the function signature and grants are unchanged, so installed apps keep working. Re-run the file once in the SQL editor if you manage the project yourself (`create or replace`, safe to repeat).
- Sections that screens already follow live (`qmp_drafts_v1`, the theme) never re-mount anything when they sync.

### Tests
- `tests/softRefresh.test.ts` (11): idle / busy rules (screens, popups, focused fields), re-mount vs wait vs live keys, scroll, storage events, theme rotation (fails on 4.5.1), draft rule, error classification; `tests/syncEngine.test.ts` +2 (slow server, offline); `scripts/ui-qa-v460.mjs` (real Chrome: no reload, Create text survives, theme not stored); `verify-repo` contract checks for all of the above.

### Not changed on purpose
- A new restore point is still stored for every accepted push (the cap-of-5 behaviour is covered by the SQL tests). With the churn above removed, pushes are far rarer; a time-based throttle of restore points can be added later if wanted.

## [4.5.1] - 2026-12-17

### Fixed
- **Fresh-Launch Theme Store Stability (`theme.ts`, `wallpaperStore.ts`):** Stabilized `getAntiGemState()` snapshot caching when migrating from fresh/empty local storage so React `useSyncExternalStore` subscribers never re-render repeatedly on first launch, and added regression assertions in `antigemThemes.test.ts`.

## [4.5.0] - 2026-12-17

**AntiGem 44-Theme Interactive Suite, 18 Procedural Scenic Wallpapers, Custom Picture Backdrop & JSON Theme Studio.**

### Added & Changed
- **44 Built-In AntiGem Themes & 3-Way Color Mode (`antigemThemes.ts`, `theme.ts`):** Imported AntiGem's complete palette engine (15 Light + 29 Dark themes including Porcelain, Discord, Nord, Dracula, Midnight Aurora, Mountain Mist, Starry Night, Nebula, Ocean Dusk, Firefly Forest, Neon Skyline, Winter Night, and more), 3-mode **Auto (System) / Light / Dark** selector with separate active Light & Dark picks, auto WCAG 2.1 contrast enforcement (`on_background >= 7:1`, `primary >= 4.5:1`), Android status/navigation bar sync (`QmNative.setThemeBars`), and seamless migration of legacy `qmp_theme` / `qmp_quiz_skin_v2` settings.
- **18 Interactive Scenic Wallpapers & Custom Photo Engine (`scenicArt.ts`, `wallpaperStore.ts`, `WallpaperBackdrop.tsx`):** Ported all 18 procedural Canvas 2D landscapes with smooth ambient motion & subtle pointer parallax that auto-pause in Smooth mode (`qmp-perf-low`), during scrolling (`qmp-scrolling`), or under `prefers-reduced-motion`, plus IndexedDB compressed `My picture` wallpapers with contrast-enforced Fade slider (`computeMinFade`) and Soften blur toggle.
- **Searchable Gallery, Floating Quick Switcher & Custom JSON Studio (`ThemeGallery.tsx`, `ThemeCard.tsx`, `ThemeQuickPanel.tsx`, `Navbar.tsx`, `SkinPicker.tsx`):** Live miniature preview cards, theme search/filters (`All`, `Scenic`, `Custom`), floating `ThemeQuickPanel` from the top bar & live quiz sheet, auto-change on launch option, visual Custom Theme creator/remixer with real-time WCAG contrast check, and AntiGem JSON import/export.

### Changed (CI only)
- `scripts/verify-apk.sh` now checks the launcher icons **by name in the resource table** (`aapt2 dump resources`). Android shortens file paths inside an APK (`res/-B.png`), so the old file-name check could never match. It also checks every icon style's resources.
- The *Verify APK* step publishes its report as an annotation ("APK verify report") so it can be read without raw logs.

### Known issue (not fixed yet)
- The *Verify APK* step has never been able to fail the build: the script is piped into `tee` and GitHub's default shell has no `pipefail`, so its exit code was hidden. It now reports FAIL lines as a warning. After one release shows a clean report it should be made blocking.

## [4.4.0] - 2026-12-16

**Progress & Goals Shelf with Range Graph, App-Wide Search with Yellow Auto-Highlight & Scroll, Right-Corner Swipable Toast Popups & Unified Widget Typography.**

### Added & Changed
- **Progress & Goals Shelf with Graph Option (`ProgressGoalsShelf.tsx`, `quizProgressReport.ts`, `DashboardScreen.tsx`):** Added the `RJ Tracker Pro`-matched **Progress & Goals Shelf** on the Home Dashboard supporting **Today**, **Yesterday**, **1 week**, **30 days**, **Custom** date ranges, and **Complete** journey views, radial `% OF GOAL` ring, Today's Goals Status card linking straight to Stats Calendar, subject coverage strip, and an interactive **Graph** toggle switching between **Bar** & **Trend Line/Area** charts across **Questions**, **Accuracy %**, and **Study Time**.
- **Global Search, Yellow Word Highlight & Auto-Scroll (`AppGlobalSearch.tsx`, `domHighlight.ts`, `SettingsTab.tsx`, `Navbar.tsx`, `ReviewSection.tsx`, `App.tsx`):** Added an app-wide search button (`Ctrl+K`) in the top bar searching Quizzes, Questions & Rationales, Library Folders/Files, Bookmarks, Mistakes, and Settings with category filter pills, crisp yellow `<mark>` keyword highlighting, automatic accordion expansion, and smooth scrolling directly to matched sub-sections and review questions.
- **Right-Corner Toast Close & Left/Right Swipe (`sonner.tsx`, `OfflineIndicator.tsx`, `FloatingProgressPopup.tsx`, `index.css`):** Shifted the toast close `[×]` button from the left edge to the top-right corner across all status popups and enabled smooth left & right swipe dismissal.
- **Unified Widget Text Fonts (`rj_widget_*.xml`, `WidgetRenderer.java`, `WidgetHtmlPreview.tsx`):** Explicit `sans-serif-medium` / `sans-serif` font families with `tabular-nums` (`tnum`) across all Android widget layouts and studio previews to match `RJ TRACKER PRO`.

## [4.3.0] - 2026-12-16

**Cross-Device Visual Sync, Native URL Unwrapper & Clipboard Reader, Batch URL Importer, 3-Mode AI MCQ Prompts, Question Inspector & Tracker-Style Widgets.** Eliminated cross-device `"Image Unavailable"` errors, fixed external share/redirect URL failures, added numbered multi-question URL attachment, separated Text Only / Image Only / Both AI prompts, polished the Studio top bar & Question Inspector workflow, and restyled the Android Home widgets to match `rj-study-tracker`.

### Fixed
- **Cross-Device `local://` & URL Image Sync ([AssetStorageService.ts](src/storage/AssetStorageService.ts), [sections.ts](src/platform/cloud/sections.ts), [AssetImage.tsx](src/components/visuals/AssetImage.tsx), [quizPrep.ts](src/utils/quizPrep.ts), [useQuizSession.ts](src/hooks/useQuizSession.ts), [QuizScreen.tsx](src/components/quiz/QuizScreen.tsx), [ReviewCard.tsx](src/components/results/ReviewCard.tsx)):** Packed compact visual assets into bounded `mcq_assets_pack:0..7` sync sections so secondary devices hydrate `local://asset_*` records even without a `mcq-assets` Storage bucket; added live `AssetStorageService` change subscription in `AssetImage.tsx` and `collectQuestionAssetRefs()` prefetching on start, resume, and review.
- **Sticky Top Navbar & Android Clipboard / Share URL Failures ([App.tsx](src/App.tsx), [index.css](src/index.css), [QmNativePlugin.java](android-res/java/QmNativePlugin.java), [clipboard.ts](src/platform/clipboard.ts), [sanitize.ts](src/visuals/sanitize.ts), [imageProcessor.ts](src/visuals/imageProcessor.ts), [AddUrlPopover.tsx](src/components/setup/AddUrlPopover.tsx)):** Replaced `overflow-x: hidden` with `overflow-x: clip` on `.qmp-app-root` / `.qmp-shell` so the sticky top navigation stays pinned; added SSRF-hardened Android native `resolveImageUrl` (`og:image`, `twitter:image`, meta-refresh/redirect unwrapper) and `readClipboardRich` (`content://` screenshot URI support); added `unwrapImageUrlCandidates` (Google `imgres`, Drive, Dropbox, GitHub `blob/`, Wikimedia `File:`, Imgur) plus `referrerPolicy="no-referrer"` fallback.

### Changed & Added
- **Batch Numbered URL Importer ([visualTarget.ts](src/question/visualTarget.ts), [TargetedVisualModal.tsx](src/components/setup/TargetedVisualModal.tsx)):** Added `parseBatchNumberedUrls` & `applyBatchVisualAttachments` and a `Single URL | Batch (1. link, 2. link...)` sub-mode inside the Visual Attachment modal (supporting non-contiguous lists like `1., 2., 4., 6., 10.` with per-question verification, missing-question alerts, and Offline Sync caching).
- **3-Mode AI MCQ Prompts ([guide.ts](src/question/guide.ts), [FormatGuideModal.tsx](src/components/setup/FormatGuideModal.tsx), [SetupScreen.tsx](src/components/setup/SetupScreen.tsx), [quiz.ts](src/types/quiz.ts), [aiPrompts.ts](src/lib/aiPrompts.ts), [localEndpoints.ts](src/platform/ai/localEndpoints.ts), [generateQuiz.ts](src/api/generateQuiz.ts), [AISourceControls.tsx](src/components/AISourceControls.tsx)):** Added dedicated `Text Only`, `Image / Visual Only`, and `Both` MCQ prompts across the Copy Prompt picker, Format Guide tabs, and AI generation settings.
- **Studio Command Bar, Adjacent Paste / Clear & Question Inspector ([SetupScreen.tsx](src/components/setup/SetupScreen.tsx)):** Upgraded the top Studio header bar, made `Supports: 15 MCQ Types · IMG/SVG/HTML · TXT/MD/JSON` strictly single-line, placed green **`Paste`** and red **`🗑️ Clear`** side by side, and made detected type badges (`🚫 1 NOT / EXCEPT Q14`) and validator errors clickable to open **Question Inspector & Quick Edit** with 1-tap `Edit Q#` / `Jump & Fix`.
- **Android Home Widgets (`rj-study-tracker` Visual Polish) ([WidgetRenderer.java](android-res/java/WidgetRenderer.java), [StudyWidgetProvider.java](android-res/java/StudyWidgetProvider.java), [SubjectWidgetProvider.java](android-res/java/SubjectWidgetProvider.java), [rj_widget_study.xml](android-res/layout/rj_widget_study.xml), [rj_widget_subject.xml](android-res/layout/rj_widget_subject.xml), [rj_widget_row.xml](android-res/drawable/rj_widget_row.xml), [rj_widget_row_light.xml](android-res/drawable/rj_widget_row_light.xml), [WidgetHtmlPreview.tsx](src/components/widgets/WidgetHtmlPreview.tsx)):** Styled Subject rows with rounded translucent inner cards (`14dp`), `38dp` logos, `5dp` bars, `6–7dp` Study progress bars, larger bold stat typography, and aligned the live Studio HTML preview with the native Android renderer.

### Tests
- Extended [tests/unifiedV2.test.ts](tests/unifiedV2.test.ts) with tests for URL unwrapping, batch numbered URL parsing/attachment (`1., 2., 4., 6., 10.`), cross-device `mcq_assets_pack` Phone-to-Tablet sync hydration, and the 3-mode AI MCQ prompt contracts.

## [4.2.0] - 2026-12-16

**Visual Reliability, Zero-Clutter Quiz UX, Straight-Line Dock & Direct Keyboard Editor.** Fixed the 1-second local-image spinner bug during active quizzes and resumes, eliminated overlapping horizontal tabs, removed distracting image expand buttons and redundant per-question type pills, unified the visual toolbar into a single straight line, and upgraded the paste window into a directly focused keyboard editor with live suggestions.

### Fixed
- **Local Image 1-Second Disappear / Infinite Spinner Bug ([AssetImage.tsx](src/components/visuals/AssetImage.tsx), [AssetStorageService.ts](src/storage/AssetStorageService.ts), [QuestionImage.tsx](src/components/QuestionImage.tsx), [VisualContent.tsx](src/components/visuals/VisualContent.tsx)):** Stored `onResolvedUrl` in a ref so parent re-renders (such as 1-second quiz clock ticks) no longer tear down `blob:` Object URLs or freeze `<Loader2 />`; added synchronous URL & aspect-ratio caches, `useLayoutEffect` decoded checks, IDB `bytesBuffer` persistence resilience across Android WebView reloads, 20-second `releaseUrl` grace window, and automatic `recoverUrl()` fallback to Data URI if a WebView reclaims a `blob:` URL after resume.
- **Horizontal Tab Overlap Fixed ([FormatGuideModal.tsx](src/components/setup/FormatGuideModal.tsx), [NotificationCenter.tsx](src/components/NotificationCenter.tsx), [SyncCenter.tsx](src/components/cloud/SyncCenter.tsx)):** Added `shrink-0` and relaxed mobile minimum-width clipping on horizontal scrollable tab strips so tab labels never squeeze or overlap adjacent buttons.
- **Toast Bottom Obstruction ([App.tsx](src/App.tsx)):** Moved `<Toaster />` consistently to compact top-center (`visibleToasts={1}`) so notifications like `"Quiz resumed!"` never stack over Option `(d)`.

### Changed & Added
- **Clean Frameless Images with Native Smooth Scroll & Zoom ([ImageViewer.tsx](src/components/ImageViewer.tsx), [QuizScreen.tsx](src/components/quiz/QuizScreen.tsx), [index.css](src/index.css)):** Removed the floating dark expand circle button on top of images; enabled scroll-safe tap (`touch-action: pan-y pinch-zoom`, movement threshold guard), inline 2-finger pinch-to-zoom trigger directly into the dark Lightbox, aspect-ratio reservation to eliminate scroll jump, and `scroll-behavior: smooth`.
- **Clean Question Presentation Without Irritating Type Clutter ([QuestionBody.tsx](src/components/quiz/QuestionBody.tsx)):** Removed self-evident top pills (`IMAGE BASED`, `FILL IN THE BLANK`, `TRUE / FALSE`, `STATEMENT BASED`, `MATCH THE FOLLOWING`, `SEQUENCE`, `ASSERTION & REASON`, `MATRIX`, `NUMERICAL`, and duplicate `CASE BASED` on active quizzes) so questions stay clean and readable while retaining essential semantic highlights.
- **Single-Line Compact Visual Dock & Direct Keyboard MCQ Editor ([SetupScreen.tsx](src/components/setup/SetupScreen.tsx)):** Placed `Add Image | Add URL | Visual / Code` on one compact segmented horizontal bar (both inline and in Editor sheet), auto-focused the Zen text editor on open for direct mobile keyboard editing, added 1-step Undo, `+ Q#` / `+ (a)-(d)` / `Answer` / `Rationale` quick-insert keyboard chips, live difficulty/duration summary, and 1-tap `Clean Format` smart script-wrapper cleanup.

### Tests
- Extended [tests/unifiedV2.test.ts](tests/unifiedV2.test.ts) with `AssetStorageService` IDB `bytesBuffer`, synchronous cache hit inside grace window, and `recoverUrl` verification.

## [4.1.0] - 2026-12-16

**RJ QUIZ PRO — Unified v2 Engine (15-Format & Targeted Visual Engine).** Upgraded the question engine, Create Quiz editor, polymorphic quiz players, scoring/analytics breakdowns, and safe-area layout while maintaining 100% backward compatibility with classic plain-text MCQs and Multiple Analysis history.

### Added
- **Canonical Internal JSON Schema (`src/question/schemaV2.ts`)**: Added `QuestionType`, `VisualAsset`, `QuestionItem`, and lossless bidirectional adapters `toCanonicalQuestionItem` / `fromCanonicalQuestionItem` with support for `matrixSpec` and `numericSpec`.
- **Direct Interactive Question Responders & Scratchpad Calculator (`src/components/quiz/DirectQuestionResponder.tsx`)**: Added polymorphic interactive responders when `(a)–(d)` choices are omitted for `MATRIX` (Row × Column checkbox grid), `MATCH_FOLLOWING` (Column A/B pairing selectors), `SEQUENCE` (up/down step ordering), and `NUMERICAL_MCQ` (tolerance-aware numeric input), plus an isolated pure-arithmetic Scratchpad Calculator for numerical questions.
- **Type-Aware & Case-Level Analytics (`src/components/results/QuestionTypeAnalytics.tsx`, `src/utils/scoring.ts`)**: Exported `computeTypeBreakdown` and `computeCaseBreakdown` and integrated Question Type & Case/EMQ scenario accuracy, partial-credit, and negative-marking breakdowns into Quiz Results and Analytics.
- **Targeted Visual Attachment & Split-Toolbar Zen Editor (`src/question/visualTarget.ts`, `src/components/setup/TargetedVisualModal.tsx`, `SetupScreen.tsx`, `FormatGuideModal.tsx`)**: Added an expandable 85vh Zen editor drawer (`Overlay`) with `Q#` quick jump pills, split top (`Upload Quiz File | Paste | Clear | Expand`) & bottom (`Add Image | Add URL | Upload Visual / Code File | conditional Crop Book Images (N)`) toolbars, targeted `Q1..Q20+ / CASE / Rationale / Option` slot selector with `"Attach & Add Another"`, filename auto-matching (`IMAGE_001.png` / `femur.png`), and 1-tap `⚡ Insert` sample templates for all 15 formats.
- **Automated v2 Verification (`tests/unifiedV2.test.ts`)**: Added comprehensive tests covering Python/JS wrapper stripping, forgiving `Rationale -` parsing, no-AI-fallback `hasMcqMarkers`, the 6-question Master Test Block, Type 14 Matrix (`Rows:` / `Columns:` / `Answer - 1: A,C | 2: B`), Type 15 EMQ (`Options Pool:`), direct Match/Sequence/Numerical (with tolerance) scoring, canonical schema round-trip, breakdown analytics, targeted visual attachment, and safe calculator evaluation.

### Fixed
- **Python/JS Wrapper Stripping & Forgiving Rationales (`src/question/parse.ts`)**: `preprocessRawQuizInput` strips outer `content = """..."""`, trailing `with open` / `f.write` / `print` scripts, and outer Markdown wrappers in O(1) without altering internal SVG/HTML fences; `parseBlock` accepts wrapped prose and `-` / `*` / `·` / `▪` / `└` sub-bullets after `Rationale -` or `Explanation -` up to 40 lines; contextual `CASE` scenarios stay bound to `CLINICAL_PRIORITY` and `NEGATIVE_MCQ` sub-questions.
- **False AI-Generation Fallback Eliminated (`SetupScreen.tsx`)**: `hasMcqMarkers` / `looksLikeQuestions` lock formatted MCQs strictly into Offline Direct MCQ Parser Mode with actionable diagnostics and 1-tap `Jump & Fix Q#` line selection instead of calling AI generation.
- **Floating CTA & Bottom Dock Safe-Area Overlap (`src/index.css`)**: Increased `.cq-page` bottom clearance to `calc(176px + var(--qmp-inset-bottom))`.
- **Responsive `CASE_BASED` Split Pane & Live Fill-in-Blank (`QuizScreen.tsx`, `QuestionBody.tsx`, `ReviewCard.tsx`)**: Added sticky side-by-side scenario split view on tablet landscape/desktop with collapsible mobile banner, live blank pill insertion for `FILL_BLANK_MCQ`, `Negative Stem` / `Clinical Priority` highlight styling, and direct-answer Review summary.

## [4.0.0] - 2026-12-16

**Universal Visual & Code-File MCQ Engine.** Upgraded RJ QUIZ PRO to seamlessly support external image URLs, clipboard screenshots, multi-file uploads, inline & uploaded SVG diagrams, isolated sandboxed HTML/CSS visual panels, TXT/Markdown/JSON imports, textbook photo cropping queues, offline IndexedDB asset persistence, and private per-user Supabase Storage synchronization while keeping 100% backward compatibility with the classic plain-text MCQ parser and Multiple Analysis engine.

### Added
- **Universal MCQ Parser (`src/question/visualParse.ts`, `src/question/parse.ts`, `src/question/serialize.ts`)**: Backward-compatible support for `[IMG: url]`, `[IMG: local://asset_*]`, Markdown `![alt](url)` (including query-parameter URLs), multi-line fenced ```` ```svg ```` (including unclosed `</svg>` before options), raw `<svg>...</svg>`, fenced ```` ```html-visual ```` / ```` ```html ````, and textbook `[IMG_NEEDED: #N - Page X, description]` tags across question stems, `CASE`/`EMQ` passages, options (with canonical option ID resolution), and rationales. Classic plain-text MCQs keep exact legacy output with zero extra fields.
- **Security & Sanitization (`src/visuals/sanitize.ts`)**: Strict DOM-based XML validation + `DOMPurify` SVG sanitization (`viewBox` preserved, `<script>` / `foreignObject` / event handlers / `javascript:` stripped or rejected), HTTP(S) external URL enforcement, magic-byte file content verification + animated GIF preservation (`src/visuals/imageProcessor.ts`), and CSP-hardened sandboxed `<iframe>` rendering (`sandbox=""` script-free default, `sandbox="allow-scripts"` only when needed, never `allow-same-origin`).
- **Dual-Storage Engine (`src/storage/AssetStorageService.ts`, `supabase/quiz_schema.sql`)**: Offline-first IndexedDB `mcq_assets_db` with SHA-256 deduplication, ref-counted `blob:` Object URLs, portable `local://asset_*` identifiers, base64 cleanup keeping `localStorage` lean, private per-user `mcq-assets` Supabase Storage bucket with RLS (`uid/asset_id.ext`), failed upload retry queue, cross-device `mcq_assets_index` sync, and full inclusion/cleanup across Schema-2 backups, V5 backups, `.quizpkg` exports, and `wipeAllLocalStores`.
- **Unified Input Toolbar & Batch Importers (`src/components/setup/`, `src/visuals/importers.ts`)**: Compact toolbar (`Upload | Image | Add URL | Paste | Crop`), drag-and-drop & `Ctrl+V` smart clipboard (`src/platform/clipboard.ts`), verified external URL popover (`AddUrlPopover.tsx`), explicit two-mode HTML import preview/embed flow (`HtmlImportModal.tsx`), broken relative filename auto-healer (`MissingAssetFixModal.tsx`), Zod-validated JSON schema importer, and **Physical Book Page Batch Cropper** (`BookImageQueueBar.tsx`, `BookCropperModal.tsx` with touch/mouse crop, 90-degree rotate, zoom, Clean White Page contrast filter, WebP export, auto-advance, and pre-quiz unresolved placeholder warning).
- **Responsive Visual Player, Lightbox & Reports (`src/components/visuals/`, `ImageViewer.tsx`, `QuizScreen.tsx`, `ReviewCard.tsx`)**: Responsive 2x2 option grids on tablet landscape/desktop and full-width cards on mobile, tap-isolated full-screen Lightbox with pinch-to-zoom, double-tap zoom, pan, and keyboard support, full compatibility across Quiz Player (Card & Paper modes), Inline Feedback, Review, History, Multiple Analysis, Global Mistakes, Bookmarks, Flashcards, Weak Questions, and self-contained HTML reports.
- **Verification (`tests/visualEngine.test.ts`)**: Automated unit & integration tests covering Quick Acceptance Test Block, canonical `(c)` image option resolution, SVG XSS sanitization, iframe CSP isolation, Base64 cleanup, magic-byte validation, animated GIF preservation, batch filename auto-healing, Zod JSON validation, offline restart & cross-device sync recovery, book placeholder queue, Multiple Analysis, mistakes, HTML reports, and Schema-2 / V5 backup & restore.

## [3.31.0] - 2026-12-15

**One universal app icon, and it changes the real icon.** Changing the app icon no longer adds a second icon (a home-screen shortcut) next to the app. On Android the icon style you pick **is** the app's home-screen icon, the way Niagram and the Morphe / ReVanced branding patches do it.

### Added
- **Six icon styles - Classic, Ocean, Forest, Violet, Rose, Light** in *Settings -> App Icon & Device -> App icon*. On Android each style is an `<activity-alias>` of the launcher; choosing one enables that alias and disables the others, so the phone always shows **exactly one** app icon and no shortcut. The style also becomes the header brand mark, the Settings preview, the browser tab and touch icon and the web-app (PWA) icon, with a real 192 / 512 / maskable set per style.
- One source file for the styles, `src/platform/iconStyles.json`. It drives the TypeScript list, the artwork (`scripts/generate-icons.py`), the alias step (`scripts/android-icon-aliases.py`) and the native style list, so they cannot drift apart. Adding a style is a JSON entry plus one script run, see `docs/APP_ICON.md`.
- Native `QmNative.getLauncherIcons()` / `setLauncherIcon({ key })`. The switch enables the new alias first, then disables the rest (the app is never without an icon), accepts only keys of the generated list, and repairs a broken state (no alias or several enabled). At start-up the phone is the truth: the app's own icon is brought in line with the launcher icon.

### Changed
- **No more extra shortcut.** Before, saving a picture pinned a second Android icon next to the app (the original kept the old logo), and a *Pin to home screen* button made more. Both are gone; the app never pins or updates a shortcut now.
- **Your own picture** is now used everywhere the app draws its logo: the **header brand mark** (it was a fixed graduation cap), the Settings preview, the browser tab, the touch icon and the web-app manifest. Choosing a style replaces the picture and the other way round, so there is one icon. *Reset* restores the built-in look (and the Classic launcher icon on Android). Without a choice nothing changes: the header keeps the cap.
- Android cannot paint an arbitrary picture as the launcher icon (it only reads launcher icons from the installed package), so a picture stays inside the app and the launcher keeps the selected style. The screen says so in plain words.
- The Android build now makes `MainActivity` a non-launcher and gives every alias the `MAIN/LAUNCHER` filter. Widgets and the emulator test start `MainActivity` explicitly and are not affected. The release APK check and the emulator smoke test now prove the aliases (every style declared, exactly one launcher icon enabled).

### Fixed
- A shortcut pinned by an older version: on the first start after the update the app **switches the old shortcut off** (Android cannot delete a pinned shortcut from inside an app; it shows greyed with a message) and shows a one-time note to remove it from the home screen. It runs once per install, only after the phone answered, and is retried at the next start if the call failed.

### Tests
- New `scripts/ui-qa-v331.mjs` (real Chrome, phone and tablet, plus a faked Android bridge): style picker, header, preview, favicon, touch icon and manifest follow one icon and survive a reload; picture overrides style and the other way round; every style image loads; the Android scenario calls `setLauncherIcon` exactly once with a whitelisted key, never calls a shortcut method, a picture never touches the launcher, a refusal from the phone changes nothing, Reset restores Classic, start-up follows the phone, and the old shortcut is switched off once (silently when there is none, retried after a failure). It fails on v3.30.0, which pinned a shortcut on every save.
- New `tests/iconStyles.test.ts`: the style JSON, the TypeScript view, the artwork and native list, and the manifest step on a real Capacitor-style manifest (one enabled alias, `MainActivity` not a launcher, idempotent, stops on a missing launcher filter or icon file). Repository contracts added; `ui-qa-v329.mjs` lists the renamed native methods.

### Not tested
- **Not tried on a real phone or an emulator in this session** (no Android SDK in the sandbox). The Java in `QmNativePlugin.java` was only syntax-checked; the CI Android job compiles it, `verify-apk.sh` checks every alias and icon file in the APK and the emulator smoke test checks that exactly one launcher icon is enabled. Switching a real launcher, and how a given launcher shows the change (some move the icon back to the app drawer, a few need a restart), were not tried.
- Switching the alias from the emulator shell (`pm enable` / `pm disable-user`) is attempted in the smoke test but reported as information only.
- Android does not allow an installed app to use an arbitrary picture as its launcher icon. To bake your own artwork into the real launcher icon, replace the artwork and release a new APK (`docs/APP_ICON.md`).

## [3.30.0] - 2026-12-13

Progress gets a real **filter centre**, **practice** moves under the net score and splits into draft quizzes, the **Subject Mastery widget** shows the same numbers as Progress and opens it filtered, and the **Library** shows (and edits) each quiz's subject and folder.

### Added
- **Progress filter centre (`ProgressFilterSheet`)**: one *Filters* button opens a premium sheet built like the *Jump to a quiz* popup. Filter by **subject** (several at once), **folder** (a folder includes its sub-folders, plus *No folder*), **date** (any / today / 7 / 30 days / range), **sort** (newest, oldest, top %, low %), **difficulty** and a search box. Every quiz that passes the filters is listed with its ✅ ❌ ⏭️ numbers and score; **tap a row (left or centre) to tick it**, **Select all** ticks everything shown, and the **arrow on the right opens that quiz's own dashboard**. The whole Progress screen - score gauge, breakdown, lists, reports, practice - is the **combined report of exactly those quizzes** (nothing ticked = every quiz that passes the filters). Removable chips under the title show what is on.
- **Practice under the net score**: the *Lifetime Score* card now ends with a Practice card (❌ wrong and ⏭️ skipped of the current scope). It opens a sheet: pick ❌ / ⏭️, the **practice range** (Q 1-N), and **split into equal quizzes** (e.g. 100 questions into 4 quizzes of 25). All parts are saved to **Drafts** and Part 1 opens at once. Names carry the filter and the range, e.g. `OBG · Last 7 days · Low % first · Wrong+Skip (Q 1-25)`. A finished part is an ordinary quiz in History. The latest attempt of a question inside the scope decides (a mistake you fixed on a retake is not practised again); the old *Practice Mistakes* bank stays as a small *Mistake book* link.
- **Drafts**: practice parts have their own cap (20) and never push out your own 5 drafts; the rail shows `🎯 Practice · Part 2/4 · Q 26-50` and the header counts them apart.
- **Library cards show subject and folder** as two tappable chips (`＋ Subject` / `＋ Folder` when empty). Tapping one opens the **Edit window** on that field. The window now has **dropdowns of the subjects and folders that already exist** and `➕ New subject…` / `➕ New folder…` (with *Inside* for sub-folders) for custom ones. Choosing a folder files the quiz there (a quiz already filed elsewhere is **moved**, never copied or deleted); a new subject is remembered for the other pickers.
- **Subject Mastery widget rows**: score %, `✅255 ❌92 ⏭️81 · 347/428 Qs · ⏱ 3h 57m`. Under 300 dp wide the *Qs* word and the time are dropped so the counts always fit. The header is the weighted score of all rows (`56% score`). **Tapping a row opens Progress already filtered to that subject** (main quizzes, every difficulty, nothing ticked), even when Progress is already open.

### Changed
- **The % on the Subject widget is now the Progress score** (net of negative marking, the big gauge), not accuracy. Before, the widget said 73 % for a subject whose Progress gauge said 54 %. Accuracy is no longer on the widget. Retry-practice attempts are left out of the widget like they are on Progress.
- The widget row no longer shows the last quiz title (the counts replace it).
- Progress no longer has the old inline *Filter everything* panel (single subject + *unit* = quiz title). An old single-subject filter is carried over once; the unit filter is replaced by ticking quizzes.
- Starting a quiz (`startQuiz`) and a practice draft now share one preparation function (`utils/quizPrep.ts`), so a quiz opened from a draft behaves exactly like a fresh one. Resuming a saved quiz also clears the practice link of an earlier run.
- The Progress / quiz gauge's **50 label was cut off at the top**; the dial now has 10 units of room above it.

### Tests
- New unit tests: `progressScope`, `practiceSeries` (pool, equal split, names, drafts caps), `quizFolders`, `subjectStats` (the owner's FON 428 / OBG 182 numbers reproduce 54 % and 60 %); `scripts/ui-qa-v330.mjs` (real Chrome: filter centre on phone and tablet, practice → 4 drafts → finish Part 1, widget tap, Library chips + Edit window, Studio preview). Repository contracts added for each feature; the shuffle contract now reads `utils/quizPrep.ts`.

### Not tested
- Android code (`SubjectWidgetProvider.java`) was only syntax-checked in the sandbox (no Android SDK); the CI Android job compiles it, but the row layout, the emoji rendering on a real launcher and the tap-to-Progress hand-off were not tried on a phone.

## [3.29.0] - 2026-12-11

Widgets repaired and made exact: the Main widget no longer comes out as a blank white card, the Widget Studio scrolls again, and the preview now shows what the home screen shows (in the Android app it *is* the real widget, drawn by the phone).

### Fixed
- **Main, Exam and Quick Quiz widgets showed only a white card (`rj_widget_study|exam|focus.xml`)**: v3.28.0 used `<Space>` spacers. Android's `RemoteViews` can only inflate a short list of view classes and `Space` is not on it, so the launcher showed its "can't load widget" tile. The spacers are now plain weighted `FrameLayout`s. `tests/widgetNative.test.ts` and `verify-repo` lint every widget layout against the allowed list, and check that every `R.id` / layout / drawable / string the widget Java uses exists.
- **The Widget Studio could not be scrolled (`WidgetManagerModal`)**: the Settings page used the bottom-sheet scroller class `.qmp-panel-body` (`overscroll-behavior: contain`) inside a plain block, which swallowed every swipe on the Studio. Inline it is now a plain block; only the bottom sheet keeps the scroller. Proven in real Chrome against the v3.28.0 build (wheel on the Studio did nothing there).
- **The widget on the home screen did not match the preview (`WidgetRenderer`, `WidgetManagerModal`)**:
  - **Corners / shape**: the card bitmap assumed a 280 dp wide widget and was stretched to the real size, so corners came out oval and with the wrong radius on tablets and wide widgets. It is now drawn at the widget's exact aspect ratio with exactly the radius you picked (`cfg.cornerRadius * k`). Progress bars are drawn at their real size too (round ends on any width).
  - **Dark fringe and fake opacity**: the XML root kept an opaque dark fill under the card, so light themes got a dark rim and translucent cards never showed the wallpaper. The fill is made transparent once the card is drawn.
  - **Size**: the renderer used the portrait width and height in both orientations. It now uses the launcher's real size per orientation (portrait = min width × max height, landscape = max width × min height).
  - **Opacity** in the preview used to fade the text as well; now only the background is translucent, like the phone.
  - **Subject rows**: the preview listed every pinned subject, the phone shows as many rows as fit the height ("+N more · resize taller"). The preview follows the same rule.
  - **Custom colours / accent**: the preview now follows the Android palette rules line by line (ink only flips when the background's brightness class differs, accent lightened or darkened for contrast, progress colours).
  - **Footer** "…% Mastery" was cut off on 250 dp widgets; "(Xm today)" is only added when it fits.
- **Exam widget**: the days are recounted on the phone each time it redraws (same number the Dashboard shows), "1 Day Left" (not "1 Days"), `TODAY!` only on the exam day, a finished exam never stays on the widget (the nearest exam from today is used), and with no exam it reads "Set Date" instead of "Exam Done". The date label is formatted in the app (`20 Dec 2026`).
- **"Today" numbers after midnight**: the payload carries the local calendar day (`dayKey`); a widget that was last written yesterday shows 0 for today until the app runs again. The Studio no longer uses the UTC date (off by one before 05:30 in India).
- **Widgets never stay blank or fail silently**: build and update errors are logged (`adb logcat -s RJWidget`) instead of swallowed, optional parts (photo, bars, logos) fail on their own, and if a widget cannot be built a small "Tap to open" card is pushed.
- **Widget picker**: the four widgets have their own names (`android:label`) and a preview (`previewLayout`, Android 12+); the Subject widget starts with two sample rows instead of an empty card.
- Stored widget settings are validated when loaded and on every change (unknown theme/size/mode, bad colours, `NaN`, out-of-range numbers fall back or clamp like the phone does).

### Added
- **Exact preview in the Android app**: the Studio asks the phone to draw the real widget (`QmNative.renderWidgetPreview` → `WidgetPreview.render`, the same `RemoteViews` the launcher gets, drawn at 2× density) and shows it pixel for pixel. In a browser it shows an HTML replica at the real dp size built from the same rules (`widgetLayoutModel.ts`, `WidgetHtmlPreview`). A chip says which one you see.
- **Size picker**: *My widget* (the size of the widget you placed) and the usual cell sizes (3×2, 4×2, 4×3 … 4×5) so you can see how it looks when resized, including how many subjects fit.
- **Widget health check** (`QmNative.inspectWidgets`): loads all four layouts like a launcher does and shows what is placed, or the exact Android error for a layout that cannot load, with *Re-check*.
- Widgets redraw on date, time and time-zone changes (plus the 30-minute tick) so the exam countdown and "today" numbers turn over by themselves.
- `docs/WIDGETS.md` (architecture, RemoteViews rules, troubleshooting).

### Tests
- `tests/widgetNative.test.ts` (22): RemoteViews layout lint, resource wiring without an Android SDK, Java ↔ TypeScript parity of all nine themes, defaults, clamps and size formulas, exam day counting, local day key, preview data rules, config validation, sync layer.
- `npm run test:ui:v329` (real Chrome, 5 viewports + faked Android bridge): scrolling, exact-size preview, size chips, rows per height, translucency, corner radius, themes, exam days, native image path, health banner, error fallback and retry. `test:ui:v33` assertion updated for the Studio heading.
- `verify-repo`: 11 new widget contracts.

### Known limits
- No device or emulator test draws the widgets (the CI emulator only installs, launches and cold-starts the app). The Android code compiles in CI; the first on-device look at the Studio's health banner and the home-screen widgets is the real proof.
- The Dashboard counts exam days to the end of the exam day (tomorrow's exam reads 2); the widget shows the same number on purpose.

## [3.28.0] - 2026-12-09

Ultra-premium adaptive Android widgets: zero text overlap, Widget Studio (themes, sizes, backgrounds & opacity), user profile photo in Main Widget, Subject Logos replacing short names, Total Spend Time tracking, and lag-free background rendering.

### Fixed & Added
- **Zero Text Overlap on Any Grid (`rj_widget_*.xml`, `WidgetRenderer`, all `AppWidgetProvider`s)**:
  - Rebuilt widget layouts with non-overlapping `FrameLayout` + vertical `LinearLayout` flows and height-aware `onAppWidgetOptionsChanged` density scaling, eliminating the progress-bar and label overlaps seen on compact launcher heights.
- **In-App Widget Studio (`Settings → Integrations → Android Widgets`, `WidgetManagerModal`, `widgetConfig.ts`)**:
  - Added customization for **9 widget themes** (`Auto`, `Obsidian`, `Light`, `AMOLED`, `Ocean`, `Forest`, `Royal`, `Sunset`, `Parchment`), **sizes** (`Compact`, `Standard`, `Large`), **backgrounds** (`Theme`, `Solid`, `Gradient`, or uploaded **Photo Wallpaper**), **opacity (`25–100%`)**, **corners**, **border**, **accent color**, and element toggles.
- **Profile Photo in Main Widget + Photo Upload (`sectionsB`, `StudyWidgetProvider`)**:
  - Replaced the left app icon on the Main & Exam widgets with your **User Profile Photo** (added direct photo upload & crop right in **Settings → Account → Profile Photo**; gracefully falls back to emoji/initials or toggleable App Logo).
- **Subject Logos & Multi-Subject Support + Total Spend Time (`SubjectWidgetProvider`, `App`)**:
  - Replaced left short-name text badges (`MSN`, `SUBJ`) with crisp **Subject Logos** (smart nursing emojis or custom uploaded logos per subject), added up-to-5 featured subjects support, and displayed **Total Spend Time** (`⏱ Total ...`) across Main, Subject, and Quick Quiz widgets.
- **Zero-Lag / Zero-Flicker / Zero-Crash Rendering (`WidgetRenderer`, `MainActivity`, `QmNativePlugin`)**:
  - Offloaded widget persistence and `Canvas` bitmap rendering to a coalesced single-thread background executor with payload deduplication, `goAsync()` broadcasts, and a size-capped `LruCache`.

## [3.27.0] - 2026-12-08

Inline Daily Quiz Log directly below Progress Calendar (matching RJ Study Tracker), direct Study Time & Android home-screen widget navigation to Today's Daily Log in Stats.

### Changed & Added
- **Daily Log Below Progress Calendar (`StatsScreen`, `StudyCalendar`, `DailyQuizLog`)**:
  - Rendered `DailyQuizLog` directly underneath `StudyCalendar` on Statistics (`#qmp-daily-log`), eliminating the separate view toggle so tapping any calendar cell updates the Daily Log inline and saving a mood/reflection refreshes the calendar badge live.
  - Defaults to **Today** (`new Date()`) and stays synchronized with calendar month navigation.
- **Widget & Study Time Direct Redirect (`StudyWidgetProvider`, `App`, `DashboardScreen`, `ProgressScreen`, `RjChartsReport`)**:
  - Added `rj_action: "open-stats-today"` to the first home-screen widget (`StudyWidgetProvider`: **Questions Today**) so tapping the widget opens **Statistics → Calendar → Today's Daily Log**.
  - Wired **Study Time** KPI cards across Home (`DashboardScreen`), Progress (`ProgressScreen`), `DailyQuizHubCard`, and Statistics to jump straight to **Today's Daily Log** below the calendar while preserving a corner `→hr/→min` toggle on Statistics.

## [3.26.0] - 2026-12-08

Ultra-fast PDF report loading and tab switching, zero blank-screen flash on open, accurate per-tab title/counts, and 6x faster PDF export.

### Fixed & Changed
- **Instant Report Opening & Zero Blank Screen (`App`, `ReportDownloadPanel`, `ReportPreviewPage`, `loadFull`)**:
  - Mounted `ReportPreviewPage` directly outside the transformed `.animate-screen-enter` wrapper (`position: fixed; inset: 0` no longer gets offset to a blank frame while entering), removed the initial `opacity: 0` animation fade-in delay and artificial `140ms` timer stall.
  - Opened preview synchronously without async hydration wait whenever filtered results already contain question data, added a 4s per-quiz timeout and IndexedDB write-back caching in `loadFullResults`, and idly pre-warmed bundled report fonts when `ReportDownloadPanel` mounts.
- **20x+ Faster Report Layout & 6x Faster PDF Export (`reportFonts`, `fontSet`, `masterTemplate`, `generate`, `pdfWriter`)**:
  - Separated lightweight preview font metrics (`createPreviewFontSet`) from `PDFDocument` creation/font-subsetting, cached parsed `@pdf-lib/fontkit` font faces + ASCII advance-width tables + shaped token width cache across previews, added a zero-normalization ASCII fast path in `segmentText`/`measureText`, and accelerated ASCII subset hex encoding in `createPdfFontsForKeys`.
  - Added time-sliced cooperative async layout (`layoutMasterReportAsync`) with `AbortController` cancellation, progress indicator (`Laying out …`), and 12-page event-loop yielding in `writePdf` so large multi-dozen-page reports never freeze the Android WebView UI thread.
  - Reused the already laid-out preview pages when downloading/sharing PDF (`writePdfFromPreview`).
- **Accurate Per-Tab State & Instant Tab Switching (`ReportPreviewPage`, `model`, `PdfPages`)**:
  - Added an in-session layout LRU cache so switching between visited report tabs (`Full report`, `Correct`, `Mistakes`, `Skipped`, `Exam paper`) is instant.
  - Updated the header title immediately on tab tap, cleared stale cards during non-cached builds instead of displaying wrong red cards under the `Correct` tab, fixed `buildQuestionDoc` `summary.shown` to reflect filtered items (`320` on Correct, `111` on Mistakes, `94` on Skipped), and removed excess standing compositor layers from offscreen virtualized `PageView` placeholders.

## [3.25.0] - 2026-12-08

Working PDF Report full-screen viewer, collapsible Daily Quiz Hub card, streamlined quiz header with single-tap Card/Scroll flip button beside Bookmark, restored circular % label, and clean question stem alignment.

### Changed
- **PDF Report Full-Screen Mode (`ReportPreviewPage`)**: separated zoom `%` reset from the dedicated Full-Screen toggle (`Maximize2` / `Minimize2`), fixed the previously non-functional expand button at `100%` zoom, hid top report toolbars in full-screen reading mode with native Fullscreen API support + `Exit Full` pill + `Escape` key exit for reliable behavior on Android WebView and desktop browsers.
- **Collapsible Daily Quiz Hub (`StatsScreen` → `DailyQuizHubCard`)**: added a persisted collapse/uncollapse header button showing compact summary metrics (`study time · Qs · days · avg %`) when collapsed.
- **Streamlined Quiz Attempting Header & Clean Question Stems (`PremiumHeader` & CSS)**:
  - Removed the redundant top `< Prev` / `Next >` bar (kept bottom `Previous` / `Submit All` / `Next/Finish` controls).
  - Moved the **Card ↔ Scroll Paper** toggle directly beside the Bookmark/Save button as a single-tap 3D flip button.
  - Restored centered `%` formatting (`6%`, `100%`) cleanly inside `ProgressRing` without wrapping or overlapping.
  - Removed the vertical left accent bar beside question text for a cleaner reading card layout.

## [3.24.0] - 2026-12-08

Fixed Progress Calendar and Daily Log empty-stats bugs when time filters narrow to `Today`, hydrated slim synced quiz history in Statistics, normalized timestamp/numeric guards, and fixed light-mode chart readability.

### Fixed
- **Progress Calendar & Daily Log always display real quiz history**: separated `scopedHistory` (subject/session/difficulty) from date-windowed `filtered` so `StudyCalendar` and `DailyQuizLog` no longer go blank (`0 active days all-time`, `0` quizzes) when `Today` or a quiet week is active; `Study Calendar Sync` now highlights the synced range without hiding the month's quizzes, streaks, or tiles.
- **Zero-duration display & calendar tiles**: fixed `fmtHours(0)` returning `<1m` instead of `0m`, replaced unsupported `text-current/60` opacity utility with `opacity-75`, made selected day quiz cards open results directly, and added one-tap `This Month` / `All Time` quick switches on empty range views and a `Jump to latest` shortcut in `DailyQuizLog`.
- **Slim cloud/local summary hydration & answer accuracy**: wired `useHydratedResults` in `StatsScreen`, added slim-summary fallback for `diffFilter` and **Difficulty Distribution**, guarded `userAnswers?.[i]` and scored all question types with `isAnswerCorrect` across `StatsScreen`, `QuestionMasteryHeatmap`, and `OverviewTab`.
- **Time-filter swipe guard, local timezone & Light-mode chart fixes**: prevented vertical scrolling from accidentally swiping `TimeFilterPills`, fixed local `YYYY-MM-DD` weekly bucketing and `selectedMonth`/`weekIndex` alignment in `AnalyticsReportSection`, corrected `:59.999` day-end bounds in `AnalyticsTrends`, and replaced hardcoded dark tooltips/axis text in `TimeOfDayChart` and `RadarSubjectChart` with theme tokens.

## [3.23.0] - 2026-12-08

Clean quiz-attempt window skin scoping, top question navigation & vertical Paper Scroll mode, centered progress ring, Dashboard Daily Practice -> Calendar redirect, and full RJ Study Tracker statistics parity.

### Changed
- **Clean Light/Dark Quiz Attempting Window & Fixed Selected Option Badges**: restricted active quiz canvas strictly to pure Light (`#FFFFFF`) or Dark (`#0D0D0F`) backgrounds and kept unselected option cards neutral, applying active Skin accent strictly to buttons, progress indicators, and selected options while restoring visible selected option letters (`a`/`b`/`c`/`d`).
- **Top Question Controls & Exam Paper Scroll Mode**: added `Prev` / `Next` quick-navigation buttons and a `Card | Paper` view mode switcher to the quiz top toolbar, centered the integer progress percentage cleanly inside its circle without `%`, removed the quiz-header streak chip, and wired smooth vertical scrolling with scrollspy and per-question bookmark/flag/edit controls.
- **Dashboard Daily Widget -> Progress Calendar Redirect**: tapping the **Daily Practice** card on the Home dashboard navigates straight to **Statistics → Progress Calendar** and scrolls it into focus.
- **RJ Study Tracker Statistics, Calendar & Daily Log Parity**: added the `Charts & Calendar | Daily Log` switcher, daily quiz log view (`< | Date | >`, KPI cards, 4-slot time-of-day rhythm, subject-grouped attempts, and synced day reflection notes), Daily Quiz Hub card, enhanced Progress Calendar (`Streak | Best | Weekly %` strip, `W1/W2` progress bars, and 4 calendar summary tiles), inline difficulty & subject filter chips, Subject Progress bar chart & accordion, and 2-column Difficulty & Subject Time donut pie charts.

## [3.22.0] - 2026-12-08

Full-app Skins with auto-change on open, RJ QUIZ rebrand, Zite badge removal, and RJ Study Tracker–style categorized Settings & Profile.

### Changed
- **Full-app & quiz skins (`Classic, Aurora, Royal, Emerald, Sunset, Ocean, Mono`)**: extended skins from quiz cards only across the entire app, automatically adapting between Light and Dark tones based on the active display mode.
- **Auto-change skin on open toggle**: added an ON/OFF switch in **Settings → Appearance & Skins** (and the in-quiz Skin sheet) to automatically pick a fresh skin every time **RJ QUIZ** launches.
- **Settings & Profile reorganization**: grouped all settings into clean **Account, Study & Quiz, App & Display, and Data & Support** shelves with tree-indented sub-categories, matching features unified in the same shelf, and quick-filter chips mirroring RJ Study Tracker.
- **RJ QUIZ rebrand & platform badge cleanup**: renamed **R.J QUIZ / R.J Quiz** cleanly to **RJ QUIZ** (app name, Android widgets, clocks, PDF reports, `Downloads/RJ QUIZ`), removed the **Hide platform badge** toggle, and suppressed any Zite watermark unconditionally.

## [3.21.0] - 2026-12-08

Zero-lag 60/120Hz smoothness engine, dynamic scroll-fling GPU shedding, and Android WebView OOM crash protection.

### Changed
- **Eliminated per-card GPU FBO bloat & mask compositing**: removed heavy per-card `backdrop-filter: blur(...)`, `isolation`/`translateZ(0)` layer promotion, and multi-pass `mask-composite: exclude` pseudo-elements from `.glass-card`, `.glass-liquid`, and `.glass-prismatic`, preserving the BitChord specular frosted aesthetics via single-pass gradients and rim highlights.
- **Dynamic runtime smoothness & active scroll shedder (`qmp-scrolling`)**: suspends fixed navbar/dock blur and card hover transitions only during active flings, drives dock auto-hide directly on the DOM without React re-renders during scroll, and enforces reactive `MotionConfig` reduced motion when low-end/memory-constrained mode engages.
- **Android WebView OOM crash recovery & native RAM bridge**: configured `LAYER_TYPE_NONE`, `OVER_SCROLL_NEVER`, foreground `RENDERER_PRIORITY_IMPORTANT`, `WebViewListener.onRenderProcessGone` safe reload into low-VRAM mode, `onTrimMemory` cache relief, and continuous long-task/heap/FPS monitoring via `QmNative.getDevicePerfInfo()`.

## [3.20.0] - 2026-12-08

BitChord Liquid Glass design system across Light and OLED Dark modes.

### Changed
- **BitChord Liquid Glass palette (`Light` & `OLED Dark`)**: pure white (`#FFFFFF` / `#F7F7F9` / `#F2F2F7`) Light mode and true `#000000` OLED Dark (`#0D0D0F` / `#1C1C1E`) canvas, paired with BitChord Crimson (`#FA2D48` AA contrast-tuned `#E31A3B`), Apple Blue (`#0A84FF`) accents, and multi-stop Aurora glass ambiance.
- **BitChord Liquid Glass chrome & controls**: `TopFadeBlur` translucent top bar, capsule floating bottom dock with glass specular highlights, `135°` rim lighting on `.glass-card` and `.glass-liquid`, and iOS Green (`#34C759`) toggle switches across Settings, quiz sheets, and popovers.

## [3.19.0] - 2026-12-07

Live quiz controls: a 🔥 streak chip, seven quiz skins, and editing the settings or the mode of a quiz that is already running. See `docs/LIVE_QUIZ.md`.

### Added
- **🔥 streak chip in the quiz header**: correct answers in a row while feedback is instant; your daily study streak (`🔥 12d`) in exam mode, where showing a run would give the answers away. Tap it for the current run, the best run of this quiz and the study streak. Every 5 in a row pulses, vibrates and shows one toast.
- **Quiz settings on the running quiz** (⋯ → Quiz settings): feedback style, auto-next delay, no going back, timer (off / each question / whole quiz), marks, negative marking, part marks, pass mark, name and subject, all in one sheet over the quiz. It lists every change before **Apply & continue**, pauses the quiz while open, keeps your answers, flags and position, saves the session and draft at once, and a toast offers **Undo**.
- **Switch mode while running** (⋯ → Switch mode): flip only Instant ⇄ Exam, or load a template (Default, Practice, Exam, yours). What will change is shown first.
- **Quiz skins**: Classic, Aurora, Royal, Emerald, Sunset, Ocean and Mono, each with a light and a dark tone. Pick in the quiz (⋯ → Quiz skin), in the quiz settings, on Create → Settings & Rules, or in Settings → Appearance. Light and Dark are still the only two display modes; a skin repaints the quiz screen only. Synced, backed up and reset with the other preferences.
- Clock rules for a changed timer (`utils/quizReconfig.ts`): expired questions stay locked, "keep time used" or "restart clocks", never below 10 s per question / 60 s for the quiz.

### Fixed
- The old "Quiz settings" menu entry sent you to the Create screen and the quiz then resumed with its **old** saved settings, so edits were lost (the earlier fix "a resumed quiz uses its own saved settings" overrode them); the unused settings sheet was never connected. Settings are now changed in place.
- Turning a timer on for a quiz that started without one would have left every question with 0 seconds (all locked at once); the clocks are now re-seeded.

### Changed
- The quiz header menu has separators and a scroll limit, so it fits short landscape phones.
- On very narrow phones (320 px) the header row is a little tighter so the title keeps its room next to the new chip.

### Tests
- `tests/quizStreak.test.ts` (8), `tests/quizReconfig.test.ts` (14), `tests/quizSkins.test.ts` (5): streak rules, clock re-seeding and its floors, the change list, the palette's contrast in both modes, junk storage values.
- `scripts/ui-qa-v319.mjs` (`npm run test:ui:v319`) in real Chrome: the chip in both styles (no leak in exam), header fit from 320 px phones to tablet landscape, the settings sheet (pause, Cancel, Apply, session saved, clocks valid, Undo, scored with the new marks), switching mode both ways with answers kept, every skin in Light and Dark with measured contrast, the pickers on Create and in Settings.
- `verify-repo` contracts for all of it.

## [3.18.0] - 2026-11-28

Multi-format question engine: 15 kinds of question through one parser, one answer and marks engine, and one set of screens. Classic quizzes are untouched.

### Added
- **Question kinds**: single answer, **multiple correct**, **True / False**, **Assertion & Reason**, **statement based**, **match the following**, **sequence**, **case based** (one scenario shared by several questions), **image based**, **fill in the blank**, **NOT / EXCEPT / INCORRECT**, **numerical**, **clinical priority**, **two-column matrix** and **extended matching** (several short questions sharing one option list). Add a `Type - NAME` line, or just write the structure and the kind is recognised. Details and limits: docs/QUESTION_TYPES.md.
- **The importer reads all of them** (and still reads the classic format exactly as before): the explanation can be `•` lines, `📖 -` lines or `Rationale -`; `Assertion (A):` / `Reason (R):`, `Column A:` / `Column B:`, numbered statements and items, `Image - [IMAGE_001]`, `CASE 1 - …` … `END CASE`, `EMQ 1 - …` … `END EMQ`. A block that declares a type of its own ends an open case, so a forgotten END CASE cannot hang a scenario on the wrong question.
- **Nothing is skipped silently**: every invalid block is listed with its question number, line and exact reason (missing / duplicate / invalid options, bad answer letter, several answers on a single-answer question, missing Assertion or Reason, fewer than two statements, Column B shorter than Column A, option pairs that skip an item or name one that does not exist, a sequence option that repeats, skips or invents an item, no blank, an option with no number, no picture line, a case outside a CASE header, an empty case, an unknown type, a missing explanation). The Create screen shows a chip per kind found ("2 Case based", "1 Match the following" …), lists the first five problems and "Show all N".
- **Pictures**: a question that names `[IMAGE_001]` waits, says so, and loads the moment the picture is attached (one by one, or several at once named like the placeholder). Pictures are shrunk to 1280 px JPEG. Tap a question picture for a **full-screen viewer** with zoom in / out and pan, in the quiz and in the review.
- **Screens for every kind** (`QuestionBody`): kind badge, shared case scenario card, Assertion and Reason cards, numbered statement cards, Column A / Column B lists, items to put in order, the blank drawn as a blank, NOT / EXCEPT / INCORRECT and FIRST / PRIORITY highlighted, **tick-boxes with "Select all that apply"** for multiple answers, big side-by-side **True / False** buttons. In instant-feedback mode a multiple-answer question is locked with a **Check answer** button.
- **Part marks** (Create -> Settings & Rules -> Scoring & Marks, off by default): multiple answer earns the share of right options when no wrong one is ticked, match the share of pairs, sequence the share of positions; a part-right answer earns part marks and no penalty. Everything else is all-or-nothing with the usual negative marking.
- **Question types guide** (Create -> Format -> Question types): a ready-to-paste example for each of the 15 kinds with Copy, and one **Copy AI prompt for all question types**.
- Options of True/False, Assertion & Reason, statements, match, matrix and sequence questions are **never shuffled** (they refer to numbered items or read as a scale), even with "shuffle options" on.
- Reports print a case scenario once above its first question and list every right option of a multiple-answer question.

### Changed
- The "Explanation" rule of the format is relaxed to one to six lines of `•`, `📖` or `Rationale -`; options are four (two for True/False, four to six for multiple answer). Anything valid before is still valid and reads identically (a 500-case comparison against the previous parser is part of the tests).
- The Create screen's problem list is easier to read on a light theme.

### Tests
- `tests/questionEngine.test.ts` (28): the 15 documented formats verbatim, the classic format unchanged, **500 random classic questions read exactly as the old parser read them**, every validation message with question number and line, match / sequence index checks, case and EMQ groups, picture waiting and attaching, round trip text -> questions -> text for every kind, canonical multiple answers, marks per kind with and without part marks, `calculateScore` numbers, review options, **22,856 mixed questions parsed in about 1.3 s**.
- `tests/questionPersistence.test.ts` (3): every kind survives history storage, a backup and restore, and the cloud sections unchanged; part marks survive re-scoring.
- `scripts/ui-qa-v318.mjs` (`npm run test:ui:v318`) in real Chrome on phone and tablet: paste all 15 kinds, picture panel, exact error list, the guide; every kind's layout and answering, fixed-order options with shuffle on, full-screen picture with zoom, saved result 17 / 17; all-or-nothing vs part marks read back from the saved result (0 marks and -0.75 versus 1.77); the Part marks switch; instant-feedback multiple answer; review (chips, passage, dispute button disabled only for the multiple-answer question); a classic quiz unchanged.
- `verify-repo` contracts for the engine.

### Not tested
- A real device (touch pinch on the picture viewer, Android back from the viewer, long scenarios on small screens).
- AI-generated questions in the new kinds: the "Copy AI prompt" text was written and its examples parse, but no AI provider was called.

## [3.17.0] - 2026-11-28

Backup & Restore rebuilt from scratch: verified, shared-part snapshots for libraries of 15-20 thousand questions, visible failures, a restore you can trust.

### Fixed
- **"This backup is damaged (its checksum does not match). It was not restored." on Back up now / Restore / Export, and no automatic backup for days.** Root cause: the old engine computed its checksum from the *live* data objects and compared it with a re-parsed copy. Any value that JSON cannot hold (an `undefined` field, a Date, ...) - for example one bookmarked question - made every backup fail its own check. The failed snapshot was never listed, the automatic run swallowed the error, "Back up now" showed a message about *restoring*, and **Export to file wrote files that could never be imported**. The status card meanwhile said "backed up and protected". Reproduced on v3.16.0 in unit tests and in real Chrome (IndexedDB keeps `undefined` fields); gone now.
- The Settings status card no longer claims "All systems healthy" while backups fail; the Backup tile shows the real state and the Storage tile real usage.
- Two backups running at once could overwrite each other's index entry; all backup work now goes through one lock (and Web Locks across tabs).

### Added
- **Backup & Restore** (Settings, replaces "Automatic Backups"):
  - **Health hero**: Protected / No backup yet / Backups are failing (with the reason and *Try again now*) / Off / Not running lately, plus Backups, Newest and Next.
  - **Three safe places**: on this device, a file you keep (exported in the last 30 days) and cloud sync, so it is clear what survives uninstalling the app.
  - **Snapshot cards**: date, reason, quiz results, questions, library questions, bookmark folders, size, age and a *Verified* chip; Restore, Export, Check (full unpack and match), Keep (never rotated out) and Delete (asks first). *Check all backups* and *Delete all backups* (type DELETE) under Maintenance.
  - **Restore sheet**: proves the backup first, shows *this backup vs now*, warns what newer data will be replaced, lets you restore everything or only **Quiz results & drafts / Library & bookmarks / Study progress / Settings & profile** (groups the backup does not have stay untouched by default), shows live progress, then re-reads the device and says if the numbers match. A safety copy is saved first; if that is impossible you are asked before going on.
  - **Storage card**: what the backups use, how much sharing saves, device usage, and a warning when the browser may clear storage.
  - A **toast** (once per session) when an automatic backup fails, with a *Details* button.
- **Engine** (`src/platform/backup/`): every data part is its own chunk, stored under its content's SHA-256 and shared between snapshots (an unchanged 20,000-question library is stored once and not even re-compressed); integrity is SHA-256 over the stored bytes, never over objects; chunks are written, read back and proved **before** the snapshot is listed, so a snapshot that cannot be read never appears; mark-and-sweep cleanup (no reference counts); low-space handling removes the oldest unpinned snapshots first, never the newest; the app asks the browser to keep its storage (`navigator.storage.persist`); failed attempts are retried after a 10 minute pause.
- **Backup files** are now gzip-compressed (`quiz-master-backup-YYYY-MM-DD-HH-mm.json.gz`, about 5-10x smaller) with a SHA-256 for every part, so a damaged file says *which* part is bad. Import accepts the new files, older `.json` files and older snapshots (an older file whose checksum cannot be matched opens as "readable, but not provable" and needs a tick before it is used).

### Changed
- Section renamed **Backup & Restore**; the interval and keep controls moved under *Schedule*; the three action buttons are a grid.
- Backup *counts* now include questions answered, library quizzes / questions and mistakes.

### Tests
- Unit: `tests/backupEngine.test.ts` (22) - the undefined / Date / NaN regression, flipped byte, missing chunk, damaged index record, truncated / tampered / altered files, shared parts and exact cleanup, unchanged data never saved twice, **20,000-question scale**, selective restore, verified restore with undo, older (schema 1) snapshots and files, failure recorded then recovering after the retry pause, health verdicts, concurrent backups, pin and rotation, SHA-256 fallback against Node for every block boundary, a 3,000-case JSON stability fuzz. `tests/backup.test.ts` updated for the new format.
- `scripts/ui-qa-v317.mjs` (`npm run test:ui:v317`, 84 checks) on real IndexedDB in real Chrome, phone and tablet: the screen, the bookmark bug, failure -> visible -> recovery, restore (compare table, newer-data warning, selective, full, safety copy), a damaged chunk, export / import / tampered / junk / cut-off / older files, and a 20,000-question library.
- `verify-repo` contracts for the engine design (SHA-256 over stored bytes, verify before commit, lock, sweep), failures never swallowed, restore order, shared Overlay.

### Not tested
- A real device (Android WebView storage quota behaviour, share-sheet export of large files, background-triggered backups being killed by the OS).
- Cloud sync of very large libraries: the server still limits a synced section to 8 MB and an account to 24 MB (see docs/CLOUD_SETUP.md). Backups and files have no such limit.
- Restoring a backup made on another device through the Zite (non-Supabase) account path.

## [3.16.0] - 2026-11-24

Dispute & fix: correct a question and everything follows. Three editable quiz templates.

### Added
- **Dispute & fix** (replaces the AI-only dispute dialog). From any review card: **✅ Answer** (tap the option that is really correct; tags show the pasted *Key*, *You* and the *AI*'s suggestion), **✏️ Edit** (question text, options - add / remove / rename, explanation, difficulty) and **🤖 AI check** (as before, now with "Use the AI's answer"). A live preview says what will change ("❌ Wrong → ✅ Correct · moves to the Correct list · score 0.5 → 1.75 · 13% → 44%"). **Save & re-score** then updates, in one go:
  - the attempt: status, correct / wrong / skipped, gain, penalty, net score, percentage, accuracy, the lists and filters, the stats panel, reports and PDFs (they all read the corrected question);
  - **everywhere** (default, untick for "this attempt only"): every other attempt of the same question, the saved quiz in the Library, bookmarks, and the mistakes list (a mistake that is not a mistake any more leaves it);
  - the stored "before negative marking" numbers, so removing the marking cannot bring back the old key.
  Corrected questions show a **✏️ Corrected** chip and a **Fixed** button; **Restore original** undoes it (the first original is always kept). Answers given on an edited option follow its new text. Old attempts get their marking rules worked out from their numbers; new attempts store them (`scoring`).
- **Quiz templates**: Default, Practice and Exam on the Create screen (Quick Mode), all editable, deletable and duplicable, plus your own. **Default** (the ★ one): classic submit-at-end, clock = 1 minute x number of questions (50 questions = 50 minutes), +1 / −0.25, pass 50%. It switches on by itself when you paste questions, so paste → Start just works; picking another template or changing a rule first keeps your choice.
- **Settings → Templates** (rewritten): list with ★ Default badge, Edit (style, timer: off / per question / total / minutes per question with a live example, marks, negative marking, pass mark, live marks, explanations), Make default, Duplicate, Move up / down, Delete (the last one stays), New template, Restore factory templates. Up to 12 templates; synced with your account (`qmp_quiz_templates_v2`); older user templates are carried over.

### Changed
- Quick Mode on Create lists every template (3 columns, then 2), shows the active one, and has a *Manage* link. A short note says when the default was applied.
- Removed the unused older `utils/templates.ts`.

### Tests
- Unit: `tests/questionFix.test.ts` (13: key change both ways, option edits keep answers, revert, marks per question, preview, library lists, frozen inputs), `tests/quizTemplates.test.ts` (13: defaults, 50-minute rule, compatibility with the old Practice / Exam, clamping, CRUD, last template, restore, cloud rewrite, migration).
- `scripts/ui-qa-v316.mjs` (`npm run test:ui:v316`, 82 checks): the owner's exact case end to end (key says "Knee chest", the right answer is "Side lying"): preview, save, the question moves to ✅, counts, hero, the other attempt, Library file, mistakes list, reload, Progress totals, edit + validation, this-attempt-only, undo, fixing from Progress; templates on phone and tablet, paste → Default → Start with 50 minutes, manual pick wins, the whole Settings manager.
- `verify-repo` contracts, including one that bans JSX generics (found while building: `tsc` accepts `<Component<T>>`, the production build does not).

### Not tested
- Real device. Zite-account (non-Supabase) cloud copies of old attempts are not rewritten by a correction; Supabase sync picks the change up through the normal sync.

## [3.15.0] - 2026-11-23

Bookmark icon fix, multi-select filters, one stats panel, a quiz switcher on the top strip and a premium quiz dashboard.

### Fixed
- **Bookmarked a question in the quiz, saw "Bookmarked!", but the header icon stayed outline.** `addBookmarkToTree` / `removeBookmarkNode` changed the bookmark tree in place and returned the same object, so React saw no new state and never re-rendered the button. Both now return a new tree (the input is left untouched) and the quiz handler no longer does its side effects inside a state updater. The header button now turns into **🔖** at once and back to outline when you remove it.
- **"Question Breakdown" appeared twice** on the quiz dashboard (the breakdown strip and the "Tap card to filter review" grid showed the same numbers) and once more as a second label in the difficulty list (now "Questions by difficulty", which also uses the shared status rule).
- **Popup buttons hidden behind the bottom dock** (found by the new test): the popup now sits above the dock.

### Changed
- **Multi-select filters.** ✅ ❌ ⏭️ 🔖 can be on together in the quiz dashboard and on Progress. Statuses widen (✅ + ❌ = correct and wrong), 🔖 narrows (❌ + 🔖 = your bookmarked mistakes), **All** (or switching the last pill off) clears everything. A "Showing N of M · Show all" line appears while a filter is on. The pill numbers stay static. The selection is remembered (`results_review_filters_v2`, `progress_filters_v2`; the old single choice is carried over once). The bar now uses `aria-pressed` buttons.
- **One merged stats panel** (`ResultStatsPanel`): Total / Correct / Wrong / Skipped tiles with %, a proportion bar and Time · Accuracy · Pace. The tiles ARE the filter (tap one or several). Replaces the breakdown strip + tap-card grid; the duplicate Raw Score cell in the score formula is gone (it lives in the panel header).
- **Top strip = `ResultNavigator`**: Prev | quiz title, position and dots | Next. Tapping the middle opens **Jump to a quiz**: search by quiz name or subject, several subjects at once, date (Any / Today / 7 days / 30 days / custom range), sort (Newest / Oldest / Top score), live "N of M", Reset, Escape / tap outside to close. Bottom sheet on phones, centred card on tablets.
- **Premium quiz dashboard look**: outcome-coloured glow, date line under the title, glowing emoji badge, refined gradient headline (the wide display font is gone), pass/fail pill with an icon.

### Tests
- Unit: `tests/bookmarkTree.test.ts` (new tree on add/remove, input untouched), `tests/quizSwitcher.test.ts` (search, subjects, date presets and range, sort), multi-select facets and bar in `tests/attemptStats.test.ts`.
- `scripts/ui-qa-v315.mjs` (`npm run test:ui:v315`): quiz-screen bookmark icon on phone and tablet, merged panel and no duplicates, multi-select combinations, premium hero, switcher (every filter, Escape, outside tap, jump, layout on phone and tablet), Progress multi-select and persistence. Older suites updated for the `aria-pressed` bar.
- `verify-repo` contracts for the four changes above.

### Not tested
- Real device (Redmi Pad / phone): bottom-sheet drag feel, date picker UI, and the new layout on actual screens.

## [3.14.0] - 2026-11-22

Distraction-free app, one emoji filter bar everywhere, Overview on Home, readable review text.

### Changed
- **Status bar hidden on every screen** (clock, battery, network), not only in quizzes. Settings -> Gestures & shortcuts -> *Hide status bar*: **Everywhere** (default) / **Quiz only** / **Never**. It is re-applied at start, after returning from the background and when the setting changes. On Android a swipe down from the top edge only peeks at the bar and it hides again by itself (`BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE`). The old v3.12 on/off switch migrates (off stays off). Native only; the web build ignores it.
- **One status filter bar: `All | ✅ | ❌ | ⏭️ | 🔖`**, each with its number, always on ONE straight line (checked from 320 px to tablet, nothing clipped). "All" is the only word. Same bar on Progress and in every quiz report; counts are static and never change with the selection. Numbers above 9,999 shorten (`12.4k`); the exact value stays in the accessible name.
- **Progress now shows only the combined dashboards of all quizzes.** *All* lists every question of every quiz, ✅/❌/⏭️ list that status, 🔖 lists your bookmarked questions (each once). Bookmark / unbookmark straight from these lists.
- **Overview moved to Home** as a premium section: study calendar, score trend, AI study strategy, every quiz you took (search, filter, open, delete) and the data tools. A *Progress →* button jumps to the dashboards. (`components/dashboard/HomeOverview.tsx`, lazy-loaded.)
- **Review text is bigger, darker and set in a reading font.** Rationale 12 px at 75 % opacity -> 16 px / weight 500 / 14.8:1 contrast (13.2:1 in Dark); question 17-19 px; options 16 px. New bundled font *Atkinson Hyperlegible Next* (designed for legibility; works offline). Applies to the quiz report and the Progress lists.

### Tests
- `tests/immersive.test.ts` (mode default, old-switch migration, which screens hide the bar), `tests/attemptStats.test.ts` (new bar: five pills, emoji only, colours, big numbers).
- `scripts/ui-qa-v314.mjs` (`npm run test:ui:v314`): Home Overview vs Progress, the bar on one line at 320 / 360 / 412 / 800 wide, 800 x 380, 800 x 1280 and 1210 x 756, All / 🔖 lists and bookmarking (Progress and quiz report), typography (size, weight, font loaded, contrast), status bar calls with a faked Android bridge and the three Settings modes.
- Older suites updated for the intentional changes (quiz list now opens from Home, new bar): v29, v310, v312, v313, settings.

### Not tested
- Real device behaviour of the hidden status bar (swipe-to-peek, display cut-outs, keyboard) and the new font on the Redmi Pad / phone: only desktop Chrome and a faked native bridge were used.

## [3.13.0] - 2026-11-21

One source of truth for status counts and filters: the report tiles, the filter pills and the Question Breakdown can no longer disagree.

### Fixed
- **Report tiles said 80 / 36 / 22, the filter bar under them said 54 / 20 / 12 (and the lists were short or empty).** Root cause: two different data sources. The tiles added up the saved per-quiz counters, while the filter bar and the lists re-scanned `history`, whose rows are light summaries with no questions, and only counted the rows that happened to carry them, with repeated questions merged into one. On a device where the questions sit in IndexedDB the pills showed `0` and the Mistakes / Correct / Skipped lists were empty (reproduced on v3.12.0: pills 0 / 0 / 0, tiles 18 / 9 / 3, Mistakes list empty).
- **Counts disappeared** when a difficulty was picked (tiles went blank) and **showed zero** while the questions were still loading. Tile and pill numbers are now static for the whole scope and a real `0` is shown as `0`.
- **Count vs list mismatch on multi-answer questions** in the quiz report (the badge used `correctAnswers`, the list did not). One status rule (`reviewStatus`) now feeds counts, lists, pills and PDFs.

### Changed
- **Single source of truth.** `utils/attemptStats.ts` builds one immutable master list of every question of the attempts in scope (`flattenAttempts`) and the totals (`summarizeResults`). `hooks/useHydratedResults.ts` loads the questions from this device so the master list is complete. `hooks/useStatusFilter.ts` keeps the active filter as its own state, derives the shown list with `useMemo` (`all` returns the master array itself) and computes the counts from the master only, so tapping a filter can never change a number or drop a question.
- **Progress dashboard:** pills, Question Breakdown strip, Negative-marking simulator, difficulty distribution and the Reports & downloads tiles all read the same counts object. Quizzes whose questions are not on this device keep their saved totals and a note says so; lists and PDFs leave them out.
- **New shared `StatusFilterBar`** (Overview, Correct, Mistakes, Skipped - icon, label, count badge; Indigo / Green / Red / Yellow when selected, neutral when not) used on the Progress dashboard and in every quiz report. 2 x 2 on phones, one row from 640 px so no label is clipped. The quiz report's 🔖 Bookmarked filter is kept as its own capsule under the bar.
- **Report downloads** are built from the master results only, whatever filter is active (`Full` = every question, `Mistakes` = master filtered for mistakes). With a difficulty pick in a single-quiz report a line says how many questions the PDF holds.
- The Progress question lists show every question of the scope (a question that appears in two attempts is listed twice, with its date and quiz title) so the list length always equals its pill. The old per-list Subject / Topic panel was removed: the dashboard *Filters* already do that for the whole screen.

### Not changed, and why
- No code was found that overwrites the master array when a filter is applied (all lists were already derived with `filter` on copies). The "questions lost after switching back to Overview" symptom came from the lazy-loading above. The new tests freeze the master data deeply and prove no step mutates it.

### Tests
- `tests/attemptStats.test.ts`: status rules, summary = lists, saved totals for quizzes without questions, difficulty scope, deep-frozen master through every filter and a round trip, book order on copies, the hook (counts independent of the filter), the bar (icons, labels, counts, active colours) and export parity (every download tile exports exactly the number its badge shows).
- `scripts/ui-qa-v313.mjs` (`npm run test:ui:v313`): real Chrome, phone / small phone / tablet portrait / tablet landscape / phone landscape / Dark, light history rows with the questions in IndexedDB; pills = strip = tiles, round trip over every filter, difficulty scope, one-tap PDF question counts, per-quiz report, no clipping or overflow, quizzes without saved questions. Fails on v3.12.0, passes now.
- `verify-repo` contract checks for the new architecture.

## [3.12.0] - 2026-11-20

Library edits no longer break quizzes, finished quizzes leave Drafts, immersive quiz screen, and a block-per-question progress bar.

### Fixed
- **Editing a quiz in the Library (name, date, time) duplicated it.** Root cause: a quiz without a permanent id was identified by its date (`ts_<date>_<n>`). Changing the date changed the identity, so the history store parked the old record in Trash (as "removed"), and the edited copy was a new record whose saved questions were still filed under the old date, so it would not open. Now:
  - An edit is one immutable update of the one record (`utils/historyEdit.ts`). A quiz that never had an id gets a permanent UUID *before* its date changes; the edit is saved without sending anything to Trash.
  - Everything filed under the old key follows the record: its saved questions (by id and by date), pin, rating, revision sheet, negative-marking state, folder link and the practice attempts that point at it.
  - Every new result keeps the permanent id made when the quiz finished (it was dropped before), and its questions are stored under the id as well as the date.
  - Offline builds open a quiz from the questions on the device first, with the name, subject, notes and date from the Library record, so an edited quiz opens at once.
  - **Repair of quizzes already damaged by the old edit:** the edited copy gets its questions back from the trashed original and the leftover leaves Trash (only on an exact match of question count, correct, wrong, skipped, score and time; ambiguous cases are never guessed). A toast says how many were repaired.
- **Completed quizzes stayed in Drafts.** Root cause: after finishing, the questions stay loaded for the results screen, so when the app went to the background (or the page hid, or the timer ticked) the draft and the resume session were saved again. A finished quiz is now marked finished: nothing re-creates its draft or session until a new quiz starts. Drafts that old versions left behind (same title, question count, answered count and time as a finished attempt, saved after it) are removed on start and after a sync.
- **The Create Quiz form stayed filled after an attempt.** Finishing the quiz that was started from the form now empties the form text and the quiz name. Practising mistakes or finishing a quiz started elsewhere never wipes text typed for another quiz.

### Added
- **Immersive quiz mode (Android app):** the system status bar (clock, battery, network) is hidden while a quiz is open and restored when you leave it (`@capacitor/status-bar`, one effect with cleanup, hidden again when the app returns from the background). Settings -> Gestures & Shortcuts -> "Immersive quiz mode" turns it off. No-op on the web.
- **Segmented progress bar:** one equal-width block per question; grey = not attempted, primary colour = attempted, an outlined block shows where you are. Quizzes with more than 60 questions are grouped so blocks stay readable (a group fills in proportion). `role="progressbar"` with the answered count for screen readers.

### Checked, no change
- **Exam mode timer:** the exam clock already scales with the question count: Exam mode gives each question 1 minute and locks/advances at the end of it (so the whole exam is at most questions x 60 s), and the total-timer option uses `totalMinutesPerQuestion x questions`. Replacing the per-question lock with one shared countdown would let a slow question eat the rest of the exam, so it was kept. Unit tests now pin both rules.

### Tests
- `scripts/ui-qa-v312.mjs` (`npm run test:ui:v312`, real Chrome with touch): edit of a legacy record and of a record with an id (no duplicate, nothing in Trash, opens), repair of a damaged edit, zombie and real drafts, segmented bar (count, colours, equal width, current block, answering), StatusBar hide/show through a faked native bridge, Create form cleared and no draft after backgrounding.
- Unit tests for edit/key migration/repair, draft cleanup, segment building, the Create form reset and the exam timer; `verify-repo` contract checks for all of it.

## [3.11.0] - 2026-11-20

The answer now lives inside its option. No separate `Ans. - (B) …` line under the question any more.

### Changed
- **Review cards (All / Correct / Wrong / Skipped):** the separate answer line under the options is gone. The right option is bold green with ✅, your wrong pick is bold red with ❌, everything else stays regular. Skipped cards show only the bold green answer. Multi-answer questions show every right option bold green. Rows keep one height in every state, so nothing jumps.
- **Colour report (PDF and its preview / print HTML):** same rule. The answer option is bold green with the ✓ mark, a wrong pick is bold red with the ✗ mark (when "Your answer" is on). The card is shorter, so more questions fit per page. An item without a status (a blank paper with answers after each question) still shows its answer, bold green, with no check.
- **Premium finish on the option rows:** the answer and the wrong pick get a firmer border and a soft coloured glow in Light and Dark; text contrast stays at 4.5:1 or better.
- Kept on purpose: the black-and-white exam paper and the plain / classic exports still print `Ans. - (C) text.`, because without colour that line is what carries the answer.

### Added
- `emphasisOptions()` in `cardModel` (one rule for the PDF and the preview), unit tests for it, updated template tests, an updated `ui-qa-v310` check (answer is bold inside the option, no `Ans. -` anywhere), and a `verify-repo` contract that keeps the line out.

## [3.10.0] - 2026-11-19

Review cards say it with colour and icon only, the Shuffle quick buttons actually work, and every copy/paste goes through the native clipboard.

### Changed
- **Review / report cards: status by colour + icon only.** The `(You answered: …)` sentence is gone from the in-app review cards and from both PDF paths (the PDF itself and its preview / print HTML). What you picked is shown on the option itself, in the same way everywhere:
  - ✅ correct: the picked option is green with ✅.
  - ❌ wrong: the picked option is red with ❌, the right option is green with ✅.
  - ⏭️ skipped: only the right option is green with ✅ (nothing red).
  - Multi-answer questions mark every right option ✅; a repeated option text marks only the first copy as the wrong pick; the `Ans. - (B) …` line is always bold green and lists every right letter.
- The option rules live in one place, `src/utils/reviewOptions.ts` (unit-tested), and `ReviewCard` only draws them. Rows keep the same height in every state (no layout shift) in Light and Dark.
- In the PDF the "Your answer" switch is now respected: the wrong pick is marked with ✗ only when it is on (the old sentence ignored the switch).

### Fixed
- **Shuffle "📖 Original" and "🔀 Full Shuffle" did not work.** Each button called two setters in a row and the second one overwrote the first with stale settings, so Full Shuffle only turned on Shuffle Options and Original left Shuffle Questions on. They now set both switches in one update (`onSetBoth`).
- **Paste:** the native Android bridge returning an empty string (for example a timeout) no longer ends the paste; `@capacitor/clipboard` and then the web API are tried. A picture on the clipboard is ignored instead of pasting its data URL. The error toast now says what to do on a phone ("long-press the box and tap Paste").
- **Copy buttons everywhere** (error report, share card, Library, file manager, SQL snippet, prompt tool, revision notes, bookmarks, format guide, exam poster, accessibility) now use `platform/clipboard` (native bridge → `@capacitor/clipboard` → web) instead of `navigator.clipboard` directly.

### Verified (no change needed)
- The Answers show / hide modal on the review bar was already removed in 3.7.0; answers are always shown there. A contract check now keeps it removed. The report preview's own answers control (after each / at the end / hidden) and the Create Quiz preview eye are separate, deliberate controls and stay.

### Added
- `scripts/ui-qa-v310.mjs` (`npm run test:ui:v310`, 103 checks, real Chrome with touch, Light + Dark, phone + tablet): review states for correct / wrong / skipped / multi-answer, no "You answered", no Answers control, every Rationale and Shuffle switch, and the paste paths (native bridge, bridge empty then web API, web API only, blocked, empty).
- Unit tests for the option states and for the PDF / preview HTML wording; `verify-repo` contract checks for all of the above.

## [3.9.0] - 2026-11-17

Cross-device sync audit: the outbox that never emptied, a Realtime subscription that could never connect, six syncs per resume, and a header badge that said "Saved" while offline.

### Fixed
- **Outbox never emptied.** After a successful push the engine removed outbox items by *section key* although they are identified by *id*, so nothing was ever removed: "pending changes" never cleared and the retry worker re-ran a full sync every 5 seconds, forever (battery, data, and a status that never said "synced"). A successful sync now clears everything queued before it started; changes made *during* the sync stay queued.
- **Realtime could not connect.** It subscribed to `quiz_attempts`, `reports`, `notes` and `bookmarks`, tables that do not exist in this project, which makes Supabase refuse the whole subscription; the real sync table was never watched. Now two independent channels: a Broadcast **sync-ping** (works with no database change, carries no data) and Postgres Changes on `quiz_sync_docs` (needs the one-line publication added to `supabase/quiz_schema.sql`; re-run the SQL once to enable it). A pushing device pings the account's others, which pull at once. Sign-out removes both channels, and a stale callback from a removed channel is ignored.
- **Six syncs per resume.** The engine and `runtime.ts` each listened to visibility, focus and the Capacitor resume events. All of them now go through one coalesced request (one sync per resume); the native listener is also removed if the engine stops while the plugin is still loading.
- **Polling** is adaptive: 120 s while Realtime is connected, 20 s when it is not (it used to be a fixed 45 s). The fast path no longer compares the device clock with the server clock (a device whose clock ran behind skipped the fast path on every poll).
- **Header cloud badge told the wrong story.** Offline, waiting, "choose how to combine" and "not set up" all showed *Saved*. It now shows 🟢 Synced, 🔄 Syncing…, 🔴 Offline (N waiting), 🟡 N waiting, ⚠️ Choose, ⏸ Paused or ⚠️ Retry; tapping an error / offline / waiting badge retries immediately (the backoff is reset), anything else opens Cloud sync.
- **Remote data never interrupts a quiz, and a refresh is never dropped.** The reload that applies data from another device waits until you leave the quiz, and when the 2-per-30 s cap was hit the refresh used to be thrown away (the screen stayed stale); it now waits out the window and reloads once.
- A quiz that arrived from another device opens from the copy on this device when the detail request fails ("data not loaded"); when nothing is there yet the toast says **"Showing offline data. Tap to retry sync."** with a Retry action instead of a dead end.

### Added
- Outbox: `dequeueQueuedBefore`, `resetBackoff` (manual retry starts clean), `getStuckItems` (items that used up their retries are reported as an error instead of waiting silently).
- Tests: outbox drain and backoff, a quiz (summary + full questions) travelling phone to tablet and a bookmark back, an offline phone queue reaching the tablet after reconnect, Realtime channel set-up, echo filtering, sign-out and account-switch isolation, ping-after-push, and one coalesced sync per resume.
- `verify-repo` contract checks for all of the above; the *Cloud check* workflow now publishes its findings as run annotations.

### Removed
- The unused `SyncStatusIndicator` component (the header badge is the indicator).
## [3.8.0] - 2026-11-17

Strict UI/UX standardization, report engine color logic correction, toggle unresponsiveness resolution, and clipboard paste bridge finalization.

### Fixed & Standardized
- **Report UI & Answer Color Logic**:
  - Correct answer line (`Ans. - (X) ...`) is now **always** styled in bold green (`text-green-700 dark:text-green-400` / `#15803d` / `T.okInk`), permanently eliminating the bug where skipped or incorrect questions rendered correct answers in red.
  - When incorrect, the user's wrong answer is appended next to it in red: `(You answered: Disinfection)`.
  - Refactored review option rendering into a dedicated `ReviewOptionItem` component with standardized flexbox alignment (`flex items-center justify-between gap-3`).
  - Standardized option styling across all states:
    - **Correct Option (Always)**: Green background (`bg-green-50 dark:bg-green-950/30 border-green-200 dark:border-green-800/40`), bold text, and `✅` indicator aligned to the right.
    - **User's Incorrect Selection**: Red background (`bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800/40`), bold text, and `❌` indicator aligned to the right.
    - **Other Options**: Neutral background (`bg-background/60 border-border text-foreground/85 font-normal`), no icons.
    - **Skipped Questions**: Displays solely the `✅` on the correct option with no red backgrounds or `❌` icons.
- **State & Interaction Bug Fixes (Toggle Switches)**:
  - Eliminated the root cause of unresponsive toggle switches in both the New Quiz Dashboard (`ShuffleControlsButton`) and Post-Quiz Dashboard (`RationaleControlsButton`): removed the erroneous `document.addEventListener('mousedown')` handlers that prematurely closed portalled overlays on touch/click down.
  - Added `e.stopPropagation()` to trigger buttons and switches to avoid click bubbling and ensure reliable state changes.
  - Replaced legacy monkey emojis with modern, clean iconography.
- **Clipboard Paste Bridge**:
  - Enhanced `readClipboardText` in `src/platform/clipboard.ts` to seamlessly handle native Android via direct `ClipboardManager` and `@capacitor/clipboard`, returning clipboard contents cleanly without falling through to restricted WebView clipboard APIs.
  - Hardened Web/PWA clipboard reading within clean `try/catch` and immediate user activation gesture.

## [3.7.0] - 2026-11-17

Bug resolution, state management fixes, native WebView clipboard bridge, redundant UI deprecation, and report visual indicators refactoring.

### Fixed & Enhanced
- **State Management & Toggle Switches**: Fixed non-functional toggle switches in the New Quiz Dashboard ("Shuffle" questions and options) and the Post-Quiz Dashboard ("Rationale - Book/AI" options). Replaced conflict-prone `<label>` wrappers with interactive cards, stopped event bubbling via `e.stopPropagation()`, added keyboard accessibility (`Enter`/`Space`), and ensured clean state propagation to quiz generators and report renderers.
- **Native Android & WebView Clipboard Bridge**: Eradicated the "Clipboard blocked — paste manually (Ctrl+V)" error on mobile WebView and Capacitor APK. Implemented direct native clipboard bridging (`readClipboard` and `writeClipboard`) in Android's `MainActivity.java` and `QmNativePlugin.java` via system `ClipboardManager`, integrated `@capacitor/clipboard`, and wired automatic fallback to standard web clipboard APIs in `src/platform/clipboard.ts`. Updated Setup Screen and import modal paste flows.
- **Redundant UI Deprecation**: Completely removed the redundant "Show/Hide Answers" modal popup (eye icon and monkey emoji) from the post-quiz review header (`ReviewSection.tsx`). Answers are now rendered statically and permanently based on attempt status.
- **Report Visual Indicators (✅ / ❌ Refactor)**: Refactored MCQ option feedback in `ReviewCard.tsx` to provide instant, clear visual status:
  - **Correct Questions**: Correct option marked with `✅` and green background (`bg-green-50 dark:bg-green-950/30 border-green-200 text-green-800 dark:text-green-300`).
  - **Incorrect Questions**: User's wrong selection marked with `❌` and red background (`bg-red-50 dark:bg-red-950/30 border-red-200 text-red-800 dark:text-red-300`); actual correct option marked with `✅` and green background.
  - **Skipped Questions**: No `❌` indicators; correct option marked with `✅` and green background.
  - Preserved bold option letters `(A)`, `(B)`, `(C)`, `(D)` and color-coded inline answer summary line.

## [3.6.0] - 2026-11-16

Tablet responsiveness, modal close fixes, unclickable filter resolution, zero-lag report zoom & virtualization, and ultra-premium visual polish.

### Fixed
- **Doubled "X" (Close) Icon**: Eliminated doubled close buttons across all modal overlays by passing `hideClose` to `<Overlay>` when an inline close button or `<OverlayHeader>` is rendered (`MobilePopover.tsx`, `RevisionSheetModal.tsx`, `DisputeModal.tsx`, `ShareResultCard.tsx`, `FormatGuideModal.tsx`, `GestureShortcutsPanel.tsx`, `PromptTool.tsx`, `LifetimeNegMarkingPanel.tsx`, `NegativeMarkingCompare.tsx`, `NegativeMarkingPanel.tsx`). Removed `relative` override in `Overlay.tsx` to restore standard absolute positioning.
- **Unclickable Status & Filter Buttons**: In `ReviewSection.tsx`, adjusted the sticky view options bar from `sticky top-0` to `sticky top-[60px] sm:top-[68px]`, preventing it from sliding underneath the sticky `Navbar` (`top-0 z-50`). Added explicit `pointer-events-auto`, `cursor-pointer`, and touch handling to status filters and options capsules.
- **Review Card Typo**: Fixed button label typo from "Rational" to "Rationale" in the question action bar (`ReviewCard.tsx`).

### Added & Optimized
- **Tablet Responsiveness & Container Fluidity**:
  - Enforced `max-w-full overflow-x-hidden` on the application root shell (`App.tsx`, `index.css`) to prevent horizontal bleeding on tablet screens.
  - Increased bottom scroll clearance in `ReportPreviewPage.tsx` to `pb-36 sm:pb-44`, ensuring the floating pagination and zoom toolbar (`< 1/4 >`) never obscures report content or answer keys on tablet landscape viewports.
- **Zero-Lag Smooth Zoom & Virtualized Report Engine**:
  - Added `touch-action: pan-x pan-y pinch-zoom` to the report preview scroller for native, silky-smooth pinch-to-zoom.
  - Implemented bidirectional off-screen virtualization in `PageView` (`PdfPages.tsx`), unmounting distant SVG DOM nodes while preserving exact page heights to eradicate memory bloat and scrolling lag.
  - Applied `backface-visibility: hidden` and GPU transforms (`transform: translateZ(0)`) to eliminate repainting flicker.
- **Ultra-Premium Visual Polish**:
  - Modernized `.qmp-panel-close` and `.qmp-panel-close-inline` close buttons with soft borders, multi-layered shadows (`shadow-sm`), subtle hover magnification, and active tap feedback.
  - Enhanced capsule buttons and review cards with smooth `transition-all duration-200 ease-in-out` and multi-layered elevation shadows (`shadow-[0_4px_20px_-4px_rgba(0,0,0,0.06)]`).

## [3.5.0] - 2026-11-16

UI/UX modernization, modal close fixes, toggle switch redesign, notes formatting overhaul, and report engine upgrades.

### Added
- **Notes formatting engine** (`src/utils/notesFormatter.ts`): Transforms raw markdown and question rationales into structured, high-readability bullet points, automatically bolding key terms and applying highlight accents (`<mark>` styling).
- **Inline `<mark>` highlight parser** (`src/utils/reports/pdf/markdown.ts`): Recognizes `<mark>` tags in markdown to render highlighted text spans in PDF and HTML report outputs.
- **Hardware-accelerated report viewer zoom**: Smooth CSS-transformed zooming (`transform: scale()`, `will-change: transform`) with a fixed layout width, eliminating DOM re-render lag and layout thrashing (`src/components/reports/ReportPreviewPage.tsx`).

### Changed
- **Toggle switch redesign**: Replaced bulky legacy toggle switches with modern, sleek pill-shaped switches (`rounded-full h-6 w-11` with smooth `h-5 w-5` sliding circle thumb) across `ChoicePopup.tsx`, `SettingsPanel.tsx`, `AISourceControls.tsx`, and `index.css`.
- **Navigation & tabs**:
  - Completely removed "Study Notes" tab and download card (1:1 duplicate of Full Report).
  - Renamed "Revise" to **"Notes"** in the Reports & Downloads section and Report Preview tabs.
- **Report Engine & formatting**:
  - Answer line format updated across all reports, review cards, and exam papers to `Ans. - (C) [Option Text].` (stripped question number prefix, added trailing period).
  - Hardcoded question numbers: removed "Question numbers" toggle from the Include modal; questions are now consistently prefixed with `Q1.` by default in all reports.
  - Option letters (A, B, C, D) are explicitly bolded across all PDF and HTML reports and review cards.
  - Inline answer lines ("After each question") styled with bold weight and color-coding: green for correct picks, red for incorrect picks.
- **Scroll container smoothness**: Added `scroll-behavior: smooth` and `overscroll-behavior: contain` to the report preview container.

### Fixed
- **Modal close button bug**: Fixed unclickable "X" close buttons in "Rationale" and "Include" modals (`Overlay.tsx`, `RevisionSheetModal.tsx`, `index.css`) by ensuring proper event propagation (`e.stopPropagation()`, `e.preventDefault()`), pointer events, and elevated z-index positioning.

## [3.4.0] - 2026-11-16

Cross-device synchronisation overhaul: real-time push, offline outbox, UUID-safe IDs, and a resilient sync UI.

### Added
- **Realtime WebSocket sync.** The app now subscribes to Supabase Realtime channels for
  `quiz_sync_sections`, `quiz_sync_docs`, `quiz_attempts`, `reports`, `notes` and `bookmarks`
  (filtered by `user_id`). Changes made on another device appear within seconds — no manual
  refresh or polling delay (`src/platform/cloud/realtimeSync.ts`).
- **Persistent outbox queue with exponential backoff.** Every mutation that cannot be pushed
  immediately (no network, Supabase unavailable) is written to `localStorage` under the key
  `qm_sync_outbox_v2`. The queue is drained automatically on reconnection with backoff delays
  of 2 s → 4 s → 8 s → 16 s (capped at 60 s + jitter) so a flaky connection never causes a
  flood of retries (`src/platform/cloud/syncQueue.ts`).
- **RFC 4122 UUID v4 generator** (`src/platform/cloud/uuid.ts`). IDs created while offline
  (`QuizResult`, `BookmarkFolder`, `NoteEntry`) are now globally unique UUIDs, eliminating
  the collision risk of the previous timestamp-based patterns when two devices write
  simultaneously without a network connection.
- **`SyncStatusIndicator` component** (`src/components/cloud/SyncStatusIndicator.tsx`) — a
  four-state sync badge (🟢 Synced / 🔄 Syncing / 🔴 Offline (N pending) / ⚠️ Error — tap to
  retry), a **Force Sync / Backup Now** button that triggers an immediate full push, and an
  `OfflineFallbackCard` for resilient degraded-state UIs.
- **Foreground lifecycle sync hooks.** `syncFromCloud` is now triggered on every app-to-foreground
  transition: `visibilitychange` (web tab), `window.focus` (desktop), Capacitor `appStateChange`
  (`isActive: true`) and Capacitor `resume`. Changes made on a second device are picked up the
  moment you switch back to the app (`src/platform/runtime.ts`, `src/App.tsx`).
- **Two new unit tests** in `tests/syncEngine.test.ts`:
  - *Offline disconnected state queues local records and pushes to cloud upon reconnection.*
  - *Realtime subscription cleanly unsubscribes on logout to prevent memory leaks or
    cross-account data bleeding.*

### Changed
- **`syncEngine.ts` rewritten** to integrate the outbox queue, Realtime subscription lifecycle
  (subscribe on attach, unsubscribe on detach/logout), LWW (Last-Write-Wins) timestamp
  enforcement on merge, and a 5 s queue-worker timer alongside the existing 45 s poll cycle.
  The `isSyncWriteGuarded` guard and all existing `EngineDeps` injection points are preserved
  for test isolation.
- **`ReportPreviewPage`** error state replaced with a resilient offline fallback: an amber
  "Showing offline data" card with a **Retry Sync** button, plus a dismissible toast —
  instead of the previous hard red error screen that required a full page reload.
- **"Force Sync / Backup Now"** button label in *Settings → Cloud → Sync Center* (previously
  "Sync now") to match the new explicit-trigger semantics.

### Fixed
- `BookmarkFolder` and `NoteEntry` IDs were generated with `bm_${Date.now()}_${Math.random()}`
  patterns; these are replaced with `generateUUID()` to prevent ID clashes when two devices
  create entries while both are offline and later push to the same account.
- `QuizResult` objects built in `useQuizSession` were missing a client-side `id` field;
  the sync engine could not reliably deduplicate them. They now carry a UUID from the moment
  the result is built, before any cloud write occurs.

## [3.3.0] - 2026-11-15

One report vocabulary everywhere, a black & white exam paper, and no more tap-to-cycle settings.

### Changed
- **Small popup windows instead of tap-to-cycle.** Anything that changed its value by tapping (and cycled through its options) now opens a small premium window that lists every choice: the report preview options (Answers, Include, Layout, Questions), the header Light / Dark button, the home clock style and the Answers / Rationale options in the review. Nothing changes by a bare tap. Switch rows and explicit choices in Settings are unchanged.
- **Exam paper is black & white** (every colour becomes black or grey), with **no question numbers** unless you switch *Question numbers* on in *Include* (they are always printed when the answers are at the end), answers as **`Ans. 1 (C) text`**, and the explanation as **📖 + the original bullets** (no "Explanation:" label). The answer key reads `Ans. 1 (C)`.
- **Answers: three choices** with an eye icon in the bottom bar of the preview: 👁️ show after each question, 📑 show at the end (answer key), 🙈 hidden (crossed eye). The same window opens from the Answers button at the top.
- **Bookmark exam paper** is made by the same offline engine and preview as every other paper (it used to turn a web page into a plain-text PDF).
- **In-app review card** matches the report: `✅ Q1. 🟢` header, options with a green ✓, a divider, then 📖 + bullets (no `Ans. -` line, no labels); tints are Tailwind green / red / yellow (light and dark).
- **Reports mark the correct option on skipped questions too**, so a skipped-only report still shows its answers.
- **AI Generation** is a prominent full-width row at the top of Create Quiz (state at a glance: `On · 🔑 OpenAI` / `Off · MCQs load offline`); tapping it opens a small window with the one ON/OFF switch and your saved keys. The old Zite / Off / Custom AI controls are gone from the report options and error cards. **The key you pick is the only one used** (no silent fallback to your other keys); *Settings → AI* has a matching *Use only this provider* switch (off keeps the old "try the next key" behaviour).
- **Light / Dark reaches the Android system bars** (status and navigation bar icon colours follow the app). A brand-new install follows the phone's light / dark setting once, then keeps your choice.
- Labels under 9px are now 9px.

### Added
- Light and Dark audit of the running quiz screen, the report preview and the new windows (`test:ui:v33`, renamed from `test:ui:v32`); unit tests for the exam-paper format, the bookmark paper, strict provider choice and the first-run theme; `verify-repo` contract checks.

### Removed
- `RationaleSourceControls` (unused) and the `Ans. -` rationale box of the in-app card.

## [3.2.0] - 2026-11-14

Two display modes, widgets out of the header, status-card reports and a single AI switch.

### Changed
- **Android Widgets** moved out of the top bar into *Settings → Integrations → Android Widgets* (its own page; searchable in Settings).
- **Appearance** is exactly two modes, ☀️ Light and 🌙 Dark, plus text size. Parchment / Ink / Papyrus / Liquid Glass, the accent palette and the glass blur slider are gone (accent and blur are fixed to tuned defaults). Saved `amoled` / `ancient` / `glass` values are mapped to Dark / Light / the phone's setting. Dark mode now also sets Tailwind's `dark` class; faint secondary labels were raised to about 3:1 in both modes.
- **Reports** (the Master template, the classic layout, the web page and the text export) use one question-card format: tinted green ✅ correct, red ❌ incorrect, yellow ⏭️ skipped (skipped is now Tailwind yellow-50 `#fefce8` instead of amber); header `Q1.` with a 🟢/🟡/🔴 dot when the question has a difficulty; options below with a green ✓ on the answer of attempted questions (a red ✗ on a wrong pick when "Your answer" is on); a divider and the 📖 rationale bullets, with no "Rationale / Explanation / Answer" labels. The status pill, number badge, boxed options and the purple `Ans.N.:` / Explanation box of the Master card are gone. The exam paper keeps its plain layout. The web-page export follows the phone's dark setting (the PDF stays white paper). Icons are vector shapes because the bundled PDF fonts have no emoji; the web page and text export use the emoji.
- **Create Quiz → AI** is one *AI Generation* ON/OFF switch. OFF hides everything else; ON lists only the API keys saved in Profile → API Keys (`🔑 Gemini`, `🔑 OpenAI`, …) or a prompt to add one. The switch drives both quiz and rationale AI.
- **Create Quiz preview** hides the correct answers until the eye button is tapped.

### Added
- `test:ui:v32` (real Chrome), unit tests for the theme mapping, AI key choices and the report card rules, and `verify-repo` contract checks.

### Removed
- Unused `useTheme` hook and the Liquid Glass / Papyrus / Ink theme code.
## [3.1.1] - 2026-11-13

Follow-up to 3.1.0, published the same day: everything that still assumed a working cloud is gone from
the offline build, and the app no longer keeps a timer per widget.

### Fixed
- **A dead "wrong password" message could outlive the entry that caused it.** Typing in the e-mail,
  password or name field now clears the last failure and re-arms the form, so a corrected password is
  never judged by the previous attempt.
- **The form could look permanently broken.** The submit button is now disabled only while a check is
  running or when the device genuinely cannot hash a password — and in that case the form says why
  instead of sitting there greyed out.
- **An account created before 3.1.0 is upgraded in place.** A stored record without the newer version
  field is accepted as a valid device account rather than read as "no account", so an existing user
  cannot be locked out by the update.
- **The offline build showed cloud-only furniture.** Settings → Cloud hides *Devices*, *Recovery*,
  *Restore points*, the *Sync log* and the auto-sync switch; the Sync Center no longer offers the
  *Devices* and *Recovery* tabs; the header chip reads as a signed-in account instead of "never
  synced"; and the dashboard invitation asks you to protect the device rather than to sync it.

### Changed
- **One clock for the whole app.** The dashboard clock, the exam countdown and the analytics clock each
  kept their own 1-second interval running; they now share a single timer that also **stops while the
  app is in the background** and re-syncs on resume. Nothing on screen changes, but a phone with the app
  open no longer wakes the CPU every second for timers nobody is looking at.
- A signed-in account in Settings links straight to its section (name, password, sign out) instead of
  leaving the user to hunt for it.
- The diagnostics report gained a non-secret **account health** line (`none` / `ok` / `session-orphan` /
  `unreadable`), and *docs/ACCOUNTS.md* now explains how to diagnose "it will not let me in" from the
  app itself.

## [3.1.0] - 2026-11-13

Signing in now works in the build that is installed, and the app no longer pays for effects the phone cannot afford.

### Fixed
- **Sign-in could never succeed on the APK.** The released app ships without a Supabase project (`VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` are not set in CI), so `isCloudConfigured()` was false: the sign-in window replaced the form with a "not configured" notice, *Create account* and *Sign in* threw `CloudConfigError` behind the scenes, and Settings → Cloud hid the form entirely. Every user who typed an e-mail and password got nothing back. The account layer is now dual-mode: with a Supabase project it is the cloud account as before; without one, the account is created and verified **on the device** — e-mail, display name and a PBKDF2-SHA256 password hash (210 000 rounds, random 16-byte salt). Nothing is sent anywhere, and it works in airplane mode.
- **Wrong passwords, unknown e-mails and lock-outs now explain themselves.** The form shows the exact reason ("Wrong email or password. 4 attempts left.", "No account exists on this device yet — create one first", a timed cool-down after five wrong attempts), instead of failing silently. Both wrong-email and wrong-password cases give the same wording, so the form never reveals whether an account exists.
- **Password reset is honest.** On a device account there is no mail server, so *Forgot password?* says exactly that instead of pretending a link was sent.
- **Cloud failures of the "not configured" kind were invisible** (`friendlyAuthError` had no case for `CloudConfigError`, so the raw message was dropped in some paths). A missing project now reads as "the account is kept on this device instead".
- **Settings → Cloud hid the account form** when there was no cloud project, leaving a dead warning. The form is always present, with a clear note about what syncs (nothing, in this build) and what is protected.
- **Sign-out was unreachable** in Settings → Account for anyone without a Supabase project (`hasBackend()` gated the whole block). Account, sign-out, rename and *Change password* now work in both builds; a device account asks for the current password before changing it.

### Fixed (performance)
- **The analog dashboard clock re-rendered 30 times a second forever** — a `requestAnimationFrame` loop that kept painting the second hand even after the card scrolled off screen (Chrome and the Android WebView keep rAF running for off-screen elements). It is now one 1 s tick, stopped by an `IntersectionObserver` when the card leaves the viewport and by `visibilitychange` when the app is backgrounded.
- **Every exam countdown card kept a 1 s timer alive** whether or not it was on screen. Timers now stop off-screen, so a dashboard with several exam posters no longer wakes the CPU dozens of times a minute.
- **A 60 Hz motion sensor listener ran all the time** for shake-to-undo. It is sampled at 10 Hz — the gesture needs two shakes over ~0.5 s, so nothing is lost.
- **Frosted glass everywhere, on every phone.** Backdrop blur forces the WebView to re-composite the layer behind every blurred surface on every frame; on a 4-core phone that is the difference between a smooth list and a stutter. A single performance budget (`src/platform/perfMode.ts`) now decides before the first paint: full glass on capable devices, a light mode without blur on low-end ones (cores ≤ 4, ≤ 2 GB RAM, data-saver or reduced-motion). After the first screen is up, the app measures real frames and drops to light mode if the device cannot hold 45 fps. *Settings → Accessibility → Smoothness* lets the user pick Auto / Full / Light.

### Changed
- **The password field has a proper reveal control** — a 44 px tap target (was a 16 px icon) that keeps the caret and keyboard in place, wired with `aria-pressed`, so a mistyped password can be checked instead of retyped. The e-mail is prefilled with the account stored on this device, and the keyboard is focused on the field that still needs an answer.
- **Anything you type clears the last failure**, so a stale "wrong password" can never sit under a corrected entry.
- **An account saved by an earlier build (before 3.1.0) is upgraded in place**, not treated as corrupt — nobody can be locked out of an account they already had.
- **The offline build no longer shows cloud-only furniture**: Settings → Cloud hides the *Devices*, *Recovery*, *Restore points* and *Sync log* panels and the auto-sync switch, the header chip reads as a signed-in account instead of "never synced", Sync Center drops the *Devices*/*Recovery* tabs, and the dashboard invitation asks you to protect the device rather than to sync it.
- The diagnostics report also carries a non-secret **account health** verdict (no account / healthy / saved session pointing at a deleted account / damaged record), which is the fastest way to diagnose a "it will not let me in" report.

### Added
- **Diagnostics, on the device** (*Settings → Accessibility → Diagnostics*): app health (version, rendering mode, cores, RAM, storage used, network) plus the last problems the app recorded — window errors, unhandled rejections, render crashes and high-memory warnings — with *Copy report* for a support message. Bounded to 40 entries, never includes quiz content, never uploaded.
- **`tests/localAccount.test.ts`, `tests/accountStore.test.ts`, `tests/performance.test.ts`** — password hashing, lock-outs, session persistence across restarts, the exact reasons a sign-in fails, the performance-budget rules and the diagnostics log.
- 12 new `verify:repo` guards so the account path, the password reveal control, the blur budget and the clock fix cannot silently regress.

## [3.0.0] - 2026-11-13

Every popup in the app is now rendered in one place, on one z-index scale, so nothing can hide behind the tab bar, be clipped by a translucent card or ignore the back button — and reports are rebuilt as a premium, print-ready dashboard with a real page engine behind it.

### Fixed
- **Popups opened inside the card they were launched from.** Sync Center → *Rename device*, the Generate Quiz shuffle sheet and the Download Report rationale sheet were rendered inline inside a glass card whose `backdrop-filter` and `transform` make it the containing block for `position: fixed`. The overlay was therefore sized to that card — off-screen, clipped and impossible to close. Every overlay now portals to `document.body` (one `Overlay` component, `MobilePopover` built on it), so a popup is always full-screen regardless of where its trigger lives.
- **Sheets rendering underneath the bottom navigation.** Hand-picked z-indexes (50, 60, 200, 300 … 1300) overlapped the tab bar at `z-100`, so a sheet could open *behind* it. Replaced with a single named scale — nav `100` < sheet `400` < menu `450` < panel `500` < dialog `600` < blocking `800` < toast `900` — applied through `--qmp-z-*` variables, including the shared Radix primitives. A popup that opens from another popup is stacked relative to its parent instead of guessing.
- **Dialogs taller than the screen** (Alert Dialogs in Generate Quiz, report rationale, question editing at 90 % zoom or in landscape) had no maximum height, so their buttons fell off-screen. Dialog surfaces now cap at `90vh` on a scroll-capable track, and every dialog footer is a sticky bar so the buttons stay visible; the alert dialog footer also stacks full-width on phones.
- **Page scrolling unlocked under an open popup.** Each overlay used to save and restore `document.body.style.overflow` itself, so closing one popup (or the second of two) re-enabled scrolling while another was still open. One refcounted lock now owns it, together with a refcounted "screen busy" lock for blocking overlays.
- **Android back button closed the app instead of the popup.** There was no back-button handler at all. A single chain now closes the top-most popup (newest first) and only leaves the screen — or the app — when nothing is open.
- **`PromptTool`'s floating trigger** used `z-[100]`, landing on top of the tab bar; it now sits one step above the nav. `AISourceControls` used `z-[60]` inside a `relative` card; it is a normal flow-level dropdown again.
- **Long content silently truncated in reports.** Text that exceeded an element's line budget was cut without a marker. Cards now grow, options/explanations wrap in full, and anything genuinely cut is shown with an ellipsis.

### Added
- **New "Master" report template (v3)** — the premium dashboard, on screen and in the exported PDF from the same layout engine, so the preview is exactly what prints:
  deep-purple gradient masthead with trophy, brand line, title, metadata and a verdict badge with a bar chart; a six-card statistics bar (Shown · Correct · Wrong · Skipped · Accuracy · Score); question cards in two balanced columns tinted by result (green `#f0fdf4`/`#bbf7d0`, red `#fef2f2`/`#fecaca`, amber `#fffbeb`/`#fde68a`) with numbered badges, status pills and a purple `#f5f3ff` explanation box headed `Ans.N.: (B) …`; a `Quiz Summary` card closing the last column; and a footer with the report name, `Page N of M` and the brand.
- **Self-contained HTML report** using the same design — one file, inlined CSS, inline SVG icons, Inter with a system fallback, `max-width:1000px` column, 16 px grid, 12 px radii and print rules. No scripts, fonts or network requests, so it opens offline and exports to PDF from any browser.
- **Options adapt per card**: short options sit two-up, long options get the full card width, so nothing is squeezed or stretched.
- **Answer-key and markdown modes** (revision sheets, notes, legacy HTML) render as full-width cards on the same design.
- **`circle` and `opacity` page operations**, drawn identically by the SVG preview and the pdf-lib writer, so status dots and the chart motifs print exactly as previewed.
- **`scripts/audit-report.ts`** and **`tests/masterTemplate.test.ts` / `tests/reportTemplateWiring.test.ts`** — layout invariants (nothing outside the margins, no overlapping cards, no text overflowing its card, footers and page numbers, every question present), template dispatch, and the design tokens, so the report cannot silently regress.

### Changed
- Reports default to the new template; **exam papers keep the classic two-column paper look** (`template: 'classic'`), and the choice is available per report.
- The web-page export now produces the same dashboard as the PDF instead of a separate lightweight HTML page.

## [2.10.0] - 2026-11-13

Every AI feature now runs directly on your device with your own key, cloud sync and quota bugs are fixed, exports and Trash preserve full question details on synced devices, Android home-screen widgets show real data and open the right screen, and offline/APK builds are leaner and stricter.

### Added
- **Full on-device BYOK AI (no backend needed):** AI Study Coach & streaming chat, Photo-to-Quiz OCR, 7-day Study Plan, Study Strategy, AI Notes, Revision Notes, Question Verification / Dispute auto-fix, Quiz Generation and Simple Explanations all run directly from the PWA and Android APK using your Gemini, Claude, OpenAI or Cohere key in *Settings → AI*.
- **Multimodal vision across providers:** Photo-to-Quiz OCR and image prompts work with OpenAI, Anthropic Claude and Google Gemini keys (no longer restricted to Gemini only).
- **Android widget deep-links & real widget data:** Tapping home-screen widgets now opens Quick Quiz, Subject Setup or Exam Countdown directly, and Subject / Exam widgets display your real subjects and upcoming exams instead of sample Nursing/NORCET placeholders.
- **RFC-4180 CSV importer:** Supports multiline quoted questions/explanations, escaped `""` quotes, CRLF line endings and UTF-8 BOM files.

### Fixed
- **Cloud sync write-guard & 24 MB quota math:** Applying incoming cloud changes or restore points no longer triggers a redundant re-dirty sync loop, and `quiz_sync_push` in `supabase/quiz_schema.sql` now processes deletions first and subtracts replaced section sizes before checking the 24 MB cap.
- **Offline exports, imports & Trash on synced devices:** Notes PDF/Word/HTML/Text exports, JSON history exports/imports and 30-day Quiz Trash now hydrate sharded `qd:YYYY-MM` question details and use the offline-capable report pipeline (`exportSmartReport` / `exportTextReport`) instead of `window.print` popups that silently fail in Android WebView.
- **Unified Trash:** *Settings → Trash* and the Library toolbar badge now show both deleted library items and deleted quiz results (`history_trash`) in one place.
- **Zero-network font boot:** Removed the runtime `fonts.googleapis.com` stylesheet injection on launch so cold starts make zero external requests; enforced in `verify-repo` and `offline-smoke`.
- **Security & accessibility:** Escaped HTML attributes and `$&` replacement patterns in offline notes, restricted `<mark>` HTML passthrough in Markdown to attribute-free tags, and enabled pinch-to-zoom in the viewport.
- **Monotonic Android `versionCode`:** Release APKs now compute a semver-derived monotonic `versionCode` so manual builds and tag builds always upgrade cleanly over earlier releases.
- **Exact local backup restore:** Restoring or importing a backup file now resets sections (including `library_tree` and `qd:*` shards) that were absent from the snapshot.

### Removed
- **371 unused template packages** (`@aws-sdk/*`, `googleapis`, `stripe`, `twilio`, `dropbox`, `@elevenlabs/*`, `express`, etc.) removed from `package.json` and `package-lock.json` for faster installs and a cleaner supply chain.

## [2.9.0] - 2026-11-11

Drafts, true multi-device sync of quiz data, and a tighter question / report UI.

### Added
- **Drafts.** Leaving a quiz now saves it to Drafts instead of throwing it away. Last **5** quizzes only (the oldest is replaced by the 6th), **one draft per quiz** (same questions = same draft, even if shuffled). The home screen shows them as swipeable cards with progress, device and time, Resume and delete with Undo. Finishing a quiz removes its draft.
- **Drafts follow you between devices**: leave a quiz on the phone, resume it on the tablet. The newest save wins; resuming something another device used in the last 3 minutes asks first.
- **Question details sync** (`qd:YYYY-MM` sections). Before, only the summary of a finished quiz synced, so a second device counted it in the totals but could not open it (“Quiz details not available”), and automatic backups and restores had the same hole. Questions, answers and explanations are now part of sync, automatic backups and restore.

### Changed
- **Reports & downloads**: eight squircle tiles in a compact two-line grid (Full, Correct, Mistakes, Skipped, Notes, Exam, Revise, Saved), one-tap PDF on each, the sentence “Made on your device. Works offline. Saved to Downloads.” on one straight line, filters in a smooth swipeable capsule line.
- **Capsule filters everywhere** (report options, Progress filters, review dashboard): one line, smooth sideways swipe with snap, rounded capsules, no overlapping labels.
- **Review dashboard**: status filters are emoji only except **All** (✅ ❌ ⏭️ 🔖); the question card header is one straight line of emoji (number, ✅/❌/⏭️, 🟢/🟡/🔴); tinted card by result; **📖 Rational | ⚖️ Dispute | 💾 Save | 🤖 AI** in one line at the bottom; the explanation sits in a white box with a purple bar titled “Ans. - (b) text”.
- Exit-quiz dialog now says “Save & exit”.

### Notes
- The server keeps the last 5 versions of your synced data; question details make those versions larger. The server limits (24 MB total, 300 sections) still apply; details are packed per month and compressed.
- Question details written on a device reach the other devices after that device's next sync; open the app once on the device that has the quizzes while signed in.

## [2.8.0] - 2026-11-11

Reports rebuilt from scratch: one new format, made on the device, saved to Downloads with a notification, full-page premium preview. Plus Sync Center fixes.

### Added
- **New report format** (numbered `Q1.`, lettered options, dashed rule, bold `Ans.1. : (B) …`, explanation, one or two columns, `Page N of M` footer with your brand). Used for Full report, Correct, Mistakes, Skipped, Study notes, Exam paper (answer key at the end) and Revision sheet. Hindi, Greek and medical symbols render correctly (fonts are bundled).
- **PDF is created on the device**: no print window, no server, works with no internet. Word, text and web-page versions follow the same settings.
- **Saved to Downloads / R.J QUIZ** (Android, no permission needed) with a **“Report saved” notification** that opens the file when tapped. Open / Share buttons, a “Recently saved” list, and a share-sheet fallback.
- **Full-page premium preview**: real pages (exactly what you download), page indicator and jump, zoom and pinch, report-type tabs, options for answers (after each / key at end / hidden), your answer, book and AI rationale, columns, text size, level and order. “Generate AI explanations” fills missing ones with your own key.
- **Settings → Reports & downloads**: columns, text size, paper (A4 / Letter), footer name, notifications, saved-files list.
- **Revision sheets run on the device** with your own AI key (no server).

### Changed
- The “All systems healthy…” status card moved from Progress to **Settings** (profile photo). Progress now shows only your progress.
- E-mail report button is hidden when there is no server (it could not work).

### Fixed
- **Sync Center**: header no longer sits under the status bar; **dialogs (rename device, sign out others, upload / download copy, delete, change password) were rendering behind the Sync Center and could not be seen or used** — fixed for every dialog in the app; **sign out now works offline** and really forgets the saved session (it used to silently stay signed in); sign-out asks for confirmation; renaming a device updates the cloud list.
- Back from a report preview returned to the home screen instead of Progress.
- Report downloads in the Android app (blob links and the print window do nothing in the WebView).
- Server-only PDF/revision calls no longer delay or break downloads.

## [2.7.0] - 2026-11-10

In-app updates that really install, a Settings hub behind your profile photo, and a premium Progress screen.

### Added
- **True in-app update (like RJ Tracker).** *Settings → App updates* downloads the new APK inside the app with live progress, verifies SHA-256 (when published), package name, higher version and the same signing key on the device, then opens Android's installer. Handles the "allow installs from this app" permission, offline, GitHub rate limits and bad downloads with clear messages. Only `github.com/therjmali/quiz-master-pro/releases/download/…` over https is ever downloaded; the native side re-checks this. A leftover downloaded APK is removed on the next start.
- **Settings hub behind the profile photo (top right)**: account card (photo, name, emoji, sign-in, cloud data), quick jumps (updates, cloud, backups, trash), the full searchable settings list, and sub-pages for Awards, AI notes, Quiz templates, Trash and API keys. A dot on the photo shows when an update is waiting.
- **Profile photo that works offline**: the chosen picture is centre-cropped and stored on the device as a small JPEG (the old upload needed a server that does not exist in the APK).
- **Premium Progress screen** (bottom tab, was *Profile*): status hero with avatar, rank, streak and cloud state, a **next-rank meter** (quizzes and accuracy still needed), six lifetime tiles, live Cloud / Backup / Storage / App status, Lifetime Score, report builder, and the Overview with Correct / Mistakes / Skipped views.
- `npm run test:ui:settings`: real-browser checks for the new navigation on three screen sizes. New unit tests for the updater state machine, URL trust, digest parsing, rank maths and photo cropping.

### Changed
- Status-strip tiles and the home update strip open the right Settings section directly.
- *App icon & device* no longer duplicates update buttons.

### Removed
- **Export, Deploy & Install** (source-code zip, Android project template, third-party APK generators, install guide) and the *Downloads* tab. Backup & restore stays under Settings → Library & Data and Automatic Backups.
- Profile tabs (Notes, Awards, Templates, Trash, API keys, Settings, Downloads) from the bottom screen; they now live in Settings.

### Notes
- Updating requires the installed copy to be signed with the permanent key (v2.5.0 and later). Older copies still need the one-time backup, uninstall, install, restore.
- Android's install confirmation cannot be bypassed by any app.

## [2.6.0] - 2026-11-08

Status-bar fix, compact header, results that fit, and a UI regression suite.

### Fixed
- **Status bar drawn over the quiz header** (clock/signal icons on top of "Q1/30" and the buttons) on phones and tablets. The Android WebView reports no safe-area inset, so MainActivity now measures how much the system bars actually cover the WebView and the app pads every screen by exactly that (works on any WebView version; 0 when the content already sits below the bars). All safe-area uses go through one token.
- **Results screen did not fit the screen** — a narrow centred column with empty sides. It now uses the full width: two columns in landscape (score gauge left, details right), single column in portrait.
- **Result action buttons stacked vertically** (a `xs:` breakpoint that does not exist kept them in a column): now compact tiles — one single row in landscape, a 2-row grid in portrait.
- **Submitting asked twice** ("Submit All Answers?" and then again on a summary page). The dialog now submits directly.
- Exit dialog dismissed with Esc or a tap outside left the quiz paused; it now resumes. Esc closes the question editor.
- Going back when blocked (expired question / Mock Exam) now says why instead of doing nothing.
- Results no longer fire a failing background request to a revision-sheet server that does not exist in static/offline builds.

### Changed
- **Quiz header, all orientations**: bookmark, pause and **exit** stay outside; **flag**, edit question, quiz settings and zoom live in the ⋯ menu (a dot on ⋯ shows a flagged question). Landscape no longer shows a wide row of icons.

### Added
- `npm run test:ui` — 45 real-browser checks: header fit on phone/tablet in both orientations, left/right swipes (including slow, vertical and edge cases), every popup and menu, pause/resume, submit, exit, results tiles, safe-area handling.

## [2.5.0] - 2026-11-08

Reliable timed quizzes, a merged quiz header, in-app updates, and a signed-update fix.

### Fixed
- **"App not installed as package conflicts with an existing package"** when updating. Every release was signed with a new throw-away key. A permanent release key is now stored as repository secrets, so builds from v2.5.0 on update in place. (APKs from before v2.5.0 need a one-time uninstall — back up first; see README → Signing.)
- **Per-question timer**: when time runs out the quiz now moves on by itself (and finishes after the last question), the expired question is locked — no Previous, no jumping back, skipped by Next — and shows 🔒 in the navigator. Fixes quizzes stuck on an expired question after a resume or when going back.
- Timers measure real clock time, so they no longer freeze or run slow when the screen is off or the app is in the background.
- Resuming a saved quiz now keeps the quiz's own timer/marks/mode instead of letting the app-wide settings overwrite them.
- **Header overlapping the status bar** on phones (clock and signal icons drawn over the quiz header) — the header now respects the status-bar inset.
- Quiz screen on phones is now truly edge-to-edge (a generic card padding rule left gaps left, right and top).
- **Dialogs cut off on the right** (e.g. "Exit without saving?") — every centred dialog is now fitted to the screen.

### Changed
- **Quiz header redesign**: the running header and the separate progress card are one premium bar — countdown/progress ring, "Q4/30 · 1 answered · 29 left", timer, flag, bookmark, pause, and a ⋯ menu (edit, settings, zoom, exit) so nothing overflows on small phones. Tap it to open the question navigator.
- **Create Quiz**: removed the header banner. Order is now Quiz name + content → Preview → More options (quick mode, subject, folder) → Settings. New **Preview** card shows parsed questions with correct answers marked, warnings, or a notes summary.

### Added
- **Tap the selected option again to clear it** (exam mode; instant-feedback answers stay final).
- **In-app updates**: Profile → App updates ("Check for updates", what's new, one-tap APK download) and a home-screen notice. Quiet 12-hourly check, offline-safe.

## [2.4.0] - 2026-11-08

Create Quiz redesign and a new floating dock. Design language adapted from the Vyxel Apps "expressive" theme (soft tonal glass, pill shapes, springy motion, a primary action that carries its own status) — ideas only, no code copied; colours follow each of this app's own themes.

### Added
- **Create Quiz screen redesign**: hero header with live setting chips; separate "Your content", "Quiz details" and "Settings & Rules" cards; content now comes first so you can paste immediately.
- **Two-column layout on tablets/desktop** (≥1024 px): content and details on the left, settings always visible on the right in a sticky column. Phones keep a single column with settings tucked away.
- **Generate & Start action bar**: fixed above the dock, shows live readiness ("22 words · AI will generate", "30 questions ready · loads instantly, no AI needed", "2 files attached"), a sweep animation while generating, and a "Return to Quiz" companion when editing a live quiz. It glides down when the dock tucks away.
- **Floating glass dock** replaces the full-width bottom bar: selected tab lifts into a gradient tile, a glow glides between tabs on a spring, raised Create button, badges kept, reduced-motion respected.

### Fixed
- Duplicate "Scoring & Marks" header (accordion inside an accordion) and duplicate "Settings & Rules" label in the settings panel.
- Screen-enter animation left a permanent transform on the screen wrapper, which anchored every `position: fixed` element inside a screen to the wrapper instead of the viewport; it now leaves no transform.
- Create screen no longer capped at a narrow width on tablets.

## [2.3.1] - 2026-11-08

Edge-to-edge tablet layout: the whole app now fills the screen in landscape and portrait, with no dead gutters or overlaps.

### Fixed
- **Quiz screen did not fill landscape tablets** — it was a narrow rounded card (`70vh` wide) with empty left/right/top/bottom. It is now a full-bleed screen on every size; only the reading column inside is bounded on very wide displays.
- **Dead space from app zoom** — full-screen layouts used viewport units that CSS `zoom` mis-scales. They now use a measured, zoom-corrected viewport (`--qmp-app-w` / `--qmp-app-h`) that updates on resize, rotation and zoom.
- **Inconsistent widths across screens** — Home, Library, Stats, Profile and Settings had different hard caps (`max-w-4xl/5xl/6xl`) and padding. One shared, safe-area-aware app shell (`.qmp-shell`) now frames every screen; header and cards line up.
- **Overlaps** — the full-width offline bar covering the header is now a small, tap-through status pill that auto-hides; the floating zoom control no longer sits over answer options (collapsed by default, opens from the header zoom badge, auto-hides); toasts during a quiz appear above the footer instead of over the header buttons; bottom-nav clearance no longer hides the last card.
- Wasted 5–7 rem of empty space under quiz content removed.
- Header zoom badge was unreachable (`xs:` breakpoint does not exist); it is now a visible button.

## [2.3.0] - 2026-11-06

Header Overlap Resolution, Compact Horizontal Subject & Quiz Suggestion Carousels, 90% Mobile Zoom Default, Cloud Auth Profile Parity, and Editorial Split Sign-In Screen.

### Added
- **Single-Row Non-Overlapping Floating Header**:
  - Re-architected top navigation bar into a single-row floating capsule matching RJ Study Tracker.
  - Eliminated collision and badge stacking on compact mobile screens (<400px).
  - Compact brand pill (`Quiz Master PRO`), network status indicator (`📶 NET`), live cloud sync status, Android home-screen widget launcher, and notifications badge.
- **Space-Saving Horizontal Swipe Carousels**:
  - Replaced bulky multi-line subject chips with a single-row horizontal swipe carousel (`overflow-x-auto`) for subjects and topics.
  - Empty by default: no cluttering pre-loaded subjects. Users can add custom subjects or tap *From History*.
  - Horizontal swipe carousel for quiz name suggestions with `Daily Practice` as the default first recommendation.
- **Ultra-Premium Collapsible Settings & Rules Card**:
  - Refined bottom Settings & Rules panel into a collapsible accordion with live configuration summary badge (`Mixed • Classic • 60s/Q • +1/-0.25`).
- **Cloud Account & Profile Screen Parity**:
  - Resolved session state inconsistency between Supabase cloud sync and profile screen: active cloud accounts (`RDJ / ranarammali866@gmail.com`) now properly reflect in user display name, avatar, and live cloud sync indicator.
- **Editorial Split Sign-In Screen**:
  - Redesigned sign-in window into the split editorial layout matching RJ Study Tracker (`One syllabus. Every device.`, privacy assurances, trust cards, and seamless guest mode continuation).
- **Mobile Display & Zoom Optimization**:
  - Default out-of-the-box UI zoom set to 90% (10% zoomed out) for optimal mobile readability and layout balance.
  - Default theme set to Light mode (Parchment).

## [2.2.0] - 2026-11-06

Complete UI/UX transformation based on RJ Study Tracker design system, 4 Display Themes, 7 Accent Palettes, Mechanical Split-Flap Clock, Luxury Roman Watch Face, Multi-Exam Countdown Carousel, Android Native Home-Screen Widgets, Command Center & Smart Alerts, and Cloud Sync Center.

### Added
- **Liquid Glass Design System & Theme Engine**:
  - Full Liquid Glass design with translucent frosted glass, refined gradients, borders, and depth.
  - 4 Display Modes (Parchment, Ink, Papyrus, and Liquid Glass) cycling seamlessly via the theme toggle and persisted across sessions.
  - 7 Handcrafted Accent Palettes (Emerald, Amber, Rose, Amethyst, Azure, Copper, Slate) with dynamic CSS variables and edge-to-edge support.
  - Offline Typography: bundled Fraunces, Inter, JetBrains Mono, and Space Mono for a 100% offline-ready, luxury editorial experience.
- **Hero Clock & Mechanical Split-Flap Timer**:
  - Luxury Dashboard clock featuring Digital mode, mechanical Split-Flap animation, and luxury Roman Watch Face with live hands.
  - Integrated daily question counters, streak tracker, and average accuracy indicators.
- **Multi-Exam Countdown Carousel & Exam Shelf**:
  - Interactive Exam Countdown Shelf (`LiveExamCountdown` & `ExamPosterCard`) with real-time days/hours/minutes/seconds countdown cards.
  - Preloaded NORCET 8, NORCET 9, and ESIC Nursing Officer milestones with customizable target exam configurations.
- **Native Android Home-Screen Widgets**:
  - 4 native Android AppWidgets:
    - *Study Progress Widget* (streak, questions solved today, live accuracy progress bar).
    - *Subject Mastery Widget* (nursing subject shortcuts, quick practice launcher).
    - *Exam Countdown Widget* (days remaining, target milestone, direct exam review).
    - *Focus Practice Widget* (SRS flashcard review count, quick test launcher).
  - Native Capacitor plugin `QmNativePlugin` for updating RemoteViews and Android 12+ pinned shortcut requests (`requestPinAppWidget`).
  - Interactive in-app `WidgetManagerModal` with live phone previews and "Pin to Home Screen" actions.
- **Notification Center & Smart Command Center**:
  - Unified command center slide-over with actionable Smart Alerts (SRS reviews due, streak preservation alerts, upcoming exam countdown alerts, and daily goal targets).
  - Integrated Daily To-Do list with priority badges, completion toggles, and persistence.
- **Cloud Sync Center (`SyncCenter.tsx`)**:
  - Full 4-tab synchronization experience matching RJ Study Tracker: Overview, Devices (with remote device sign-out and device renaming), Recovery (restore points and revision rollbacks), and On-Device local data storage manager.

## [2.1.0] - 2026-11-06

Full UI/UX consistency and feature parity with RJ Study Tracker.

### Added
- **Interactive Cloud Sync badge.** Header sync status badge is now interactive: tapping it opens the Cloud & Sync settings section immediately.
- **Live StatusStrip in Profile.** Embedded the 4-tile system status card (Cloud sync status, Backup age, Storage protection, App version) with 1-tap navigation to corresponding settings sections.
- **Unified Design System tokens.** Shared Liquid Glass 2.0 material specifications with subtle aurora refraction, rounded card surfaces, and consistent typography and iconography across both applications.

## [2.0.0] - 2026-11-06

Sign-in is now a proper window you can open from anywhere, and zoom has its own menu in Settings.

### Added
- **Sign-in window.** One dialog (sign in / create account / reset password) that opens from the header "Sign in" button, the dashboard, the sign-in reminder toast and the AI chat. It closes itself the moment you are signed in, always has "Not now - continue as guest", and says clearly when cloud login is not configured in the build.
- **Dashboard sign-in card** for guests: "Sign in" and "Create account" buttons. Dismiss hides it for a week. Never shown to signed-in users or when cloud login is not configured.
- **Settings -> Accessibility -> Zoom.** Zoom the whole app in or out (70-150 %, 5 % steps) with - / + buttons, a slider (applies on release so it does not jump under your finger), five presets, a reset button and a section reset. Searchable ("zoom", "magnify", "accessibility"). Saved on the device.
- **App-wide zoom shortcuts** (Ctrl/Cmd + `+`, `-`, `0`) on every screen, not only during a quiz.
- 11 new unit tests (zoom limits, persistence and recovery from bad stored values, shortcut mapping, settings search, sign-in event, dashboard card timing).

### Fixed
- The header "Sign in" button used the old hosted-backend login, which does nothing in the web and Android builds. It now opens the real (Supabase) sign-in. The header avatar, the AI chat and the study-plan card now recognise a cloud-signed-in account.
- Saved zoom was only applied once the quiz screen had loaded; it is now applied at startup on every screen.
- The Trash tab no longer shows a dead "Sign in" button in builds without the hosted backend.

## [1.1.1] - 2026-11-04

Login is switched on in every build and easier to find.

### Added
- **Login enabled** for the web app and the Android app (Supabase project configured through the `SUPABASE_URL` / `SUPABASE_ANON_KEY` repository variables).
- **App-wide cloud gate.** The "merge / use cloud / use this device" question now appears from any screen the moment you sign in to an account that already has data, instead of only inside Settings. A toast announces data arriving from another device before the app refreshes.
- **Gentle sign-in invitation** for guests who already have quiz history (once every two weeks at most, never blocking), with a one-tap deep link to *Settings -> Account & Cloud Sync*.
- **`npm run check:cloud` + the "Cloud check" workflow** - a read-only health check of the Supabase project (reachable? e-mail login on? sign-ups open? tables installed? anonymous access locked down?). Uses only the public key, never creates users or writes data. Runs twice a week, which also keeps a free project from pausing.

## [1.1.0] - 2026-11-04

Accounts, cloud sync, notifications, automatic backups, on-device AI and a proper Data & Trash hub - modelled on RJ Tracker Pro and rebuilt for quiz data.

### Added
- **Account & Cloud Sync (Supabase).** Sign in, create an account, reset or change a password, edit your name, see and remove devices, sign out of other devices. Offline-first sync of quiz history (split per month), library tree, bookmarks, mistake book, flashcards, spaced repetition, study plan, exam dates, notes and preferences. Three-way merge, version-checked uploads with automatic retry, a first-sign-in choice (merge / use cloud / use this device) with a safety backup, restore points, a readable sync log, and privacy controls (delete cloud data, delete account). Large sections are gzip-compressed. See `docs/CLOUD_SETUP.md`.
- **`supabase/quiz_schema.sql`** - isolated `quiz_*` tables and functions with Row-Level Security; shares sign-in accounts with other RJ apps without touching their data. Covered by 14 behavioural tests on real PostgreSQL.
- **Automatic local backups.** Scheduled, checksummed, compressed snapshots with rotation, a read-back verification, safety snapshots before every restore/import/cloud replacement, export to file (share sheet on Android) and import with integrity checks.
- **Smart reminders.** Real Android notifications (work with the app closed) for the daily reminder, cards due for review, streak saver, exam countdown (30/14/7/3/1 days and on the day) and a weekly summary, with quiet hours, permission handling, a test button and a preview of what is coming. On the web they appear while the app is open.
- **AI on this device.** Bring your own Gemini, Claude, OpenAI or Cohere key: quiz generation and explanations run straight from the device with automatic retry and fallback between providers. Keys never sync and are never backed up. Shares its prompts and parsers with the backend endpoints.
- **Data & Trash.** Deleted quiz results go to a local trash (30 days by default, configurable) that syncs between devices and can be restored; storage meter with "protect my data"; one-tap data check.
- **App icon & device.** Use your own picture as the app icon (browser tab, installed web app, and a pinned home-screen shortcut on Android); install the web app; check for and apply updates.
- 46+ unit tests (`npm run test:unit`) and a CI job for the database tests.

### Changed
- The legacy hosted-backend sign-in and cloud rows are hidden in standalone builds, where they cannot work.
- `setHistory` now parks removed results in the trash instead of destroying them.
- Reminder permission requests use the native layer inside the Android app.

### Fixed
- The sync "touched during sync" guard, apply-time trash suppression and first-contact verification are covered by tests.

## [1.0.0] - 2026-11-03

First public release of R.J QUIZ - Quiz Master Pro as a standalone, installable app.

### Added
- **Offline-first PWA**: service worker precaches the whole build (JS, CSS, fonts, icons); the app
  opens, reloads and deep-links with the network switched off. Safe update flow - a new version waits
  until the old one is released, so a session is never reloaded under you.
- **Android APK** (Capacitor): the full web app is bundled inside the package and served locally, so
  it never needs a website to start. Built, signed, verified and released by GitHub Actions.
- **GitHub Actions**: `Verify` (types, build, repository files, real-Chrome offline test),
  `Deploy web app` (GitHub Pages) and `Build Android APK` (build, verify, Android-emulator
  install/launch/offline-start test, then release).
- `scripts/verify-repo.mjs` - integrity checks for required files, manifest and icon sizes, Android
  resources, workflows, secrets and the production build (precache coverage, no remote assets).
- Bundled web fonts (Plus Jakarta Sans, DM Sans, Syne, JetBrains Mono) instead of Google Fonts.
- Original app icon set (PWA, maskable, Apple touch, Android adaptive) generated by
  `scripts/generate-icons.py`.

### Changed
- Flattened the Zite monorepo export into a standard single-package project.
- The hosting runtime script is no longer injected into standalone builds (it is opt-in via
  `ZITE_HOSTED=1`), removing the only remote script dependency.
- Router base path follows `VITE_BASE`, so the app works at the root and under `/<repo>/`.

### Security
- Removed a hard-coded personal address from the backup-report e-mail; the optional CC is now read
  from the `BACKUP_REPORT_CC` environment variable.
