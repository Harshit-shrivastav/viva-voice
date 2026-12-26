import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, extname, normalize } from 'node:path';
import { createSession, askQuestion, gradeAnswer, health } from './lib/engine.mjs';
import * as viva from './lib/session.mjs';
import * as store from './lib/store.mjs';

// Passenger (serv00) passes a socket path in PORT; keep it a string.
const PORT = process.env.PORT || 3000;
const PUBLIC = fileURLToPath(new URL('./public', import.meta.url));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.map': 'application/json', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const MAX_BODY = 12 * 1024 * 1024;

function send(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Error('payload too large');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

// The device token: sent as a header, or as a query parameter for GETs.
function callerToken(req, url) {
  return req.headers['x-viva-token'] || url.searchParams.get('token') || '';
}

// Everything a returning student should see: past sessions, the trend, and the ideas they keep missing.
function historyPayload(studentId) {
  const sessions = store.historyFor(studentId);
  const trend = sessions.filter((s) => s.score != null).map((s) => ({ id: s.id, score: s.score, createdAt: s.createdAt, subject: s.subject }));
  return {
    sessions: sessions.slice(-10).reverse(),
    trend,
    stats: store.weakTopicStats(studentId),
    weakTopics: store.weakTopicsFor(studentId)
  };
}

async function serveStatic(res, pathname) {
  const rel = normalize(pathname === '/' ? '/index.html' : pathname).replace(/^(\.\.[/\\])+/, '');
  const file = join(PUBLIC, rel);
  if (!file.startsWith(PUBLIC)) { res.writeHead(403).end('forbidden'); return; }
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('not found');
  }
}

export const app = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (req.method === 'GET' && url.pathname === '/api/health') return send(res, 200, await health());
    if (req.method === 'GET' && url.pathname.startsWith('/r/')) {
      const record = store.getReport(decodeURIComponent(url.pathname.slice(3)));
      if (!record) { res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' }).end('<p>No report card at this link.'); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(store.renderReportPage(record));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/v2/history') {
      const studentId = url.searchParams.get('studentId') || '';
      if (!store.checkToken(studentId, callerToken(req, url))) return send(res, 401, { error: 'unauthorized' });
      return send(res, 200, historyPayload(studentId));
    }
    if (req.method === 'GET' && url.pathname === '/api/v2/last-material') {
      const studentId = url.searchParams.get('studentId') || '';
      if (!store.checkToken(studentId, callerToken(req, url))) return send(res, 401, { error: 'unauthorized' });
      return send(res, 200, store.lastMaterial(studentId) || {});
    }
    if (req.method === 'POST') {
      const body = await readBody(req);
      if (url.pathname === '/api/session') {
        const text = String(body.text || '').slice(0, 200000);
        const session = createSession(text);
        if (!session.passages.length) return send(res, 400, { error: 'no_passages', message: 'Paste at least a paragraph of notes.' });
        return send(res, 200, { sessionId: session.id, passages: session.passages.length });
      }
      if (url.pathname === '/api/question') {
        const out = await askQuestion(body.sessionId, { language: body.language });
        return send(res, 200, out);
      }
      if (url.pathname === '/api/answer') {
        const out = await gradeAnswer(body.sessionId, body);
        return send(res, 200, out);
      }
      // A viva session: several questions, adaptive, marks with evidence, report card.
      if (url.pathname === '/api/v2/session') {
        const text = String(body.text || '').slice(0, 90000);
        const claimed = body.studentId && store.checkToken(body.studentId, body.studentToken || callerToken(req, url));
        const session = viva.createSession(text, {
          questionCount: body.questionCount,
          language: body.language,
          subject: body.subject,
          studentId: claimed ? body.studentId : '',
          weakTopics: body.weakTopics
        });
        if (!session.passages.length) return send(res, 400, { error: 'no_passages', message: 'Paste at least a paragraph of notes.' });
        return send(res, 200, { sessionId: session.id, passages: session.passages.length, total: session.questionCount });
      }
      if (url.pathname === '/api/v2/next') {
        return send(res, 200, await viva.nextQuestion(body.sessionId, { useFollowUp: Boolean(body.useFollowUp) }));
      }
      if (url.pathname === '/api/v2/transcribe') {
        // The examiner writes down what it heard before it marks, so the student can fix a misheard word.
        return send(res, 200, await viva.transcribeOnly(body));
      }
      if (url.pathname === '/api/v2/answer') {
        return send(res, 200, await viva.answer(body.sessionId, body));
      }
      if (url.pathname === '/api/v2/appeal') {
        try {
          return send(res, 200, await viva.appeal(body.sessionId, { turnIndex: body.turnIndex, text: body.text }));
        } catch (e) {
          // A bad session or turn is the caller's mistake, not a server fault.
          return send(res, 400, { error: 'bad_appeal', message: String(e?.message || e) });
        }
      }
      if (url.pathname === '/api/v2/report') {
        const report = await viva.report(body.sessionId);
        // Keep it on disk so the card can be shared and the next viva can start where this one hurt.
        try {
          const meta = viva.sessionMeta(body.sessionId) || {};
          store.saveReport({
            id: body.sessionId,
            studentId: meta.studentId || body.studentId,
            subject: meta.subject,
            language: meta.language,
            material: meta.material,
            report,
            turns: report.turns
          });
          report.shareUrl = '/r/' + encodeURIComponent(body.sessionId);
        } catch (e) {
          report.shareError = String(e?.message || e);
        }
        return send(res, 200, report);
      }
      if (url.pathname === '/api/v2/history') {
        const studentId = body.studentId || '';
        if (!store.checkToken(studentId, body.studentToken || callerToken(req, url))) {
          return send(res, 401, { error: 'unauthorized', message: 'This device is not recognised for that student id.' });
        }
        return send(res, 200, historyPayload(studentId));
      }
      return send(res, 404, { error: 'not_found' });
    }
    return serveStatic(res, url.pathname);
  } catch (e) {
    return send(res, 500, { error: 'server_error', message: String(e?.message || e) });
  }
});

if (process.env.NODE_ENV !== 'test') {
  app.listen(PORT, () => console.log(`viva-voice listening on http://localhost:${PORT}`));
}
