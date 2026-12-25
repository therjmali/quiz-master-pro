import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ROOT_ID,
  isBookmarksFolder,
  loadFileTree,
  resetFileTreeCaches,
  saveFileTree,
  searchTree,
  type FileNode,
} from '../src/utils/fileTree';
import { addFolder, buildFolderIndex, buildFolderMembership, listFolders } from '../src/utils/quizFolders';
import { addUserSubject, getUserSubjects, isReservedSubject, syncSubjectsFromHistory } from '../src/utils/subjects';
import { getTextMotionPrefs, saveTextMotionPrefs } from '../src/platform/textMotion';
import {
  activeNotificationColor,
  applySavedCustomPhoto,
  clearSavedCustomPhoto,
  getAppIcon,
  getSavedCustomPhoto,
  saveAppIcon,
  setStoredIconStyle,
} from '../src/platform/appIcon';
import { nearestField, splashStyleFor, styleBackgroundHex } from '../src/platform/splashTheme';
import {
  DEFAULT_NOTIFY_SETTINGS,
  isOurNotificationId,
  nightlySummaryContent,
  planNotifications,
} from '../src/platform/notify/planner';
import { searchSettings } from '../src/components/profile/settings/settingsSearch';

test('Bookmarks hierarchy and subject names are excluded from quiz subjects and folder allocations', () => {
  localStorage.clear();
  resetFileTreeCaches();
  assert.equal(isReservedSubject('Bookmarks'), true);
  assert.equal(isReservedSubject('  bookmark '), true);
  assert.equal(isReservedSubject('Pharmacology'), false);

  const bookmarksRoot: FileNode = {
    id: 'bookmarks_root',
    name: 'Bookmarks',
    type: 'folder',
    createdAt: 1,
    updatedAt: 1,
    children: [
      {
        id: 'bm_sub_obg',
        name: 'OBG',
        type: 'folder',
        createdAt: 1,
        updatedAt: 1,
        children: [
          {
            id: 'bm_file_1',
            name: 'Postpartum Hemorrhage Q1',
            type: 'bookmark',
            createdAt: 1,
            updatedAt: 1,
            sourceResultId: 'r1',
            bookmarkData: {
              question: 'Most common cause of PPH?',
              options: ['A', 'B'],
              correctAnswer: 'A',
              userAnswer: null,
              subject: 'OBG',
              quizTitle: 'OBG Set',
              bookmarkedAt: 1,
            },
          },
        ],
      },
    ],
  };
  const customFolder: FileNode = {
    id: 'folder_obg',
    name: 'OBG Revision',
    type: 'folder',
    createdAt: 2,
    updatedAt: 2,
    children: [
      {
        id: 'quiz_obg_1',
        name: 'Placenta Previa MCQ',
        type: 'file',
        createdAt: 2,
        updatedAt: 2,
        sourceResultId: 'r1',
        questions: [{ question: 'Painless bleeding?', options: ['Yes', 'No'], correctAnswer: 'Yes', difficulty: 'medium' }],
      },
    ],
  };
  const root: FileNode = {
    id: ROOT_ID,
    name: 'My Quizzes',
    type: 'folder',
    createdAt: 1,
    updatedAt: 1,
    children: [bookmarksRoot, customFolder],
  };
  saveFileTree(root);

  assert.equal(isBookmarksFolder(bookmarksRoot), true);
  assert.equal(isBookmarksFolder(customFolder), false);

  // Adding a "Bookmarks" folder via quizFolders is refused cleanly
  assert.equal(addFolder(root, ROOT_ID, 'Bookmarks'), null);

  // Quiz organizer folder lists ignore Bookmarks subtree
  const listed = listFolders(loadFileTree());
  assert.deepEqual(listed.map(f => f.name), ['OBG Revision']);

  const fakeHistory = [{ id: 'r1', timestamp: 123, subject: 'OBG', quizTitle: 'Placenta Previa MCQ', correct: 1, wrong: 0, skipped: 0, gain: 1, penalty: 0, netScore: 1, maxScore: 1, percentage: 100, accuracy: 100, totalQuestions: 1, score: 1, timeTaken: 60 }] as never[];

  const idx = buildFolderIndex(loadFileTree(), fakeHistory);
  assert.deepEqual(idx.get('r1')?.map(ref => ref.name), ['OBG Revision']);

  const membership = buildFolderMembership(loadFileTree(), fakeHistory);
  assert.deepEqual(membership.map(m => m.name), ['OBG Revision']);

  // Global tree search never leaks Bookmarks folder items into organizer results,
  // while folder-scoped search inside Bookmarks still works.
  const globalHits = searchTree(loadFileTree(), 'Postpartum', 'global', ROOT_ID);
  assert.equal(globalHits.length, 0);
  const insideBookmarks = searchTree(loadFileTree(), 'Postpartum', 'local', 'bookmarks_root');
  assert.equal(insideBookmarks.length, 1);

  // Subjects exclude Bookmarks / Bookmark
  localStorage.clear();
  addUserSubject('Bookmarks');
  addUserSubject('Pharmacology');
  syncSubjectsFromHistory([{ subject: 'Bookmark' }, { subject: 'Medical Surgical Nursing' }] as never[]);
  const subs = getUserSubjects();
  assert.ok(!subs.includes('Bookmarks'));
  assert.ok(!subs.includes('Bookmark'));
  assert.ok(subs.includes('Pharmacology'));
  assert.ok(subs.includes('Medical Surgical Nursing'));
});

