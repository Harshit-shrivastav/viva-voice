import test from 'node:test';
import assert from 'node:assert/strict';
import { passagesFrom, createSession, askQuestion, gradeAnswer, safeJson, parseGrade, getSession, resetSessions } from '../lib/engine.mjs';

const NOTES = `Photosynthesis happens in two stages. The light reactions take place in the thylakoid membranes, where chlorophyll absorbs photons and splits water, releasing oxygen and producing ATP and NADPH.

The Calvin cycle happens in the stroma. It uses ATP and NADPH from the light reactions to fix carbon dioxide into a three-carbon sugar. Rubisco is the enzyme that fixes CO2, and it is also the reason plants lose carbon through photorespiration when oxygen competes for the same active site.

C4 plants separate the two stages in space: CO2 is fixed first in mesophyll cells into a four-carbon acid, which is shuttled to bundle-sheath cells where the Calvin cycle runs. That keeps CO2 high around rubisco and cuts photorespiration, which is why C4 grasses do well in heat.`;

test('splits notes into passages', () => {
  const p = passagesFrom(NOTES);
  assert.ok(p.length >= 3, 'expected at least three passages, got ' + p.length);
  assert.ok(p.every((s) => s.length > 40));
});

test('falls back to sentence packing for one long paragraph', () => {
  const single = NOTES.replace(/\n\s*\n/g, ' ');
  const p = passagesFrom(single);
  assert.ok(p.length >= 2);
  assert.ok(p.every((s) => s.length <= 420));
});

test('createSession stores passages', () => {
  resetSessions();
  const s = createSession(NOTES);
  assert.ok(s.id);
  assert.ok(s.passages.length >= 3);
  assert.equal(getSession(s.id).passages.length, s.passages.length);
});

test('safeJson recovers JSON from chatty model output', () => {
  const parsed = safeJson('Sure! ```json\n{"score": 80, "verdict": "partial"}\n```', null);
  assert.equal(parsed.score, 80);
  assert.equal(parsed.verdict, 'partial');
  assert.equal(safeJson('not json at all', { fallback: true }).fallback, true);
});

test('question degrades cleanly with no API key instead of throwing', async () => {
  delete process.env.SARVAM_API_KEY;
  resetSessions();
  const s = createSession(NOTES);
  const out = await askQuestion(s.id);
  assert.equal(out.question, null);
  assert.equal(out.degraded.code, 'missing_api_key');
  assert.ok(out.passage.length > 40, 'the passage still comes back so the UI can keep going');
});

test('grading degrades cleanly with no API key', async () => {
  delete process.env.SARVAM_API_KEY;
  resetSessions();
  const s = createSession(NOTES);
  const out = await gradeAnswer(s.id, { transcript: 'It splits water and makes ATP.', passageIndex: 0, question: 'Why is water split?' });
  assert.equal(out.degraded.code, 'missing_api_key');
  assert.equal(out.stage, 'grade');
  assert.match(out.transcript, /splits water/);
});

test('empty answer is rejected before any API call', async () => {
  resetSessions();
  const s = createSession(NOTES);
  const out = await gradeAnswer(s.id, { transcript: '', passageIndex: 0, question: 'x' });
  assert.equal(out.error, 'empty_answer');
});

test('parseGrade reads the labelled lines', () => {
  const raw = '\nSCORE: 85\nVERDICT: partial\nGOT: absorbs red and blue light; reflects green light\nMISSED: the Calvin cycle\nFEEDBACK: You explained the colour but not what the light energy builds.\nFOLLOWUP: What does the Calvin cycle use?\n';
  const g = parseGrade(raw);
  assert.equal(g.score, 85);
  assert.equal(g.verdict, 'partial');
  assert.deepEqual(g.got, ['absorbs red and blue light', 'reflects green light']);
  assert.deepEqual(g.missed, ['the Calvin cycle']);
  assert.match(g.feedback, /explained the colour/);
  assert.match(g.followUp, /Calvin/);
});

test('parseGrade handles NONE and a plain verdict', () => {
  const g = parseGrade('SCORE: 100\nVERDICT: correct\nGOT: everything\nMISSED: NONE\nFEEDBACK: Good.\nFOLLOWUP: Next?');
  assert.equal(g.score, 100);
  assert.equal(g.verdict, 'correct');
  assert.deepEqual(g.missed, []);
});

test('parseGrade returns null when there are no labelled lines', () => {
  assert.equal(parseGrade('{"score": 10}'), null);
  assert.equal(parseGrade(''), null);
});
