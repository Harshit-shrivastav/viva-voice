# Viva Voice

Your own notes become a spoken viva. It asks a question out loud, listens to your answer, marks it against the exact passage you studied, and speaks back what you missed.

**Live:** https://viva.iamharshit.serv00.net

Built solo for the Sarvam Year-End Hackathon (Dec 2026), Learn a New Skill track.

![Viva Voice](docs/screenshot.png)

## Why

Chat tutors grade typing. Understanding shows up when you have to explain out loud, and in India that explanation is often in Hindi, or in Hinglish. Viva Voice is built for the spoken answer: it hears you, marks you against your own material, and answers back in the same language.

## How it uses Sarvam

| Step | Model | Endpoint | What it does |
| --- | --- | --- | --- |
| Question | `sarvam-105b` | `/v2/chat/completions` | Reads one passage from your notes and writes a question that needs understanding, not recall |
| Question voice | `bulbul:v3` | `/text-to-speech` | Speaks the question |
| Answer | `saaras:v4` | `/speech-to-text` | Transcribes your spoken answer |
| Marking | `sarvam-105b` | `/v2/chat/completions` | Scores the transcript against that passage only, lists what you got and missed, writes spoken feedback and a follow-up |
| Feedback voice | `bulbul:v3` | `/text-to-speech` | Speaks the marking back |

Three products in one loop: chat, speech to text, text to speech.

## What makes it different

- **The transcript is editable before it counts.** Speech to text runs as its own step, the student sees exactly what the examiner will mark, and can fix a misheard word before the mark is given. No mark is taken on a transcription the student never saw.
- **Marks can be argued.** An appeal is judged against the same passage and the student's own sentence, and comes back as a revised score with a reason.
- **Contradictions are caught against the student's own words.** When two answers disagree, the report card shows both quotes instead of averaging them into one number.
- **A viva survives a closed tab.** Sessions live on the server and every viva has a link, so a student can resume on the same question or share a finished card at `/r/<id>`.
- **Hindi and Hinglish work end to end.** The language switch covers the questions, the recognition and the feedback, and a Hinglish answer is marked on what it says, not the language it says it in.

## Run it

```bash
npm start          # http://localhost:3000
npm test           # engine tests, no network
```

Set `SARVAM_API_KEY` in `.env` (see `.env.example`). Node 20+; no dependencies.

## Degrading without credits

Sarvam's free plan starts at zero credits, so every call is wrapped: a 402 or a missing key never breaks the page. The question card stays usable, the UI shows a banner explaining why audio and marking are paused, and a typed answer still goes through the same path. The moment credits are added, nothing in the code changes.

## What changed

`CHANGELOG.md` lists every change that reached the live site, newest first.

## Layout

```
server.mjs          HTTP server, static files, three JSON endpoints
lib/sarvam.mjs      Sarvam client: chat, speak, transcribe; throws typed errors
lib/engine.mjs      passages, question prompt, marking prompt, degradation
public/             the page
test/               node --test
docs/               screenshots
CHANGELOG.md        what changed on the live site
```

## Status

- Engine tested: 7/7 (`npm test`).
- Live on a FreeBSD shared host under Passenger, HTTPS, key in a `0600` `.env`.
- The full loop is verified on the live site: a real question, a real spoken answer transcribed by Saaras, a marked score with spoken feedback, and a follow-up.
- Answers are recorded at 16 kbps mono and capped at 45 seconds, because the host rejects request bodies over 128 KB.
- Works on a phone: single column, no horizontal scroll.
