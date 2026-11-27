import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LocalMeko } from '../src/meko/local.js';
import { buildSeed } from '../src/data/seed.js';
import { processTicket, runBenchmark, compareFirstVsRepeat } from '../src/agents/workflow.js';

test('seed has at least 30 tickets and repeated clusters', () => {
  const seed = buildSeed();
  assert.ok(seed.tickets.length >= 30, `tickets=${seed.tickets.length}`);
  const clusters = seed.tickets.reduce((m, t) => m.set(t.cluster, (m.get(t.cluster) || 0) + 1), new Map());
  const repeated = [...clusters.values()].filter((n) => n >= 2);
  assert.ok(repeated.length >= 8);
  assert.ok(seed.tickets.some((t) => t.id === 'RB-4471'));
  assert.ok(seed.gaps.some((g) => /klarna/i.test(g.label)));
});

test('Ivy reuses Beck’s 3DS learning on a later EU checkout ticket', () => {
  const meko = new LocalMeko(buildSeed());
  const ticket = { ...meko.seed.tickets.find((t) => t.id === 'RB-4488'), status: 'open' };
  const run = processTicket(meko, ticket, { autoApprove: true, agentId: 'ivy' });
  assert.equal(run.kind, 'repeat');
  assert.ok(run.stepCount <= 4);
  assert.equal(run.usedMemory.id, 'mem_eu-3ds');
  assert.equal(ticket.status, 'resolved');
  assert.ok(run.tokensIn < run.datapackTokens);
  assert.ok(run.retrieval.rejected.some((h) => h.kind === 'log' || /health/i.test(h.title || '')));
});

test('Klarna tickets surface the knowledge gap and wait on human approval', () => {
  const meko = new LocalMeko(buildSeed());
  const ticket = { ...meko.seed.tickets.find((t) => t.id === 'RB-4490'), status: 'open' };
  const run = processTicket(meko, ticket, { autoApprove: false, agentId: 'ivy' });
  assert.equal(run.kind, 'first-time');
  assert.ok(run.retrieval.gaps.some((g) => /klarna/i.test(g.label)));
  assert.equal(meko.pending().length, 1);
  assert.equal(ticket.status, 'pending_approval');
  const approved = meko.approve_learning({ memoryId: run.newMemory.id, agent_id: 'jules' });
  assert.equal(approved.memory.approved, true);
  const promoted = meko.promote_to_knowledge({ memoryId: run.newMemory.id, agent_id: 'nia' });
  assert.ok(promoted.knowledge.id);
  const gap = meko.seed.gaps.find((g) => g.id === 'gap_klarna');
  assert.equal(gap.status, 'filled');
  const stale = meko.seed.memories.find((m) => m.id === 'mem_klarna_disable_stale');
  assert.equal(stale.status, 'decayed');
  assert.equal(stale.supersededBy, run.newMemory.id);
});

test('benchmark compares first-time vs repeat steps, time, and tokens with equal quality', () => {
  const seed = buildSeed();
  const summary = runBenchmark(() => new LocalMeko(buildSeed({ includeStaleKlarna: false })), seed.tickets);
  assert.ok(summary.totals.tickets >= 30);
  assert.ok(summary.totals.repeats >= 10);
  assert.ok(summary.totals.avgRepeatSteps < summary.totals.avgFirstSteps);
  assert.ok(summary.totals.avgRepeatTimeMs < summary.totals.avgFirstTimeMs);
  assert.ok(summary.totals.avgRepeatTokens < summary.totals.avgFirstTokens);
  assert.ok(summary.totals.sentTokens < summary.totals.stuffingTokens);
  assert.ok(summary.totals.savedRatio > 0.5);
  assert.equal(summary.totals.quality, 1);
  const cmp = compareFirstVsRepeat(summary);
  assert.ok(cmp.steps.delta > 0);
  assert.ok(cmp.packing.saved > 0);
  // Repeat tickets should actually have been classified as repeats.
  const mis = summary.results.filter((r) => r.expectedKind === 'repeat' && r.kind !== 'repeat');
  assert.equal(mis.length, 0, mis.map((r) => r.ticket.id).join(','));
});

test('Meko tool surface records traces and artifacts', () => {
  const meko = new LocalMeko(buildSeed());
  const search = meko.context_search({ query: 'Apple Pay button missing', agent_id: 'ivy' });
  assert.ok(search.results.memory.length >= 1);
  const art = meko.artifact_put({ filename: 'note.md', content: '# hi', agent_id: 'nia' });
  assert.equal(meko.artifact_get({ id: art.id }).filename, 'note.md');
  const tr = meko.record_trace({
    agentId: 'ivy',
    input: 'Apple Pay button missing',
    retrievals: search.sent,
    tokensIn: search.token_savings.sentTokens,
    datapackTokens: search.token_savings.datapackTokens,
    outcome: 'reused domain verification checklist',
  });
  assert.match(meko.explain(tr.id), /Apple Pay/i);
});
