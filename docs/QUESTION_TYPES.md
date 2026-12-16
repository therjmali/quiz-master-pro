# Question types - how the engine works

One question model, one parser, one scoring engine, many layouts. Code: `src/question/` (kinds, answers, parse,
serialize, display, images, guide) and `src/components/quiz/QuestionBody.tsx`. The in-app guide (Create ->
Format -> **Question types**) shows a ready-to-paste example for every kind with Copy buttons; a unit test parses every
one of them, so the guide cannot drift from the parser.

## The kinds

| Kind (`Type - …`) | What the student does | Options |
| --- | --- | --- |
| `SINGLE_CORRECT` (default, no line needed) | pick one | 4 |
| `MULTIPLE_CORRECT` | tick every right option | 4-6 |
| `TRUE_FALSE` | tap True or False | 2 |
| `ASSERTION_REASON` | read Assertion (A) and Reason (R), pick the combination | 4 |
| `STATEMENT_BASED` | read numbered statements, pick which are right | 4 |
| `MATCH_FOLLOWING` / `MATRIX` | read Column A (1. 2. 3.) and Column B (A. B. C.), pick the pairing | 4 |
| `SEQUENCE` | read numbered items, pick the order | 4 |
| `CASE_BASED` | one scenario shared by several questions | 4 |
| `IMAGE_BASED` | look at the picture (tap for full screen, zoom) | 4 |
| `FILL_BLANK_MCQ` | `_____` marks the missing word | 4 |
| `NEGATIVE_MCQ` | NOT / EXCEPT / INCORRECT is highlighted | 4 |
| `NUMERICAL_MCQ` | every option is a value (each needs a number) | 4 |
| `CLINICAL_PRIORITY` | FIRST / PRIORITY / BEST … highlighted | 4 |
| `EXTENDED_MATCHING` | several short questions share one option list | 3-10 shared |

Without a `Type -` line the importer recognises: two or more answers (multiple), `Column A/B` (match), Assertion+Reason,
numbered statements, numbered items with arrange/sequence/order, a True/False option pair, `Image -`, a blank, a capital
NOT/EXCEPT/INCORRECT. `NUMERICAL_MCQ`, `CLINICAL_PRIORITY` and `MATRIX` need their line.

## Text format

Classic questions are unchanged (`Q1(E). …`, `(a)`–`(d)`, `Answer - (b) text`, explanation lines). The explanation can be
`•` lines, `📖 -` lines, or `Rationale -` followed by either. New kinds only add lines that may appear anywhere before the
answer: `Type - NAME`, `Image - [IMAGE_001]` (or a web address), `Assertion (A): …`, `Reason (R): …`, `Column A:` /
`Column B:`, numbered `1. …` items. A case is `CASE 1 - title`, its scenario, its questions, then `END CASE`; an EMQ is
`EMQ 1 - theme`, the shared options `(a)…`, short questions with only an `Answer -` line, then `END EMQ`. A block that
declares a type of its own ends an open case, so a forgotten `END CASE` cannot hang a scenario on the wrong question.

## Nothing is skipped silently

Every block that is not valid is reported with its question number, line and the exact reason, and the rest still load:
missing / duplicate / invalid options, a missing or invalid answer letter, several answers on a single-answer question,
a type with the structure it needs missing (no assertion/reason, fewer than two statements, no columns, Column B shorter
than Column A, option pairs that skip an item or name an item that does not exist, a sequence option that repeats,
skips or invents an item, no blank, an option without a number, no picture line, a case outside CASE …), an empty case, an
unknown type name, a missing explanation. A picture that is named but not attached is reported too (`Q10: picture
IMAGE_001 is not attached yet`) and the question loads the moment it is attached.

## Data model

A question always keeps `question`, `options` and `correctAnswer`, so reports, bookmarks, history, backups and sync need no
special handling. The text of a structured question (assertion, statements, columns, items) is also kept whole in
`question`; `parts` only lets the screen draw it nicely and is ignored once the text is edited. Optional fields: `kind`
(absent = single answer), `correctSet`, `parts`, `passage`, `caseId`, `caseTitle`, `imageUrl`. A multiple-answer
question stores its answers as one canonical string (options in the order written, joined by ` ‖ `), so every existing
"answer equals correct answer" check stays right for exact answers.

## Marks

- Default: all or nothing for every kind, with the usual negative marking.
- **Part marks** (Create -> Settings & Rules -> Scoring & Marks): multiple answer = share of the right options when no
  wrong option is ticked (a wrong tick scores 0 and is penalised); match = share of pairs right; sequence = share of
  positions right. A part-right answer counts as "wrong" in the tallies but earns part marks and no penalty. Match and
  sequence can only be part-right when the author wrote near-miss options.
- Case, EMQ and every other kind: each question is scored on its own.

## Unified v2 additions

- **Direct interactive modes (options omitted):** `MATRIX` (`Rows:` / `Columns:` / `Answer - 1: A,C | 2: B` with Row × Column interactive grid), `MATCH_FOLLOWING` (`Answer - 1-B, 2-A` with Column A/B pairing selectors), `SEQUENCE` (`Answer - 2, 3, 1` with up/down step reordering), and `NUMERICAL_MCQ` (`Answer - 2 mg/mL (Tolerance: ±0.05)` with numeric input and scratchpad calculator) work both with classic `(a)–(d)` choices and in option-free direct mode.
- Canonical internal JSON schema (`src/question/schemaV2.ts`): `QuestionItem` with lossless adapters `toCanonicalQuestionItem` / `fromCanonicalQuestionItem`.

## Limits

- Options of True/False, Assertion & Reason, statements, match, matrix and sequence are never shuffled (they point at
  numbered items or read as a scale); the others follow the "shuffle options" setting.
- Multiple-answer and direct-mode questions are not edited through the in-quiz quick editor yet.
- The text export writes `Image - [IMAGE_00n]` for legacy `Image -` attachments; `[IMG: local://asset_*]` references persist across offline storage and cloud sync.
- Visual & code-file blocks (`[IMG: ...]`, `![alt](url)`, ` ```svg `, ` ```html-visual `, `[IMG_NEEDED: ...]`) work
  across stems, case passages, options (with 2x2 visual option grids and isolated lightbox zoom), and rationales.
  Offline images live in `mcq_assets_db` IndexedDB via `AssetStorageService` (`local://asset_*`) and sync to Supabase's
  private `mcq-assets` bucket. HTML visual blocks run isolated in sandboxed iframes without `allow-same-origin`.
- A picture is shrunk to 1280 px JPEG when attached, because it travels inside the question (and so inside backups and
  cloud sync, which cap a section at 8 MB).
- With part marks on, the negative-marking panel and the re-scoring that infers a penalty from an old result assume
  the stored settings; a result made with part marks keeps them (the flag is stored on the result).
