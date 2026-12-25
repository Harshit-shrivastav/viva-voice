const $ = (id) => document.getElementById(id);
const state = { sessionId: null, question: null, passageIndex: null, recorder: null, chunks: [], blob: null, degraded: false };

function banner(text) {
  const el = $('banner');
  el.textContent = text;
  el.classList.toggle('show', Boolean(text));
}

function setStatus(text) { $('status').textContent = text || ''; }

function speakLocal(text) {
  if (!text || !('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'hi-IN';
  speechSynthesis.speak(u);
}

function playAudio(base64) {
  if (!base64) return false;
  const bytes = atob(base64);
  const buf = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) buf[i] = bytes.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
  new Audio(url).play().catch(() => {});
  return true;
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

function noteDegraded(d) {
  if (!d) return;
  state.degraded = true;
  const why = d.code === 'insufficient_quota_error' || d.status === 402
    ? 'Sarvam credits are at zero, so spoken audio and marking are paused.'
    : d.code === 'missing_api_key' ? 'No Sarvam API key is set on this server.' : 'Sarvam call failed: ' + (d.message || d.code);
  banner(why + ' You can still type answers and the question stays on screen.');
}

const SAMPLE = `The immune system learns by meeting a harmless version of a threat. A vaccine carries an antigen, a protein or a weakened germ that the body recognises as foreign. Dendritic cells pick it up and carry it to a lymph node, where they present it to T cells, and B cells that match the antigen start making antibodies. Memory cells stay behind after the infection clears, so the next real exposure is fought before symptoms start.

Herd immunity is the same thing at the scale of a population. If enough people are immune, the germ runs out of people to infect, which protects newborns and people whose immune systems cannot be vaccinated. Measles needs about 95 percent coverage for that, which is why a small drop in vaccination can bring outbreaks back.`;

async function startViva() {
  const text = $('notes').value.trim();
  if (text.length < 80) { setStatus('Paste a little more first — at least a paragraph.'); return; }
  setStatus('Reading your notes…');
  try {
    const data = await post('/api/session', { text });
    state.sessionId = data.sessionId;
    $('sessionInfo').textContent = data.passages + (data.passages === 1 ? ' passage' : ' passages');
    $('ask').disabled = false;
    $('record').disabled = false;
    setStatus('Ready. Ask for your first question.');
    await nextQuestion();
  } catch (e) { setStatus(e.message); }
}

$('start').onclick = startViva;
$('sample').onclick = async () => {
  $('notes').value = SAMPLE;
  await startViva();
};

async function nextQuestion() {
  setStatus('Writing a question…');
  $('result').classList.add('hidden');
  try {
    const data = await post('/api/question', { sessionId: state.sessionId, language: 'hi-IN' });
    if (!data.question) { noteDegraded(data.degraded); setStatus('Could not write a question right now.'); return; }
    state.question = data.question;
    state.passageIndex = data.passageIndex;
    $('question').textContent = data.question;
    $('question').classList.remove('muted');
    $('submit').disabled = false;
    noteDegraded(data.degraded);
    if (!playAudio(data.audio)) speakLocal(data.question);
    setStatus('Answer out loud, then submit.');
  } catch (e) { setStatus(e.message); }
}

$('ask').onclick = nextQuestion;

$('record').onclick = async () => {
  if (state.recorder && state.recorder.state === 'recording') {
    state.recorder.stop();
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    state.chunks = [];
    // 16 kbps mono is plenty for speech, and keeps the upload under the host's 128 KB body limit.
    const rec = new MediaRecorder(stream, { mimeType: 'audio/webm', audioBitsPerSecond: 16000 });
    state.recorder = rec;
    rec.ondataavailable = (e) => { if (e.data.size) state.chunks.push(e.data); };
    rec.onstop = () => {
      clearTimeout(state.recTimer);
      clearInterval(state.recTick);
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
    state.recTick = setInterval(tick, 500);
    // Stop on its own well before the upload limit: 45 s at this bitrate is about 90 KB.
    state.recTimer = setTimeout(() => { if (rec.state === 'recording') rec.stop(); }, 45000);
  } catch (e) { setStatus('Microphone blocked: ' + e.message); }
};

$('submit').onclick = async () => {
  if (!state.sessionId || !state.question) return;
  setStatus('Marking your answer…');
  try {
    let audioBase64 = null;
    if (state.blob) {
      if (state.blob.size > 80000) {
        setStatus('That answer is too long to send. Keep it under about 40 seconds and try again.');
        return;
      }
      const buf = await state.blob.arrayBuffer();
      audioBase64 = toBase64(new Uint8Array(buf));
    }
    const typed = document.getElementById('transcriptInput')?.value?.trim();
    const data = await post('/api/answer', {
      sessionId: state.sessionId,
      question: state.question,
      passageIndex: state.passageIndex,
      audioBase64,
      mime: 'audio/webm',
      transcript: typed || undefined,
      language: 'hi-IN'
    });
    if (data.degraded) {
      noteDegraded(data.degraded);
      if (data.transcript) { showResult({ ...data, score: 0, verdict: 'partial', feedback: 'Marking paused: ' + (data.degraded.message || 'no credits').slice(0, 80) }); }
      else setStatus('Could not mark that answer right now.');
      return;
    }
    showResult(data);
  } catch (e) { setStatus(e.message); }
};

function showResult(data) {
  $('result').classList.remove('hidden');
  $('verdict').textContent = data.verdict || 'partial';
  $('verdict').className = 'pill ' + (data.verdict || 'partial');
  $('score').textContent = data.score != null ? data.score + '/100' : '';
  $('transcript').textContent = data.transcript ? 'You said: ' + data.transcript : '';
  $('feedback').textContent = data.feedback || '';
  $('followUp').textContent = data.followUp ? 'Follow-up: ' + data.followUp : '';
  if (!playAudio(data.audio)) speakLocal(data.feedback);
  setStatus('Ask for the next question when you are ready.');
}

fetch('/api/health').then((r) => r.json()).then((h) => {
  if (!h.hasKey) banner('No Sarvam API key on this server. Add SARVAM_API_KEY to .env and restart.');
}).catch(() => {});
