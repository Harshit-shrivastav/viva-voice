# Changelog

What changed on the live site, newest first. Every entry was deployed to https://viva.iamharshit.serv00.net and checked with a real request.

## 2026-12-29 - hear your own answer next to the mark

The marked screen now has a "Hear your answer" button beside the examiner's
feedback replay, so a student can hear what they actually said while reading
the words the examiner marked. It plays the recording kept in the page, so it
costs nothing and works offline. Hidden for typed answers, which have no
recording.

## 2026-12-29 - no phantom "Missing: NONE" line

The marking prompt lets the model answer a list with NONE. When it did, the
marked screen showed a bullet reading "Missing: NONE". Those placeholder
entries are now dropped before the mark is shown, so a clean answer shows a
clean list.

## 2026-12-28 - cleaner student quotes on the marked screen

The "you said" note under a missing point was wrapping the student's own
sentence in a second pair of quotes, which read as punctuation noise when
the sentence already carried quotes. The evidence text is now stripped of
its wrapping quotes before it is shown.

## 2026-12-28, afternoon (cycle 12): the phone

- **The phone layout is now the first thing built for, not an afterthought.** Judges open links on a phone. Under 520 pixels wide the header shrinks, the cards tighten, the question sits at 19 pixels, and the buttons pair up two to a row with full width tap targets instead of squeezing onto one line.
- **Record answer is the main control on a phone.** It runs the full width of the card at 50 pixels tall, and while recording it turns red and counts up on the button itself, "Stop recording 0:04", instead of leaving the only sign of recording in small grey text below the input. The status line keeps the same clock and the tap again to stop hint.
- **The mark is brought into view.** On a short screen the result could render below the fold after Submit, so the page now scrolls to it when it would not be visible, which is what a student reads after answering.
- Proven on the live site at a 390 by 844 phone viewport: the record button measures 342 by 50, turns rgb(179,38,30) and reads "Stop recording 0:04" while recording, the transcript still appears before marking, and after Submit the mark is on screen with the score visible.

## 2026-12-28, morning (cycle 11): hear the question again

- **"Hear it again" sits with the answer buttons.** A viva is heard once, so a student who missed a word had to reload the page and lose their place to hear the question a second time. The question is now kept for the session and a button repeats it, in whatever language it was asked.
- The mark's spoken feedback has the same button under it, so a student can replay what the examiner said about their answer.
- If the audio call failed and the page fell back to the browser's own voice, the button repeats that too.
- Proven live: on a real session the button appears with the question, clicking it starts the audio again, and the same button appears under the mark once the answer is marked.

## 2026-12-27, night (cycle 10): a finished viva is one click from the front page

- **"See a finished viva" on the landing page** opens a real, complete report card at /r/sample-viva, so a visitor who has never run a viva can see the whole thing in one click instead of pasting notes and answering questions first. That card carries every part of the flow: four marked answers, a refused appeal record, the "You said" block on each question, the weakest ideas and what to revise.
- **The contradiction catch now shows on the card.** A turn that came from the examiner catching the student contradicting themselves carries an amber note with both quotes: "The examiner caught a contradiction here. Earlier: ... Now: ...". Before this the catch was only visible live during the viva, so the one thing no other tutor does was invisible in the artifact people share.
- The catch is recorded whichever way it arrives, the dedicated check before a new question or the question prompt noticing it.
- Proven live: /r/sample-viva returns 200 and shows the caught-contradiction note on Q4 with the student's two answers quoted, and the landing page link is visible and points at it.

## 2026-12-27, afternoon (cycle 9): the report card shows what the student said

