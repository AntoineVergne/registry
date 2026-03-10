import fs from 'fs/promises';
import path from 'path';
import type { LedgerEntry } from './types.js';

const LEDGER_FILE = path.join(process.cwd(), 'story-ledger.json');

let ledger: LedgerEntry[] = [];

export async function loadLedger(): Promise<void> {
  try {
    const raw = await fs.readFile(LEDGER_FILE, 'utf-8');
    ledger = JSON.parse(raw);
  } catch {
    ledger = [];
  }
}

export async function saveLedger(): Promise<void> {
  await fs.writeFile(LEDGER_FILE, JSON.stringify(ledger, null, 2));
}

export function getLedger(): LedgerEntry[] {
  return ledger;
}

export async function addLedgerEntry(entry: LedgerEntry): Promise<void> {
  ledger.push(entry);
  await saveLedger();
}

/**
 * Returns the last n entries as a concise text block suitable for Claude context.
 * Keeps the token cost low while giving agents enough state to work with.
 */
export function formatLedgerContext(n = 12): string {
  const recent = ledger.slice(-n);
  if (recent.length === 0) return 'No scenes written yet. This is the opening of the novel.';

  return recent
    .map((e) => {
      const c = e.changes;
      const lines: string[] = [`[${e.sceneId} — ${e.chapterTitle}] ${c.summary}`];
      if (c.informationRevealed.length)
        lines.push(`  Revealed: ${c.informationRevealed.join('; ')}`);
      if (c.plotTriggersCreated.length)
        lines.push(`  Plot triggers: ${c.plotTriggersCreated.join('; ')}`);
      if (c.locationChanges.length)
        lines.push(`  Locations: ${c.locationChanges.join('; ')}`);
      return lines.join('\n');
    })
    .join('\n\n');
}
