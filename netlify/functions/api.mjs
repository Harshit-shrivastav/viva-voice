// Netlify Function wrapper: the same engine, served at /api/* on a static host.
import { createSession, askQuestion, gradeAnswer, health } from '../../lib/engine.mjs';

const json = (status, payload) =>
  new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export default async (req) => {
  const url = new URL(req.url);
  const route = url.pathname.replace(/^\/api/, '') || '/';
  try {
    if (req.method === 'GET' && route === '/health') return json(200, await health());
    if (req.method !== 'POST') return json(404, { error: 'not_found' });
    const body = await req.json().catch(() => ({}));
    if (route === '/session') {
      const text = String(body.text || '').slice(0, 200000);
      const session = createSession(text);
      if (!session.passages.length) return json(400, { error: 'no_passages', message: 'Paste at least a paragraph of notes.' });
      return json(200, { sessionId: session.id, passages: session.passages.length });
    }
    if (route === '/question') return json(200, await askQuestion(body.sessionId, { language: body.language }));
    if (route === '/answer') return json(200, await gradeAnswer(body.sessionId, body));
    return json(404, { error: 'not_found' });
  } catch (e) {
    return json(500, { error: 'server_error', message: String(e?.message || e) });
  }
};

export const config = { path: '/api/*' };
