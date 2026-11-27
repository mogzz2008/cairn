# Cairn — shared memory for support agents

**If one agent fixed it yesterday, every agent knows it today.**

Cairn is a multi-agent support desk built on **Meko** (the context engine by YugabyteDB) for
ContextCon: Remember Everything — theme **02 · Never Solve It Twice**. Four agents share one
governed Meko datapack for a synthetic payments company, Riverbank Payments. Every ticket starts
with `context_search`. Every fix becomes a provenance-tagged memory. A human approves what gets
remembered, and approved fixes are promoted into the knowledge base so the next agent reuses them
instead of solving the problem again.

- **Live demo:** https://mogzz2008.github.io/cairn/ (runs fully in the browser, no key needed)
- **Demo video (2:25):** see `SUBMISSION.md`
- **License:** MIT

![Cairn EU checkout search](docs/screenshots/02-eu-search-desktop.png)

## The agents

| Agent | Role | What it does with Meko |
| --- | --- | --- |
| **Ivy** | Tier-1 triage | Calls `context_search` before every ticket; reuses an approved memory when one matches |
| **Beck** | Payments specialist | Investigates new incidents and writes the first durable learning (`memory_add`) |
| **Nia** | Knowledge curator | Promotes approved memories into runbooks (`memory_promote` → knowledge base) |
| **Jules** | Human support lead | Approves or rejects learnings before they become shared memory |

## What the demo shows (the four "Never Solve It Twice" objectives)

1. **Search before solving.** Ivy's EU checkout question comes back in separate Meko buckets
   (memory, knowledge base, conversation). Low-relevance logs are rejected and not sent. The token
   meter shows the slice that was sent compared with the whole datapack.
2. **Learn from every fix.** A new EU 3DS ticket (RB-4488) reuses Beck's approved learning:
   3 steps instead of 7. The decision trace records each retrieval, score, token count and outcome.
3. **Learn from people.** The Klarna ticket (RB-4490) hits a knowledge gap and a *stale* memory
   ("disable Klarna in the EU"). Beck proposes a better fix, Jules approves it, Nia promotes it,
   and conflict resolution marks the stale memory as superseded, with provenance.
4. **Prove it.** A chronological benchmark over 32 synthetic tickets on a cold engine:

| Metric | First-time | Repeat |
| --- | --- | --- |
| Avg tool steps | 7 | 3 |
| Avg work time (simulated) | 8.8 s | 1.7 s |
| Avg tokens sent to the model | 1,525 | 272 |

Against stuffing the whole datapack into every prompt (177,348 tokens), Cairn sent 27,492 tokens:
**84% fewer tokens, with quality held at 100%** (32 of 32 tickets resolved).
Reproduce with `npm test` (see `tests/workflow.test.mjs`).

## Architecture

```
            ┌───────── Ivy ─── Beck ─── Nia ─── Jules (human) ─────────┐
            │            src/agents/workflow.js (processTicket)         │
            └──────────────────────────┬──────────────────────────────┘
                                       │ same tool names either way
              ┌────────────────────────┴─────────────────────────┐
   src/meko/remote.js                                     src/meko/local.js
   Meko Cloud over MCP Streamable HTTP                    on-device Meko-compatible engine
   https://mcp.mekodata.ai/mcp (JSON-RPC tools/call)      (GitHub Pages demo, offline, tests)
              │                                                  │
              │                          src/engine/: hybrid retrieval (cosine + BM25 + decay
              │                          + graph boost), conflict resolution, provenance,
              │                          token packing, context graph
              └────────────── YugabyteDB / Postgres (sql/001_schema.sql, docker-compose.yml)
```

Meko tools: the on-device engine implements `context_search`, `memory_search`,
`knowledgebase_search`, `memory_add`, `conversation_create`, `conversation_add_message`,
`artifact_put` / `artifact_get` and decision traces, with the same names and bucketed reply
shapes as Meko Cloud. `npm run meko:sync` writes the same datapack to Meko Cloud with
`memory_add`, `conversation_create` + `conversation_add_message`, `knowledgebase_upload_document`
and `artifact_put`, then checks recall with `context_search`. The demo covers every part of
the context: conversations, memory, learning (approve → promote), knowledge, artifacts and traces.

- `src/engine/retrieve.js`: hybrid scoring with the buckets kept separate, plus a `match_quality`
  band and a one-line `agent_hint`, like Meko's reply
- `src/engine/conflict.js` + `decay.js`: opposing claims on the same entity are resolved by
  approval, corroboration and recency. Stale memories decay (45-day half-life) and are superseded
- `src/engine/provenance.js`: every memory, retrieval and decision carries its sources and scores
- `src/ui/graph.js`: live 60 fps canvas graph of tickets, memories, knowledge, agents and gaps
- `sql/001_schema.sql`: datapacks, agents, tickets, memories (vector(256)), knowledge,
  conversations, traces and artifacts tables for YugabyteDB (YSQL) or Postgres + pgvector

## Run it

```bash
npm ci
npm run serve          # http://127.0.0.1:4173 (static; no build step)
npm test               # unit + workflow + Meko MCP client tests
npm run lint           # ESLint, 0 warnings allowed
npm run qa:browser     # headless Chrome E2E on desktop, tablet and mobile, plus screenshots
```

### Against real Meko Cloud

```bash
export MEKO_API_KEY=...         # Meko portal → Settings → API Keys
export MEKO_DATAPACK_ID=...     # your datapack id
npm run meko:sync               # memories, 32 ticket threads, runbook doc, benchmark artifact, then context_search
npm run meko:dry-run            # print the plan without network calls
```

### Against YugabyteDB

```bash
docker compose up -d yugabyte
npm i pg
DATABASE_URL=postgres://yugabyte@127.0.0.1:5433/yugabyte npm run db:load
```

## Data

All data is synthetic: 32 Riverbank tickets in repeated clusters (EU 3DS, Klarna fallback, ACH R01,
Apple Pay domain, webhook signatures, Sunday settlement, Visa RDR, SEPA mandates) plus one-offs,
runbooks, conversations, health-check logs (noise) and artifacts. No real customer data.

## AI disclosure

This project was built with AI coding assistance. The narration in the demo video is
synthesized speech. All code, data and visuals in the repo are original to this project.
