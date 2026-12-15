import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, writeFileSync, existsSync, cpSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ICON_STYLES, DEFAULT_ICON_STYLE, isIconStyleKey, iconStyleLabel, iconStyleArt } from '../src/platform/iconStyles.ts';

const root = path.resolve(import.meta.dirname, '..');
const cfg = JSON.parse(readFileSync(path.join(root, 'src/platform/iconStyles.json'), 'utf8'));

test('icon styles: the JSON is well formed (unique lowercase keys, default exists, valid colours)', () => {
  const keys: string[] = cfg.styles.map((s: { key: string }) => s.key);
  assert.equal(new Set(keys).size, keys.length, 'keys must be unique');
  for (const s of cfg.styles) {
    assert.match(s.key, /^[a-z]+$/, `key ${s.key}: lowercase letters only (it becomes a Java class suffix and a resource name)`);
    assert.ok(s.label.trim().length > 0 && s.label.length <= 12, `label of ${s.key}`);
    for (const f of ['bgTop', 'bgBottom', 'glyphTop', 'glyphBottom', 'check']) {
      assert.ok(Array.isArray(s[f]) && s[f].length === 3 && s[f].every((n: number) => Number.isInteger(n) && n >= 0 && n <= 255), `${s.key}.${f}`);
    }
    assert.match(s.adaptiveBg, /^#[0-9A-F]{6}$/, `${s.key}.adaptiveBg`);
  }
  assert.ok(keys.includes(cfg.default));
  assert.equal(keys[0], cfg.default, 'the default style comes first in the picker');
  assert.ok(keys.length >= 2 && keys.length <= 12);
});

test('icon styles: the TypeScript view matches the JSON and rejects anything else', () => {
  assert.deepEqual(ICON_STYLES.map(s => s.key), cfg.styles.map((s: { key: string }) => s.key));
  assert.equal(DEFAULT_ICON_STYLE, cfg.default);
  for (const s of ICON_STYLES) assert.ok(isIconStyleKey(s.key));
  for (const bad of ['', 'Classic', 'bogus', 'ocean ', null, undefined, 3, {}, '../ocean']) assert.equal(isIconStyleKey(bad), false, String(bad));
  assert.equal(iconStyleLabel('ocean'), 'Ocean');
  assert.equal(iconStyleArt('ocean', '192', '/quiz-master-pro/'), '/quiz-master-pro/icons/launcher/ocean-192.png');
});

test('icon styles: every style has its artwork for the web, the launcher and the adaptive icon', () => {
  for (const { key } of cfg.styles) {
    for (const size of ['192', '512', '180', 'maskable-512']) assert.ok(existsSync(path.join(root, `public/icons/launcher/${key}-${size}.png`)), `public/icons/launcher/${key}-${size}.png`);
    const base = key === cfg.default ? 'ic_launcher' : `ic_launcher_${key}`;
    for (const d of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
      for (const suffix of ['', '_round', '_foreground']) assert.ok(existsSync(path.join(root, `android-res/mipmap-${d}/${base}${suffix}.png`)), `${d} ${base}${suffix}`);
    }
    if (key !== cfg.default) for (const suffix of ['', '_round']) assert.ok(existsSync(path.join(root, `android-res/mipmap-anydpi-v26/${base}${suffix}.xml`)), `adaptive ${base}${suffix}`);
  }
});

test('icon styles: the native style list is the generated one (Java carries no copy)', () => {
  const xml = readFileSync(path.join(root, 'android-res/values/ic_launcher_styles.xml'), 'utf8');
  const items = [...xml.matchAll(/<item>([a-z]+)<\/item>/g)].map(m => m[1]);
  assert.deepEqual(items, cfg.styles.map((s: { key: string }) => s.key));
  assert.ok(xml.includes(`<string name="rj_icon_default" translatable="false">${cfg.default}</string>`));
  for (const s of cfg.styles) if (s.key !== cfg.default) assert.ok(xml.includes(`<color name="ic_launcher_background_${s.key}">${s.adaptiveBg}</color>`));
  const java = readFileSync(path.join(root, 'android-res/java/QmNativePlugin.java'), 'utf8');
  assert.ok(java.includes('R.array.rj_icon_keys') && java.includes('R.string.rj_icon_default'));
  assert.ok(!/"ocean"|"forest"|"violet"/.test(java), 'the plugin must read the style list, not hardcode it');
});

const TEMPLATE = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application android:icon="@mipmap/ic_launcher" android:label="@string/app_name" android:roundIcon="@mipmap/ic_launcher_round" android:theme="@style/AppTheme">
        <activity
            android:configChanges="orientation|screenSize"
            android:name=".MainActivity"
            android:label="@string/title_activity_main"
            android:theme="@style/AppTheme.NoActionBarLaunch"
            android:launchMode="singleTask"
            android:exported="true">

            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>

        </activity>
    </application>
</manifest>
`;

function runAliases(manifest: string, res: string) {
  return execFileSync('python3', [path.join(root, 'scripts/android-icon-aliases.py'), manifest, res], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

test('launcher aliases: the manifest step gives ONE enabled launcher icon, moves the filter off MainActivity and is idempotent', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'qmp-alias-'));
  const res = path.join(dir, 'res');
  mkdirSync(res, { recursive: true });
  for (const d of ['mipmap-mdpi', 'mipmap-hdpi', 'mipmap-xhdpi', 'mipmap-xxhdpi', 'mipmap-xxxhdpi', 'mipmap-anydpi-v26', 'values']) cpSync(path.join(root, 'android-res', d), path.join(res, d), { recursive: true });
  const manifest = path.join(dir, 'AndroidManifest.xml');
  writeFileSync(manifest, TEMPLATE);
  runAliases(manifest, res);
  const out = readFileSync(manifest, 'utf8');
  const aliases = [...out.matchAll(/<activity-alias[\s\S]*?<\/activity-alias>/g)].map(m => m[0]);
  assert.equal(aliases.length, cfg.styles.length);
  assert.equal(aliases.filter(a => /android:enabled="true"/.test(a)).length, 1, 'exactly one alias enabled');
  assert.ok(/IconClassic[\s\S]*android:enabled="true"/.test(aliases[0]));
  assert.ok(aliases.every(a => a.includes('android:targetActivity=".MainActivity"') && a.includes('android.intent.category.LAUNCHER')));
  const mainBlock = out.match(/<activity\b[\s\S]*?<\/activity>/)![0];
  assert.ok(!mainBlock.includes('LAUNCHER'), 'MainActivity must not be a launcher entry itself');
  for (const s of cfg.styles) assert.ok(out.includes(`android:name=".Icon${s.key[0].toUpperCase()}${s.key.slice(1)}"`));
  runAliases(manifest, res);
  assert.equal(readFileSync(manifest, 'utf8'), out, 'a second run must change nothing');
});

test('launcher aliases: a template without a launcher filter, or a missing icon file, stops the build', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'qmp-alias-bad-'));
  const res = path.join(dir, 'res');
  mkdirSync(res, { recursive: true });
  for (const d of ['mipmap-mdpi', 'mipmap-hdpi', 'mipmap-xhdpi', 'mipmap-xxhdpi', 'mipmap-xxxhdpi', 'mipmap-anydpi-v26', 'values']) cpSync(path.join(root, 'android-res', d), path.join(res, d), { recursive: true });
  const noFilter = path.join(dir, 'a.xml');
  writeFileSync(noFilter, TEMPLATE.replace(/<intent-filter>[\s\S]*?<\/intent-filter>/, ''));
  assert.throws(() => runAliases(noFilter, res), /LAUNCHER intent filter/);
  const ok = path.join(dir, 'b.xml');
  writeFileSync(ok, TEMPLATE);
  const noIcons = path.join(dir, 'res2');
  cpSync(res, noIcons, { recursive: true });
  execFileSync('rm', [path.join(noIcons, 'mipmap-hdpi', 'ic_launcher_rose.png')]);
  assert.throws(() => runAliases(ok, noIcons), /icon file missing/);
});
