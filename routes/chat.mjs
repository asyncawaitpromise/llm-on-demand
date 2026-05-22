import { Router } from 'express';
import crypto from 'crypto';
import db from '../db.mjs';
import { requireAuth } from '../middlewares/requireAuth.mjs';

const router = Router();

const HISTORY_LIMIT = 40;

router.get('/messages', requireAuth, (req, res) => {
  const messages = db.prepare(
    `SELECT id, role, content, created_at FROM chat_messages
     WHERE user_id = ? ORDER BY created_at ASC LIMIT 200`
  ).all(req.user.id);
  res.json({ messages });
});

router.delete('/history', requireAuth, (req, res) => {
  db.prepare('DELETE FROM chat_messages WHERE user_id = ?').run(req.user.id);
  res.json({ success: true });
});

router.post('/send', requireAuth, async (req, res) => {
  const { message } = req.body;
  if (!message?.trim()) return res.status(400).json({ error: 'Message required' });

  const pod = db.prepare(
    `SELECT * FROM pod_state WHERE status = 'running' ORDER BY started_at DESC LIMIT 1`
  ).get();
  if (!pod) return res.status(503).json({ error: 'Pod not running. Start the pod first.' });

  // Save user message
  db.prepare(
    'INSERT INTO chat_messages (id, user_id, role, content) VALUES (?, ?, ?, ?)'
  ).run(crypto.randomUUID(), req.user.id, 'user', message.trim());

  // Build history for context
  const history = db.prepare(
    `SELECT role, content FROM chat_messages
     WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`
  ).all(req.user.id, HISTORY_LIMIT).reverse();

  // Stream response as SSE
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const send = (event, data) =>
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

  let aborted = false;
  const controller = new AbortController();
  req.on('close', () => { aborted = true; controller.abort(); });

  try {
    const ollamaRes = await fetch(`${pod.endpoint_url}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: pod.model,
        messages: history.map((m) => ({ role: m.role, content: m.content })),
        stream: true,
      }),
      signal: controller.signal,
    });

    if (!ollamaRes.ok) {
      send('error', { message: `Ollama error: ${ollamaRes.status}` });
      return res.end();
    }

    let fullContent = '';
    const decoder = new TextDecoder();

    for await (const chunk of ollamaRes.body) {
      if (aborted) break;
      const text = decoder.decode(chunk, { stream: true });
      for (const line of text.split('\n')) {
        if (!line.trim()) continue;
        try {
          const parsed = JSON.parse(line);
          const token = parsed.message?.content;
          if (token) {
            fullContent += token;
            send('chunk', { content: token });
          }
        } catch {
          // skip malformed line
        }
      }
    }

    if (!aborted && fullContent) {
      db.prepare(
        'INSERT INTO chat_messages (id, user_id, role, content) VALUES (?, ?, ?, ?)'
      ).run(crypto.randomUUID(), req.user.id, 'assistant', fullContent);
      send('done', {});
    }
  } catch (err) {
    if (!aborted) send('error', { message: err.message });
  }

  res.end();
});

export default router;
