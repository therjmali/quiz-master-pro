import { test } from 'node:test';
import assert from 'node:assert/strict';
import './setup';
import {
  QUIZ_SKIN_DEFS, VIBRANT_SKINS, normalizeSkin, skinVars, skinDef, getQuizSkin, setQuizSkin,
  getSkinAutoRotate, setSkinAutoRotate, rotateSkinOnOpen, SKIN_KEY, SKIN_AUTO_ROTATE_KEY, DEFAULT_SKIN,
  type SkinTone,
} from '../src/utils/quizSkinStore';

/* WCAG contrast of two `H S% L%` triplets / hsl() strings */
function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  s /= 100; l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}
const parse = (t: string): [number, number, number] => {
  const m = t.match(/(-?[\d.]+)\s+([\d.]+)%\s+([\d.]+)%/);
  assert.ok(m, `cannot read colour "${t}"`);
  return hslToRgb(+m![1], +m![2], +m![3]);
};
const lum = ([r, g, b]: [number, number, number]) => {
  const c = [r, g, b].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a: [number, number, number], b: [number, number, number]) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

test('skins: classic adds nothing, every other skin has a light and a dark tone', () => {
  assert.deepEqual(skinVars('classic'), {});
  for (const d of QUIZ_SKIN_DEFS.filter(s => s.id !== 'classic')) {
    assert.ok(d.light && d.dark, d.id);
    const v = skinVars(d.id);
    for (const k of ['p', 'f', 'card', 'ga', 'gb']) { assert.ok(v[`--qs-${k}-l`], `${d.id} --qs-${k}-l`); assert.ok(v[`--qs-${k}-d`], `${d.id} --qs-${k}-d`); }
  }
});

test('skins: unique ids and names, seven choices', () => {
  assert.equal(QUIZ_SKIN_DEFS.length, 7);
  assert.equal(new Set(QUIZ_SKIN_DEFS.map(s => s.id)).size, 7);
  assert.equal(new Set(QUIZ_SKIN_DEFS.map(s => s.name)).size, 7);
});

test('skins: button text on the accent and the accent on the card are readable in BOTH modes (>= 4.5:1 / >= 3:1)', () => {
  for (const d of QUIZ_SKIN_DEFS) {
    for (const [mode, tone] of [['light', d.light], ['dark', d.dark]] as [string, SkinTone | undefined][]) {
      if (!tone) continue;
      const textOnAccent = contrast(parse(tone.fg), parse(tone.primary));
      const accentOnCard = contrast(parse(tone.primary), parse(tone.card));
      assert.ok(textOnAccent >= 4.5, `${d.id}/${mode}: text on accent ${textOnAccent.toFixed(2)} < 4.5`);
      assert.ok(accentOnCard >= 3, `${d.id}/${mode}: accent on card ${accentOnCard.toFixed(2)} < 3`);
    }
  }
});

test('skins: unknown, removed or junk stored values fall back to classic', () => {
  for (const v of [null, undefined, '', 'night-owl', 'exam-hall', 'ROYAL', 42, {}]) assert.equal(normalizeSkin(v), DEFAULT_SKIN);
  assert.equal(normalizeSkin('royal'), 'royal');
  assert.equal(skinDef('nope').id, 'classic');
});

test('skins: the choice is stored, read back every time, and junk in storage is healed on read', () => {
  localStorage.removeItem(SKIN_KEY);
  assert.equal(getQuizSkin(), 'classic');
  setQuizSkin('ocean');
  assert.equal(localStorage.getItem(SKIN_KEY), 'ocean');
  assert.equal(getQuizSkin(), 'ocean');
  localStorage.setItem(SKIN_KEY, 'sunset');          // a cloud merge / restore rewrote it
  assert.equal(getQuizSkin(), 'sunset');
  localStorage.setItem(SKIN_KEY, 'something-removed');
  assert.equal(getQuizSkin(), 'classic');
  setQuizSkin('nope' as never);
  assert.equal(getQuizSkin(), 'classic');
});

test('skins: auto-change on app open picks a vibrant skin different from the previous one when enabled', () => {
  localStorage.removeItem(SKIN_AUTO_ROTATE_KEY);
  setQuizSkin('royal');
  assert.equal(getSkinAutoRotate(), false);
  assert.equal(rotateSkinOnOpen(() => 0, true), 'royal', 'off -> keeps current skin');

  setSkinAutoRotate(true);
  assert.equal(getSkinAutoRotate(), true);
  assert.equal(localStorage.getItem(SKIN_AUTO_ROTATE_KEY), '1');

  const picked = rotateSkinOnOpen(() => 0.5, true);
  assert.ok(VIBRANT_SKINS.includes(picked), 'rotated skin must be vibrant');
  assert.notEqual(picked, 'royal', 'rotated skin never repeats previous skin immediately');
  assert.equal(getQuizSkin(), picked);

  setSkinAutoRotate(false);
  assert.equal(localStorage.getItem(SKIN_AUTO_ROTATE_KEY), null);
});
