export interface StateChanges {
  summary: string;
  charactersInvolved: string[];
  informationRevealed: string[];
  locationChanges: string[];
  plotTriggersCreated: string[];
}

export interface SceneBeat {
  id: string; // e.g. "ch01-s2"
  chapterId: number;
  sceneIndex: number;
  location: string;
  characters: string[];
  beat: string;
}

export interface Scene {
  id: string;
  chapterId: number;
  sceneIndex: number;
  beat: string;
  wordCount: number;
  stateChanges: StateChanges;
  createdAt: string;
}

export interface LedgerEntry {
  sceneId: string;
  chapterId: number;
  chapterTitle: string;
  timestamp: string;
  changes: StateChanges;
}

export interface Chapter {
  id: number;
  title: string;
  content: string;
  wordCount: number;
  createdAt: string;
  summary: string;
  scenes: Scene[];
}

export interface Question {
  id: string;
  question: string;
  context: string;
  status: 'pending' | 'answered' | 'skipped';
  answer?: string;
  answeredAt?: string;
  createdAt: string;
  critical: boolean;
}

export interface OutlineChapter {
  id: number;
  part: string;
  title: string;
  summary: string;
  keyEvents: string[];
  characters: string[];
  scientificConcepts: string[];
  targetWordCount: number;
}

export interface LogEntry {
  timestamp: string;
  level: 'info' | 'warning' | 'error';
  message: string;
}

export interface BookState {
  title: string;
  status: 'idle' | 'writing' | 'paused' | 'complete';
  currentChapterIndex: number;
  totalWordCount: number;
  chapters: Chapter[];
  questions: Question[];
  log: LogEntry[];
  lastUpdated: string;
  currentChapterBuffer?: string;
}

export interface SseEvent {
  event: string;
  data: unknown;
}
