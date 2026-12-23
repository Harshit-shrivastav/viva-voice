# Viva Voice

Your own notes become a spoken viva. It asks a question out loud, listens to your answer, marks it against the exact passage you studied, and speaks back what you missed.

Built for the Sarvam Year-End Hackathon (Dec 2026), Learn a New Skill track.

## Why

Chat tutors grade typing. Understanding shows up when you have to explain out loud, and in India that explanation is often in Hindi, or in Hinglish. Viva Voice is built for the spoken answer: it hears you, marks you against your own material, and answers back in the same language.

## How it uses Sarvam

| Step | Model | What it does |
| --- | --- | --- |
| Question | `sarvam-105b` (`/v2/chat/completions`) | Reads one passage from your notes and writes a question that needs understanding, not recall |
| Answer | `saaras:v4` (`/speech-to-text`) | Transcribes your spoken answer |
| Marking | `sarvam-105b` | Scores the transcript against the passage only, lists what you got and missed, writes spoken feedback and a follow-up |
| Voice | `bulbul:v3` (`/text-to-speech`) | Speaks the question, the feedback and the follow-up |

## Run it

```bash
npm start          # http://localhost:3000
npm test           # engine tests, no network
```

Set `SARVAM_API_KEY` in `.env` (see `.env.example`). Node 20+; no dependencies.

## Degrading without credits

Sarvam's free plan starts at zero credits, so every call is wrapped: a 402 or a missing key never breaks the page. The question card stays usable, the UI shows a banner explaining why audio and marking are paused, and typed answers still work. The moment credits are added, the same code path runs with nothing to change.

## Layout

```
server.mjs          HTTP server, static files, three JSON endpoints
lib/sarvam.mjs      Sarvam client: chat, speak, transcribe; throws typed errors
lib/engine.mjs      passages, question prompt, marking prompt, degradation
public/             the page
test/               node --test
```

## Status

- Engine tested: 7/7 (`npm test`).
- Live Sarvam calls: auth accepted, blocked on zero credits (402). No paid call has been made.
- Not yet deployed, no repo pushed.
