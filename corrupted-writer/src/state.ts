import fs from 'fs/promises';
import path from 'path';
import type { BookState, Chapter, Question, LogEntry } from './types.js';

const STATE_FILE = path.join(process.cwd(), 'book-state.json');

let state: BookState = {
  title: 'Corrupted',
  status: 'idle',
  currentChapterIndex: 0,
  totalWordCount: 0,
  chapters: [],
  questions: [],
  log: [],
  lastUpdated: new Date().toISOString(),
};

type SseClient = (event: string, data: unknown) => void;
const sseClients = new Set<SseClient>();

export function addSseClient(send: SseClient): () => void {
  sseClients.add(send);
  return () => sseClients.delete(send);
}

export function broadcast(event: string, data: unknown): void {
  for (const send of sseClients) {
    try {
      send(event, data);
    } catch {
      sseClients.delete(send);
    }
  }
}

export async function loadState(): Promise<void> {
  try {
    const raw = await fs.readFile(STATE_FILE, 'utf-8');
    state = JSON.parse(raw);
  } catch {
    // fresh state — defaults above apply
  }
}

export async function saveState(): Promise<void> {
  state.lastUpdated = new Date().toISOString();
  const { currentChapterBuffer: _buf, ...toSave } = state;
  await fs.writeFile(STATE_FILE, JSON.stringify(toSave, null, 2));
}

export function getState(): BookState {
  return state;
}

export async function setStatus(status: BookState['status']): Promise<void> {
  state.status = status;
  broadcast('status', { status });
  await saveState();
}

export function streamDelta(delta: string): void {
  state.currentChapterBuffer = (state.currentChapterBuffer ?? '') + delta;
  broadcast('delta', { delta });
}

export function clearStreamBuffer(): void {
  delete state.currentChapterBuffer;
}

export function setCurrentScene(info: { chapterId: number; sceneIndex: number; beat: string }): void {
  broadcast('scene_start', info);
}

export async function addChapter(chapter: Chapter): Promise<void> {
  state.chapters.push(chapter);
  state.currentChapterIndex = chapter.id;
  state.totalWordCount += chapter.wordCount;
  clearStreamBuffer();
  broadcast('chapter', {
    id: chapter.id,
    title: chapter.title,
    wordCount: chapter.wordCount,
    summary: chapter.summary,
  });
  await saveState();
}

export async function addQuestion(question: Question): Promise<void> {
  state.questions.push(question);
  broadcast('question', { question });
  await saveState();
}

export async function answerQuestion(id: string, answer: string): Promise<void> {
  const q = state.questions.find((q) => q.id === id);
  if (!q) return;
  q.answer = answer;
  q.status = 'answered';
  q.answeredAt = new Date().toISOString();
  broadcast('question_answered', { id, answer });
  await saveState();
}

export async function skipQuestion(id: string): Promise<void> {
  const q = state.questions.find((q) => q.id === id);
  if (!q) return;
  q.status = 'skipped';
  broadcast('question_skipped', { id });
  await saveState();
}

export async function addLog(level: LogEntry['level'], message: string): Promise<void> {
  const entry: LogEntry = { timestamp: new Date().toISOString(), level, message };
  state.log.push(entry);
  if (state.log.length > 300) state.log = state.log.slice(-300);
  broadcast('log', { entry });
  await saveState();
}

export function hasCriticalPendingQuestions(): boolean {
  return state.questions.some((q) => q.status === 'pending' && q.critical);
}
