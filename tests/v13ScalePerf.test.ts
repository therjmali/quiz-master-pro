import './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { QuizResult, QuizQuestion } from '../src/types/quiz';
import { calculateScore, weightedAveragePct } from '../src/utils/scoring';
import { buildFolderIndex, buildFolderMembership, fileQuizInFolder } from '../src/utils/quizFolders';
import { ROOT_ID, createFolder, loadFileTree, resetFileTreeCaches } from '../src/utils/fileTree';
import { quizHashFor } from '../src/utils/quizHash';
import { computeSubjectRows } from '../src/utils/subjectStats';
import { previewHistoryRepair } from '../src/utils/historyRepair';

beforeEach(() => {
  localStorage.clear();
  resetFileTreeCaches();
});

test('S3: 1,000 quiz attempts / 20,000 questions stay responsive across hashing, folder index, weighted stats, and subject breakdown', async () => {
  const SUBJECTS = ['FON', 'MSN', 'OBG', 'Pediatrics', 'Pharmacology', 'Psychiatry', 'CHN', 'Anatomy'];
  const uniqueQuizzes = 50; // 50 distinct 20-Q quizzes repeated over 1,000 attempts = 20,000 questions!
  const templates: QuizQuestion[][] = Array.from({ length: uniqueQuizzes }, (_, k) =>
    Array.from({ length: 20 }, (__, j) => ({
      question: `Quiz ${k} Q${j}: Clinical scenario management item ${j}?`,
      options: ['Option A', 'Option B', 'Option C', 'Option D'],
      correctAnswer: 'Option A',
      difficulty: (['easy', 'medium', 'hard'] as const)[(k + j) % 3],
    })),
  );

  const tree = loadFileTree();
  const folderIds: string[] = [];
  for (const s of SUBJECTS) {
    createFolder(tree, ROOT_ID, s);
    folderIds.push(tree.children![tree.children!.length - 1].id);
  }

  const hashT0 = performance.now();
  const templateHashes = templates.map(qs => quizHashFor(qs));
  const hashMs = performance.now() - hashT0;

  const history: QuizResult[] = [];
  const now = Date.now();
  for (let i = 0; i < 1000; i++) {
    const qIdx = i % uniqueQuizzes;
    const qs = templates[qIdx];
    const correct = 10 + (i % 9);
    const wrong = 20 - correct - 1;
    const ua = [
      ...Array(correct).fill('Option A'),
      ...Array(wrong).fill('Option B'),
      null,
    ];
    const sc = calculateScore(qs, ua, 1, true, 0.25);
    const rec: QuizResult = {
      id: `perf-${i}`,
      ...sc,
      totalQuestions: 20,
      quizData: qs,
      userAnswers: ua,
      score: sc.netScore,
      timeTaken: 180 + (i % 300),
      timestamp: now - i * 3600_000,
      subject: SUBJECTS[i % SUBJECTS.length],
      quizTitle: `Clinical Set #${qIdx + 1}`,
      quizHash: templateHashes[qIdx],
    };
    history.push(rec);
    if (i < uniqueQuizzes) {
      fileQuizInFolder(tree, rec, folderIds[i % folderIds.length], qs);
    }
  }

  const totalQs = history.reduce((s, r) => s + r.totalQuestions, 0);
  assert.equal(history.length, 1000);
  assert.equal(totalQs, 20000);

  const t0 = performance.now();
  const avg = weightedAveragePct(history);
  const tAvg = performance.now() - t0;

  const t1 = performance.now();
  const fIdx = buildFolderIndex(loadFileTree(), history);
  const tIdx = performance.now() - t1;

  const t2 = performance.now();
  const fMem = buildFolderMembership(loadFileTree(), history);
  const tMem = performance.now() - t2;

  const t3 = performance.now();
  const sRows = computeSubjectRows(history);
  const tSub = performance.now() - t3;

  const t4 = performance.now();
  const repairPrev = await previewHistoryRepair(history);
  const tRep = performance.now() - t4;

  console.log(
    `SCALE 1k/20k metrics -> hash50=${hashMs.toFixed(1)}ms | weightedAvg=${tAvg.toFixed(1)}ms | folderIndex=${tIdx.toFixed(1)}ms | folderMembership=${tMem.toFixed(1)}ms | subjectRows=${tSub.toFixed(1)}ms | healthCheck=${tRep.toFixed(1)}ms`,
  );

  assert.ok(avg > 0 && avg <= 100);
  assert.equal(fIdx.size, 1000, 'Every one of the 1,000 attempts resolves its folder');
  assert.equal(fMem.length, SUBJECTS.length);
  assert.equal(sRows.length, SUBJECTS.length);
  assert.equal(repairPrev.totalIssues, 0);
  assert.ok(tAvg + tIdx + tMem + tSub + tRep < 1500, `1k/20k computations took ${(tAvg + tIdx + tMem + tSub + tRep).toFixed(1)}ms`);
});
