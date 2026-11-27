/**
 * Hybrid retrieval: semantic cosine + BM25 + temporal decay + graph expansion.
 * Results stay in separate Meko-style buckets so one source cannot hide another.
 */
import { cosine } from './util.js';
import { embed } from './embed.js';
import { buildIndex, scoreQuery } from './bm25.js';
import { effectiveConfidence } from './decay.js';
import { graphBoost, nodeId } from './graph.js';
import { estimateTokens, packingReport, joinDatapack } from './tokens.js';
import { tokens as toks } from './tokenize.js';
import { CONCEPTS } from './embed.js';

const WEIGHTS = { semantic: 0.34, lexical: 0.22, temporal: 0.1, graph: 0.08, entity: 0.08, concept: 0.18 };
const GENERIC = new Set(['checkout', 'merchant', 'ticket', 'customer', 'customers', 'riverbank', 'support', 'issue', 'error', 'fail', 'failing', 'failed', 'report', 'cards', 'card']);

function entityOverlap(query, text) {
  const q = [...new Set(toks(query))].filter((t) => !GENERIC.has(t));
  const d = new Set(toks(text));
  if (!q.length) return 0;
  let n = 0;
  for (const t of q) if (d.has(t)) n += 1;
  return n / q.length;
}

function conceptOverlap(query, text) {
  const q = [...new Set(toks(query))].filter((t) => CONCEPTS[t] !== undefined);
  if (!q.length) return 0;
  const d = new Set(toks(text));
  let n = 0;
  for (const t of q) if (d.has(t)) n += 1;
  return n / q.length;
}

function lexicalGate(raw) {
  // Absolute saturation — never max-normalize within the candidate set,
  // which would promote a weak unique match to a perfect lexical score.
  return raw <= 0 ? 0 : raw / (raw + 3.2);
}

function asDoc(record, kind) {
  return {
    id: record.id,
    kind,
    title: record.title || record.id,
    text: record.text || record.body || record.content || '',
    record,
  };
}

function scoreDoc(doc, { qVec, lexMap, query, now, graph, queryNodes }) {
  const rec = doc.record;
  const vec = rec.embedding || embed(doc.text);
  const semantic = (cosine(qVec, vec) + 1) / 2;
  const lex = lexicalGate(lexMap.get(doc.id) || 0);
  const temporal = rec.kind === 'log' || doc.kind === 'log'
    ? 0.08
    : effectiveConfidence({ ...rec, confidence: rec.confidence ?? 0.7, updatedAt: rec.updatedAt || rec.createdAt, status: rec.status, approved: rec.approved, reuseCount: rec.reuseCount }, now);
  const gBoost = graph ? graphBoost(graph, nodeId(doc.kind, doc.id), queryNodes) : 0;
  const blob = `${doc.title} ${doc.text}`;
  const entity = entityOverlap(query, blob);
  const concept = conceptOverlap(query, blob);
  let score = WEIGHTS.semantic * semantic
    + WEIGHTS.lexical * lex
    + WEIGHTS.temporal * temporal
    + WEIGHTS.graph * gBoost
    + WEIGHTS.entity * entity
    + WEIGHTS.concept * concept;
  // Conversations that only echo the live query should not outrank a learned fix.
  if (doc.kind === 'conversation' && (rec.status === 'open' || /searching collective memory|ticket is open/i.test(doc.text))) {
    score *= 0.72;
  }
  if (doc.kind === 'conversation' && /resolved|reused|root cause|v2\.14/i.test(doc.text)) {
    score += 0.04;
  }
  if (doc.kind === 'memory' && concept >= 0.45 && (rec.approved || rec.status === 'promoted')) {
    score += 0.14 * concept;
  }
  return {
    id: doc.id,
    kind: doc.kind,
    title: doc.title,
    text: doc.text,
    score: +score.toFixed(4),
    raw_similarity_score: +semantic.toFixed(4),
    lexical_score: +lex.toFixed(4),
    temporal_score: +temporal.toFixed(4),
    graph_score: +gBoost.toFixed(4),
    entity_score: +entity.toFixed(4),
    concept_score: +concept.toFixed(4),
    tokens: estimateTokens(doc.text),
    status: rec.status || 'active',
    metadata: rec.metadata || {},
    record: rec,
  };
}

function band(topScore, sentCount, gapCount) {
  if (gapCount && sentCount === 0) return 'low';
  if (topScore >= 0.72 && sentCount >= 2) return 'high';
  if (topScore >= 0.55) return 'medium';
  if (sentCount > 0) return 'partial';
  return 'low';
}

