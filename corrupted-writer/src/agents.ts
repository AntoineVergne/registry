import Anthropic from '@anthropic-ai/sdk';
import { BOOK_BIBLE } from './bookBible.js';
import { BOOK_OUTLINE } from './outline.js';
import { formatLedgerContext, getLedger } from './ledger.js';
import { getState } from './state.js';
import type { OutlineChapter, SceneBeat, StateChanges } from './types.js';

const client = new Anthropic();

// ─── helpers ─────────────────────────────────────────────────────────────────

function extractJson<T>(text: string): T {
  const match = text.match(/```(?:json)?\s*([\s\S]*?)```/) ?? text.match(/(\[[\s\S]*\]|\{[\s\S]*\})/);
  if (!match) throw new Error(`No JSON found in response:\n${text.slice(0, 300)}`);
  return JSON.parse(match[1] ?? match[0]) as T;
}

// ─── PlotPlanner ─────────────────────────────────────────────────────────────

/**
 * Breaks a chapter outline into exactly 3 scene beats.
 * Uses claude-haiku-4-5 — fast and cheap for structural planning.
 */
export async function planChapter(outline: OutlineChapter): Promise<SceneBeat[]> {
  const ledgerContext = formatLedgerContext(8);

  const prompt = `You are the PlotPlanner for CORRUPTED, a hard SF novel.

Break the following chapter into exactly 3 scene beats. Together they must cover all key events. Each beat is a self-contained ~2,000-word scene.

Chapter ${outline.id} — "${outline.title}" (${outline.part})
${outline.summary}

Key events to cover:
${outline.keyEvents.map((e, i) => `${i + 1}. ${e}`).join('\n')}

Characters available: ${outline.characters.join(', ')}
Scientific concepts to weave in: ${outline.scientificConcepts.join(', ')}

Recent story state:
${ledgerContext}

Output a JSON array of exactly 3 objects:
[
  {
    "sceneIndex": 1,
    "location": "specific place",
    "characters": ["Name"],
    "beat": "2-3 sentence description of what happens and the scene's narrative objective"
  }
]
Respond with only the JSON array.`;

  const response = await client.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 1200,
    messages: [{ role: 'user', content: prompt }],
  });

  const text = response.content.find((b) => b.type === 'text')?.text ?? '';
  const raw = extractJson<Array<{ sceneIndex: number; location: string; characters: string[]; beat: string }>>(text);

  return raw.map((r) => ({
    id: `ch${String(outline.id).padStart(2, '0')}-s${r.sceneIndex}`,
    chapterId: outline.id,
    sceneIndex: r.sceneIndex,
    location: r.location,
    characters: r.characters,
    beat: r.beat,
  }));
}

// ─── SceneWriter ──────────────────────────────────────────────────────────────

/**
 * Writes a ~2,000-word scene using Claude Opus 4.6 with adaptive thinking.
 * Streams text deltas via the onDelta callback (live display in dashboard).
 */
export async function writeScene(
  beat: SceneBeat,
  outline: OutlineChapter,
  onDelta: (delta: string) => void,
): Promise<string> {
  const ledgerContext = formatLedgerContext(10);

  const prompt = `Write Scene ${beat.sceneIndex} of 3 for Chapter ${beat.chapterId}: "${outline.title}"

Scene beat: ${beat.beat}
Location: ${beat.location}
Characters present: ${beat.characters.join(', ')}

Story state so far:
${ledgerContext}

Scientific concepts to weave in (as appropriate for this scene): ${outline.scientificConcepts.join(', ')}

Write approximately 2,000 words of polished first-draft prose. Begin directly with the scene — no chapter heading, no preamble. End at a natural pause point that flows into the next scene.`;

  let fullText = '';

  const stream = client.messages.stream({
    model: 'claude-opus-4-6',
    max_tokens: 4096,
    thinking: { type: 'adaptive' },
    system: BOOK_BIBLE,
    messages: [{ role: 'user', content: prompt }],
  });

  stream.on('text', (delta) => {
    fullText += delta;
    onDelta(delta);
  });

  await stream.finalMessage();
  return fullText;
}

