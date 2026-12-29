// A viva session: several questions, adaptive follow-ups, marks with evidence,
// and a report card at the end. Kept separate from engine.mjs so the page that
// already works stays working while this is proven.
import { randomUUID } from 'node:crypto';
import * as sarvam from './sarvam.mjs';
import { passagesFrom, degrade } from './engine.mjs';

const sessions = new Map();
export const resetSessions = () => sessions.clear();
export const getSession = (id) => sessions.get(id);

export const DEFAULT_QUESTIONS = 6;
export const MIN_QUESTIONS = 3;
export const MAX_QUESTIONS = 8;

// ---------------------------------------------------------------- parsing

export const splitList = (raw) => {
  const s = String(raw || '').trim();
  if (!s || /^none\.?$/i.test(s)) return [];
  return s.split(';').map((x) => x.trim()).filter(Boolean);
};

// "point || evidence" pairs. Evidence is optional, so a plain point still works.
export const parsePairs = (raw) => splitList(raw).map((item) => {
  const [point, evidence] = item.split('||').map((x) => x.trim());
  return { point, evidence: evidence || '' };
});

const field = (text, name) => {
  const m = String(text || '').match(new RegExp('^\\s*' + name + '\\s*:\\s*(.+)$', 'im'));
  return m ? m[1].trim() : '';
};

const clampScore = (raw) => {
  const m = String(raw).match(/-?\d+(\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, Math.round(n)));
};

const isNone = (v) => typeof v === 'string' && /^(none|n\/a|nothing|nil)$/i.test(v.trim());

// The marking prompt allows NONE in a list. When the model writes "Missing: NONE", that is
// an empty list, not a missing point.
const dropNone = (pairs) => (pairs || []).filter((p) => !isNone(p && p.point) && !isNone(p && p.what) && !isNone(p && p.evidence));

export function parseMark(raw) {
  const text = String(raw || '');
  const score = clampScore(field(text, 'SCORE'));
  const feedback = field(text, 'FEEDBACK');
  if (score === null && !feedback) return null;
  const v = field(text, 'VERDICT').toLowerCase();
  const verdict = /correct/.test(v) && !/incorrect/.test(v) ? 'correct'
    : /partial/.test(v) ? 'partial'
      : /wrong|incorrect/.test(v) ? 'wrong' : 'partial';
  return {
    score: score === null ? 0 : score,
    verdict,
    got: dropNone(parsePairs(field(text, 'GOT'))),
    missed: dropNone(parsePairs(field(text, 'MISSED'))),
    feedback,
    followUp: field(text, 'FOLLOWUP'),
    topic: field(text, 'TOPIC')
  };
}

export function parseQuestion(raw) {
  const question = field(raw, 'QUESTION') || String(raw || '').trim().split('\n')[0];
  return {
    question: question.trim(),
    topic: field(raw, 'TOPIC') || 'the passage',
    challenge: /^\s*yes/i.test(field(raw, 'CHALLENGE'))
  };
}

export const parseContradiction = (raw) => ({
  yes: /^\s*yes/i.test(field(raw, 'CONTRADICTION')),
  earlier: field(raw, 'EARLIER'),
  latest: field(raw, 'LATEST'),
  settle: field(raw, 'SETTLE')
});

export const parseAppeal = (raw) => ({
  conceded: /^\s*yes/i.test(field(raw, 'CONCEDED')),
  score: clampScore(field(raw, 'SCORE')),
  quote: field(raw, 'QUOTE'),
  reason: field(raw, 'REASON')
});

export function parseReport(raw) {
  const text = String(raw || '');
  return {
    solid: splitList(field(text, 'SOLID')),
    shaky: splitList(field(text, 'SHAKY')),
    weakest: [field(text, 'WEAK1'), field(text, 'WEAK2')].filter(Boolean),
    reviseFirst: field(text, 'REVISE'),
    summary: field(text, 'SUMMARY')
  };
}

// ---------------------------------------------------------------- language

export const LANGUAGES = ['en', 'hi', 'hinglish'];

