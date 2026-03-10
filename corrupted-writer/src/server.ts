import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  getState,
  addSseClient,
  answerQuestion,
  skipQuestion,
  setStatus,
} from './state.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function startServer(port: number): Promise<void> {
  return new Promise((resolve) => {
    const app = express();
    app.use(express.json());
    app.use(express.static(path.join(__dirname, '..', 'public')));

    // ── State snapshot ────────────────────────────────────────────────────────
    app.get('/api/state', (_req, res) => {
      const { currentChapterBuffer: _buf, ...safe } = getState();
      res.json(safe);
    });

    // ── Chapter content ───────────────────────────────────────────────────────
    app.get('/api/chapters/:id', (req, res) => {
      const id = parseInt(req.params.id, 10);
      const chapter = getState().chapters.find((c) => c.id === id);
      if (!chapter) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      res.json(chapter);
    });

    // ── SSE stream ────────────────────────────────────────────────────────────
    app.get('/api/events', (req, res) => {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();

      // Send full state immediately on connect
      const { currentChapterBuffer: _buf, ...safeState } = getState();
      res.write(`event: init\ndata: ${JSON.stringify(safeState)}\n\n`);

      // If a chapter is currently streaming, send the buffer so far
      const buf = getState().currentChapterBuffer;
      if (buf) {
        res.write(`event: delta\ndata: ${JSON.stringify({ delta: buf })}\n\n`);
      }

      const send = (event: string, data: unknown) => {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      const unsubscribe = addSseClient(send);
      req.on('close', unsubscribe);
    });

    // ── Question answers ──────────────────────────────────────────────────────
    app.post('/api/questions/:id/answer', async (req, res) => {
      const { answer } = req.body as { answer?: string };
      if (!answer?.trim()) {
        res.status(400).json({ error: 'answer required' });
        return;
      }
      await answerQuestion(req.params.id, answer.trim());
      res.json({ ok: true });
    });

    app.post('/api/questions/:id/skip', async (req, res) => {
      await skipQuestion(req.params.id);
      res.json({ ok: true });
    });

    // ── Writing control ───────────────────────────────────────────────────────
    app.post('/api/control/pause', async (_req, res) => {
      await setStatus('paused');
      res.json({ ok: true });
    });

    app.post('/api/control/resume', async (_req, res) => {
      await setStatus('writing');
      res.json({ ok: true });
    });

    app.listen(port, () => {
      console.log(`Dashboard → http://localhost:${port}`);
      resolve();
    });
  });
}
