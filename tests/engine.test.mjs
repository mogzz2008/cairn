import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokens, terms } from '../src/engine/tokenize.js';
import { embed, EMBED_DIM } from '../src/engine/embed.js';
import { cosine } from '../src/engine/util.js';
import { buildIndex, scoreQuery } from '../src/engine/bm25.js';
import { estimateTokens, packingReport } from '../src/engine/tokens.js';
import { effectiveConfidence, recencyWeight, applyDecay } from '../src/engine/decay.js';
import { findConflicts, resolveConflict, applyResolutions } from '../src/engine/conflict.js';
import { buildGraph, neighbors, graphBoost, nodeId } from '../src/engine/graph.js';
import { contextSearch } from '../src/engine/retrieve.js';
import { explainTrace, traceEvent } from '../src/engine/provenance.js';

test('tokenize drops stopwords and keeps domain terms', () => {
  const t = tokens('Why did checkout fail for EU cards last week?');
  assert.ok(t.includes('checkout'));
  assert.ok(t.includes('eu'));
  assert.ok(!t.includes('the'));
  assert.ok(terms('3DS timeout').includes('3ds'));
});

test('embeddings cluster related payments text', () => {
  const a = embed('3DS timeout on EU Visa issuers during SCA checkout');
  const b = embed('European Visa cards fail the 3-D Secure challenge');
  const c = embed('Sunday settlement report missing because of UTC offset');
  assert.equal(a.length, EMBED_DIM);
  assert.ok(cosine(a, b) > cosine(a, c));
  assert.ok(cosine(a, b) > 0.2);
});

test('BM25 ranks the 3DS runbook above an unrelated policy', () => {
  const index = buildIndex([
    { id: 'a', text: 'Runbook: PSD2 SCA retry policy for EU Visa 3DS timeouts' },
    { id: 'b', text: 'Sunday settlement batches close at 00:00 UTC' },
  ]);
  const hits = scoreQuery(index, 'why did EU card 3DS checkout time out');
  assert.equal(hits[0].id, 'a');
  assert.ok(hits[0].score > (hits[1]?.score || 0));
});

test('token estimator is deterministic and packing savings are real', () => {
  const once = estimateTokens('Retry SCA with a 2 second backoff.');
  assert.equal(estimateTokens('Retry SCA with a 2 second backoff.'), once);
  assert.ok(once >= 6);
  const pack = packingReport({
    datapackText: 'x '.repeat(2000),
    sentTexts: ['Retry SCA with a 2 second backoff.'],
  });
  assert.ok(pack.datapackTokens > pack.sentTokens);
  assert.ok(pack.savedRatio > 0.8);
  assert.equal(pack.method, 'slice-vs-full-datapack');
});

test('decay lowers stale un-reused memories and keeps promoted ones', () => {
  const now = Date.parse('2026-11-27T15:00:00Z');
  const stale = {
    id: 's',
    confidence: 0.6,
    createdAt: new Date(now - 200 * 86400000).toISOString(),
    updatedAt: new Date(now - 200 * 86400000).toISOString(),
    reuseCount: 0,
    status: 'shared',
  };
  const fresh = {
    id: 'f',
    confidence: 0.9,
    createdAt: new Date(now - 3 * 86400000).toISOString(),
    updatedAt: new Date(now - 3 * 86400000).toISOString(),
    reuseCount: 4,
    status: 'promoted',
    approved: true,
  };
  assert.ok(effectiveConfidence(stale, now) < effectiveConfidence(fresh, now));
  assert.ok(recencyWeight(stale.updatedAt, now) < 0.2);
  const applied = applyDecay([stale, fresh], now);
  assert.equal(applied.find((m) => m.id === 's').status, 'decayed');
  assert.equal(applied.find((m) => m.id === 'f').status, 'promoted');
});

test('conflict resolver prefers approved, corroborated, newer memory', () => {
  const now = Date.parse('2026-11-27T15:00:00Z');
  const stale = {
    id: 'old',
    text: 'Disable Klarna in the EU. Do not retry Klarna fallback.',
    entity: 'klarna fallback',
    claimKey: 'entity:klarna-fallback',
    approved: false,
    status: 'shared',
    confidence: 0.55,
    reuseCount: 0,
    createdAt: new Date(now - 200 * 86400000).toISOString(),
    updatedAt: new Date(now - 200 * 86400000).toISOString(),
  };
  const fresh = {
    id: 'new',
    text: 'Retry Klarna with a country-specific client token. Do not disable Klarna in the EU.',
    entity: 'klarna fallback',
    claimKey: 'entity:klarna-fallback',
    approved: true,
    status: 'promoted',
    confidence: 0.9,
    reuseCount: 1,
    corroboration: 1,
    createdAt: new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
  };
  const pairs = findConflicts([stale, fresh], now);
  assert.equal(pairs.length, 1);
  const res = resolveConflict(stale, fresh, now);
  assert.equal(res.winnerId, 'new');
  assert.equal(res.loserId, 'old');
  const applied = applyResolutions([stale, fresh], now);
  assert.equal(applied.memories.find((m) => m.id === 'old').status, 'decayed');
  assert.equal(applied.memories.find((m) => m.id === 'new').supersedes[0], 'old');
});

