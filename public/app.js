const $ = (id) => document.getElementById(id);
const randomHex = (n) => {
  const bytes = new Uint8Array(n);
  if (self.crypto && self.crypto.getRandomValues) self.crypto.getRandomValues(bytes);
  else bytes.forEach((_, i) => { bytes[i] = Math.floor(Math.random() * 256); });
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
};

// The device token proves this browser is the one that owns the student id.
const studentToken = (() => {
  try {
    let t = localStorage.getItem('viva.token');
    if (!t || t.length < 16) { t = randomHex(24); localStorage.setItem('viva.token', t); }
    return t;
  } catch { return ''; }
})();

const studentId = (() => {
  try {
    let id = localStorage.getItem('viva.student');
    if (!id) {
      id = 's' + randomHex(12);
      localStorage.setItem('viva.student', id);
    }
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
  // The progress panel belongs to the start screen, not on top of a live viva.
  const panel = $('progressPanel');
  if (panel) panel.classList.toggle('hidden', view !== 'view-start' || !panel.dataset.has);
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
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-viva-token': studentToken }, body: JSON.stringify({ ...body, studentToken }) });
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

// ---------------------------------------------------------------- chrome

// Only the page furniture is translated here: buttons, headings, placeholders.
// Everything the viva itself says already follows the chosen language from the server.
const CHROME = {
  en: {
    sub: 'Your own notes become an oral exam. Answer out loud, get marked against the passage you studied.',
    progress: 'Your progress', losing: 'Where you keep losing marks', past: 'Past vivas', cont: 'Continue where I left off',
    material: 'Your material', lang: 'Language', notesPh: 'Paste a chapter, lecture notes or a summary. A few paragraphs is enough; a whole chapter is fine.',
    subjectPh: 'Subject (optional), for example Biology ch.6', upload: 'Upload a PDF or text file', start: 'Start the viva', sample: 'Try a sample', sampleCard: 'See a finished viva',
    record: 'Record answer', stopRec: 'Stop recording', submit: 'Submit answer', next: 'Next question', press: 'Answer the follow-up', replay: 'Hear it again', replayMine: 'Hear your answer', report: 'See your report card', everyQuestion: 'Every question', youSaid: 'You said',
    typedPh: 'Or type your answer instead of speaking', heardLabel: 'The examiner will mark exactly this:',
    heardStatus: 'That is what the examiner heard. Fix any word it got wrong, then submit.',
    heardFail: 'Could not catch the words just now. Submit and the examiner will listen to the recording itself.',
    heardEmpty: 'It did not catch any words. Try again, or type the answer.',
    reportCard: 'Report card', solid: 'What was solid', shaky: 'What was shaky',
    weakest: 'Weakest ideas', revise: 'Revise this first', byIdea: 'By idea', again: 'Start another viva', share: 'Share this report card',
    idea: 'Idea', answers: 'Answers', score: 'Score', nothing: 'Nothing yet.',
    challengeTitle: 'You said the opposite earlier', challengeBody: 'The examiner is asking you to settle it.',
    appeal: 'Argue this mark', appealPh: 'Point at your own words. What did the mark miss?', appealSend: 'Send my argument',
    appealWait: 'The examiner is re-reading your answer…', appealUp: 'The examiner conceded', appealHold: 'The mark stays', appealHeard: 'Appeal heard, and rejected.', appealFail: 'That did not go through.',
    trendMarked: 'marked vivas', latest: 'latest', first: 'first', up: 'up', down: 'down', steady: 'steady', one: 'One marked viva so far.', missedCount: 'missed {n} {s}', times: 'times', time: 'time'
  },
  hi: {
    sub: 'आपके नोट्स से मौखिक परीक्षा। बोलकर जवाब दें, उसी पैराग्राफ के आधार पर नंबर मिलेंगे।',
    progress: 'आपकी प्रगति', losing: 'जहाँ बार बार नंबर कटते हैं', past: 'पिछली परीक्षाएँ', cont: 'जहाँ छोड़ा था वहीं से शुरू करें',
    material: 'आपकी सामग्री', lang: 'भाषा', notesPh: 'अध्याय, नोट्स या सारांश पेस्ट करें। कुछ पैराग्राफ काफी हैं, पूरा अध्याय भी ठीक है।',
    subjectPh: 'विषय (वैकल्पिक), जैसे जीव विज्ञान अध्याय 6', upload: 'PDF या टेक्स्ट फ़ाइल चुनें', start: 'परीक्षा शुरू करें', sample: 'नमूना देखें', sampleCard: 'पूरी परीक्षा देखें',
    record: 'जवाब रिकॉर्ड करें', stopRec: 'रिकॉर्डिंग रोकें', submit: 'जवाब जमा करें', next: 'अगला सवाल', press: 'फ़ॉलो-अप का जवाब दें', replay: 'फिर से सुनें', replayMine: 'अपना जवाब सुनें', report: 'रिपोर्ट कार्ड देखें', everyQuestion: 'हर सवाल', youSaid: 'आपने कहा',
    typedPh: 'या बोलने की जगह जवाब टाइप करें', heardLabel: 'परीक्षक ठीक यही शब्द जाँचेगा:',
    heardStatus: 'परीक्षक ने यही सुना। कोई शब्द गलत पकड़ा हो तो ठीक करें, फिर जमा करें।',
    heardFail: 'अभी शब्द नहीं पकड़ पाए। जमा करें, परीक्षक रिकॉर्डिंग खुद सुनेगा।',
    heardEmpty: 'कोई शब्द नहीं पकड़ा। फिर कोशिश करें या जवाब टाइप करें।',
    reportCard: 'रिपोर्ट कार्ड', solid: 'क्या मजबूत था', shaky: 'क्या कमजोर था',
    weakest: 'सबसे कमजोर बिंदु', revise: 'पहले यह दोहराएँ', byIdea: 'बिंदु के अनुसार', again: 'नई परीक्षा शुरू करें', share: 'यह रिपोर्ट कार्ड साझा करें',
    idea: 'बिंदु', answers: 'जवाब', score: 'नंबर', nothing: 'अभी कुछ नहीं।',
    challengeTitle: 'आपने पहले उल्टा कहा था', challengeBody: 'परीक्षक आपसे इसे साफ़ करने को कह रहा है।',
    appeal: 'इस नंबर पर सवाल उठाएँ', appealPh: 'अपने ही शब्दों की ओर इशारा करें। नंबर में क्या छूटा?', appealSend: 'मेरी बात भेजें',
    appealWait: 'परीक्षक आपका जवाब फिर पढ़ रहा है…', appealUp: 'परीक्षक ने मान लिया', appealHold: 'नंबर वही रहेगा', appealHeard: 'अपील सुन ली गई, और खारिज हुई।', appealFail: 'यह नहीं गया।',
    trendMarked: 'परीक्षाओं के नंबर', latest: 'नवीनतम', first: 'पहला', up: 'ऊपर', down: 'नीचे', steady: 'स्थिर', one: 'अभी एक ही परीक्षा के नंबर हैं।', missedCount: '{n} बार छूटा', times: 'बार', time: 'बार'
  },
  hinglish: {
    sub: 'Aapke notes se oral exam. Bolke jawab do, usi passage ke against marks milenge.',
    progress: 'Aapki progress', losing: 'Jahan baar baar marks kat rahe hain', past: 'Pichhli vivas', cont: 'Jahan chhoda tha wahan se shuru karo',
    material: 'Aapka material', lang: 'Language', notesPh: 'Chapter, notes ya summary paste karo. Kuch paragraphs kaafi hain, poora chapter bhi theek hai.',
    subjectPh: 'Subject (optional), jaise Biology ch.6', upload: 'PDF ya text file chuno', start: 'Viva shuru karo', sample: 'Sample dekho', sampleCard: 'Poora viva dekho',
    record: 'Jawab record karo', stopRec: 'Recording roko', submit: 'Jawab submit karo', next: 'Agla sawaal', press: 'Follow-up ka jawab do', replay: 'Phir se suno', replayMine: 'Apna jawab suno', report: 'Report card dekho', everyQuestion: 'Har sawaal', youSaid: 'Aapne kaha',
    typedPh: 'Ya bolne ki jagah jawab type karo', heardLabel: 'Examiner theek yahi shabd jaanchega:',
    heardStatus: 'Examiner ne yahi suna. Koi shabd galat pakda ho to theek karo, phir submit karo.',
    heardFail: 'Abhi shabd nahi pakad paye. Submit karo, examiner recording khud sunega.',
    heardEmpty: 'Koi shabd nahi pakda. Phir try karo ya jawab type karo.',
    reportCard: 'Report card', solid: 'Kya strong tha', shaky: 'Kya kamzor tha',
    weakest: 'Sabse kamzor ideas', revise: 'Pehle yeh revise karo', byIdea: 'Idea ke hisaab se', again: 'Naya viva shuru karo', share: 'Yeh report card share karo',
    idea: 'Idea', answers: 'Jawab', score: 'Score', nothing: 'Abhi kuch nahi.',
    challengeTitle: 'Aapne pehle ulta kaha tha', challengeBody: 'Examiner aapse yeh clear karne ko keh raha hai.',
    appeal: 'Is mark par sawaal uthao', appealPh: 'Apne hi shabdon ki taraf ishara karo. Mark mein kya chhoot gaya?', appealSend: 'Meri baat bhejo',
    appealWait: 'Examiner aapka jawab phir padh raha hai…', appealUp: 'Examiner ne maan liya', appealHold: 'Mark wahi rahega', appealHeard: 'Appeal sun li gayi, aur reject hui.', appealFail: 'Yeh nahi gaya.',
    trendMarked: 'marked vivas', latest: 'latest', first: 'first', up: 'up', down: 'down', steady: 'steady', one: 'Abhi ek hi viva ke marks hain.', missedCount: '{n} baar chhoota', times: 'times', time: 'time'
  }
};

function applyChrome(lang) {
  const t = CHROME[lang] || CHROME.en;
  for (const el of document.querySelectorAll('[data-i18n]')) {
    const v = t[el.getAttribute('data-i18n')];
    if (v) el.textContent = v;
  }
  for (const el of document.querySelectorAll('[data-i18n-ph]')) {
    const v = t[el.getAttribute('data-i18n-ph')];
    if (v) el.placeholder = v;
  }
  document.documentElement.lang = lang === 'hi' ? 'hi' : 'en';
}

// ---------------------------------------------------------------- progress

const fmtDate = (iso) => {
  try { return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); } catch { return ''; }
};

function renderProgressPanel(h) {
  const panel = $('progressPanel');
  const sessions = (h && h.sessions) || [];
  if (!sessions.length) { panel.classList.add('hidden'); delete panel.dataset.has; return; }
  panel.dataset.has = '1';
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
    const c = CHROME[state.language] || CHROME.en;
    $('trendLine').textContent = trend.length + ' ' + c.trendMarked + ' · ' + c.latest + ' ' + last + ', ' + c.first + ' ' + first
      + (delta > 0 ? ' (' + c.up + ' ' + delta + ')' : delta < 0 ? ' (' + c.down + ' ' + Math.abs(delta) + ')' : ' (' + c.steady + ')');
  } else {
    $('trendLine').textContent = (CHROME[state.language] || CHROME.en).one;
  }

  const stats = (h && h.stats) || [];
  const wrap = $('weakStats');
  wrap.innerHTML = '';
  if (!stats.length) { wrap.textContent = (CHROME[state.language] || CHROME.en).nothing; }
  for (const s of stats.slice(0, 8)) {
    const chip = document.createElement('span');
    chip.className = 'tag';
    chip.innerHTML = '<b></b> <span class="muted"></span>';
    chip.children[0].textContent = s.topic;
    const c = CHROME[state.language] || CHROME.en;
    chip.children[1].textContent = String(c.missedCount || 'missed {n} {s}').replace('{n}', s.count).replace('{s}', s.count === 1 ? c.time : c.times);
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
    const h = await post('/api/v2/history', { studentId, studentToken });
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
    applyChrome(state.language);
    if (state.history) renderProgressPanel(state.history);
  };
});