export function contextSearch(datapack, query, {
  limit = 8,
  forceSource = 'auto',
  now = Date.now(),
  graph = null,
  rejectBelow = 0.34,
  logCeiling = 0.42,
  excludeConversationId = null,
} = {}) {
  const started = Date.now();
  const qVec = embed(query);
  const sources = {
    memory: (datapack.memories || []).filter((m) => m.status !== 'rejected').map((m) => asDoc(m, 'memory')),
    knowledge_base: (datapack.knowledge || []).map((k) => asDoc(k, 'knowledge')),
    conversation: (datapack.conversations || []).filter((c) => c.id !== excludeConversationId).map((c) => asDoc({
      ...c,
      text: c.text || (c.messages || []).map((m) => `${m.role}: ${m.text}`).join('\n'),
    }, 'conversation')),
    log: (datapack.logs || []).map((l) => asDoc(l, 'log')),
  };

  const want = forceSource === 'auto'
    ? ['memory', 'knowledge_base', 'conversation', 'log']
    : forceSource === 'knowledge' || forceSource === 'knowledge_base'
      ? ['knowledge_base']
      : [forceSource];

  const queryNodes = [];
  const buckets = {};
  const rejected = [];

  for (const name of ['memory', 'knowledge_base', 'conversation', 'log']) {
    if (!want.includes(name)) {
      buckets[name] = null;
      continue;
    }
    const docs = sources[name] || [];
    const index = buildIndex(docs);
    const lexHits = scoreQuery(index, query, { limit: docs.length || 1 });
    const lexMap = new Map(lexHits.map((h) => [h.id, h.score]));
    const scored = docs
      .map((d) => scoreDoc(d, { qVec, lexMap, query, now, graph, queryNodes }))
      .sort((a, b) => b.score - a.score);

    const kept = [];
    for (const hit of scored) {
      const isLog = name === 'log' || hit.kind === 'log';
      if (hit.score < rejectBelow || (isLog && hit.score < logCeiling)) {
        rejected.push({ ...hit, rejectReason: isLog ? 'low-relevance operational log' : 'below relevance floor' });
        continue;
      }
      kept.push(hit);
    }
    buckets[name] = kept.slice(0, limit);
  }

  const sent = ['memory', 'knowledge_base', 'conversation']
    .flatMap((k) => buckets[k] || []);
  sent.sort((a, b) => b.score - a.score);

  const gaps = detectGaps(query, sent, datapack.gaps || []);
  const allText = joinDatapack([
    ...(datapack.memories || []),
    ...(datapack.knowledge || []),
    ...(datapack.conversations || []).map((c) => ({ text: c.text || (c.messages || []).map((m) => m.text).join(' ') })),
    ...(datapack.logs || []),
  ]);
  const pack = packingReport({
    datapackText: allText,
    sentTexts: sent.map((h) => h.text),
    rejectedTexts: rejected.map((h) => h.text),
  });

  const top = sent[0]?.score || 0;
  const match_quality = band(top, sent.length, gaps.length);
  const agent_hint = hintFor(sent, gaps, rejected, pack);

  return {
    query,
    results: {
      memory: buckets.memory,
      knowledge_base: buckets.knowledge_base,
      conversation: buckets.conversation
        ? { hits: buckets.conversation, thread: buckets.conversation[0] || null }
        : null,
      log: buckets.log,
    },
    sent,
    rejected,
    gaps,
    token_savings: pack,
    match_quality,
    agent_hint,
    latencyMs: Date.now() - started,
  };
}

export function detectGaps(query, sent, knownGaps = []) {
  const q = new Set(toks(query));
  const found = [];
  for (const g of knownGaps) {
    if (g.status === 'filled') continue;
    const triggerTerms = toks(g.triggers || '');
    const core = toks(g.label || '').filter((t) => !['doc', 'docs', 'no', 'on'].includes(t));
    const hit = (core.length ? core : triggerTerms).some((t) => q.has(t));
    const alreadyCovered = sent.some((s) => {
      if (s.kind !== 'knowledge') return false;
      if (/taxonomy|overview|catalog|calendar/i.test(s.title || '')) return false;
      const bag = new Set(toks(`${s.title} ${s.text}`));
      return core.length ? core.every((t) => bag.has(t)) : triggerTerms.filter((t) => bag.has(t)).length >= 2;
    });
    if (hit && !alreadyCovered) found.push({ ...g });
  }
  return found;
}

function hintFor(sent, gaps, rejected, pack) {
  const bits = [];
  const preferred = sent.find((h) => h.kind === 'memory') || sent.find((h) => h.kind === 'knowledge') || sent[0];
  if (preferred) bits.push(`${preferred.kind} ${preferred.title} ${preferred.score.toFixed(2)}`);
  if (gaps[0]) bits.push(`gap → ${gaps[0].label}${gaps[0].action ? ` · ${gaps[0].action}` : ''}`);
  const logRejects = rejected.filter((h) => h.kind === 'log' || /log/i.test(h.rejectReason || ''));
  if (logRejects.length) bits.push(`rejected ${logRejects.length} log${logRejects.length === 1 ? '' : 's'}`);
  bits.push(`sent ${pack.sentTokens} of ${pack.datapackTokens} tokens`);
  return bits.join(' · ');
}

export function memorySearch(datapack, query, opts = {}) {
  const r = contextSearch(datapack, query, { ...opts, forceSource: 'memory' });
  return r.results.memory || [];
}

export function knowledgeSearch(datapack, query, opts = {}) {
  const r = contextSearch(datapack, query, { ...opts, forceSource: 'knowledge_base' });
  return r.results.knowledge_base || [];
}
