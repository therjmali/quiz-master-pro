import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), 'utf8');

test('v12.2.0: Unified header nav hub merges lead status & horizontal scroller with right-corner expand trigger', () => {
  const header = read('src/components/quiz/PremiumHeader.tsx');
  const dock = read('src/components/quiz/HeaderQuestionDock.tsx');
  const footer = read('src/components/quiz/PremiumFooter.tsx');
  const screen = read('src/components/quiz/QuizScreen.tsx');
  const css = read('src/index.css');

  // Merged capsule in PremiumHeader with single non-duplicated status and right-corner expand trigger
  assert.match(header, /data-testid="header-nav-hub"/);
  assert.match(header, /<HeaderQuestionDock/);
  assert.match(header, /<SegmentedProgress/);
  assert.doesNotMatch(header, /qh-chev/, 'Left-side expand chevron removed; moved to dock right corner');
  assert.doesNotMatch(header, /answered ·/, 'Lead & dock deduplicated into one compact summary');

  assert.match(dock, /data-testid="header-question-dock"/);
  assert.match(dock, /data-testid="dock-expand-btn"/);
  assert.doesNotMatch(dock, /qh-dock-meta/, 'No duplicate attempted/unattempted counts inside dock');
  assert.match(dock, /ResizeObserver/);
  assert.match(dock, /getVisiblePillWindow/);
  assert.match(dock, /resolveQuestionNavStatus/);
  assert.match(dock, /is-mask-both/);
  assert.match(dock, /onWheel=\{/);
  assert.match(dock, /i \+ 1 >= 1000/);

  // Footer stays compact single-row action bar without redundant counts/scroller
  assert.doesNotMatch(footer, /not attempted/);
  assert.doesNotMatch(footer, /footer-question-strip/);
  assert.match(footer, /Submit All/);
  assert.match(footer, /\{answeredCount\}\/\{totalQuestions\}/);

  // CSS unifies hub on wide >= 720px and splits cleanly to 2-row on narrow portrait phones
  assert.match(css, /\.qh-nav-hub\s*\{\s*display:\s*contents;/);
  assert.match(css, /\.qh-expand-btn\s*\{/);
  assert.match(css, /grid-template-areas:\s*"lead timer actions"\s*"dock dock dock"/);
  assert.match(css, /@media \(min-width: 720px\)[\s\S]*?grid-template-areas:\s*"hub timer actions"/);
  assert.match(css, /\.qh-seg-track\s*\{[^}]*height:\s*6px/);
  assert.ok(screen.includes('onRestartQuiz'));
});

test('v12.2.0: 3-dot Restart quiz with confirmation, zero cross-device draft confirmation & local-only themes', () => {
  const header = read('src/components/quiz/PremiumHeader.tsx');
  const screen = read('src/components/quiz/QuizScreen.tsx');
  const session = read('src/hooks/useQuizSession.ts');
  const provider = read('src/contexts/QuizProvider.tsx');
  const draftsRail = read('src/components/dashboard/DraftsRail.tsx');
  const sections = read('src/platform/cloud/sections.ts');

  // 3-dot Restart option + pause-safe confirmation dialog + sessionNonce timer reset
  assert.match(header, /data-testid="menu-restart"/);
  assert.match(header, /Restart quiz/);
  assert.match(screen, /Restart this quiz\?/);
  assert.match(screen, /data-testid="confirm-restart-quiz"/);
  assert.match(screen, /cancelRestartDialog/);
  assert.match(session, /const restartQuiz = useCallback/);
  assert.match(session, /setSessionNonce\(n => n \+ 1\)/);
  assert.match(provider, /quiz\.quizData\.length,\s*quiz\.sessionNonce/);

  // Drafts open across devices without confirmation popup
  assert.doesNotMatch(draftsRail, /window\.confirm/);
  assert.doesNotMatch(draftsRail, /just used on/);

  // Themes stay strictly device-local (excluded from LS_SECTIONS)
  assert.doesNotMatch(sections, /'qmp_antigem_theme_v1'/);
  assert.doesNotMatch(sections, /'qmp_theme'/);
  assert.match(sections, /Theme, wallpaper & quiz skin of this device/);
});
