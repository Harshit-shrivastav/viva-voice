// Small JSON store on disk so a report card survives a restart and can be shared.
// One file per report, plus a per-student index. No database, no dependencies.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = process.env.VIVA_DATA || path.join(process.cwd(), 'data');
const REPORTS = path.join(ROOT, 'reports');
const STUDENTS = path.join(ROOT, 'students');
const TOKENS = path.join(ROOT, 'tokens');

const ensure = () => {
  fs.mkdirSync(REPORTS, { recursive: true });
  fs.mkdirSync(STUDENTS, { recursive: true });
  fs.mkdirSync(TOKENS, { recursive: true });
};

const safeId = (id) => String(id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);

const writeJson = (file, obj) => {
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, file);
};

const hash = (token) => crypto.createHash('sha256').update(String(token || '')).digest('hex');

// A device proves it is the same device with a token kept next to the student id.
// The first request that carries a token binds it; after that only that token is accepted.
export function checkToken(studentId, token) {
  const sid = safeId(studentId);
  if (!sid) return false;
  const given = String(token || '').trim();
  if (given.length < 16) return false;
  ensure();
  const file = path.join(TOKENS, sid + '.json');
  let record = null;
  try { record = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { record = null; }
  if (!record) {
    try { writeJson(file, { hash: hash(given), createdAt: new Date().toISOString() }); } catch { return false; }
    return true;
  }
  return record.hash === hash(given);
}

export const enabled = () => {
  try { ensure(); return true; } catch { return false; }
};

export function saveReport({ id, studentId, subject, language, report, turns, createdAt, material }) {
  ensure();
  const key = safeId(id);
  if (!key) throw new Error('bad report id');
  const record = {
    id: key,
    studentId: safeId(studentId),
    subject: String(subject || '').slice(0, 80),
    language: language || 'en',
    createdAt: createdAt || new Date().toISOString(),
    score: report.score,
    answered: report.answered,
    marked: report.marked,
    unmarked: report.unmarked,
    total: report.total,
    summary: report.summary,
    solid: report.solid,
    shaky: report.shaky,
    weakest: report.weakest,
    reviseFirst: report.reviseFirst,
    topics: report.topics,
    material: String(material || '').slice(0, 20000),
    turns: (turns || []).map((t) => ({
      index: t.index, followUpTo: t.followUpTo || null, challenge: t.challenge || null, topic: t.topic, question: t.question, transcript: t.transcript || '', score: t.score,
      verdict: t.verdict, got: t.got, missed: t.missed, feedback: t.feedback, appeal: t.appeal || null
    }))
  };
  writeJson(path.join(REPORTS, key + '.json'), record);

  const sid = record.studentId;
  if (sid) {
    const file = path.join(STUDENTS, sid + '.json');
    let list = [];
    try { list = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { list = []; }
    list = list.filter((r) => r.id !== key);
    list.push({
      id: key,
      createdAt: record.createdAt,
      subject: record.subject,
      score: record.score,
      answered: record.answered,
      weakest: record.weakest
    });
    list.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    writeJson(file, list.slice(-50));
  }
  return record;
}

export function getReport(id) {
  try {
    return JSON.parse(fs.readFileSync(path.join(REPORTS, safeId(id) + '.json'), 'utf8'));
  } catch {
    return null;
  }
}

export function historyFor(studentId) {
  try {
    const list = JSON.parse(fs.readFileSync(path.join(STUDENTS, safeId(studentId) + '.json'), 'utf8'));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

// Every idea a student has missed, with how often, most frequent first.
export function weakTopicStats(studentId) {
  const list = historyFor(studentId);
  const counts = new Map();
  for (const r of list) {
    const when = r.createdAt || '';
    for (const t of (r.weakest || [])) {
      if (!t) continue;
      const key = String(t).toLowerCase();
      const row = counts.get(key) || { topic: t, count: 0, lastAt: when };
      row.count += 1;
      if (when > row.lastAt) { row.lastAt = when; row.topic = t; }
      counts.set(key, row);
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || String(b.lastAt).localeCompare(String(a.lastAt)));
}

// The material from the most recent viva, so a returning student can continue in one tap.
export function lastMaterial(studentId) {
  const list = historyFor(studentId);
  for (let i = list.length - 1; i >= 0; i--) {
    const rec = getReport(list[i].id);
    if (rec && rec.material) return { subject: rec.subject || '', material: rec.material, createdAt: rec.createdAt, id: rec.id };
  }
  return null;
}

// What to push next time: ideas that scored low, most recent first, deduped.
export function weakTopicsFor(studentId) {
  const list = historyFor(studentId);
  const seen = new Map();
  for (const r of list.slice(-5)) {
    for (const t of (r.weakest || [])) {
      if (!t) continue;
      seen.set(String(t).toLowerCase(), t);
    }
  }
  return [...seen.values()].slice(0, 4);
}

// A report card with no subject still says what the viva was about.
function subjectFallback(record) {
  const first = (record.topics || []).map((t) => t.topic).filter(Boolean)[0];
  return first ? 'Viva on ' + first : 'Your notes';
}

export const escapeHtml = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// A read-only page a teacher can open. No scripts, no login, no editing.
export function renderReportPage(record) {
  const li = (items) => (items && items.length
    ? '<ul>' + items.map((x) => '<li>' + escapeHtml(x) + '</li>').join('') + '</ul>'
    : '<p class="muted">Nothing recorded.</p>');
  const rows = (record.topics || []).map((t) => '<tr><td>' + escapeHtml(t.topic) + '</td><td>' + t.attempts + '</td><td>' + t.score + '</td></tr>').join('');
  const markedLine = (record.unmarked ? ' · ' + record.unmarked + ' answer' + (record.unmarked === 1 ? '' : 's') + ' could not be marked' : '');
  const turns = (record.turns || []).map((t) => {
    const got = (t.got || []).map((g) => '<li>' + escapeHtml(g.point) + (g.evidence ? ' <em>(' + escapeHtml(g.evidence) + ')</em>' : '') + '</li>').join('');
    const missed = (t.missed || []).map((m) => '<li>' + escapeHtml(m.point) + (m.evidence ? ' <em>(' + escapeHtml(m.evidence) + ')</em>' : '') + '</li>').join('');
    const mark = t.score == null ? '<span class="s" style="color:#8a5a00">not marked</span>' : '<span class="s">' + t.score + '/100</span>';
    const appealLine = t.appeal
      ? '<p class="fb"><b>' + (t.appeal.conceded ? 'The student appealed and the examiner conceded: ' + t.appeal.oldScore + ' to ' + t.appeal.newScore : 'The student appealed and the mark held at ' + t.appeal.oldScore) + '.</b> ' + escapeHtml(t.appeal.reason || '') + (t.appeal.quote ? ' <em>"' + escapeHtml(t.appeal.quote) + '"</em>' : '') + '</p>'
      : '';
    const head = 'Q' + t.index + (t.followUpTo ? ' · follow-up on Q' + t.followUpTo : '') + ' · ' + escapeHtml(t.topic);
    return '<article><h3>' + head + ' ' + mark + '</h3>'
      + '<p class="q">' + escapeHtml(t.question) + '</p>'
      + (t.challenge ? '<p class="caught">The examiner caught a contradiction here. Earlier: "' + escapeHtml(t.challenge.earlier) + '" Now: "' + escapeHtml(t.challenge.latest) + '"</p>' : '')
      + (t.transcript ? '<p class="said">You said: ' + escapeHtml(t.transcript) + '</p>' : '')
      + (got ? '<p class="lbl">Got</p><ul>' + got + '</ul>' : '')
      + (missed ? '<p class="lbl">Missing</p><ul>' + missed + '</ul>' : '')
      + (t.feedback ? '<p class="fb">' + escapeHtml(t.feedback) + '</p>' : '')
      + appealLine
      + '</article>';
  }).join('');
  const when = record.createdAt ? new Date(record.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }) : '';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8" />'
    + '<meta name="viewport" content="width=device-width, initial-scale=1" />'
    + '<title>Viva Voice report card · ' + record.score + '/100</title>'
    + '<style>body{margin:0;background:#f6f5f1;color:#0e1116;font-family:ui-serif,Georgia,serif}main{max-width:720px;margin:0 auto;padding:22px 16px 60px}'
    + 'h1{font-size:24px;margin:0 0 4px}h2{font-size:13px;text-transform:uppercase;letter-spacing:1px;color:#6b6a63;margin:22px 0 8px;font-family:ui-sans-serif,system-ui,sans-serif}'
    + '.big{font-size:46px;font-weight:600;line-height:1}.muted{color:#6b6a63;font-size:14px}.card{background:#fff;border:1px solid #d9d6cd;border-radius:14px;padding:16px;margin:14px 0}'
    + 'article{border-top:1px solid #d9d6cd;padding:12px 0}article:first-of-type{border-top:0}h3{font-size:15px;margin:0 0 6px;font-family:ui-sans-serif,system-ui,sans-serif}'
    + '.s{color:#1f6f4a;margin-left:8px}.q{margin:0 0 8px;font-size:16px}.lbl{font-size:12px;text-transform:uppercase;letter-spacing:.5px;color:#6b6a63;margin:8px 0 2px;font-family:ui-sans-serif,system-ui,sans-serif}'
    + 'ul{margin:0;padding-left:18px}li{margin:4px 0;line-height:1.4}em{color:#6b6a63}.fb{margin:8px 0 0}.said{margin:6px 0 0;color:#3a3a35;background:#f6f4ee;border-left:3px solid #d8d3c4;padding:6px 10px;border-radius:6px}.caught{margin:8px 0 0;padding:8px 10px;background:#fdf6e6;border:1px solid #d9b26a;border-radius:8px;font-size:14px}'
    + 'table{width:100%;border-collapse:collapse;font-size:15px}th,td{text-align:left;padding:7px 6px;border-bottom:1px solid #d9d6cd}th{font-size:12px;text-transform:uppercase;color:#6b6a63}'
    + 'footer{color:#6b6a63;font-size:13px;text-align:center;padding:10px 16px 40px}</style></head><body><main>'
    + '<h1>Viva Voice report card</h1>'
    + '<p class="muted">' + escapeHtml(record.subject || subjectFallback(record)) + (when ? ' · ' + escapeHtml(when) : '') + '</p>'
    + '<div class="card"><div><span class="big">' + record.score + '</span> <span class="muted">out of 100, across ' + (record.answered || 0) + ' of ' + record.total + ' questions' + markedLine + '</span></div>'
    + '<p>' + escapeHtml(record.summary) + '</p>'
    + '<h2>What was solid</h2>' + li(record.solid)
    + '<h2>What was shaky</h2>' + li(record.shaky)
    + '<h2>Weakest ideas</h2>'
    + ((record.weakest || []).length
      ? '<ul>' + record.weakest.map((w) => '<li>' + escapeHtml(w) + '</li>').join('') + '</ul>'
      : '<p class="muted">not enough answers to tell yet</p>')
    + '<h2>Revise this first</h2><p>' + escapeHtml(record.reviseFirst) + '</p>'
    + (rows ? '<h2>By idea</h2><table><thead><tr><th>Idea</th><th>Answers</th><th>Score</th></tr></thead><tbody>' + rows + '</tbody></table>' : '')
    + '</div><h2>Every question</h2><div class="card">' + (turns || '<p class="muted">No answers recorded.</p>') + '</div>'
    + '</main><footer>Made with Viva Voice · built on Sarvam AI</footer></body></html>';
}
