---
name: fiction-writing
description: >-
  Draft, revise, and polish fiction chapters in this repository following the
  author's prose cadence, seamless exposition (incluing), close-third POV
  discipline, and canon verification workflow. Use whenever writing, editing,
  or critiquing chapters under books/*/manuscript/.
---

# Fiction Writing & Polish Workflow

Follow these craft standards whenever drafting or polishing chapters in `books/*/manuscript/`.

## 1. Before Writing
1. Read `books/<slug>/STATUS.md`, `books/<slug>/bible/01-book-overview.md`, the relevant act brief (`bible/07*.md`), and any canon files touched by the scene (`02-timeline.md`, `04-ferryman-rules.md`, `05-characters.md`).
2. Verify every background detail against locked canon rules (for example: single titleholder per divine office, fixed Eastern Mediterranean gate anchor, local reach plus earned belief).

## 2. Prose Cadence & Rhythm
- **Target natural, varied momentum:** Model cadence on fast, cinematic close-third fantasy (such as Rachel Caine's *Ink and Bone*).
- **Avoid stacked clauses:** Do not write 35-50 word multi-subordinate-clause sentences or heavy participial stacks.
- **Avoid choppy staccato chains:** Do not break closely linked thoughts into flat 5-word declarative runs (`Subject verb. Subject verb. Subject verb.`). Combine linked beats naturally with `and`, `but`, `though`, or `while`.
- **Save short sentences for impact:** Use crisp 3-8 word sentences selectively for tension spikes, turns, and emotional beats.
- **Clean typography:** Never use em dashes (`—`). Avoid unnecessary italics on ordinary nouns/places and avoid `"X, not Y"` antithesis phrasing.

## 3. Show, Don't Tell (Seamless Incluing)
- **No blunt textbook rules:** Never pause the scene to explain a worldbuilding rule abstractly (e.g., *"Once a Ferryman gave up the office, the gates wouldn't carry them to Earth anymore"*). Embed rules inside lived memory, physical discomfort, habit, and immediate personal stakes.
- **Ground page 1 immediately:** Anchor the reader in one clear, recognizable human situation and physical place before introducing specialized terms. Strip obscure jargon and unnecessary haberdashery (e.g., `collar stud`, `iron row`, `brass-bound`).
- **Avoid arbitrary micro-details:** Do not invent hyper-specific unnamed geography or technical quizzes that the reader lacks context to care about. Tie tasks to concrete, intuitive actions that pay off across chapters.

## 4. Close-Third POV & Causality Audit
- **Relational naming:** Stay inside the viewpoint character's natural head. Elias thinks of Mirelle as `his mother` in narration (reserve her first name for other characters speaking to her).
- **Physical causality:** Verify exact cause-and-effect order in every beat (e.g., the hum dies and light vanishes *before* a hand freezes mid-stroke).
- **Sensory reaction over inventory dumps:** Filter sudden events through what the POV character physically feels, hears, and sees rather than listing counts or specs from an omniscient camera.

## 5. Pre-Save Verification Checklist
Before finishing a draft or polish pass:
1. Read the opening three paragraphs as a brand-new reader: is the situation clear without jargon overload?
2. Scan for any cluster of 4+ flat short sentences in a row (smooth them) or any 35+ word tangled sentence (split cleanly).
3. Scan for blunt exposition statements and convert each into character thought, sensory memory, or active consequence.
4. Confirm zero em dashes, zero stray italics, and clean alignment with `books/<slug>/bible/`.
5. Sync to local Resonare reading mode (`npm run sync:book`, no `--produce`) so the author can read immediately.