test('textMotion snapshot is referentially stable and persists mode & speed', () => {
  localStorage.clear();
  const a = getTextMotionPrefs();
  const b = getTextMotionPrefs();
  assert.equal(a, b, 'consecutive snapshot reads must return the same reference for useSyncExternalStore');
  assert.equal(a.mode, 'marquee');

  const updated = saveTextMotionPrefs({ mode: 'swipe', speed: 'fast' });
  assert.equal(updated.mode, 'swipe');
  assert.equal(updated.speed, 'fast');
  assert.equal(getTextMotionPrefs(), getTextMotionPrefs());
  assert.equal(getTextMotionPrefs().mode, 'swipe');

  saveTextMotionPrefs({ mode: 'marquee', speed: 'normal' });
});

test('custom photo icon is preserved across style switches, splash style maps cleanly, and snapshot is cached', () => {
  localStorage.clear();
  saveAppIcon('data:image/png;base64,iVBORw0KGgo=', '#0B1F4A');
  const first = getSavedCustomPhoto();
  const second = getSavedCustomPhoto();
  assert.equal(first, second, 'custom photo snapshot reference must be cached');
  assert.equal(first?.bg, '#0B1F4A');
  assert.equal(splashStyleFor({ bg: '#0B1F4A' }), 'QmField_0B1F4A');

  // Switching to an icon style clears active picture override while retaining reusable My Photo
  setStoredIconStyle('ocean', true);
  assert.equal(getAppIcon(), null);
  assert.ok(getSavedCustomPhoto()?.dataUrl.startsWith('data:image/'));
  assert.equal(splashStyleFor({ style: 'ocean' }), 'QmLaunch_ocean');
  assert.equal(splashStyleFor({ style: 'classic' }), '');
  assert.equal(styleBackgroundHex('ocean'), '#0B1F4A');
  assert.equal(activeNotificationColor(), '#0B1F4A');

  // Re-applying saved custom photo restores active icon immediately
  assert.equal(applySavedCustomPhoto(), true);
  assert.ok(getAppIcon()?.dataUrl.startsWith('data:image/'));
  assert.equal(activeNotificationColor(), '#0B1F4A');
  assert.equal(nearestField('#0B1E49'), '#0B1F4A');

  clearSavedCustomPhoto();
  assert.equal(getSavedCustomPhoto(), null);
  assert.equal(getAppIcon(), null);
});

