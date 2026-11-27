# ContextCon: Remember Everything — submission packet

## Where and when
- **Submit on HackerEarth:** https://www.hackerearth.com/community/challenges/hackathon/contextcon-remember-everything/
  (register: `.../contextcon-remember-everything/?register=true`; log in, then use the challenge's Submission tab)
- Landing page and rules: https://www.hackerearth.com/lp/challenges/contextcon
- **Deadline:** Sun Jan 17, 2027, 5:30 PM UTC = **12:30 PM EST**, per the HackerEarth challenge page.
  The landing page timeline says "11:59 PM PT", so treat 12:30 PM EST as the binding deadline.
- Eligibility: 18+, worldwide, free; team of 1–4 (solo).
- **Required:** a project that uses Meko as its context layer, plus a Meko account (free:
  https://cloud.mekodata.ai/signup)
- Prizes ($10,000): Grand $4,000 · Runner-up $2,500 · 2nd runner-up $1,500 · **Best use of shared memory $1,000** · People's choice $1,000
- Judging: Use of Meko 30% · Impact 25% · Technical execution 20% · Innovation 15% · Presentation 10%

## Checklist from the rules
- [ ] 1. Demo video link, **under 5 minutes** → ours is 2:24.5 (YouTube link: _fill in after upload_)
- [ ] 2. GitHub repository, public, with setup instructions → https://github.com/mogzz2008/cairn (_after push_)
- [x] 3. Documentation (optional): architecture, how Meko is used, token and relevance metrics → README.md
- [ ] Profile fields: name, email, company, LinkedIn profile, GitHub profile

## Form fields
- **Project title:** Cairn — shared memory for support agents
- **Theme / challenge:** 02 · Never Solve It Twice (also fits "Best use of shared memory")
- **Tagline:** If one agent fixed it yesterday, every agent knows it today.
- **Team:** Mohammad Hoque (solo)
- **Name / email:** Mohammad Hoque · Hoquemohammad2008@gmail.com
- **Company:** Independent / student
- **GitHub profile:** https://github.com/mogzz2008
- **LinkedIn profile:** _ask Mohammad (none on file)_
- **Live demo:** https://mogzz2008.github.io/cairn/
- **Repository:** https://github.com/mogzz2008/cairn
- **Video:** _YouTube URL after upload_

### Short description (≈300 chars)
Cairn gives a support team's AI agents one shared Meko memory. Ivy searches before solving,
reuses approved fixes with full decision traces, and flags gaps. Beck learns new fixes, Jules (a
human) approves them, and Nia promotes them to the knowledge base. Repeat tickets: 3 steps instead of 7, and 84% fewer tokens.

### Long description
**Problem.** Support agents, human or AI, keep re-solving the same incident. Each agent keeps its
own history, so the EU 3DS timeout that Beck fixed last week is investigated from scratch again
today. Stuffing everything into the prompt instead buries the facts and costs more.

**What Cairn does.** Four agents share one governed Meko datapack for a synthetic payments
company, Riverbank:
- **Ivy (triage)** always calls `context_search` first. Results come back in separate memory,
  knowledge base and conversation buckets with a match-quality band. Noise (health-check logs) is
  rejected and never sent to the model.
- **Beck (specialist)** investigates novel incidents and writes the first durable learning with
  provenance.
- **Jules (human lead)** approves or rejects learnings before they become shared memory.
- **Nia (curator)** promotes approved learnings into knowledge-base runbooks.

A conflict resolver catches contradictory memories ("disable Klarna in the EU" against "retry with a
country-specific client token"). It supersedes the stale one by approval, corroboration and recency,
and keeps provenance. Every decision writes a readable trace: input, each retrieved slice and its
score, tokens sent compared with the datapack, and the outcome.

**Proof.** A chronological benchmark over 32 synthetic tickets on a cold engine. First-time tickets
average 7 steps, 8.8 s and 1,525 tokens. Repeats average 3 steps, 1.7 s and 272 tokens. Compared
with stuffing the whole datapack (177,348 tokens), Cairn sent 27,492, which is 84% fewer, and
quality held at 100% (32/32 resolved).

**How we use Meko.** Conversations (every ticket thread), memory (durable fixes, private →
shared), learning (approve → promote), knowledge (runbooks via hybrid search), artifacts
(benchmark and runbook files), and decision traces. `src/meko/remote.js` is an MCP Streamable
HTTP client for `https://mcp.mekodata.ai/mcp` (initialize → `tools/call`). `npm run meko:sync`
mirrors the datapack into Meko Cloud. The GitHub Pages demo runs a Meko-compatible on-device
engine with the same tool names, so judges can try it without a key. Postgres sits inside the
context: `sql/001_schema.sql` plus `docker-compose.yml` load the same records into YugabyteDB
(YSQL with vector columns).

**Built with:** Meko (MCP), YugabyteDB / Postgres + pgvector, vanilla JavaScript (ES modules),
Canvas 2D, Web Audio, Node.js test runner, ESLint, Puppeteer.

## Architecture (summary)
Agents (`src/agents/workflow.js`) → Meko tool surface (`src/meko/local.js` on-device |
`src/meko/remote.js` Meko Cloud MCP) → engine (`src/engine/`: hybrid cosine + BM25 + decay +
graph retrieval, conflict resolution, provenance, token packing) → YugabyteDB schema
(`sql/001_schema.sql`). UI: `index.html`, `styles.css`, `src/main.js`, `src/ui/graph.js`.

## Setup (for judges)
```bash
git clone https://github.com/mogzz2008/cairn && cd cairn
npm ci && npm run serve        # http://127.0.0.1:4173
npm test && npm run lint && npm run qa:browser
MEKO_API_KEY=... MEKO_DATAPACK_ID=... npm run meko:sync   # optional: real Meko Cloud
docker compose up -d yugabyte && npm i pg && DATABASE_URL=postgres://yugabyte@127.0.0.1:5433/yugabyte npm run db:load
```

## Video
- File: `video/demo.mp4` (excluded from git); 1920×1080, 30 fps CFR, H.264 yuv420p, AAC 48 kHz; 2:24.5
- Captions sit in a band below the app; synthesized narration; solid end card
- YouTube title: `Cairn — shared memory for support agents (ContextCon 2027 · Meko)`

## Still open before submitting
1. Create a free Meko account (https://cloud.mekodata.ai/signup), make a datapack, create an API
   key, and run `npm run meko:sync` so the build is proven against live Meko Cloud. The rules say
   every project must use Meko. The sync and MCP client are written to the documented API but have
   not been run against the live service yet.
2. Register on HackerEarth for the challenge (HackerEarth login needed).
3. Push the repo, enable Pages, upload the video, and fill the fields above.
