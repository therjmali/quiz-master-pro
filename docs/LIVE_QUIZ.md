# Live quiz controls (v3.19)

Everything here works while a quiz is running, on the quiz screen's **⋯** menu and the 🔥 chip. Nothing needs the internet.

## 🔥 Streak chip (top header)

| Quiz style | The chip shows | Why |
|---|---|---|
| Instant feedback (Practice) | **Correct answers in a row**, e.g. `🔥 7` | The answer is shown after every question anyway |
| Exam (submit at the end) | Your **daily study streak** in days, e.g. `🔥 12d` | Exam mode hides every answer until you submit, so a run of correct answers would give them away |

- The run is worked out from the answer sheet only (questions in order, up to your latest answer). A wrong answer or a skipped question ends it; a question after your latest answer does not. It is therefore right after a resume, a draft restore, a cleared answer or an edited question.
- Tap the chip for the details: current run, best run in this quiz, study streak. In exam mode it says the run appears after you submit.
- Every 5 in a row (5, 10, 15 …) gets a pulse, a tap of haptics and one toast. A resume or a mode switch never celebrates.
- 3 in a row warms the chip, 10 makes it blaze. Three-digit streaks drop the flame glyph on phones so the title keeps its room.

## ⚙️ Quiz settings (edit the running quiz)

⋯ → **Quiz settings** opens a sheet over the quiz; the quiz is paused while it is open (and stays paused afterwards if you had paused it yourself). Nothing changes until **Apply & continue**, which lists every change first.

You can change: feedback style and auto-next delay, **no going back** (mock exam), the **timer** (off / each question / whole quiz, with its length), marks per question, negative marking, part marks, pass mark, quiz name, subject, and the skin.

What happens to the clocks (`src/utils/quizReconfig.ts`, unit-tested):

- A question that already ran out of time **stays locked** (its answer was shown).
- **Keep time used** (default): time already spent on a question or on the quiz still counts. **Restart clocks**: every open question / the whole quiz gets a fresh clock.
- A change never leaves less than **10 s** on a question or **60 s** on the quiz clock (or the full time when that is shorter), so it can not lock a question or end the quiz by itself.
- Turning a timer on for a quiz that started without one gives every open question its full time (the old clocks held 0).

The session and the draft are saved the moment you apply, so a crash or a resume keeps the new settings. A toast offers **Undo**, which puts back the previous settings and clocks. Marking changes apply to the **whole** quiz when you submit.

Not editable while running: difficulty filter and shuffling (the questions are already chosen and ordered).

## ⚡ Switch mode

⋯ → **Switch mode** (the menu shows the current mode). Two ways:

1. **Feedback style** — flip only Instant ⇄ Exam. Timer and marks stay.
2. **Template** — load Default, Practice, Exam or one of your own: style, timer, marks and pass mark together.

The sheet lists exactly what will change before you confirm. Switching to instant feedback: questions you already answered show their answer when you go back to them. Switching to exam: answers stay hidden from now on; ones you already saw can not be hidden again. Answers, flags and position are always kept.

## 🎨 Quiz skins

Seven skins repaint the **quiz screen** only: **Classic** (the original look), **Aurora**, **Royal**, **Emerald**, **Sunset**, **Ocean**, **Mono** (paper and graphite, serif text). Each has a light and a dark tone, so it works in both display modes — Light and Dark remain the only two modes.

Pick one in the quiz (⋯ → Quiz skin, applies at once), in the quiz settings sheet, on *Create → Settings & Rules → Quiz skin*, or in *Settings → Appearance → Quiz skin*. It is one global choice stored as `qmp_quiz_skin_v2`; it syncs, backs up and resets with the other preferences. An unknown or removed value falls back to Classic.

The palette lives in `src/utils/quizSkinStore.ts` and nowhere else; `tests/quizSkins.test.ts` checks that button text on every accent is at least 4.5:1 and the accent on the card at least 3:1, in both modes, and `scripts/ui-qa-v319.mjs` measures the same on the rendered screen.