const STYLE = {
  en: 'English',
  hi: 'Hindi, in Devanagari script',
  hinglish: 'Hinglish: Hindi sentence structure in Latin script, keeping technical terms in English'
};

export const styleFor = (language) => STYLE[LANGUAGES.includes(language) ? language : 'en'];

const withLanguage = (lines, language) => [...lines, 'Write everything the student reads in ' + styleFor(language) + '.'].join('\n');

// ---------------------------------------------------------------- prompts

const QUESTION_SYS = [
  'You are an oral examiner running a viva, one question at a time.',
  'You get one passage from the student\'s own study material, and sometimes the idea they just failed.',
  'Ask ONE question that can only be answered by someone who understood the passage.',
  'Prefer "explain why" or "what happens if" over recall.',
  'Ask about one thing only. Never a two-part question.',
  'If the question tests an idea already named in the topics list, reuse that exact label.',
  'You also see the student\'s earlier answers in this viva. If the latest answer contradicts one of them, your next question must quote both statements word for word and ask which one is right. Do not do this for a mere change of wording or extra detail: only for two statements that cannot both be true.',
  'Reply with exactly three lines:',
  'QUESTION: the question',
  'TOPIC: the idea it tests, two to four words',
  'CHALLENGE: yes if you are quoting a contradiction, otherwise no'
].join('\n');

const PRESS_SYS = [
  'You are an oral examiner running a viva.',
  'The student just answered badly on one idea. Ask a new question about that same idea from a different angle.',
  'Do not repeat the earlier question. Do not mention that they failed.',
  'Reply with exactly two lines:',
  'QUESTION: the question',
  'TOPIC: the idea it tests, two to four words'
].join('\n');

const MARK_SYS = [
  'You are an oral examiner marking a spoken answer.',
  'The answer is the text after ANSWER. It may be English, Hindi or a mix; judge the content and never the language or the grammar.',
  'Mark only what the answer says against the passage. Do not reward outside knowledge.',
  'A correct answer earns a high score even when it is worded differently from the passage.',
  'Give evidence for every mark: for each point the answer earned, quote the student\'s own words that earned it;',
  'for each point it lost, name what the passage says and what was missing, in the same terms.',
  'Reply with exactly these seven lines and nothing else:',
  'SCORE: a number from 0 to 100',
  'VERDICT: correct or partial or wrong',
  'GOT: point || the student\'s words; point || the student\'s words (or NONE)',
  'MISSED: point from the passage || what was missing (or NONE)',
  'FEEDBACK: at most 45 words, second person, spoken aloud',
  'FOLLOWUP: one short follow-up question',
  'TOPIC: the idea this answer was really about, two to four words'
].join('\n');

const APPEAL_SYS = [
  'You are an oral examiner who has just marked a spoken answer, and the student is disputing the mark.',
  'You get the passage, the question, the student\'s answer word for word, the mark you gave, and what the student says you missed.',
  'Decide honestly whether the answer already contained the point. Quote the student\'s exact words if it did.',
  'Do not concede because the student is unhappy. Concede only if the words are in the answer.',
  'Reply with exactly these four lines and nothing else:',
  'CONCEDED: yes or no',
  'SCORE: a number from 0 to 100 (the new mark if you concede, otherwise the mark you already gave)',
  'QUOTE: the student\'s exact words that earn the point, or the passage sentence they did not say',
  'REASON: one sentence, second person, spoken aloud'
].join('\n');

const CONTRADICT_SYS = [
  'You are an oral examiner checking one thing: does the student\'s latest answer contradict an earlier answer in the same viva?',
  'Two statements contradict only if they cannot both be true about the same thing. A change of wording, extra detail, or a narrower focus is not a contradiction.',
  'Quote the exact words from the earlier answer and from the latest answer. Do not paraphrase.',
  'Reply with exactly these lines and nothing else:',
  'CONTRADICTION: yes or no',
  'EARLIER: the exact words from the earlier answer (or NONE)',
  'LATEST: the exact words from the latest answer (or NONE)',
  'SETTLE: one short question, second person, that makes the student settle which is right'
].join('\n');

