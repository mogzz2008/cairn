/**
 * Local Meko-compatible context layer.
 * Same tool names and reply shapes as Meko Cloud (context_search, memory_add,
 * knowledgebase_*, conversation_*, artifact_*, traces). The GitHub Pages demo
 * runs this engine on-device. Docker / DATABASE_URL can persist the same
 * records in YugabyteDB. A remote client can be swapped in with an API key.
 */
import { contextSearch, memorySearch, knowledgeSearch } from '../engine/retrieve.js';
import { applyDecay } from '../engine/decay.js';
import { applyResolutions, findConflicts, resolveConflict } from '../engine/conflict.js';
import { buildGraph } from '../engine/graph.js';
import { traceEvent, explainTrace, makeProvenance } from '../engine/provenance.js';
import { embed, embedToArray } from '../engine/embed.js';
import { uid, nowIso } from '../engine/util.js';
import { buildSeed, DEMO_NOW } from '../data/seed.js';

const REUSE_FLOOR = 0.62;

export class LocalMeko {
  constructor(seed = buildSeed(), { now = DEMO_NOW } = {}) {
    this.seed = seed;
    this.now = now;
    this.mode = 'local';
    this._refresh();
  }

  _refresh() {
    const decayed = applyDecay(this.seed.memories, this.now);
    const { memories, resolutions } = applyResolutions(decayed, this.now);
    this.seed.memories = memories;
    this.lastResolutions = resolutions;
    this.graph = buildGraph(this.seed);
  }

  snapshot() {
    return this.seed;
  }

  graphView() {
    return this.graph;
  }

  context_search({ query, conversation_id, agent_id, datapack_id, limit = 8, force_source = 'auto' } = {}) {
    this._refresh();
    const result = contextSearch(this.seed, query, {
      limit,
      forceSource: force_source,
      now: this.now,
      graph: this.graph,
      excludeConversationId: conversation_id || null,
    });
    result.conversation_id = conversation_id || null;
    result.agent_id = agent_id || null;
    result.datapack_id = datapack_id || this.seed.meta.id;
    return result;
  }

  memory_search(args = {}) {
    this._refresh();
    return { results: memorySearch(this.seed, args.query, { now: this.now, graph: this.graph, limit: args.limit }) };
  }

  knowledgebase_search(args = {}) {
    this._refresh();
    return { results: knowledgeSearch(this.seed, args.query, { now: this.now, graph: this.graph, limit: args.limit }), count: 0 };
  }

  memory_add({ text, title, conversation_id, agent_id, metadata = {}, ticketId, entity, claimKey, cluster, confidence = 0.8 } = {}) {
    const vec = embed(text);
    const memory = {
      id: uid('mem'),
      title: title || text.slice(0, 80),
      text,
      agentId: agent_id,
      ticketId,
      conversationIds: conversation_id ? [conversation_id] : [],
      entity,
      claimKey,
      cluster,
      status: 'private',
      approved: false,
      confidence,
      reuseCount: 0,
      corroboration: 0,
      createdAt: nowIso(this.now),
      updatedAt: nowIso(this.now),
      metadata,
      provenance: makeProvenance({ agentId: agent_id, ticketId, conversationId: conversation_id, sources: [], method: 'memory_add' }),
      embedding: vec,
      embeddingArray: embedToArray(vec),
    };
    this.seed.memories.push(memory);
    this._refresh();
    return { memory, conflicts: findConflicts(this.seed.memories, this.now) };
  }

  approve_learning({ memoryId, agent_id = 'jules' } = {}) {
    const memory = this.seed.memories.find((m) => m.id === memoryId);
    if (!memory) throw new Error(`unknown memory ${memoryId}`);
    memory.approved = true;
    memory.status = 'shared';
    memory.updatedAt = nowIso(this.now);
    memory.approvedBy = agent_id;
    this.seed.pendingLearnings = (this.seed.pendingLearnings || []).filter((p) => p.memoryId !== memoryId);
    this._refresh();
    const conflicts = this.lastResolutions || [];
    return { memory, conflicts };
  }