test('nightly progress summary schedules with unique IDs and formats live stats', () => {
  const now = new Date(2026, 10, 3, 10, 0, 0);
  const msg = nightlySummaryContent({
    todayQuizzes: 3,
    todayQuestions: 75,
    todayMinutes: 42,
    accuracyPct: 88,
    dueCount: 6,
    streakDays: 9,
  });
  assert.match(msg.title, /75 Qs solved/);
  assert.match(msg.body, /3 quizzes · 75 Qs · 42m · 88% acc · 9d streak — 6 due/);

  const plan = planNotifications({
    now,
    settings: { ...DEFAULT_NOTIFY_SETTINGS, enabled: true, nightlySummary: { on: true, time: '21:15' } },
    reminder: { enabled: false, time: '09:00', days: [] },
    exams: [],
    studiedToday: true,
    dueCount: 6,
    streakDays: 9,
    nightlyStats: { todayQuizzes: 3, todayQuestions: 75, todayMinutes: 42, accuracyPct: 88, dueCount: 6, streakDays: 9 },
  }).filter(p => p.kind === 'nightly');

  assert.equal(plan.length, 7);
  assert.ok(plan.every(p => isOurNotificationId(p.id)));
  assert.match(plan[0].title, /75 Qs solved/);
});

test('settings search indexes long-title motion, nightly summary, and gallery splash keywords', () => {
  assert.ok(searchSettings('marquee').some(h => h.entry.id === 'textMotion'));
  assert.ok(searchSettings('nightly summary').some(h => h.entry.id === 'nightlySummary'));
  assert.ok(searchSettings('splash').some(h => h.entry.id === 'appIcon'));
});

test('Android single notification icon, splash resources, and native bridge contracts stay intact', () => {
  const root = resolve(import.meta.dirname ?? process.cwd(), '..');
  const iconXml = readFileSync(resolve(root, 'android-res/drawable/ic_stat_qm.xml'), 'utf8');
  assert.ok(iconXml.includes('<vector') && iconXml.includes('#FFFFFFFF'));

  const mainJava = readFileSync(resolve(root, 'android-res/java/MainActivity.java'), 'utf8');
  assert.ok(mainJava.includes('public void setSplashStyle'));
  assert.ok(mainJava.includes('public void setCustomIconMeta'));
  assert.ok(mainJava.includes('public int getPhotoWidgetCount'));
  assert.ok(mainJava.includes('public boolean requestPinPhotoWidget'));
  assert.ok(mainJava.includes('PhotoWidgetProvider.saveIconState'));
  assert.ok(!/pinShortcut|requestPinShortcut|ShortcutInfo\.Builder/.test(mainJava));

  const photoWidgetJava = readFileSync(resolve(root, 'android-res/java/PhotoWidgetProvider.java'), 'utf8');
  assert.ok(photoWidgetJava.includes('shapeSquircleBitmap'));
  assert.ok(photoWidgetJava.includes('requestPinAppWidget'));
  assert.ok(!/pinShortcut|requestPinShortcut|ShortcutInfo\.Builder/.test(photoWidgetJava));

  const photoLayout = readFileSync(resolve(root, 'android-res/layout/rj_widget_photo_icon.xml'), 'utf8');
  assert.ok(photoLayout.includes('@+id/rjw_photo_img'));
  assert.ok(readFileSync(resolve(root, 'android-res/xml/rj_photo_widget_info.xml'), 'utf8').includes('rj_widget_photo_icon'));
  assert.ok(readFileSync(resolve(root, 'scripts/android-prepare.sh'), 'utf8').includes('PhotoWidgetProvider'));

  const appIconTs = readFileSync(resolve(root, 'src/platform/appIcon.ts'), 'utf8');
  assert.ok(appIconTs.includes('requestPinPhotoWidget'));
  assert.ok(appIconTs.includes('getPhotoWidgetCount'));
});