const REPORT_SYS = [
  'You are an oral examiner writing a short report card after a viva.',
  'You get every question, the answer and the mark.',
  'Be concrete and use the student\'s own material. No praise that is not earned.',
  'Reply with exactly these six lines and nothing else:',
  'SUMMARY: two sentences on how the viva went',
  'SOLID: idea; idea; idea (or NONE)',
  'SHAKY: idea; idea (or NONE)',
  'WEAK1: the weakest idea, two to four words, using one of the topic labels from the viva',
  'WEAK2: the second weakest idea, two to four words, using one of the topic labels from the viva',
  'REVISE: one thing to revise first, one sentence'
].join('\n');

// ---------------------------------------------------------------- session

const sentences = (p) => String(p).split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);

// A viva needs several passages to draw from. If the notes give fewer than the
// questions asked, split the long ones in half until there are enough.
export function ensurePassages(list, need) {
  let out = list.slice();
  for (let guard = 0; guard < 6 && out.length < need; guard += 1) {
    const next = [];
    for (const p of out) {
      const parts = sentences(p);
      if (parts.length > 1) {
        const mid = Math.ceil(parts.length / 2);
        next.push(parts.slice(0, mid).join(' '), parts.slice(mid).join(' '));
      } else {
        next.push(p);
      }
    }
    if (next.length === out.length) break;
    out = next;
  }
  return out;
}

const STOP = new Set(['the', 'this', 'that', 'with', 'from', 'into', 'about', 'what', 'when', 'which', 'their', 'there', 'they', 'them', 'then', 'than', 'have', 'does', 'your', 'answer', 'idea', 'passage']);
const words = (s) => new Set(String(s).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 3 && !STOP.has(w)));

// Keep one label per idea so the report card does not show the same idea three times
// under three different names.
export function canonicalTopic(label, existing) {
  if (!label) return label;
  const w = words(label);
  for (const e of existing) {
    const ew = words(e);
    for (const x of w) if (ew.has(x)) return e;
  }
  return label;
}

export function createSession(text, opts = {}) {
  const questionCount = Math.max(MIN_QUESTIONS, Math.min(MAX_QUESTIONS, Number(opts.questionCount) || DEFAULT_QUESTIONS));
  const passages = ensurePassages(passagesFrom(text), questionCount);
  const asked = [];
  const id = randomUUID();
  // Never ask more questions than there are passages to draw them from.
  const count = Math.max(1, Math.min(questionCount, passages.length));
  const session = {
    id,
    passages,
    asked,
    turns: [],
    questionCount: count,
    language: LANGUAGES.includes(opts.language) ? opts.language : 'en',
    subject: opts.subject || '',
    material: String(text || '').slice(0, 20000),
    studentId: opts.studentId || '',
    weakTopics: Array.isArray(opts.weakTopics) ? opts.weakTopics : [],
    createdAt: Date.now()
  };
  sessions.set(id, session);
  return session;
}

const pickUnasked = (session) => {
  const left = session.passages.map((_, i) => i).filter((i) => !session.asked.includes(i));
  const pool = left.length ? left : session.passages.map((_, i) => i);
  return pool[Math.floor(Math.random() * pool.length)];
};

const sameTopicCount = (session, topic) => session.turns.filter((t) => t.topic && topic && t.topic.toLowerCase() === topic.toLowerCase()).length;

export const progress = (session) => ({
  answered: session.turns.length,
  total: session.questionCount,
  done: session.turns.length >= session.questionCount
});