$('continueLast').onclick = async () => {
  const btn = $('continueLast');
  btn.disabled = true;
  const old = btn.textContent;
  btn.textContent = 'Fetching your last material…';
  try {
    const r = await fetch('/api/v2/last-material?studentId=' + encodeURIComponent(studentId) + '&token=' + encodeURIComponent(studentToken)).then((x) => x.json());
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

applyChrome(state.language || 'en');
loadHistory();

// A viva can be reopened from a link: ?session=<id> puts the page straight back into it.
(() => {
  try {
    const wanted = new URLSearchParams(location.search).get('session');
    if (!wanted) return;
    state.sessionId = wanted;
    show('view-session');
    loadQuestion(true);
  } catch { /* a bad link just leaves the start screen */ }
})();

const pdfInput = $('pdf');
if (pdfInput) pdfInput.onchange = () => handleFile(pdfInput.files && pdfInput.files[0]);

$('start').onclick = () => startViva();
$('sample').onclick = () => { $('notes').value = SAMPLE; startViva(SAMPLE); };

// ---------------------------------------------------------------- session

function renderProgress() {
  const n = Math.min(state.answered + 1, state.total);
  const label = state.answered >= state.total ? 'Viva complete'
    : state.resultShown ? 'Question ' + state.answered + ' of ' + state.total + ' · marked'
      : 'Question ' + n + ' of ' + state.total;
  $('progress').textContent = label;
  $('bar').style.width = Math.round((state.answered / state.total) * 100) + '%';
}

async function loadQuestion(force = false, useFollowUp = false) {
  if (state.busy && !force) return;
  state.busy = true;
  state.resultShown = false;
  $('result').classList.add('hidden');
  $('next').classList.add('hidden');
  if ($('challengeNote')) $('challengeNote').classList.add('hidden');
  $('record').classList.remove('hidden');
  $('submit').classList.remove('hidden');
  if ($('press')) $('press').classList.add('hidden');
  if ($('replayQ')) $('replayQ').classList.add('hidden');
  if ($('replayFb')) $('replayFb').classList.add('hidden');
  if ($('replayMine')) $('replayMine').classList.add('hidden');
  $('transcriptInput').classList.remove('hidden');
  $('submit').disabled = true;
  $('record').disabled = false;
  $('record').textContent = 'Record answer';
  $('transcriptInput').value = '';
  state.blob = null;
  showHeard(false);
  $('transcriptInput').value = '';
  banner('', 'banner2');
  renderProgress();
  setStatus('Writing your question…');
  try {
    const data = await post('/api/v2/next', { sessionId: state.sessionId, useFollowUp: Boolean(useFollowUp) });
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
    if (typeof data.answered === 'number') state.answered = data.answered;
    if (typeof data.total === 'number') state.total = data.total;
    renderProgress();
    state.question = data.question;
    state.topic = data.topic || '';
    state.passageIndex = data.passageIndex;
    $('question').textContent = data.question;
    const note = $('challengeNote');
    if (note) {
      note.classList.toggle('hidden', !data.challenge);
      if (data.challenge) {
        const bits = [];
        if (data.challengeEarlier) bits.push('Earlier: "' + data.challengeEarlier + '"');
        if (data.challengeLatest) bits.push('Now: "' + data.challengeLatest + '"');
        $('challengeText').textContent = bits.length ? bits.join('  ·  ') : (CHROME[state.language] || CHROME.en).challengeBody;
      }
    }
    $('topicLine').textContent = data.topic ? 'Testing: ' + data.topic + (data.pressing ? ' (going deeper)' : '') : '';
    setStatus('Answer out loud, or type below.');
    $('submit').disabled = false;
    state.qAudio = data.audio || null;
    state.qText = data.question || '';
    if ($('replayQ')) $('replayQ').classList.remove('hidden');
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

// A viva is heard once. If a word was missed, say it again instead of reloading the page.
$('replayQ').onclick = () => {
  if (!playAudio(state.qAudio)) speakLocal(state.qText);
};
$('replayMine').onclick = () => {
  // The student hears what they actually said, next to the words the examiner marked.
  if (!state.blob) return;
  const url = URL.createObjectURL(state.blob);
  const el = new Audio(url);
  el.onended = () => URL.revokeObjectURL(url);
  el.play();
};

$('replayFb').onclick = () => {
  if (!playAudio(state.fbAudio)) speakLocal(state.fbText);
};

$('press').onclick = () => {
  if (state.busy) return;
  loadQuestion(true, true);
};

$('appealBtn').onclick = () => {
  $('appealForm').classList.remove('hidden');
  $('appealText').focus();
};

$('appealSend').onclick = async () => {
  const c = CHROME[state.language] || CHROME.en;
  const text = ($('appealText').value || '').trim();
  const out = $('appealResult');
  if (text.length < 8) { out.textContent = 'Say a little more first.'; return; }
  out.textContent = c.appealWait;
  $('appealSend').disabled = true;
  try {
    const r = await post('/api/v2/appeal', { sessionId: state.sessionId, turnIndex: state.turnIndex, text });
    if (r.degraded) { out.textContent = c.appealFail; noteDegraded(r.degraded); return; }
    if (r.conceded) {
      out.textContent = c.appealUp + ': ' + r.oldScore + ' → ' + r.newScore + '. ' + (r.reason || '') + (r.quote ? ' "' + r.quote + '"' : '');
      $('score').textContent = r.newScore + '/100';
      const v = $('verdict');
      v.textContent = r.newScore >= 70 ? 'correct' : 'partial';
      v.className = 'pill ' + v.textContent;
      // The conceded point moves from Missing to Got, so the card stops contradicting itself.
      if (Array.isArray(r.got) && Array.isArray(r.missed)) {
        const got = $('gotList');
        got.innerHTML = '';
        for (const g of r.got) {
          const li = document.createElement('li');
          li.textContent = g.point;
          if (g.evidence) {
            const q = document.createElement('span');
            q.className = 'muted';
            q.textContent = ' (you said: ' + String(g.evidence).replace(/^[\s"']+|[\s"']+$/g, '') + ')';
            li.appendChild(q);
          }
          got.appendChild(li);
        }
        const missed = $('missedList');
        missed.innerHTML = '';
        for (const m of r.missed) {
          const li = document.createElement('li');
          li.textContent = 'Missing: ' + m.point + (m.evidence ? ' (' + m.evidence + ')' : '');
          missed.appendChild(li);
        }
      }
    } else {
      out.textContent = c.appealHeard + ' ' + c.appealHold + ' at ' + r.oldScore + '/100. ' + (r.reason || '') + (r.quote ? ' The examiner points at: "' + r.quote + '"' : '');
    }
    $('appealForm').classList.add('hidden');
    $('appealBtn').classList.add('hidden');
  } catch (e) {
    out.textContent = c.appealFail + ' ' + e.message;
  } finally {
    $('appealSend').disabled = false;
  }
};

// Ask the live app what Saaras heard, without marking anything yet.
async function hearIt(blob) {
  try {
    const buf = await blob.arrayBuffer();
    const r = await post('/api/v2/transcribe', { audioBase64: toBase64(new Uint8Array(buf)), mime: 'audio/webm' });
    if (r && r.degraded) return null;
    if (r && typeof r.transcript === 'string') return r.transcript.trim();
    return null;
  } catch { return null; }
}

function showHeard(on) {
  const el = $('heardLabel');
  if (el) el.classList.toggle('hidden', !on);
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
      $('record').classList.remove('recording');
      const c = CHROME[state.language] || CHROME.en;
      setStatus('Answer recorded (' + Math.round(state.blob.size / 1024) + ' KB). Working out what you said…');
      // The examiner writes down what it heard before it marks. A misheard word is the
      // student's to fix, not a mark they have to appeal afterwards.
      hearIt(state.blob).then((text) => {
        if (text) {
          $('transcriptInput').value = text;
          showHeard(true);
          setStatus(c.heardStatus);
        } else if (text === '') {
          showHeard(false);
          setStatus(c.heardEmpty);
        } else {
          showHeard(false);
          setStatus(c.heardFail);
        }
      });
    };
    rec.start();
    $('record').textContent = 'Stop recording';
    const startedAt = Date.now();
    $('record').classList.add('recording');
    const tick = () => {
      const secs = Math.floor((Date.now() - startedAt) / 1000);
      const clock = Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0');
      const c = CHROME[state.language] || CHROME.en;
      $('record').textContent = (c.stopRec || 'Stop recording') + ' ' + clock;
      setStatus('Recording… ' + clock + ' (tap again to stop)');
    };
    tick();
    state.tick = setInterval(tick, 500);
    state.timer = setTimeout(() => { if (rec.state === 'recording') rec.stop(); }, 45000);
  } catch (e) {
    setStatus('Microphone blocked: ' + e.message + '. You can type the answer instead.');
  }
};

function renderResult(d) {
  state.turnIndex = d.index != null ? d.index : (state.answered || 1);
  $('appealForm').classList.add('hidden');
  $('appealText').value = '';
  $('appealResult').textContent = '';
  $('appealBtn').classList.remove('hidden');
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
      q.textContent = ' (you said: ' + String(g.evidence).replace(/^[\s"']+|[\s"']+$/g, '') + ')';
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
    // If the box holds words, those are what the examiner marks: the recording is not sent again.
    if (state.blob && !typed) {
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
    state.resultShown = true;
    renderResult(data);
    renderProgress();
    setStatus('');
    state.fbAudio = data.audio || null;
    state.fbText = data.feedback || '';
    if ($('replayFb')) $('replayFb').classList.toggle('hidden', !data.feedback);
    if ($('replayMine')) $('replayMine').classList.toggle('hidden', !state.blob);
    if (!playAudio(data.audio)) speakLocal(data.feedback);
    $('next').classList.remove('hidden');
    const rr = $('result').getBoundingClientRect();
    if (rr.top > window.innerHeight * 0.55 || rr.bottom > window.innerHeight + 40) {
      $('result').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    if ($('press')) $('press').classList.toggle('hidden', !data.followUp || state.answered >= state.total);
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
    $('weakest').textContent = (r.weakest || []).join(' · ') || 'Not enough answers to tell.';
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
    const turnsBox = $('reportTurns');
    if (turnsBox) {
      const c = CHROME[state.language] || CHROME.en;
      turnsBox.innerHTML = '';
      for (const t of (r.turns || [])) {
        const card = document.createElement('div');
        card.style.cssText = 'border-top:1px solid var(--line);padding:10px 0';
        const head = document.createElement('div');
        head.className = 'muted';
        head.textContent = 'Q' + t.index + (t.followUpTo ? ' · follow-up on Q' + t.followUpTo : '') + ' · ' + (t.topic || '') + ' · ' + (t.score == null ? 'not marked' : t.score + '/100');
        const q = document.createElement('div');
        q.style.marginTop = '4px';
        q.textContent = t.question || '';
        card.appendChild(head);
        card.appendChild(q);
        if (t.transcript) {
          const said = document.createElement('div');
          said.className = 'muted';
          said.style.cssText = 'margin-top:6px;border-left:3px solid var(--line);padding-left:10px';
          said.textContent = c.youSaid + ': ' + t.transcript;
          card.appendChild(said);
        }
        turnsBox.appendChild(card);
      }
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
    $('reportScore').textContent = 'not marked';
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
