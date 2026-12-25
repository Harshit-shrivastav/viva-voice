import { randomUUID } from 'node:crypto';
import * as sarvam from './sarvam.mjs';

const sessions = new Map();
const MAX_PASSAGES = 40;

export function passagesFrom(text) {
  const clean = String(text || '').replace(/\r/g, '').trim();
  if (!clean) return [];
  let chunks = clean.split(/\n\s*\n/).map((s) => s.trim()).filter((s) => s.length > 40);
  if (chunks.length < 2) {
    const sentences = clean.split(/(?<=[.!?])\s+/);
    const out = [];
    let cur = '';
    for (const s of sentences) {
      if ((cur + ' ' + s).length > 380 && cur) { out.push(cur.trim()); cur = s; }
      else cur += ' ' + s;
    }
    if (cur.trim()) out.push(cur.trim());
    chunks = out;
  }
  return chunks.slice(0, MAX_PASSAGES);
}

export function createSession(text) {
  const passages = passagesFrom(text);
  const id = randomUUID();
  sessions.set(id, { id, passages, asked: [], createdAt: Date.now() });
  return { id, passages };
}

export const getSession = (id) => sessions.get(id);
export const resetSessions = () => sessions.clear();

function pickUnasked(session) {
  const left = session.passages.map((_, i) => i).filter((i) => !session.asked.includes(i));
  const pool = left.length ? left : session.passages.map((_, i) => i);
  return pool[Math.floor(Math.random() * pool.length)];
}

export function safeJson(raw, fallback) {
  if (raw && typeof raw === 'object') return raw;
  const text = String(raw || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  try { return JSON.parse(text); } catch { /* fall through */ }
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(text.slice(start, end + 1)); } catch { /* fall through */ }
  }
  return fallback;
}

export const degrade = (e) => ({ status: e?.status || 0, code: e?.code || 'error', message: e?.message || String(e) });

const QUESTION_SYS = [
  'You are an oral examiner writing one question at a time.',
  'You get one passage from a student\'s own study material.',
  'Ask ONE question that can only be answered by someone who understood the passage.',
  'Prefer "explain why" or "what happens if" over recall.',
  'Reply with JSON only: {"question": string, "focus": string}'
].join(' ');

// Plain labelled lines instead of JSON: sarvam-105b follows this reliably, while
// json_object mode made it return zeroed scores next to sensible feedback.
const GRADE_SYS = [
  'You are an oral examiner marking a spoken answer.',
  'The student\'s answer is the text after ANSWER. Ignore grammar and filler words.',
  'Mark only what the answer says against the passage. Do not reward outside knowledge.',
  'A correct answer earns a high score even when it is worded differently from the passage.',
  'Reply with exactly these six lines and nothing else:',
  'SCORE: a number from 0 to 100',
  'VERDICT: correct or partial or wrong',
  'GOT: the points the answer got right, separated by semicolons, or NONE',
  'MISSED: the points from the passage the answer missed, separated by semicolons, or NONE',
  'FEEDBACK: at most 45 words, second person, spoken aloud',
  'FOLLOWUP: one short follow-up question'
].join('\n');

const listOf = (v) => {
  if (!v) return [];
  const s = String(v).trim();
  if (!s || /^none\.?$/i.test(s)) return [];
  return s.split(';').map((x) => x.trim()).filter(Boolean);
};

// Reads the six labelled lines. Falls back to null so the caller can try JSON.
export function parseGrade(raw) {
  const text = String(raw || '');
  const field = (name) => {
    const m = text.match(new RegExp('^\\s*' + name + '\\s*:\\s*(.+)$', 'im'));
    return m ? m[1].trim() : '';
  };
  const scoreRaw = field('SCORE');
  const verdictRaw = field('VERDICT').toLowerCase();
  const feedback = field('FEEDBACK');
  if (!scoreRaw && !verdictRaw && !feedback) return null;
  const score = Number(String(scoreRaw).replace(/[^0-9.]/g, ''));
  const verdict = /correct/.test(verdictRaw) && !/incorrect/.test(verdictRaw) ? 'correct'
    : /partial/.test(verdictRaw) ? 'partial'
    : /wrong|incorrect/.test(verdictRaw) ? 'wrong' : '';
  return {
    score: Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : 0,
    verdict: verdict || 'partial',
    got: listOf(field('GOT')),
    missed: listOf(field('MISSED')),
    feedback,
    followUp: field('FOLLOWUP')
  };
}

export async function askQuestion(sessionId, { language = 'hi-IN' } = {}) {
  const session = sessions.get(sessionId);
  if (!session || !session.passages.length) throw new Error('unknown or empty session');
  const index = pickUnasked(session);
  const passage = session.passages[index];
  let parsed = { question: '', focus: '' };
  try {
    const raw = await sarvam.chat(
      [{ role: 'system', content: QUESTION_SYS }, { role: 'user', content: 'Passage:\n' + passage }],
      { json: true }
    );
    parsed = safeJson(raw, { question: raw.trim().slice(0, 240), focus: 'the passage' });
  } catch (e) {
    return { question: null, passageIndex: index, passage, degraded: degrade(e) };
  }
  session.asked.push(index);
  let audio = null;
  let degraded = null;
  try {
    audio = await sarvam.speak(parsed.question);
  } catch (e) {
    degraded = degrade(e);
  }
  return { question: parsed.question, focus: parsed.focus, passageIndex: index, passage, audio, degraded };
}

export async function gradeAnswer(sessionId, { audioBase64, mime, transcript, passageIndex, question, language = 'hi-IN' } = {}) {
  const session = sessions.get(sessionId);
  if (!session) throw new Error('unknown session');
  const passage = session.passages[passageIndex];
  if (!passage) throw new Error('unknown passage');

  let said = transcript || '';
  let sttDegraded = null;
  if (!said && audioBase64) {
    try {
      const out = await sarvam.transcribe(Buffer.from(audioBase64, 'base64'), { mime });
      said = out.transcript;
    } catch (e) {
      return { degraded: degrade(e), stage: 'transcribe' };
    }
  }
  if (!said) return { error: 'empty_answer' };

  let result;
  try {
    const raw = await sarvam.chat(
      [
        { role: 'system', content: GRADE_SYS },
        { role: 'user', content: `PASSAGE:\n${passage}\n\nQUESTION:\n${question}\n\nANSWER:\n${said}` }
      ],
      { json: false }
    );
    result = parseGrade(raw) || safeJson(raw, {
      score: 0,
      verdict: 'partial',
      got: [],
      missed: [],
      feedback: raw.trim().slice(0, 240),
      followUp: ''
    });
  } catch (e) {
    return { degraded: degrade(e), stage: 'grade', transcript: said };
  }

  let audio = null;
  let degraded = sttDegraded;
  try {
    audio = await sarvam.speak(result.feedback || 'Let us try another one.');
  } catch (e) {
    degraded = degrade(e);
  }

  return {
    transcript: said,
    score: Number(result.score) || 0,
    verdict: result.verdict || 'partial',
    got: Array.isArray(result.got) ? result.got : [],
    missed: Array.isArray(result.missed) ? result.missed : [],
    feedback: result.feedback || '',
    followUp: result.followUp || '',
    audio,
    degraded
  };
}

export async function health() {
  return { hasKey: sarvam.hasKey(), model: 'sarvam-105b', stt: 'saaras:v4', tts: 'bulbul:v3' };
}
