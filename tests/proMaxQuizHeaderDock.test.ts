import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), 'utf8');

test('v12.1.0: HeaderQuestionDock replaces bottom footer strip in PremiumHeader with unified CSS grid', () => {
  const header = read('src/components/quiz/PremiumHeader.tsx');
  const dock = read('src/components/quiz/HeaderQuestionDock.tsx');
  const footer = read('src/components/quiz/PremiumFooter.tsx');
  const screen = read('src/components/quiz/QuizScreen.tsx');
  const css = read('src/index.css');

  // Top header embeds HeaderQuestionDock & SegmentedProgress cleanly
  assert.match(header, /<HeaderQuestionDock/);
  assert.match(header, /<SegmentedProgress/);
  assert.doesNotMatch(header, /qh-track/);

  // Dock supports ResizeObserver, wheel horizontal scrolling, edge fade masks, O(1) virtualization, 10k digit sizing
  assert.match(dock, /data-testid="header-question-dock"/);
  assert.match(dock, /ResizeObserver/);
  assert.match(dock, /getVisiblePillWindow/);
  assert.match(dock, /resolveQuestionNavStatus/);
  assert.match(dock, /is-mask-both/);
  assert.match(dock, /onWheel=\{/);
  assert.match(dock, /i \+ 1 >= 1000/);

  // QuizScreen wires nav props into PremiumHeader, not PremiumFooter
  assert.match(screen, /<PremiumHeader[\s\S]*?userAnswers=\{userAnswers\}/);
  assert.match(screen, /<PremiumFooter[\s\S]*?onFinish=\{handleSubmitAll\}/);
  assert.doesNotMatch(screen, /<PremiumFooter[\s\S]*?userAnswers=\{userAnswers\}/);

  // Footer stays compact single-row action bar without redundant counts/scroller
  assert.doesNotMatch(footer, /not attempted/);
  assert.doesNotMatch(footer, /footer-question-strip/);
  assert.match(footer, /Submit All/);
  assert.match(footer, /\{answeredCount\}\/\{totalQuestions\}/);

  // CSS anchors chevron, routes dock onto Row 2 on phones and inline middle slot on >= 720px, slims progress strip
  assert.match(css, /\.qh-chev\s*\{[^}]*margin-left:\s*2px/);
  assert.match(css, /grid-template-areas:\s*"lead timer actions"\s*"dock dock dock"/);
  assert.match(css, /@media \(min-width: 720px\)[\s\S]*?grid-template-areas:\s*"lead dock timer actions"/);
  assert.match(css, /\.qh-dock-scroller\.is-mask-both/);
  assert.match(css, /\.qh-seg-track\s*\{[^}]*height:\s*8px/);
});
