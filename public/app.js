const $ = (id) => document.getElementById(id);
const studentId = (() => {
  try {
    let id = localStorage.getItem('viva.student');
    if (!id) { id = 's' + Math.random().toString(36).slice(2, 10); localStorage.setItem('viva.student', id); }
    return id;
  } catch { return ''; }
})();

const state = {
  sessionId: null,
  question: null,
  topic: '',
  passageIndex: null,
  recorder: null,
  chunks: [],
  blob: null,
  timer: null,
  tick: null,
  answered: 0,
  total: 6,
  language: 'en',
  busy: false
};

const SAMPLE = `The immune system learns by meeting a harmless version of a threat. A vaccine carries an antigen, a protein or a weakened germ that the body recognises as foreign. Dendritic cells pick it up and carry it to a lymph node, where they present it to T cells, and B cells that match the antigen start making antibodies. Memory cells stay behind after the infection clears, so the next real exposure is fought before symptoms start.

Herd immunity is the same thing at the scale of a population. If enough people are immune, the germ runs out of people to infect, which protects newborns and people whose immune systems cannot be vaccinated. Measles needs about 95 percent coverage for that, which is why a small drop in vaccination can bring outbreaks back.`;

// ---------------------------------------------------------------- helpers

function banner(text, which = 'banner') {
  const el = $(which);
  el.textContent = text || '';
  el.classList.toggle('show', Boolean(text));
}

function setStatus(text) { $('status').textContent = text || ''; }

function show(view) {
  for (const v of ['view-start', 'view-session', 'view-report']) {
    $(v).classList.toggle('hidden', v !== view);
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// Chunked on purpose: String.fromCharCode(...bytes) overflows the stack past ~100 KB.
function toBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function post(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || data.error || ('request failed (HTTP ' + res.status + ')'));
  return data;
}

function playAudio(base64) {
  if (!base64) return false;
  const bytes = atob(base64);
  const buf = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i += 1) buf[i] = bytes.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
  new Audio(url).play().catch(() => {});
  return true;
}