export async function nextQuestion(sessionId, { useFollowUp = false } = {}) {
  const session = sessions.get(sessionId);
  if (!session || !session.passages.length) throw new Error('unknown or empty session');
  if (session.turns.length >= session.questionCount) return { done: true, ...progress(session) };

  // The mark ends with a follow-up question. The student can answer it instead of only
  // reading it: the examiner presses on the exact gap it just named.
  const lastTurn = session.turns[session.turns.length - 1];
  if (useFollowUp && lastTurn && lastTurn.followUp && lastTurn.score != null && !lastTurn.followUpAsked) {
    lastTurn.followUpAsked = true;
    let audio = null;
    let degraded = null;
    try { audio = await sarvam.speak(lastTurn.followUp); } catch (e) { degraded = degrade(e); }
    return {
      question: lastTurn.followUp,
      topic: lastTurn.topic,
      followUpOf: lastTurn.index,
      pressing: true,
      passageIndex: lastTurn.passageIndex,
      passage: session.passages[lastTurn.passageIndex],
      audio,
      degraded,
      ...progress(session)
    };
  }

  const last = session.turns[session.turns.length - 1];
  const press = last && last.score < 60 && sameTopicCount(session, last.topic) < 2;
  const index = press && typeof last.passageIndex === 'number' ? last.passageIndex : pickUnasked(session);
  const passage = session.passages[index];

  // A real viva remembers. Before asking something new, check whether the student just
  // said the opposite of what they said earlier, and make them settle it.
  const answered = session.turns.filter((t) => t.transcript);
  let lastCheck = null;
  if (answered.length >= 2) {
    const pairs = answered.slice(-3).map((t) => `Q${t.index}: ${t.question}\nA${t.index}: ${t.transcript}`).join('\n\n');
    try {
      const raw = await sarvam.chat(
        [{ role: 'system', content: withLanguage(CONTRADICT_SYS.split('\n'), session.language) }, { role: 'user', content: pairs }],
        { temperature: 0.1 }
      );
      const c = parseContradiction(raw);
      lastCheck = c;
      if (c.yes && c.settle) {
        let audio = null;
        let degraded = null;
        try { audio = await sarvam.speak(c.settle); } catch (e) { degraded = degrade(e); }
        // Remember it, so the turn this produces can carry the two quotes onto the report card.
        session.pendingChallenge = { question: c.settle, earlier: c.earlier || '', latest: c.latest || '' };
        return {
          question: c.settle,
          topic: last.topic || 'what you said earlier',
          challenge: true,
          challengeEarlier: c.earlier,
          challengeLatest: c.latest,
          pressing: false,
          passageIndex: index,
          passage,
          audio,
          degraded,
          ...progress(session)
        };
      }
    } catch { /* a failed check must never block the next question */ }
  }

  const usedTopics = [...new Set(session.turns.map((x) => x.topic).filter(Boolean))].join('; ');
  const lang = session.language;
  // Earlier answers, so the examiner can notice when the student now says the opposite.
  const earlier = session.turns
    .filter((t) => t.transcript)
    .slice(-3)
    .map((t) => `Q${t.index}: ${t.question}\nA${t.index}: ${t.transcript}`)
    .join('\n\n');
  const messages = press
    ? [
      { role: 'system', content: withLanguage(PRESS_SYS.split('\n'), lang) },
      { role: 'user', content: `Passage:\n${passage}\n\nThe idea they failed: ${last.topic}\nWhat they missed: ${(last.missed || []).map((m) => m.point).join('; ') || 'the main point'}\nTheir earlier question was: ${last.question}` }
    ]
    : [
      { role: 'system', content: withLanguage(QUESTION_SYS.split('\n'), lang) },
      { role: 'user', content: `Passage:\n${passage}\n\nTopics already used in this viva: ${usedTopics || 'none yet'}\n\nEarlier answers in this viva:\n${earlier || 'none yet'}` }
    ];

  let parsed = { question: '', topic: 'the passage' };
  let raw = '';
  try {
    raw = await sarvam.chat(messages, { temperature: 0.4 });
    parsed = parseQuestion(raw);
  } catch (e) {
    return { question: null, passageIndex: index, passage, degraded: degrade(e), ...progress(session) };
  }

  parsed.topic = canonicalTopic(parsed.topic, [...new Set(session.turns.map((x) => x.topic).filter(Boolean))]);
  // The question prompt can raise the contradiction itself. Either way, the turn it produces
  // carries the two things the student said, so the report card can show what was caught.
  if (parsed.challenge) {
    const said = session.turns.filter((t) => t.transcript);
    session.pendingChallenge = {
      question: parsed.question,
      earlier: said.length > 1 ? said[0].transcript : '',
      latest: said.length ? said[said.length - 1].transcript : ''
    };
  }
  if (!session.asked.includes(index)) session.asked.push(index);
  let audio = null;
  let degraded = null;
  try {
    audio = await sarvam.speak(parsed.question);
  } catch (e) {
    degraded = degrade(e);
  }
  return {
    question: parsed.question,
    topic: parsed.topic,
    pressing: Boolean(press),
    challenge: Boolean(parsed.challenge),
    challengeCheck: lastCheck,
    passageIndex: index,
    passage,
    audio,
    degraded,
    ...progress(session)
  };
}