test('graph links same-cluster tickets and boosts neighbors', () => {
  const graph = buildGraph({
    tickets: [
      { id: 'RB-4471', cluster: 'eu-3ds', title: '3DS', status: 'resolved', resolvedBy: 'beck', memoryId: 'mem_eu-3ds' },
      { id: 'RB-4488', cluster: 'eu-3ds', title: '3DS again', status: 'open', assignee: 'ivy' },
    ],
    memories: [{ id: 'mem_eu-3ds', ticketId: 'RB-4471', agentId: 'beck', status: 'promoted' }],
    knowledge: [{ id: 'kb', memoryId: 'mem_eu-3ds', title: 'SCA' }],
    agents: [{ id: 'beck', name: 'Beck', role: 'specialist', color: '#e2b15a' }],
    conversations: [],
    artifacts: [],
    gaps: [],
  });
  assert.ok(graph.edges.some((e) => e.type === 'same_cluster'));
  const n = neighbors(graph, nodeId('ticket', 'RB-4471'), 1);
  assert.ok(n.includes(nodeId('ticket', 'RB-4488')));
  assert.ok(graphBoost(graph, nodeId('memory', 'mem_eu-3ds'), [nodeId('ticket', 'RB-4471')]) > 0);
});

test('hybrid search buckets memory, knowledge, conversation and rejects logs', () => {
  const datapack = {
    memories: [{
      id: 'm1',
      title: '3DS timeout on EU issuers, fixed in v2.14',
      text: '3DS timeout on EU issuers, fixed in v2.14. Retry SCA with the PSD2 policy.',
      status: 'promoted',
      approved: true,
      confidence: 0.94,
      createdAt: '2026-11-21T00:00:00Z',
      updatedAt: '2026-11-21T00:00:00Z',
      reuseCount: 4,
    }],
    knowledge: [{
      id: 'k1',
      title: 'Runbook: PSD2 SCA retry policy',
      text: 'Runbook: PSD2 SCA retry policy for EU Visa 3-D Secure timeouts. Retry with backoff.',
      createdAt: '2026-11-21T00:00:00Z',
    }],
    conversations: [{
      id: 'c1',
      title: 'RB-4471',
      text: 'agent: Beck resolved ticket RB-4471, same root cause, 3DS timeout on EU cards.',
      messages: [{ role: 'agent', text: 'Beck resolved ticket RB-4471, same root cause.' }],
      createdAt: '2026-11-21T00:00:00Z',
    }],
    logs: [{
      id: 'l1',
      title: 'GET /health 200 OK x 4102',
      text: 'GET /health 200 OK x 4102 kube-probe liveness',
      kind: 'log',
      createdAt: '2026-11-27T00:00:00Z',
    }],
    gaps: [],
  };
  const r = contextSearch(datapack, 'why did checkout fail for EU cards last week?', { now: Date.parse('2026-11-27T15:00:00Z') });
  assert.ok((r.results.memory || []).length >= 1);
  assert.ok((r.results.knowledge_base || []).length >= 1);
  assert.ok((r.results.conversation?.hits || []).length >= 1);
  assert.ok(r.rejected.some((h) => h.kind === 'log' || h.id === 'l1'));
  assert.ok(r.token_savings.sentTokens < r.token_savings.datapackTokens);
  assert.ok(r.sent.every((h) => h.kind !== 'log'));
  const explained = explainTrace(traceEvent({
    runId: 'tr1',
    agentId: 'ivy',
    input: 'why did checkout fail for EU cards last week?',
    retrievals: r.sent,
    tokensIn: r.token_savings.sentTokens,
    datapackTokens: r.token_savings.datapackTokens,
    rejected: r.rejected,
    outcome: 'reused v2.14 retry policy',
  }));
  assert.match(explained, /ivy/i);
  assert.match(explained, /tokens/i);
});