- **Each question on the report card now carries the answer it was marked against**, in a highlighted "You said: ..." block under the question. Before this the card showed the question, the missing points and the feedback, but never the student's own words, so anyone reading the card, the student later or a judge, could not see what the mark was actually about.
- The in-app report card has the same record: a new "Every question" section lists each question with what the student said and the mark, so the page a student lands on after a viva is a record of the viva and not just a score.
- Proven live: a real session's card at /r/023e103f-fbd9-481f-a46f-019f7a0d5c3c shows "You said: Chlorophyll absorbs red and blue light and reflects green light, which is why the leaf looks green." under the question it scored 0 for.
- The in-app weakest-ideas line now separates ideas the same way the card does instead of a comma run-on.

## 2026-12-27, midday (cycle 8): the report card reads properly

- **Weakest ideas are now the ideas the viva actually tested**, lowest mark first, one per line, instead of a comma-joined run-on from the report call. A card that used to say "anaerobic respiration chloroplast light, aerobic respiration water molecules" now says "anaerobic respiration products" on its own line.
- A card with no subject given no longer says "Untitled subject": it names the viva, for example "Viva on anaerobic respiration products".
- Report card times are shown in IST. The server runs in UTC, so every card was stamped five and a half hours behind his clock.
- Proven on the live site: a fresh one-answer viva produced a card reading "Viva on anaerobic respiration products · 27 Dec 2026, 11:57 am" with a single, clean weakest idea, and the older stored card picked up the new layout without being re-marked.

## 2026-12-26, night (cycle 7): the follow-up can be answered

- **The follow-up the mark ends on is now a question you can answer.** After a marked answer the result panel shows "Answer the follow-up" next to Next question. Pressing it puts that exact follow-up on the screen as the next question, same topic and same passage, so the examiner presses on the gap it just named instead of the student reading the question and moving on.
- The report card labels the answer it produced: "Q2 · follow-up on Q1 · ATP yield difference", so the record shows the examiner pressed and what came back.
- Proven live: a marked answer offered "What prevents the Calvin cycle from running in darkness?", the button asked exactly that, and the card carried the follow-up label on Q2.
- A follow-up can only be taken once per mark, and only while the viva still has questions left, so it cannot push a viva past its question count.
- Small fixes in the same pass: the quote on a marked point no longer uses an em dash ("you said: ..." in brackets instead), an unmarked score reads "not marked" instead of a bare dash, and an appeal with an unknown session or turn index returns 400 instead of 500.

## 2026-12-26, afternoon (cycle 6): the student sees what the examiner heard

- **A recorded answer is written down first, and the student can correct it before it is marked.** After you stop recording, the app shows "The examiner will mark exactly this:" with the transcript in an editable box. A word Saaras misheard can be fixed before the mark exists, instead of being marked against something you did not say and then appealed afterwards.
- Same Sarvam calls as before, just moved earlier: the speech-to-text now happens on its own `/api/v2/transcribe` request, so the credits cost of an answer is unchanged. If the transcription fails, the recording still goes to the examiner as before, and the page says so.
- If the box holds words, those words are what gets marked and the recording is not sent again.
- Proven live with a real recorded answer in the browser: the transcript appeared in the box, was edited, and the mark came back quoting the corrected sentence ("You said: A plant kept in darkness stops making sugar because photosynthesis needs light energy...").
- An appeal sent with an unknown session or turn index now returns 400 with the reason instead of a 500.

## 2026-12-26, midday

- **A viva can be reopened from a link.** `?session=<id>` puts the page straight back into that viva and asks the next question, which also means a reload or a dropped connection no longer loses your place. The question counter and the bar now reflect the answers already given instead of resetting to question one.

## 2026-12-26, late morning

- The refused-appeal line now says "The examiner points at: ..." instead of "The passage says: ...", because the quote can be the student's own sentence as well as a passage line, and labelling one as the other was wrong.

## 2026-12-26, morning

- `.gitignore` now covers `data/`, where reports and stored study material live, so running the app from a checkout can never commit a student's answers or notes.

## 2026-12-26, early hours (cycle 5)