// An answer whose marking failed is still the student's work: keep it, marked as unmarked.
const recordUnmarked = (session, { passageIndex, question, topic, transcript, stage }) => {
  const last = session.turns[session.turns.length - 1];
  if (last && last.unmarked && last.transcript === transcript && last.question === question) return last;
  const lastAnswered = session.turns[session.turns.length - 1];
  const followUpTo = lastAnswered && lastAnswered.followUp && String(question).trim() === String(lastAnswered.followUp).trim()
    ? lastAnswered.index : null;
  const pending = session.pendingChallenge;
  const challenge = pending && String(question).trim() === String(pending.question).trim()
    ? { earlier: pending.earlier, latest: pending.latest } : null;
  if (challenge) session.pendingChallenge = null;
  const turn = {
    index: session.turns.length + 1,
    followUpTo,
    challenge,
    passageIndex,
    question,
    topic: topic || 'the passage',
    transcript,
    score: null,
    verdict: 'unmarked',
    got: [],
    missed: [],
    feedback: '',
    followUp: '',
    unmarked: true,
    unmarkedStage: stage || 'grade'
  };
  session.turns.push(turn);
  return turn;
};

export async function answer(sessionId, { audioBase64, mime, transcript, passageIndex, question, topic } = {}) {
  const session = sessions.get(sessionId);
  if (!session) throw new Error('unknown session');
  const passage = session.passages[passageIndex];
  if (!passage) throw new Error('unknown passage');

  let said = transcript || '';
  if (!said && audioBase64) {
    try {
      const out = await sarvam.transcribe(Buffer.from(audioBase64, 'base64'), { mime });
      said = out.transcript;
    } catch (e) {
      return { degraded: degrade(e), stage: 'transcribe' };
    }
  }
  if (!said) return { error: 'empty_answer' };

  let mark;
  try {
    const raw = await sarvam.chat(
      [
        { role: 'system', content: withLanguage(MARK_SYS.split('\n'), session.language) },
        { role: 'user', content: `PASSAGE:\n${passage}\n\nQUESTION:\n${question}\n\nANSWER:\n${said}` }
      ],
      { temperature: 0.2 }
    );
    mark = parseMark(raw);
    if (!mark) {
      recordUnmarked(session, { passageIndex, question, topic, transcript: said, stage: 'grade' });
      return { degraded: { status: 0, code: 'unparsed_mark', message: 'the marker did not return marks' }, stage: 'grade', transcript: said, answered: session.turns.length, kept: true };
    }
  } catch (e) {
    recordUnmarked(session, { passageIndex, question, topic, transcript: said, stage: 'grade' });
    return { degraded: degrade(e), stage: 'grade', transcript: said, answered: session.turns.length, kept: true };
  }

  // A retry of an answer that failed to mark replaces the unmarked record instead of piling up.
  const prev = session.turns[session.turns.length - 1];
  if (prev && prev.unmarked && prev.transcript === said && prev.question === question) session.turns.pop();

  // An answer that answers the follow-up just asked is labelled with the question it follows.
  const followUpTo = prev && prev.followUp && String(question).trim() === String(prev.followUp).trim()
    ? prev.index : null;
  const turn = {
    index: session.turns.length + 1,
    followUpTo,
    passageIndex,
    question,
    topic: topic || mark.topic || 'the passage',
    transcript: said,
    score: mark.score,
    verdict: mark.verdict,
    got: mark.got,
    missed: mark.missed,
    feedback: mark.feedback,
    followUp: mark.followUp
  };
  session.turns.push(turn);

  let feedbackAudio = null;
  let degraded = null;
  try {
    feedbackAudio = await sarvam.speak(mark.feedback || 'Let us try another one.');
  } catch (e) {
    degraded = degrade(e);
  }

  return {
    index: turn.index,
    transcript: said,
    score: mark.score,
    verdict: mark.verdict,
    got: mark.got,
    missed: mark.missed,
    feedback: mark.feedback,
    followUp: mark.followUp,
    topic: turn.topic,
    audio: feedbackAudio,
    degraded,
    ...progress(session)
  };
}

