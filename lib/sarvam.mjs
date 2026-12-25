// Thin Sarvam client. Every call throws SarvamError so callers can degrade cleanly.
const BASE = process.env.SARVAM_BASE_URL || 'https://api.sarvam.ai';

export class SarvamError extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.name = 'SarvamError';
    this.status = status;
    this.code = code;
  }
}

export const hasKey = () => Boolean(process.env.SARVAM_API_KEY);

async function call(path, init = {}) {
  if (!hasKey()) throw new SarvamError(0, 'missing_api_key', 'SARVAM_API_KEY is not set');
  const headers = { 'api-subscription-key': process.env.SARVAM_API_KEY, ...(init.headers || {}) };
  const res = await fetch(BASE + path, { ...init, headers });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* non-JSON body */ }
  if (!res.ok) {
    throw new SarvamError(res.status, data?.error?.code || 'http_' + res.status, data?.error?.message || text.slice(0, 200));
  }
  return data;
}

export async function chat(messages, { model = 'sarvam-105b', temperature = 0.3, json = false } = {}) {
  const body = { model, messages, temperature };
  if (json) body.response_format = { type: 'json_object' };
  const data = await call('/v2/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  return data?.choices?.[0]?.message?.content ?? '';
}

// Pick the voice from the script of the text, so English is read by an English voice
// and Hindi by a Hindi one without asking the caller.
export const voiceFor = (text) => (/[\u0900-\u097F]/.test(String(text)) ? 'hi-IN' : 'en-IN');

export async function speak(text, { model = 'bulbul:v3', speaker = 'shubh', language = null } = {}) {
  const data = await call('/text-to-speech', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: String(text).slice(0, 2500),
      target_language_code: language || voiceFor(text),
      speaker,
      model
    })
  });
  return data?.audios?.[0] || null;
}

// Saaras auto-detects when the language is left as unknown, which is what we want
// for an answer that may be English, Hindi or a mix.
export async function transcribe(buffer, { mime = 'audio/webm', language = 'unknown' } = {}) {
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mime }), 'answer.webm');
  form.append('model', 'saaras:v4');
  form.append('language_code', language);
  const data = await call('/speech-to-text', { method: 'POST', body: form });
  return { transcript: data?.transcript || '', language: data?.language_code || language };
}