- A refused appeal now reads as a refusal: "Appeal heard, and rejected. The mark stays at 40/100." followed by what was missing and the passage sentence, instead of a bare "The mark holds". A judge or a student should never mistake a refusal for the app failing.

## 2026-12-25, late night (cycle 4, part 2): the examiner remembers

- **The examiner now catches you contradicting yourself.** Before each new question it re-reads the student's last three answers, and if the latest one says the opposite of an earlier one it does not move on: it asks the student to settle it, quoting both. A "You said the opposite earlier" note appears above the question. Wording changes and extra detail are explicitly not treated as contradictions.
- Proven live: a student said oxygen is released when water splits, then said oxygen comes from the Calvin cycle. The next question was "Do you now agree that the oxygen released in photosynthesis comes from water splitting in the light reactions rather than from the Calvin cycle?" with the challenge flag set.
- The check is its own small call so a failure can never block the next question, and the question prompt carries the same rule as a second line of defence.
- The conceded point from an appeal no longer lingers on the Missing list: it moves to Got, and a pass clears the missing list entirely. Re-shot on the live site after the fix.

## 2026-12-25, late night (cycle 4): the mark can be argued with

- **"Argue this mark" is live.** After any marked answer the student can press it, say what they think the mark missed, and the examiner re-reads the answer word for word. If the words are there it concedes, quotes the student's own sentence, raises the mark and moves the point from Missing to Got. If the words are not there it holds, and quotes the passage sentence the answer failed to say. The examiner is told not to concede because the student is unhappy, only because the words are in the answer.
- Proven live, both directions:
  - Conceded: an answer marked 60 for missing "why leaves look green" was appealed with the student pointing at their own phrasing, and the examiner conceded 60 to 80 with the quote "chlorophyll which takes in light, mostly the red and the blue, and green bounces off it". Verdict moved to correct.
  - Held: an answer that did not address the question was appealed and the mark stayed at 10, with the examiner quoting the passage line that was missing.
- The appeal is saved with the report, so the shared card shows "The student appealed and the examiner conceded: 60 to 80" with the quote. That is the point: every mark comes with a receipt, and a wrong mark can be overturned by the student's own words.
- Conceded points move from Missing to Got on the page as well, so the card cannot show the same point as both earned and missing.

## 2026-12-25, night (cycle 3, part 4)

- The progress panel belongs to the start screen: it now hides during a viva and on the report card, instead of sitting above the question.
- The question counter no longer jumps ahead while you are reading your mark: it reads "Question 1 of 6 · marked" with the result, then moves to the next question.

## 2026-12-25, night (cycle 3, part 3)

- **A device token closes the last privacy gap.** The student id alone no longer opens the history or the stored material: the browser also holds a random token, sends it with every request, and the server binds it the first time it sees it. After that, that id works only with that token. Devices that already had an id get a token silently on their next visit and keep their history.
- Proven live, ten checks: id with no token 401, id with a short token 401, first real token binds and returns 200, the same id with a wrong token 401, with the right token 200, an old id with a fresh token binds and sees its two earlier sessions, that old id with no token 401, and a shared report card still opens with no token at all. In the browser: the progress panel loads with the right token and stays hidden with a wrong one.
- A session only saves history and material under a student id whose token checked out, so a stranger cannot write into someone else's history.

## 2026-12-25, night (cycle 3, part 2)

- **The page chrome follows the chosen language.** Pick हिंदी and the headings, buttons, placeholders, the progress panel, the trend line and the "missed N times" labels all switch with it, so a Hindi student no longer reads a Hindi question under English buttons. Hinglish has its own wording. Idea labels inside the weak-idea chips stay as the examiner named them in that session.
- **Privacy check on the shared card, done and clean.** A shared report card renders only the report: score, summary, solid, shaky, weakest ideas, revise-first, per-idea table and per-question evidence. The stored study material is never rendered; the last 40 characters of the material do not appear anywhere in the card, and the word "material" does not appear at all. `/data/...`, `/public/../data/...` and percent-encoded traversal on `/r/` all return 404 or 400, so the report JSON is not reachable from the web root.
- New devices get a 24 character random student id (was 8 characters) for the progress history.