// ─── StateExtractor ───────────────────────────────────────────────────────────

/**
 * Extracts structured state changes from a completed scene.
 * Uses claude-haiku-4-5 — this is a parsing/classification task.
 */
export async function extractStateChanges(sceneText: string, beat: SceneBeat): Promise<StateChanges> {
  const prompt = `Extract structured story state changes from this scene. Be specific and concrete.

Scene (ch${beat.chapterId}-s${beat.sceneIndex}):
${sceneText.slice(0, 4000)}

Output JSON only:
{
  "summary": "1-2 sentence summary of what happened",
  "charactersInvolved": ["Name"],
  "informationRevealed": ["specific fact or discovery"],
  "locationChanges": ["Character moved from X to Y"],
  "plotTriggersCreated": ["setup or unresolved tension for future scenes"]
}`;

  const response = await client.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 600,
    messages: [{ role: 'user', content: prompt }],
  });

  const text = response.content.find((b) => b.type === 'text')?.text ?? '';
  try {
    return extractJson<StateChanges>(text);
  } catch {
    return {
      summary: `Scene ${beat.id} written.`,
      charactersInvolved: beat.characters,
      informationRevealed: [],
      locationChanges: [],
      plotTriggersCreated: [],
    };
  }
}

// ─── ContinuityEditor ────────────────────────────────────────────────────────

/**
 * Checks a scene for contradictions with the established story ledger.
 * Runs on claude-haiku-4-5. Returns issues as strings for logging.
 * Non-blocking — issues are warnings, not failures.
 */
export async function checkContinuity(sceneText: string): Promise<{ ok: boolean; issues: string[] }> {
  const ledger = getLedger();
  if (ledger.length < 2) return { ok: true, issues: [] };

  const ledgerContext = formatLedgerContext(15);

  const prompt = `You are the ContinuityEditor for CORRUPTED. Check the scene for contradictions with the story so far.

Story ledger (established facts):
${ledgerContext}

Scene to check:
${sceneText.slice(0, 3000)}

Output JSON only. If no issues, return {"ok": true, "issues": []}.
{"ok": true/false, "issues": ["description of specific contradiction"]}`;

  const response = await client.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 400,
    messages: [{ role: 'user', content: prompt }],
  });

  const text = response.content.find((b) => b.type === 'text')?.text ?? '';
  try {
    return extractJson<{ ok: boolean; issues: string[] }>(text);
  } catch {
    return { ok: true, issues: [] };
  }
}

// ─── QuestionGenerator ───────────────────────────────────────────────────────

/**
 * Generates 3-5 questions for the author after every 3 chapters.
 * Uses Claude Opus 4.6 with adaptive thinking — these questions shape the book's future.
 */
export async function generateAuthorQuestions(): Promise<
  Array<{ question: string; context: string; critical: boolean }>
> {
  const state = getState();
  const writtenIds = new Set(state.chapters.map((c) => c.id));
  const upcoming = BOOK_OUTLINE.filter((ch) => !writtenIds.has(ch.id)).slice(0, 4);
  const ledgerContext = formatLedgerContext(10);

  if (upcoming.length === 0) return [];

  const prompt = `You are writing CORRUPTED and have completed ${state.chapters.length} chapters.

Recent story state:
${ledgerContext}

Upcoming chapters:
${upcoming.map((ch) => `Ch ${ch.id}: "${ch.title}" — ${ch.summary.slice(0, 200)}`).join('\n\n')}

Generate 3-5 questions for the author. These should be genuine creative decisions where multiple paths are equally valid — character choices, plot forks, depth of scientific exposition, tone shifts. Mark as critical=true if the answer would change the upcoming chapter significantly.

Output JSON array only:
[{"question": "...", "context": "why this matters", "critical": false}]`;

  const response = await client.messages.create({
    model: 'claude-opus-4-6',
    max_tokens: 1500,
    thinking: { type: 'adaptive' },
    system: BOOK_BIBLE,
    messages: [{ role: 'user', content: prompt }],
  });

  const text = response.content.find((b) => b.type === 'text')?.text ?? '';
  try {
    return extractJson(text);
  } catch {
    return [];
  }
}
