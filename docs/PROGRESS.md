# Progress: scope, filter centre and practice

## The scope
Everything on the Progress screen (gauge, breakdown, question lists, reports, practice) is built from one **scope**
(`src/utils/progressScope.ts`):

| Part | Meaning |
| --- | --- |
| filters | search, subjects (several), folders (several, sub-folders included, *No folder*), date (any / today / 7 d / 30 d / range), sort (newest, oldest, top %, low %) |
| ticks | quizzes picked by hand in the filter centre |

*Candidates* = quizzes that pass the filters. *In scope* = the ticked candidates, or **all candidates when nothing is ticked**.
A tick that a filter hides never counts, and if every tick is stale the scope falls back to all candidates (never an empty screen).
Difficulty and the *main / practice* session stay separate controls. The scope is kept on the device (`qmp_pref_progress_scope_v2`); the
old single-subject filter is carried over once.

`resolveScope`, `filterScope`, `toggleTick`, `setTicks` are pure and unit-tested (`tests/progressScope.test.ts`).

## Folders
A quiz is "in" a folder when an Organizer file in it links to the quiz (`sourceResultId` / `sourceTimestamp`). `utils/quizFolders.ts`
builds the direct folder(s) of each quiz (Library chips), the folder membership with sub-folders (the folder filter) and files a quiz
in a folder (`fileQuizInFolder`: same folder = nothing, filed elsewhere = **moved**, unfiled = a linked file is created).

## Practice
`utils/practiceSeries.ts`:
1. **Pool** - the ❌ wrong and ⏭️ skipped questions of the attempts in scope, in scope order (or shuffled). A question that appears in
   several attempts counts once and its **latest attempt** decides: wrong / skipped there = practised, correct there = already mastered.
2. **Range and split** - the first *N* of the pool, cut into 1-10 parts of equal size (sizes differ by at most one, bigger parts first).
3. **Names** - `subject · date · sort · Wrong+Skip (Q a-b)`; the kind and the range always stay, the filter words give way first when the
   name would exceed 60 characters.
4. **Drafts** - every part is saved as a draft (`Draft.series` = id, part, parts, from, to) with the app's current quiz settings, the
   subject (one subject, or `Mixed`) and its name; Part 1 opens. Practice parts have their own cap (`MAX_SERIES_DRAFTS` = 20) and do not
   count towards the 5 drafts you leave yourself.
5. A finished part is saved like any quiz (`attemptType` main, so it counts in Progress, Library and reports).

## Subject Mastery widget
Rows come from `utils/subjectStats.ts` with the same arithmetic as the Progress gauge (main quizzes, `max(0, gain - penalty) / max marks`).
The row text is `subjectMetaLine` (TypeScript, used by the Studio preview) and `SubjectWidgetProvider.subjectMeta` (Java); a test keeps their
pieces in step. A tap sends the subject name; `App.tsx` sets the scope to that subject, resets difficulty / session and opens Progress.