## 2026-12-25, night (cycle 3)

- **The memory is visible: a progress panel above the notes box.** A returning student sees their last vivas with date, subject and score (each linking to its shared card), a small bar trend across them ("2 marked vivas · latest 0, first 90 (down 90)"), and every idea they keep missing with how many times. One button, "Continue where I left off", reloads their last material and starts a new viva seeded with those weak ideas, so the second sitting begins where the first one hurt.
- There is now an optional Subject field on the start screen, so past vivas and shared cards are labelled with something a student recognises.
- `/api/v2/history` returns sessions, trend and per-idea counts; `/api/v2/last-material` returns the most recent material (capped at 20,000 characters, stored with the report).
- Proven live with two real sessions on the same device: 90/100 then 0/100, the panel showing both, the trend line, four weak ideas with counts, and the continue button producing a fresh question from the stored material.

## 2026-12-25, afternoon (cycle 2, part 2)

- **A viva survives the credits running out.** Before this, a failed marking call lost the student's answer: it was never recorded and the session had no memory of it. Now a failed mark still records the answer as unmarked, the page keeps the answer in the box, says "Sarvam credits ran out, so this step is paused. Everything you have answered so far is kept.", and offers both Submit answer (to retry the same answer, which replaces the unmarked record rather than duplicating it) and Next question. If the question writer fails instead, the page says the next question could not be written and offers "See what I have so far", so the viva never dead-ends.
- **A report card is still produced when nothing could be marked.** It says plainly that the answers were saved and marking did not finish, instead of inventing a score. Scores average only the answers that were actually marked, and the shared card marks each unmarked question "not marked".
- Proven end to end against a stub Sarvam that returns the real 402 credit error: the plain line appeared, the answer stayed in the box, progress moved on, and the report came back as 0 marked, 1 unmarked with the plain summary. The live site was checked after deploy and still marks normally (a real answer scored 60 partial).

## 2026-12-25, afternoon (cycle 2)

- **A PDF chapter, not just a pasted paragraph.** The start screen takes a PDF (or a text file), reads it in the browser with pdf.js (self-hosted, no CDN at judging time), and drops the text into the notes box with "Read 2 pages · 2,399 characters" so the student can see what was picked up. Up to 60 pages, capped at 90,000 characters. Scanned image PDFs are refused with a plain line instead of failing silently.
- Verified live with a two page Biology chapter: the file was read as 2 pages and 2,399 characters, and the first question came from that PDF ("What happens to the ATP yield per glucose when a cell performs anaerobic respiration...") with evidence quoting the chapter word for word.
- `server.mjs` now serves `.mjs` as JavaScript, which the pdf.js module and worker need.

## 2026-12-25, night

- **Report cards are kept and can be shared.** A finished viva is saved on the server, and the report card gets a link (`/r/<session>`) that opens a read-only page for a teacher or a parent. No login, no editing, works on a phone. Verified live: a one-answer session produced `https://viva.iamharshit.serv00.net/r/03ca9ce1-fa23-45b9-9354-8a53917128da`, which shows the score, the summary, the weakest ideas, what to revise first, a per-idea table and the evidence for every question.
- **Per-student history.** The page remembers a student on that device and sends the last sessions' weak ideas into the next viva, so a second session starts where the first one hurt. `/api/v2/history` returns the last 50 sessions and the weak-topic list.
- Reports are written atomically to `data/reports` and `data/students`; ids are sanitised, so a crafted link cannot read another file.

## 2026-12-25, evening

