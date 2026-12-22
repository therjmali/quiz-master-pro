# AI Tutor & External AI Sharing (`v4.7.0`)

RJ Quiz Master Pro includes a single unified **Personalized AI Tutor** and a one-tap **Share to AI** portal for external AI apps (Claude, Gemini, ChatGPT, and Android System Share).

## Design Goals
1. **Single In-App AI Tutor**: One intelligent study coach powered by whichever BYOK provider key you configured (Gemini, Claude, OpenAI, or Cohere) with zero redundant provider dropdown clutter.
2. **Full Personalized Device Context**: Automatically compiles a redacted, byte-budgeted snapshot of your quiz mastery, streak, mistake bank, upcoming exams, bookmarks, saved quizzes, and notes wrapped inside a prompt-injection `<student_data>` fence.
3. **1-Tap Share to External AI Apps**: Export any study digest, completed quiz, custom quiz draft, library export, or redacted backup directly into Claude (`com.anthropic.claude`), Gemini (`com.google.android.apps.bard`), or the OS share sheet via Android `FileProvider` (`cacheDir/ai_portal`).
4. **Question → AI Tutor**: Tapping **AI** on any review card copies the full question, corrected options/answer, and rationale to the clipboard while prefilling the Tutor composer with the question and options only.
5. **Privacy Guarantee**: API keys, JWTs, personal emails, tokens, and inline base64 images are scrubbed automatically before context enters a prompt or leaves the device.