  promote_to_knowledge({ memoryId, agent_id = 'nia', title } = {}) {
    const memory = this.seed.memories.find((m) => m.id === memoryId);
    if (!memory) throw new Error(`unknown memory ${memoryId}`);
    if (!memory.approved) throw new Error('only approved memories can be promoted');
    const doc = {
      id: uid('kb'),
      title: title || memory.title,
      kind: 'runbook',
      ticketId: memory.ticketId,
      memoryId: memory.id,
      createdAt: nowIso(this.now),
      text: memory.text,
      embedding: memory.embedding,
      embeddingArray: memory.embeddingArray,
    };
    this.seed.knowledge.push(doc);
    memory.status = 'promoted';
    memory.knowledgeId = doc.id;
    memory.updatedAt = nowIso(this.now);
    const gap = (this.seed.gaps || []).find((g) => g.status === 'open' && memory.cluster && (g.id.includes(memory.cluster.split('-')[0]) || (g.triggers || '').includes((memory.entity || '').split(' ')[0] || '___')));
    if (gap) {
      gap.status = 'filled';
      gap.filledBy = doc.id;
    }
    this._refresh();
    return { knowledge: doc, memory, agent_id };
  }

  conversation_create({ ticketId, agent_id, title } = {}) {
    const conv = {
      id: uid('conv'),
      ticketId,
      agentId: agent_id,
      title: title || ticketId,
      createdAt: nowIso(this.now),
      updatedAt: nowIso(this.now),
      messages: [],
      text: '',
    };
    this.seed.conversations.push(conv);
    return conv;
  }

  conversation_add_message({ conversation_id, role, text, agent_id } = {}) {
    const conv = this.seed.conversations.find((c) => c.id === conversation_id);
    if (!conv) throw new Error(`unknown conversation ${conversation_id}`);
    const msg = { role, agentId: agent_id, text, at: nowIso(this.now) };
    conv.messages.push(msg);
    conv.text = conv.messages.map((m) => `${m.role}: ${m.text}`).join('\n');
    conv.updatedAt = nowIso(this.now);
    conv.embedding = embed(conv.text);
    conv.embeddingArray = embedToArray(conv.embedding);
    return { conversation: conv, message: msg };
  }

  artifact_put({ filename, content, content_type = 'text/markdown', agent_id, conversation_id } = {}) {
    const art = {
      id: uid('art'),
      filename,
      contentType: content_type,
      contentHash: `sha256:${filename}`,
      text: content,
      createdAt: nowIso(this.now),
      agentId: agent_id,
      conversationId: conversation_id,
    };
    this.seed.artifacts.push(art);
    return art;
  }

  artifact_get({ id, content_hash } = {}) {
    return this.seed.artifacts.find((a) => a.id === id || a.contentHash === content_hash) || null;
  }

  record_trace(partial) {
    const tr = traceEvent({ runId: partial.id || uid('tr'), ...partial });
    this.seed.traces.push(tr);
    return tr;
  }

  explain(traceId) {
    const tr = this.seed.traces.find((t) => t.id === traceId) || this.seed.traces[this.seed.traces.length - 1];
    return tr ? explainTrace(tr) : '';
  }

  mark_reuse(memoryId) {
    const memory = this.seed.memories.find((m) => m.id === memoryId);
    if (!memory) return null;
    memory.reuseCount = (memory.reuseCount || 0) + 1;
    memory.corroboration = (memory.corroboration || 0) + 1;
    memory.updatedAt = nowIso(this.now);
    this._refresh();
    return memory;
  }

  fillGap(gapId, knowledgeId) {
    const gap = this.seed.gaps.find((g) => g.id === gapId);
    if (!gap) return null;
    gap.status = 'filled';
    gap.filledBy = knowledgeId;
    return gap;
  }

  pending() {
    return this.seed.pendingLearnings || [];
  }

  queueLearning(learning) {
    this.seed.pendingLearnings = this.seed.pendingLearnings || [];
    this.seed.pendingLearnings.push(learning);
    return learning;
  }

  datapackTokens() {
    const r = this.context_search({ query: 'riverbank checkout support runbooks' });
    return r.token_savings.datapackTokens;
  }
}

export { REUSE_FLOOR, resolveConflict };
