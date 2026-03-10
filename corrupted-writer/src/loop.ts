import fs from 'fs/promises';
import path from 'path';
import { randomUUID } from 'crypto';
import { BOOK_OUTLINE } from './outline.js';
import {
  getState,
  setStatus,
  addChapter,
  addQuestion,
  addLog,
  hasCriticalPendingQuestions,
  streamDelta,
  clearStreamBuffer,
  setCurrentScene,
} from './state.js';
import { addLedgerEntry, getLedger } from './ledger.js';
import {
  planChapter,
  writeScene,
  extractStateChanges,
  checkContinuity,
  generateAuthorQuestions,
} from './agents.js';
import type { Chapter, Scene } from './types.js';

const CHAPTERS_DIR = path.join(process.cwd(), 'chapters');

async function ensureChaptersDir(): Promise<void> {
  await fs.mkdir(CHAPTERS_DIR, { recursive: true });
}

async function saveChapterFiles(
  chapterId: number,
  title: string,
  fullText: string,
  scenes: Scene[],
): Promise<void> {
  const dir = path.join(CHAPTERS_DIR, `ch${String(chapterId).padStart(2, '0')}`);
  await fs.mkdir(dir, { recursive: true });

  await fs.writeFile(path.join(dir, 'chapter.md'), `# Chapter ${chapterId}: ${title}\n\n${fullText}`);

  for (const scene of scenes) {
    await fs.writeFile(
      path.join(dir, `scene-${scene.sceneIndex}.json`),
      JSON.stringify(scene, null, 2),
    );
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runWritingLoop(): Promise<void> {
  await ensureChaptersDir();
  await addLog('info', 'Writing loop started.');
  await setStatus('writing');

  while (true) {
    // Pause if the author has unanswered critical questions
    if (hasCriticalPendingQuestions()) {
      if (getState().status !== 'paused') {
        await setStatus('paused');
        await addLog('warning', 'Paused — waiting for answers to critical questions.');
      }
      await sleep(30_000);
      continue;
    }

    // Find the next chapter not yet written
    const written = new Set(getState().chapters.map((c) => c.id));
    const nextOutline = BOOK_OUTLINE.find((ch) => !written.has(ch.id));

    if (!nextOutline) {
      await setStatus('complete');
      await addLog('info', 'All 20 chapters written. CORRUPTED is complete.');
      break;
    }

    await setStatus('writing');
    await addLog('info', `Planning Chapter ${nextOutline.id}: "${nextOutline.title}"…`);

    // ── Step 1: PlotPlanner ───────────────────────────────────────────────────
    let beats;
    try {
      beats = await planChapter(nextOutline);
      await addLog('info', `Chapter ${nextOutline.id}: planned ${beats.length} scenes.`);
    } catch (err) {
      await addLog('error', `PlotPlanner failed for ch${nextOutline.id}: ${err}`);
      await sleep(60_000);
      continue;
    }

    // ── Step 2: SceneWriter × 3 ───────────────────────────────────────────────
    const scenes: Scene[] = [];
    let chapterText = '';

    for (const beat of beats) {
      setCurrentScene({ chapterId: beat.chapterId, sceneIndex: beat.sceneIndex, beat: beat.beat });
      clearStreamBuffer();
      await addLog('info', `  Writing scene ${beat.sceneIndex}/3…`);

      let sceneText: string;
      try {
        sceneText = await writeScene(beat, nextOutline, (delta) => streamDelta(delta));
      } catch (err) {
        await addLog('error', `SceneWriter failed on ${beat.id}: ${err}`);
        await sleep(60_000);
        continue;
      }

      const wordCount = sceneText.split(/\s+/).filter(Boolean).length;
      await addLog('info', `  Scene ${beat.sceneIndex} done — ${wordCount} words.`);

      // ── Step 3: StateExtractor ──────────────────────────────────────────────
      const stateChanges = await extractStateChanges(sceneText, beat);

      const scene: Scene = {
        id: beat.id,
        chapterId: beat.chapterId,
        sceneIndex: beat.sceneIndex,
        beat: beat.beat,
        wordCount,
        stateChanges,
        createdAt: new Date().toISOString(),
      };
      scenes.push(scene);

      await addLedgerEntry({
        sceneId: beat.id,
        chapterId: nextOutline.id,
        chapterTitle: nextOutline.title,
        timestamp: new Date().toISOString(),
        changes: stateChanges,
      });

      // ── Step 4: ContinuityEditor ────────────────────────────────────────────
      const { ok, issues } = await checkContinuity(sceneText);
      if (!ok) {
        for (const issue of issues) {
          await addLog('warning', `Continuity issue in ${beat.id}: ${issue}`);
        }
      }

      // Assemble running chapter text with scene breaks
      chapterText += (chapterText ? '\n\n* * *\n\n' : '') + sceneText;
    }

    // ── Step 5: Assemble and save chapter ────────────────────────────────────
    const totalWords = scenes.reduce((n, s) => n + s.wordCount, 0);
    const summary = scenes.map((s) => s.stateChanges.summary).join(' ');

    const chapter: Chapter = {
      id: nextOutline.id,
      title: nextOutline.title,
      content: chapterText,
      wordCount: totalWords,
      createdAt: new Date().toISOString(),
      summary,
      scenes,
    };

    await saveChapterFiles(nextOutline.id, nextOutline.title, chapterText, scenes);
    await addChapter(chapter);
    await addLog(
      'info',
      `Chapter ${nextOutline.id} complete — ${totalWords} words across ${scenes.length} scenes.`,
    );

    // ── Step 6: Generate author questions every 3 chapters ───────────────────
    if (getState().chapters.length % 3 === 0) {
      await addLog('info', 'Generating author questions…');
      try {
        const qs = await generateAuthorQuestions();
        for (const q of qs) {
          await addQuestion({
            id: randomUUID(),
            question: q.question,
            context: q.context,
            critical: q.critical,
            status: 'pending',
            createdAt: new Date().toISOString(),
          });
        }
        await addLog('info', `${qs.length} questions sent to the dashboard.`);
      } catch (err) {
        await addLog('error', `Question generation failed: ${err}`);
      }
    }

    // Brief pause between chapters
    await sleep(5_000);
  }
}
