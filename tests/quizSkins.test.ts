import './setup';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SKIN,
  getQuizSkin,
  getSkinAutoRotate,
  isSkinId,
  normalizeSkin,
  rotateSkinOnOpen,
  setQuizSkin,
  setSkinAutoRotate,
  skinDef,
  skinVars,
} from '../src/utils/quizSkinStore';
import { setColorMode } from '../src/utils/theme';

beforeEach(() => {
  localStorage.clear();
});

test('quizSkinStore: recognizes all 44 AntiGem themes and normalizes unknown ids', () => {
  assert.equal(isSkinId('antigem_light'), true);
  assert.equal(isSkinId('discord'), true);
  assert.equal(isSkinId('starry_night'), true);
  assert.equal(isSkinId('mountain_mist'), true);
  assert.equal(isSkinId('nonexistent_skin'), false);
  assert.equal(normalizeSkin('nord'), 'nord');
  assert.equal(normalizeSkin('bad_id'), DEFAULT_SKIN);
});

test('quizSkinStore: setQuizSkin and getQuizSkin delegate to AntiGem store', () => {
  setColorMode('dark');
  setQuizSkin('nord');
  assert.equal(getQuizSkin(), 'nord');
  assert.equal(skinDef('nord').name, 'Nord');

  setQuizSkin('lavender_fields');
  assert.equal(getQuizSkin(), 'lavender_fields');
  assert.deepEqual(skinVars('lavender_fields'), {});
});

test('quizSkinStore: migrates legacy qmp_quiz_skin_v2 and qmp_theme into AntiGem store', () => {
  localStorage.setItem('qmp_theme', 'dark');
  localStorage.setItem('qmp_quiz_skin_v2', 'aurora');
  localStorage.setItem('qmp_skin_auto_rotate_v1', '1');

  assert.equal(getQuizSkin(), 'aurora');
  assert.equal(getSkinAutoRotate(), true);
});

test('quizSkinStore: auto-rotate picks another active-side AntiGem theme when enabled', () => {
  setColorMode('light');
  setQuizSkin('antigem_light');
  setSkinAutoRotate(false);
  assert.equal(rotateSkinOnOpen(() => 0.4, true), 'antigem_light');

  setSkinAutoRotate(true);
  const picked = rotateSkinOnOpen(() => 0.25, true);
  assert.notEqual(picked, 'antigem_light');
  assert.equal(isSkinId(picked), true);
});