- **English, Hindi and Hinglish, end to end.** A three-way switch on the start screen. The question is written in the chosen style, the marking feedback and follow-up are written in it too, and the spoken voice follows the script. Verified live: a Hindi session asked "टीके में मौजूद एंटीजन को शरीर बाहरी क्यों मानता है?" and marked with "आपका उत्तर पत्ती के रंग से संबंधित था..."; a Hinglish session asked "Explain why oxygen release hota hai jab paani molecules split hote hain is process mein?" and marked in Hinglish.
- Answers are always transcribed with language auto-detect, and the marking prompt states that a mixed answer is judged on content, never on the language or the grammar.
- The page chrome (buttons, status lines) is still English; only what the student reads as content is localised.

## 2026-12-25, later the same day

- **A viva session, not a single question.** A session is now several questions drawn from different passages, with a progress line ("Question 3 of 6"). If the notes are short it asks fewer questions rather than repeating itself; if a paragraph is long it splits it further so there is always fresh material.
- **Adaptive.** Every question carries a topic. Score under 60 and the next question presses the same idea from a different angle, with what was missed handed to the question writer. Two tries on one idea and it moves on, so nobody gets stuck.
- **Marks with evidence.** Each earned point quotes the student's own words that earned it. Each lost point names the passage point and what was missing, in the same terms. Verified live: an answer about memory cells marked 0 against a herd-immunity question, with both missing points quoted and explained.
- **Report card.** At the end: score out of 100, a two sentence summary, what was solid, what was shaky, the two weakest ideas, one thing to revise first, and a per-idea table with attempts and scores. Verified live on a three question session: 33/100, weakest idea stomatal water balance, revise first spelled out.
- **One thing per question.** The question writer now asks single-part questions only, after a live session produced a two-part question that was unfair to mark.
- **Stable topics.** The same idea keeps one label across a session, so the report card does not list it three times under three names.
- **Phone-first page.** Three states on one page: start, session, report card. After marking, the recorder and the typed box step out of the way and only Next is left.
- Engine tests now 22, covering the parsers, the passage splitter, the topic labels and the session counters.

## 2026-12-25, morning

- **Try a sample.** A second button under the notes loads a short chapter on vaccines and herd immunity and starts the viva straight away, so a first-time visitor hears a real question in about eight seconds without pasting anything. Measured: click to spoken question 7.4 s. After it, marking a typed answer returned 90/100 correct with feedback and a follow-up.
- **Recording timer.** While the microphone is open the page shows "Recording… 0:23 (tap again to stop)" so a long answer has a visible clock and the 45 second cap is not a surprise.
- **Marking rewrite.** The marker asked sarvam-105b for JSON and got valid JSON with zeroed fields and the real reasoning only in the feedback line, so every answer scored 0. It now asks for six labelled plain-text lines (SCORE, VERDICT, GOT, MISSED, FEEDBACK, FOLLOWUP) and parses those, with JSON as a fallback. Live proof on one passage: near-verbatim 100 correct, differently worded correct 90 correct, wrong answer about mitochondria 0 wrong, and got and missed agree with the feedback in all three.
- **Upload fix.** Every spoken answer used to fail on submit: the page base64-encoded the whole recording in one `String.fromCharCode` call and blew the stack past about 100 KB. Now chunked. The host also rejects request bodies over 128 KB, so recordings are 16 kbps mono with a 45 second cap, about 18 KB for nine seconds, and an over-long answer gets a plain message instead of a failure.
- **Language.** Saaras auto-detects instead of being told Hindi, and the spoken voice follows the script of the text, so an English question is read by an English voice and an English answer no longer comes back in Devanagari.
- **Small fixes.** "1 passage" instead of "1 passages", no spellcheck squiggles under chemical names in the notes box, MIT license, screenshots at desktop and phone size in the README.

## 2026-12-24

- README rewritten around the live link, with screenshots and the real status.
- Repository scanned end to end for anything unsafe to publish: every commit, every blob, every path ever committed, both branches, no keys, no `.env`, no connection strings, nothing personal beyond the live URL.
