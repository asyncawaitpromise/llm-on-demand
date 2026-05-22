import { Router } from 'express';
import crypto from 'crypto';
import db from '../db.mjs';
import { requireAuth } from '../middlewares/requireAuth.mjs';
import appEvents from '../events.mjs';

const router = Router();

const RUNPOD_GQL = 'https://api.runpod.io/graphql';

async function gql(query) {
  const res = await fetch(`${RUNPOD_GQL}?api_key=${process.env.RUNPOD_API_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const json = await res.json();
  if (json.errors) throw new Error(json.errors[0].message);
  return json.data;
}

function broadcastPodStatus(pod) {
  appEvents.emit('pod:status', pod);
}

router.get('/status', requireAuth, (_req, res) => {
  const pod = db.prepare(
    `SELECT * FROM pod_state ORDER BY started_at DESC LIMIT 1`
  ).get();
  res.json({ pod: pod || null });
});

router.post('/start', requireAuth, async (_req, res) => {
  const active = db.prepare(
    `SELECT * FROM pod_state WHERE status IN ('starting','pulling','running') ORDER BY started_at DESC LIMIT 1`
  ).get();
  if (active) return res.json({ pod: active });

  const model = process.env.OLLAMA_MODEL || 'gemma3:27b';
  const gpuType = process.env.RUNPOD_GPU_TYPE_ID || 'NVIDIA GeForce RTX 3090';

  const data = await gql(`
    mutation {
      podFindAndDeployOnDemand(input: {
        cloudType: COMMUNITY
        gpuCount: 1
        volumeInGb: 0
        containerDiskInGb: 30
        minVcpuCount: 2
        minMemoryInGb: 15
        gpuTypeId: "${gpuType}"
        name: "llm-on-demand"
        imageName: "ollama/ollama:latest"
        ports: "11434/http"
        env: [{ key: "OLLAMA_HOST", value: "0.0.0.0" }]
      }) {
        id
        desiredStatus
      }
    }
  `);

  const podId = data.podFindAndDeployOnDemand.id;
  const endpointUrl = `https://${podId}-11434.proxy.runpod.net`;
  const id = crypto.randomUUID();

  db.prepare(
    `INSERT INTO pod_state (id, pod_id, endpoint_url, status, model) VALUES (?, ?, ?, 'starting', ?)`
  ).run(id, podId, endpointUrl, model);

  const pod = db.prepare('SELECT * FROM pod_state WHERE id = ?').get(id);
  broadcastPodStatus(pod);
  res.json({ pod });

  // Background: wait for Ollama, pull model
  pollAndPrepare(id, podId, endpointUrl, model).catch(console.error);
});

router.post('/stop', requireAuth, async (_req, res) => {
  const pod = db.prepare(
    `SELECT * FROM pod_state WHERE status IN ('starting','pulling','running') ORDER BY started_at DESC LIMIT 1`
  ).get();
  if (!pod) return res.status(404).json({ error: 'No active pod' });

  await gql(`mutation { podTerminate(input: { podId: "${pod.pod_id}" }) }`);

  db.prepare(
    `UPDATE pod_state SET status = 'stopped', stopped_at = datetime('now') WHERE id = ?`
  ).run(pod.id);

  const updated = db.prepare('SELECT * FROM pod_state WHERE id = ?').get(pod.id);
  broadcastPodStatus(updated);
  res.json({ success: true, pod: updated });
});

async function pollAndPrepare(stateId, _podId, endpointUrl, model) {
  const setStatus = (status) => {
    db.prepare(`UPDATE pod_state SET status = ? WHERE id = ?`).run(status, stateId);
    const pod = db.prepare('SELECT * FROM pod_state WHERE id = ?').get(stateId);
    broadcastPodStatus(pod);
  };

  // Poll until Ollama HTTP is reachable
  for (let i = 0; i < 72; i++) {
    await sleep(10_000);
    try {
      const r = await fetch(`${endpointUrl}/api/tags`, {
        signal: AbortSignal.timeout(5_000),
      });
      if (r.ok) break;
    } catch {
      // not ready yet
    }
    if (i === 71) return setStatus('error');
  }

  setStatus('pulling');

  // Pull model — stream and discard so the connection stays alive
  const pullRes = await fetch(`${endpointUrl}/api/pull`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: model, stream: true }),
  });
  // Consume response body so Node doesn't leave the socket open
  for await (const _ of pullRes.body) { /* drain */ }

  setStatus('running');
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export default router;