// What the examiner heard, before anything is marked. Same Saaras call the marker makes,
// returned to the student so a misheard word can be corrected first.
export async function transcribeOnly({ audioBase64, mime } = {}) {
  if (!audioBase64) return { error: 'empty_audio' };
  try {
    const out = await sarvam.transcribe(Buffer.from(audioBase64, 'base64'), { mime });
    return { transcript: out.transcript || '', language: out.language || 'unknown' };
  } catch (e) {
    return { degraded: degrade(e), stage: 'transcribe' };
  }
}

// The student can argue with a mark. The examiner re-reads the answer and either
// concedes with the student's own words as proof, or holds with the passage's words.
export async function appeal(sessionId, { turnIndex, text } = {}) {
  const session = sessions.get(sessionId);
  if (!session) throw new Error('unknown session');
  const turn = session.turns.find((t) => t.index === Number(turnIndex));
  if (!turn) throw new Error('unknown turn');
  if (turn.score == null) throw new Error('that answer was not marked');

  const said = String(text || '').slice(0, 700).trim();
  if (!said) return { error: 'empty_appeal' };

  const passage = session.passages[turn.passageIndex] || '';
  const user = [
    `PASSAGE:\n${passage}`,
    `QUESTION:\n${turn.question}`,
    `ANSWER (word for word):\n${turn.transcript}`,
    `MARK GIVEN: ${turn.score} ${turn.verdict}`,
    `MISSED: ${turn.missed.map((m) => m.point).join('; ') || 'nothing'}`,
    `THE STUDENT SAYS:\n${said}`
  ].join('\n\n');

  let parsed;
  try {
    const raw = await sarvam.chat(
      [{ role: 'system', content: withLanguage(APPEAL_SYS.split('\n'), session.language) }, { role: 'user', content: user }],
      { temperature: 0.1 }
    );
    parsed = parseAppeal(raw);
  } catch (e) {
    return { degraded: degrade(e), stage: 'appeal' };
  }

  const oldScore = turn.score;
  const conceded = Boolean(parsed.conceded) && parsed.score != null && parsed.score > oldScore;
  const newScore = conceded ? parsed.score : oldScore;
  turn.appeal = {
    text: said,
    at: new Date().toISOString(),
    conceded,
    oldScore,
    newScore,
    quote: parsed.quote,
    reason: parsed.reason
  };
  if (conceded) {
    turn.score = newScore;
    turn.verdict = newScore >= 70 ? 'correct' : 'partial';
    if (parsed.quote) turn.got = [...turn.got, { point: 'accepted on appeal', evidence: parsed.quote }];
    // The conceded point cannot stay on the missing list: drop it, and if the new
    // mark is a pass there is nothing left to hold against the answer.
    turn.missed = newScore >= 70 ? [] : turn.missed.slice(1);
  }
  return {
    ...turn.appeal,
    score: turn.score,
    verdict: turn.verdict,
    got: turn.got,
    missed: turn.missed,
    sessionScore: sessionScore(session),
    turnIndex: turn.index
  };
}

// ---------------------------------------------------------------- report

export const topicBreakdown = (session) => {
  const by = new Map();
  for (const t of session.turns) {
    if (t.score == null) continue;
    const key = (t.topic || 'the passage').toLowerCase();
    const row = by.get(key) || { topic: t.topic || 'the passage', attempts: 0, total: 0 };
    row.attempts += 1;
    row.total += t.score;
    by.set(key, row);
  }
  return [...by.values()]
    .map((r) => ({ topic: r.topic, attempts: r.attempts, score: Math.round(r.total / r.attempts) }))
    .sort((a, b) => a.score - b.score);
};