function speakLocal(text) {
  if (!text || !('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = /[\u0900-\u097F]/.test(text) ? 'hi-IN' : 'en-IN';
  speechSynthesis.speak(u);
}

function noteDegraded(d) {
  if (!d) return;
  const why = d.status === 402 || d.code === 'insufficient_quota_error'
    ? 'Sarvam credits ran out, so this step is paused. Everything you have answered so far is kept.'
    : d.code === 'missing_api_key' ? 'No Sarvam API key is set on this server.'
      : 'That step did not finish: ' + (d.message || d.code || 'unknown error') + '. Your answered questions are kept, try again.';
  banner(why, 'banner2');
}

// ---------------------------------------------------------------- progress

const fmtDate = (iso) => {
  try { return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); } catch { return ''; }
};

function renderProgressPanel(h) {
  const panel = $('progressPanel');
  const sessions = (h && h.sessions) || [];
  if (!sessions.length) { panel.classList.add('hidden'); return; }
  panel.classList.remove('hidden');

  const trend = ((h && h.trend) || []).slice(-8);
  const bars = $('trendBars');
  bars.innerHTML = '';
  for (const t of trend) {
    const wrap = document.createElement('div');
    wrap.className = 'barwrap';
    const fill = document.createElement('div');
    fill.className = 'fill';
    fill.style.height = Math.max(3, Math.round((Number(t.score) || 0) * 0.66)) + 'px';
    fill.title = fmtDate(t.createdAt) + ': ' + t.score + '/100';
    const v = document.createElement('div');
    v.className = 'v';
    v.textContent = t.score;
    wrap.appendChild(fill);
    wrap.appendChild(v);
    bars.appendChild(wrap);
  }
  if (trend.length >= 2) {
    const first = trend[0].score;
    const last = trend[trend.length - 1].score;
    const delta = last - first;
    $('trendLine').textContent = trend.length + ' marked vivas · latest ' + last + ', first ' + first + (delta > 0 ? ' (up ' + delta + ')' : delta < 0 ? ' (down ' + Math.abs(delta) + ')' : ' (steady)');
  } else {
    $('trendLine').textContent = 'One marked viva so far.';
  }

  const stats = (h && h.stats) || [];
  const wrap = $('weakStats');
  wrap.innerHTML = '';
  if (!stats.length) { wrap.textContent = 'Nothing yet.'; }
  for (const s of stats.slice(0, 8)) {
    const chip = document.createElement('span');
    chip.className = 'tag';
    chip.innerHTML = '<b></b> <span class="muted"></span>';
    chip.children[0].textContent = s.topic;
    chip.children[1].textContent = 'missed ' + s.count + (s.count === 1 ? ' time' : ' times');
    wrap.appendChild(chip);
  }

  const list = $('pastSessions');
  list.innerHTML = '';
  for (const r of sessions) {
    const li = document.createElement('li');
    const a2 = document.createElement('a');
    a2.href = '/r/' + encodeURIComponent(r.id);
    a2.textContent = fmtDate(r.createdAt) + ' · ' + (r.subject || 'Untitled') + ' · ' + r.score + '/100';
    li.appendChild(a2);
    list.appendChild(li);
  }
}

async function loadHistory() {
  try {
    const h = await post('/api/v2/history', { studentId });
    state.history = h;
    renderProgressPanel(h);
  } catch { /* the start screen still works without it */ }
}

// ---------------------------------------------------------------- files

const MAX_NOTES = 90000;

async function readPdf(file) {
  const pdfjs = await import('/vendor/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.min.mjs';
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const pages = Math.min(doc.numPages, 60);
  let out = '';
  for (let p = 1; p <= pages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const line = content.items.map((i) => (i.str != null ? i.str : (i.text || ''))).join(' ').replace(/\s+/g, ' ').trim();
    if (line) out += line + '\n\n';
    if (out.length > MAX_NOTES) break;
  }
  return { text: out.slice(0, MAX_NOTES), pages: doc.numPages };
}

async function handleFile(file) {
  const info = $('fileInfo');
  if (!file) return;
  info.textContent = 'Reading ' + file.name + '…';
  try {
    let text = '';
    let note = '';
    if (/pdf$/i.test(file.name) || file.type === 'application/pdf') {
      const res = await readPdf(file);
      text = res.text;
      note = 'Read ' + res.pages + ' pages';
    } else {
      text = (await file.text()).slice(0, MAX_NOTES);
      note = 'Read the file';
    }
    if (text.trim().length < 80) {
      info.textContent = '';
      banner('That file had almost no text in it. A scanned PDF needs to be a text PDF, or paste the notes instead.', 'banner');
      return;
    }
    $('notes').value = text;
    info.textContent = note + ' · ' + text.length.toLocaleString() + ' characters';
  } catch (e) {
    info.textContent = '';
    banner('Could not read that file: ' + (e.message || e) + '. You can paste the notes instead.', 'banner');
  }
}

// ---------------------------------------------------------------- start

async function startViva(text) {
  if (state.busy) return;
  const notes = (text || $('notes').value || '').trim();
  if (notes.length < 80) { banner('Paste a little more first, at least a paragraph.', 'banner'); return; }
  state.busy = true;
  banner('', 'banner');
  try {
    let weakTopics = [];
    try {
      const h = await post('/api/v2/history', { studentId });
      weakTopics = h.weakTopics || [];
      if (weakTopics.length) banner('Last time your weakest ideas were: ' + weakTopics.join(', ') + '. This viva will push on them.', 'banner2');
    } catch {}
    const subject = ($('subject').value || '').trim().slice(0, 80);
    const data = await post('/api/v2/session', { text: notes, questionCount: 6, language: state.language, studentId, weakTopics, subject });
    state.sessionId = data.sessionId;
    state.total = data.total;
    state.answered = 0;
    $('sessionInfo').textContent = data.passages + (data.passages === 1 ? ' passage' : ' passages');
    show('view-session');
    await loadQuestion(true);
  } catch (e) {
    banner(e.message, 'banner');
  } finally {
    state.busy = false;
  }
}

document.querySelectorAll('.chip').forEach((chip) => {
  chip.onclick = () => {
    state.language = chip.dataset.lang;
    document.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
  };
});

$('continueLast').onclick = async () => {
  const btn = $('continueLast');
  btn.disabled = true;
  const old = btn.textContent;
  btn.textContent = 'Fetching your last material…';
  try {
    const r = await fetch('/api/v2/last-material?studentId=' + encodeURIComponent(studentId)).then((x) => x.json());
    if (!r || !r.material) { banner('No earlier material found on this device.', 'banner'); btn.disabled = false; btn.textContent = old; return; }
    $('notes').value = r.material;
    $('fileInfo').textContent = 'Last material' + (r.subject ? ' · ' + r.subject : '') + ' · ' + fmtDate(r.createdAt);
    await startViva(r.material);
  } catch (e) {
    banner('Could not fetch the last material: ' + e.message, 'banner');
  } finally {
    btn.disabled = false;
    btn.textContent = old;
  }
};

loadHistory();

const pdfInput = $('pdf');
if (pdfInput) pdfInput.onchange = () => handleFile(pdfInput.files && pdfInput.files[0]);

$('start').onclick = () => startViva();
$('sample').onclick = () => { $('notes').value = SAMPLE; startViva(SAMPLE); };

// ---------------------------------------------------------------- session

function renderProgress() {
  const n = Math.min(state.answered + 1, state.total);
  $('progress').textContent = state.answered >= state.total ? 'Viva complete' : 'Question ' + n + ' of ' + state.total;
  $('bar').style.width = Math.round((state.answered / state.total) * 100) + '%';
}

async function loadQuestion(force = false) {
  if (state.busy && !force) return;
  state.busy = true;
  $('result').classList.add('hidden');
  $('next').classList.add('hidden');
  $('record').classList.remove('hidden');
  $('submit').classList.remove('hidden');
  $('transcriptInput').classList.remove('hidden');
  $('submit').disabled = true;
  $('record').disabled = false;
  $('record').textContent = 'Record answer';
  $('transcriptInput').value = '';
  state.blob = null;
  banner('', 'banner2');
  renderProgress();
  setStatus('Writing your question…');
  try {
    const data = await post('/api/v2/next', { sessionId: state.sessionId });
    if (data.done) { await showReport(true); return; }
    if (!data.question) {
      noteDegraded(data.degraded);
      setStatus('Could not write a question just now. Try again in a moment.');
      $('record').disabled = true;
      if (state.answered > 0) {
        $('next').classList.remove('hidden');
        $('next').textContent = 'See what I have so far';
      }
      return;
    }
    state.question = data.question;
    state.topic = data.topic || '';
    state.passageIndex = data.passageIndex;
    $('question').textContent = data.question;
    $('topicLine').textContent = data.topic ? 'Testing: ' + data.topic + (data.pressing ? ' (going deeper)' : '') : '';
    setStatus('Answer out loud, or type below.');
    $('submit').disabled = false;
    if (!playAudio(data.audio)) speakLocal(data.question);
  } catch (e) {
    setStatus('The next question could not be written just now. Your answered questions are safe.');
    if (state.answered > 0) {
      $('next').classList.remove('hidden');
      $('next').textContent = 'See what I have so far';
    }
  } finally {
    state.busy = false;
  }
}

$('record').onclick = async () => {
  if (state.recorder && state.recorder.state === 'recording') { state.recorder.stop(); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    state.chunks = [];
    const rec = new MediaRecorder(stream, { mimeType: 'audio/webm', audioBitsPerSecond: 16000 });
    state.recorder = rec;
    rec.ondataavailable = (e) => { if (e.data.size) state.chunks.push(e.data); };
    rec.onstop = () => {
      clearTimeout(state.timer);
      clearInterval(state.tick);
      stream.getTracks().forEach((t) => t.stop());
      state.blob = new Blob(state.chunks, { type: 'audio/webm' });
      $('record').textContent = 'Record answer';
      setStatus('Answer recorded (' + Math.round(state.blob.size / 1024) + ' KB). Submit it.');
    };
    rec.start();
    $('record').textContent = 'Stop recording';
    const startedAt = Date.now();
    const tick = () => {
      const secs = Math.floor((Date.now() - startedAt) / 1000);
      setStatus('Recording… ' + Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0') + ' (tap again to stop)');
    };
    tick();
    state.tick = setInterval(tick, 500);
    state.timer = setTimeout(() => { if (rec.state === 'recording') rec.stop(); }, 45000);
  } catch (e) {
    setStatus('Microphone blocked: ' + e.message + '. You can type the answer instead.');
  }
};

function renderResult(d) {
  $('result').classList.remove('hidden');
  // Once it is marked, the recorder and the typed box are noise: only Next matters.
  $('record').classList.add('hidden');
  $('submit').classList.add('hidden');
  $('transcriptInput').classList.add('hidden');
  const v = $('verdict');
  v.textContent = d.verdict || 'partial';
  v.className = 'pill ' + (d.verdict || 'partial');
  $('score').textContent = d.score != null ? d.score + '/100' : '';
  $('transcriptLine').textContent = d.transcript ? 'You said: ' + d.transcript : '';

  const got = $('gotList');
  got.innerHTML = '';
  for (const g of (d.got || [])) {
    const li = document.createElement('li');
    li.textContent = g.point;
    if (g.evidence) {
      const q = document.createElement('span');
      q.className = 'quote';
      q.textContent = ' — you said: "' + g.evidence + '"';
      li.appendChild(q);
    }
    got.appendChild(li);
  }
  const missed = $('missedList');
  missed.innerHTML = '';
  for (const m of (d.missed || [])) {
    const li = document.createElement('li');
    li.textContent = 'Missing: ' + m.point;
    if (m.evidence) {
      const q = document.createElement('span');
      q.className = 'quote';
      q.textContent = ' (' + m.evidence + ')';
      li.appendChild(q);
    }
    missed.appendChild(li);
  }
  $('feedback').textContent = d.feedback || '';
  $('followUp').textContent = d.followUp ? 'Follow-up: ' + d.followUp : '';
}

$('submit').onclick = async () => {
  if (!state.sessionId || !state.question || state.busy) return;
  const typed = $('transcriptInput').value.trim();
  if (!state.blob && !typed) { setStatus('Record an answer or type one first.'); return; }
  if (state.blob && state.blob.size > 80000) {
    setStatus('That answer is too long to send. Keep it under about 40 seconds and try again.');
    return;
  }
  state.busy = true;
  setStatus('Marking your answer…');
  $('submit').disabled = true;
  $('record').disabled = true;
  try {
    let audioBase64 = null;
    if (state.blob) {
      const buf = await state.blob.arrayBuffer();
      audioBase64 = toBase64(new Uint8Array(buf));
    }
    const data = await post('/api/v2/answer', {
      sessionId: state.sessionId,
      question: state.question,
      topic: state.topic,
      passageIndex: state.passageIndex,
      audioBase64,
      mime: 'audio/webm',
      transcript: typed || undefined
    });
    if (data.error === 'empty_answer') {
      setStatus('That answer came back empty. Record again, or type it.');
      $('record').disabled = false;
      return;
    }
    if (data.degraded) {
      noteDegraded(data.degraded);
      if (data.kept) {
        state.answered = data.answered || state.answered;
        renderProgress();
        setStatus('Your answer is saved. Press Submit answer to try marking it again, or move on.');
        $('next').classList.remove('hidden');
        $('next').textContent = state.answered >= state.total ? 'See your report card' : 'Next question';
      } else {
        setStatus('Marking paused. Your earlier answers are safe.');
      }
      $('record').disabled = false;
      $('submit').disabled = false;
      return;
    }
    state.answered = data.answered;
    renderResult(data);
    renderProgress();
    setStatus('');
    if (!playAudio(data.audio)) speakLocal(data.feedback);
    $('next').classList.remove('hidden');
    $('next').textContent = state.answered >= state.total ? 'See your report card' : 'Next question';
  } catch (e) {
    setStatus('That did not go through: ' + e.message);
    $('record').disabled = false;
    $('submit').disabled = false;
  } finally {
    state.busy = false;
  }
};

$('next').onclick = async () => {
  if (state.answered >= state.total) { await showReport(); return; }
  await loadQuestion();
};

// ---------------------------------------------------------------- report

function fillList(id, items, empty) {
  const el = $(id);
  el.innerHTML = '';
  if (!items || !items.length) {
    const li = document.createElement('li');
    li.className = 'muted';
    li.textContent = empty;
    el.appendChild(li);
    return;
  }
  for (const item of items) {
    const li = document.createElement('li');
    li.textContent = item;
    el.appendChild(li);
  }
}

async function showReport(force = false) {
  if (state.busy && !force) return;
  state.busy = true;
  show('view-report');
  $('reportScore').textContent = '…';
  $('reportSummary').textContent = 'Writing your report card…';
  try {
    const r = await post('/api/v2/report', { sessionId: state.sessionId });
    $('reportScore').textContent = r.score;
    $('reportOutOf').textContent = ' out of 100, across ' + r.answered + ' of ' + r.total + ' questions';
    $('reportSummary').textContent = r.summary || '';
    fillList('solidList', r.solid, 'Nothing stood out as solid yet.');
    fillList('shakyList', r.shaky, 'Nothing flagged as shaky.');
    $('weakest').textContent = (r.weakest || []).join(', ') || 'Not enough answers to tell.';
    $('reviseFirst').textContent = r.reviseFirst || 'Answer a few more questions to get a recommendation.';
    const rows = $('topicRows');
    rows.innerHTML = '';
    for (const t of (r.topics || [])) {
      const tr = document.createElement('tr');
      tr.innerHTML = '<td></td><td></td><td></td>';
      tr.children[0].textContent = t.topic;
      tr.children[1].textContent = t.attempts;
      tr.children[2].textContent = t.score;
      rows.appendChild(tr);
    }
    const box = $('shareBox');
    if (r.shareUrl) {
      const full = location.origin + r.shareUrl;
      $('shareLink').href = full;
      $('copyLink').onclick = async () => {
        try { await navigator.clipboard.writeText(full); $('copyLink').textContent = 'Copied'; }
        catch { $('copyLink').textContent = full; }
      };
      box.classList.remove('hidden');
    } else {
      box.classList.add('hidden');
    }
    loadHistory();
    if (r.degraded) banner('The report summary could not be written just now, but the scores below are from your own answers.', 'banner2');
  } catch (e) {
    $('reportScore').textContent = '—';
    $('reportSummary').textContent = 'Could not write the report card: ' + e.message;
  } finally {
    state.busy = false;
  }
}

$('again').onclick = () => {
  state.sessionId = null;
  state.answered = 0;
  $('notes').value = '';
  banner('', 'banner');
  banner('', 'banner2');
  show('view-start');
};

fetch('/api/health').then((r) => r.json()).then((h) => {
  if (!h.hasKey) banner('No Sarvam API key on this server. Add SARVAM_API_KEY to .env and restart.');
}).catch(() => {});
