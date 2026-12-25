import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMark, parseQuestion, parseReport, parsePairs, splitList, createSession, resetSessions, topicBreakdown, sessionScore, progress, ensurePassages, canonicalTopic } from '../lib/session.mjs';

test('parsePairs splits point from evidence', () => {
  const got = parsePairs('absorbs red and blue light || chlorophyll takes in red and blue; reflects green || it sends green back');
  assert.equal(got.length, 2);
  assert.equal(got[0].point, 'absorbs red and blue light');
  assert.equal(got[0].evidence, 'chlorophyll takes in red and blue');
  assert.equal(got[1].evidence, 'it sends green back');
});

test('parsePairs handles a point with no evidence and NONE', () => {
  assert.deepEqual(parsePairs('just a point'), [{ point: 'just a point', evidence: '' }]);
  assert.deepEqual(parsePairs('NONE'), []);
  assert.deepEqual(parsePairs(''), []);
});

test('parseMark reads the seven lines', () => {
  const raw = [
    'SCORE: 70',
    'VERDICT: partial',
    'GOT: reflects green light || it sends green back',
    'MISSED: the light reactions || nothing about splitting water',
    'FEEDBACK: You explained the colour but not what the light energy does.',
    'FOLLOWUP: What does splitting water release?',
    'TOPIC: leaf colour'
  ].join('\n');
  const m = parseMark(raw);
  assert.equal(m.score, 70);
  assert.equal(m.verdict, 'partial');
  assert.equal(m.got[0].evidence, 'it sends green back');
  assert.equal(m.missed[0].point, 'the light reactions');
  assert.match(m.feedback, /colour/);
  assert.equal(m.topic, 'leaf colour');
});

test('parseMark clamps scores and survives missing lines', () => {
  assert.equal(parseMark('SCORE: 140\nVERDICT: correct\nFEEDBACK: ok').score, 100);
  assert.equal(parseMark('SCORE: -5\nFEEDBACK: ok').score, 0);
  const m = parseMark('SCORE: 50\nFEEDBACK: ok');
  assert.equal(m.verdict, 'partial');
  assert.deepEqual(m.got, []);
  assert.equal(m.topic, '');
});

test('parseMark returns null when there is nothing to read', () => {
  assert.equal(parseMark('{"score": 10}'), null);
  assert.equal(parseMark(''), null);
});

test('parseQuestion reads question and topic', () => {
  const q = parseQuestion('QUESTION: Why do leaves look green?\nTOPIC: leaf colour');
  assert.equal(q.question, 'Why do leaves look green?');
  assert.equal(q.topic, 'leaf colour');
  assert.equal(parseQuestion('Why do leaves look green?').question, 'Why do leaves look green?');
});

test('parseReport reads the report card lines', () => {
  const r = parseReport('SUMMARY: Solid on colour, shaky on the light reactions.\nSOLID: reflecting green\nSHAKY: light reactions; Calvin cycle\nWEAK1: light reactions\nWEAK2: Calvin cycle\nREVISE: Revise what splitting water produces.');
  assert.equal(r.solid.length, 1);
  assert.equal(r.shaky.length, 2);
  assert.deepEqual(r.weakest, ['light reactions', 'Calvin cycle']);
  assert.match(r.reviseFirst, /splitting water/);
});

test('a session counts questions, topics and score', () => {
  resetSessions();
  const s = createSession('Photosynthesis happens in the chloroplast. Chlorophyll absorbs red and blue light and reflects green, which is why leaves look green. The light reactions split water and make ATP and NADPH.', { questionCount: 5 });
  assert.ok(s.passages.length >= 1);
  assert.equal(progress(s).answered, 0);
  assert.equal(progress(s).total, s.questionCount);
  s.turns.push({ topic: 'leaf colour', score: 80 });
  s.turns.push({ topic: 'leaf colour', score: 40 });
  s.turns.push({ topic: 'light reactions', score: 60 });
  assert.deepEqual(topicBreakdown(s).map((t) => [t.topic, t.score]), [['leaf colour', 60], ['light reactions', 60]]);
  assert.equal(sessionScore(s), 60);
  assert.equal(progress(s).answered, 3);
});

test('ensurePassages splits until there are enough passages for the questions', () => {
  const one = ['Chlorophyll absorbs red and blue light. It reflects green light. The light reactions split water. They release oxygen. ATP and NADPH are made. The Calvin cycle fixes carbon dioxide.'];
  const out = ensurePassages(one, 4);
  assert.ok(out.length >= 4, 'got ' + out.length);
  assert.ok(out.every((p) => p.length > 10));
});

test('ensurePassages leaves enough material alone', () => {
  const many = ['a '.repeat(60), 'b '.repeat(60), 'c '.repeat(60), 'd '.repeat(60)];
  assert.equal(ensurePassages(many, 3).length, 4);
});

test('canonicalTopic keeps one label per idea', () => {
  assert.equal(canonicalTopic('selective wavelength absorption', ['light absorption and reflection']), 'light absorption and reflection');
  assert.equal(canonicalTopic('Calvin cycle dependence', ['light absorption and reflection']), 'Calvin cycle dependence');
  assert.equal(canonicalTopic('', ['x']), '');
});

test('a short note asks fewer questions rather than repeating itself', () => {
  resetSessions();
  const s = createSession('Chlorophyll absorbs red and blue light and reflects green, which is why leaves look green. The light reactions split water and release oxygen. ATP and NADPH are made for the Calvin cycle.', { questionCount: 6 });
  assert.ok(s.passages.length >= 3, 'passages: ' + s.passages.length);
  assert.equal(s.questionCount, s.passages.length);
  assert.ok(s.questionCount < 6);
});