export const sessionScore = (session) => {
  const marked = session.turns.filter((t) => t.score != null);
  if (!marked.length) return 0;
  return Math.round(marked.reduce((n, t) => n + t.score, 0) / marked.length);
};

export const sessionMeta = (sessionId) => {
  const s = sessions.get(sessionId);
  return s ? { studentId: s.studentId, subject: s.subject, language: s.language, questionCount: s.questionCount, material: s.material } : null;
};

export async function report(sessionId) {
  const session = sessions.get(sessionId);
  if (!session) throw new Error('unknown session');
  if (!session.turns.length) throw new Error('no answers yet');

  const transcript = session.turns.map((t) => [
    `Question ${t.index} (${t.topic}): ${t.question}`,
    `Answer: ${t.transcript}`,
    t.score == null ? 'Score: not marked (marking failed)' : `Score: ${t.score} ${t.verdict}`,
    `Got: ${t.got.map((g) => g.point).join('; ') || 'nothing'}`,
    `Missed: ${t.missed.map((m) => m.point).join('; ') || 'nothing'}`
  ].join('\n')).join('\n\n');

  let parsed = { solid: [], shaky: [], weakest: [], reviseFirst: '', summary: '' };
  let degraded = null;
  const markedCount = session.turns.filter((t) => t.score != null).length;
  const unmarkedCount = session.turns.length - markedCount;
  if (!markedCount) {
    // Nothing could be marked: say so plainly instead of inventing a report.
    return {
      score: 0,
      answered: session.turns.length,
      total: session.questionCount,
      marked: 0,
      unmarked: unmarkedCount,
      topics: [],
      solid: [],
      shaky: [],
      weakest: [],
      reviseFirst: 'Nothing was marked, so there is nothing to revise yet. Your answers are saved.',
      summary: 'Your answers were saved, but marking did not finish. This is usually the AI service being unavailable, not a problem with your answers.',
      turns: session.turns.map((t) => ({
        index: t.index, topic: t.topic, question: t.question, transcript: t.transcript || '', score: null, verdict: 'unmarked',
        got: [], missed: [], feedback: ''
      })),
      degraded: { status: 0, code: 'nothing_marked', message: 'no answer could be marked' }
    };
  }
  try {
    const raw = await sarvam.chat(
      [{ role: 'system', content: withLanguage(REPORT_SYS.split('\n'), session.language) }, { role: 'user', content: transcript }],
      { temperature: 0.3 }
    );
    parsed = parseReport(raw);
  } catch (e) {
    degraded = degrade(e);
  }

  const topics = topicBreakdown(session);
  // The weakest ideas are read by the student, and a run-on phrase from the report call
  // reads as nonsense on the card. Keep only short, clean ideas; otherwise name the topics
  // the viva actually asked about, which are already in the student's own words.
  // Name the ideas the viva actually tested, lowest mark first. They come from the questions
  // themselves, so they always read as real ideas; the report call's own phrases are only a
  // fallback when nothing was marked, since it sometimes glues two topics into one line.
  const tidy = (x) => String(x || '').replace(/\s+/g, ' ').replace(/^[\s,;.]+|[\s,;.]+$/g, '');
  const ideaLabels = topics.map((t) => t.topic).filter(Boolean);
  const weak = ideaLabels.length
    ? ideaLabels.slice(0, 2)
    : parsed.weakest.map(tidy).filter((x) => x && x.split(' ').length <= 4).slice(0, 2);
  return {
    score: sessionScore(session),
    answered: session.turns.length,
    total: session.questionCount,
    marked: markedCount,
    unmarked: unmarkedCount,
    topics,
    solid: parsed.solid,
    shaky: parsed.shaky,
    weakest: weak,
    reviseFirst: parsed.reviseFirst,
    summary: parsed.summary,
    turns: session.turns.map((t) => ({
      index: t.index, followUpTo: t.followUpTo || null, challenge: t.challenge || null, topic: t.topic, question: t.question, transcript: t.transcript || '', score: t.score, verdict: t.verdict,
      got: t.got, missed: t.missed, feedback: t.feedback, appeal: t.appeal || null
    })),
    degraded
  };
}
