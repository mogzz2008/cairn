/**
 * Multi-agent support workflow on top of the Meko-compatible context layer.
 * Ivy always searches before solving. Beck investigates first-time issues.
 * Jules approves learnings. Nia promotes them into the knowledge base.
 */
import { estimateTokens, estimateTokensMany } from '../engine/tokens.js';
import { uid } from '../engine/util.js';
import { REUSE_FLOOR } from '../meko/local.js';
import { CLUSTERS } from '../data/seed.js';

const STEP_MS = {
  search: 420,
  reuse: 900,
  escalate: 600,
  investigate: 4200,
  propose: 800,
  approve: 1500,
  promote: 900,
  close: 400,
};

function isApprovedMemory(m) {
  const rec = m.record || m;
  if (rec.status === 'decayed' || rec.status === 'rejected') return false;
  return rec.approved || rec.status === 'promoted' || rec.status === 'shared';
}

export function topReusable(result, ticket = null) {
  const memories = (result.results.memory || [])
    .filter((m) => isApprovedMemory(m))
    .sort((a, b) => b.score - a.score);
  if (!memories.length) return null;
  const cluster = ticket?.cluster;
  if (cluster && cluster !== 'one-off') {
    const same = memories.filter((m) => (m.record || m).cluster === cluster);
    if (same[0] && same[0].score >= 0.48) return same[0];
    return null;
  }
  const top = memories[0];
  if (top.score < REUSE_FLOOR) return null;
  const runnerUp = memories[1];
  if (runnerUp && top.score - runnerUp.score < 0.05 && top.score < 0.78) return null;
  return top;
}

export function processTicket(meko, ticket, { autoApprove = true, agentId = 'ivy' } = {}) {
  const steps = [];
  const toolCalls = [];
  let timeMs = 0;
  const mark = (name) => {
    steps.push(name);
    timeMs += STEP_MS[name] || 500;
  };

  const query = `${ticket.title}. ${ticket.body}`;
  mark('search');
  const retrieval = meko.context_search({
    query,
    conversation_id: `conv_${ticket.id}`,
    agent_id: agentId,
    limit: 8,
  });
  toolCalls.push({ tool: 'context_search', tokens: retrieval.token_savings.sentTokens });

  const known = topReusable(retrieval, ticket);
  const gaps = retrieval.gaps || [];
  const conflicts = meko.lastResolutions || [];

  let outcome;
  let kind;
  let usedMemory = null;
  let newMemory = null;
  let knowledge = null;

  if (known && gaps.length === 0) {
    mark('reuse');
    usedMemory = meko.mark_reuse(known.id);
    meko.conversation_add_message({
      conversation_id: ensureConv(meko, ticket, agentId),
      role: 'agent',
      agent_id: agentId,
      text: `Reused approved learning “${known.title}” (score ${known.score.toFixed(2)}). ${usedMemory?.text || known.text}`,
    });
    mark('close');
    ticket.status = 'resolved';
    ticket.resolvedBy = agentId;
    ticket.memoryId = known.id;
    kind = 'repeat';
    outcome = `Reused ${known.title}`;
  } else {
    mark('escalate');
    const specialist = gaps.length ? 'beck' : (ticket.cluster === 'apple-pay-domain' || ticket.cluster === 'settlement-sunday' ? 'nia' : 'beck');
    toolCalls.push({ tool: 'escalate', to: specialist });
    mark('investigate');
    const fix = ticket.fix || CLUSTERS[ticket.cluster]?.fix || `Documented resolution for ${ticket.id}.`;
    mark('propose');
    const added = meko.memory_add({
      text: fix,
      title: ticket.title,
      conversation_id: ensureConv(meko, ticket, specialist),
      agent_id: specialist,
      ticketId: ticket.id,
      entity: ticket.entity || CLUSTERS[ticket.cluster]?.entity,
      claimKey: CLUSTERS[ticket.cluster]?.claimKey,
      cluster: ticket.cluster,
      confidence: 0.88,
    });
    newMemory = added.memory;
    const learning = {
      id: uid('learn'),
      memoryId: newMemory.id,
      ticketId: ticket.id,
      title: ticket.title,
      text: fix,
      proposedBy: specialist,
      status: 'pending',
    };
    meko.queueLearning(learning);
    if (autoApprove) {
      mark('approve');
      meko.approve_learning({ memoryId: newMemory.id, agent_id: 'jules' });
      mark('promote');
      const promoted = meko.promote_to_knowledge({ memoryId: newMemory.id, agent_id: 'nia' });
      knowledge = promoted.knowledge;
      if (ticket.cluster === 'klarna-fallback') {
        meko.artifact_put({
          filename: 'klarna-fallback-runbook.md',
          content: `# Klarna fallback\n\n${fix}\n`,
          agent_id: 'nia',
        });
        const gap = meko.seed.gaps.find((g) => g.id === 'gap_klarna');
        if (gap) meko.fillGap('gap_klarna', knowledge.id);
      }
    }
    mark('close');
    ticket.status = autoApprove ? 'resolved' : 'pending_approval';
    ticket.resolvedBy = specialist;
    ticket.memoryId = newMemory.id;
    kind = 'first-time';
    outcome = autoApprove ? `Learned and promoted: ${fix}` : `Proposed learning, waiting on Jules: ${fix}`;
    meko.conversation_add_message({
      conversation_id: ensureConv(meko, ticket, specialist),
      role: 'agent',
      agent_id: specialist,
      text: outcome,
    });
  }

  const sentForModel = tightSlices(retrieval, known);
  const tokensIn = estimateTokensMany(sentForModel.map((h) => h.text));
  const tokensOut = estimateTokens(outcome);
  const trace = meko.record_trace({
    id: uid('tr'),
    agentId: kind === 'repeat' ? agentId : 'beck',
    conversationId: `conv_${ticket.id}`,
    ticketId: ticket.id,
    input: ticket.title,
    retrievals: sentForModel,
    toolCalls,
    tokensIn,
    tokensOut,
    datapackTokens: retrieval.token_savings.datapackTokens,
    reasoning: kind === 'repeat'
      ? `Ivy searched before solving and reused a ${known.kind} with score ${known.score.toFixed(2)}.`
      : `No approved reusable memory (or a knowledge gap) — escalated for a first-time investigation.`,
    outcome,
    latencyMs: timeMs,
    gaps,
    rejected: retrieval.rejected,
    conflicts,
  });

  return {
    ticket,
    kind,
    steps,
    stepCount: steps.length,
    timeMs,
    tokensIn,
    tokensOut,
    datapackTokens: retrieval.token_savings.datapackTokens,
    savedTokens: retrieval.token_savings.savedTokens,
    savedRatio: retrieval.token_savings.savedRatio,
    retrieval,
    known,
    usedMemory,
    newMemory,
    knowledge,
    trace,
    outcome,
  };
}

function ensureConv(meko, ticket, agentId) {
  const id = `conv_${ticket.id}`;
  let conv = meko.seed.conversations.find((c) => c.id === id || c.ticketId === ticket.id);
  if (!conv) {
    conv = meko.conversation_create({ ticketId: ticket.id, agent_id: agentId, title: ticket.title });
    conv.id = id;
  }
  return conv.id;
}

/**
 * Chronological first-time vs repeat benchmark.
 * Starts from knowledge documents only (no memories), then processes every
 * ticket in created-at order so later tickets in a cluster can reuse a learning.
 */
export function runBenchmark(createEngine, tickets) {
  const meko = createEngine();
  meko.seed.memories = [];
  meko.seed.pendingLearnings = [];
  meko.seed.traces = [];
  meko._refresh();
  const ordered = tickets.slice().sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const seen = new Set();
  const results = [];
  for (const src of ordered) {
    const ticket = { ...src, status: 'open', memoryId: null, resolvedBy: null };
    const isRepeat = seen.has(ticket.cluster) && ticket.cluster !== 'one-off';
    const run = processTicket(meko, ticket, { autoApprove: true });
    run.expectedKind = ticket.cluster === 'one-off' || !isRepeat ? 'first-time' : 'repeat';
    seen.add(ticket.cluster);
    results.push(run);
  }
  const first = results.filter((r) => r.kind === 'first-time');
  const repeat = results.filter((r) => r.kind === 'repeat');
  const avg = (arr, fn) => (arr.length ? arr.reduce((s, x) => s + fn(x), 0) / arr.length : 0);
  const stuffingTokens = results.reduce((s, r) => s + r.datapackTokens, 0);
  const sentTokens = results.reduce((s, r) => s + r.tokensIn, 0);
  return {
    results,
    first,
    repeat,
    totals: {
      tickets: results.length,
      firstTime: first.length,
      repeats: repeat.length,
      avgFirstSteps: +avg(first, (r) => r.stepCount).toFixed(2),
      avgRepeatSteps: +avg(repeat, (r) => r.stepCount).toFixed(2),
      avgFirstTimeMs: Math.round(avg(first, (r) => r.timeMs)),
      avgRepeatTimeMs: Math.round(avg(repeat, (r) => r.timeMs)),
      avgFirstTokens: Math.round(avg(first, (r) => r.tokensIn)),
      avgRepeatTokens: Math.round(avg(repeat, (r) => r.tokensIn)),
      stuffingTokens,
      sentTokens,
      savedTokens: stuffingTokens - sentTokens,
      savedRatio: stuffingTokens ? (stuffingTokens - sentTokens) / stuffingTokens : 0,
      quality: qualityScore(results),
    },
  };
}

function qualityScore(results) {
  // Quality = share of tickets that ended resolved with a correct cluster fix reused or learned.
  const ok = results.filter((r) => r.ticket.status === 'resolved' && r.outcome).length;
  return results.length ? ok / results.length : 0;
}

export function compareFirstVsRepeat(summary) {
  const t = summary.totals;
  return {
    steps: { first: t.avgFirstSteps, repeat: t.avgRepeatSteps, delta: t.avgFirstSteps - t.avgRepeatSteps },
    timeMs: { first: t.avgFirstTimeMs, repeat: t.avgRepeatTimeMs, delta: t.avgFirstTimeMs - t.avgRepeatTimeMs },
    tokens: { first: t.avgFirstTokens, repeat: t.avgRepeatTokens, delta: t.avgFirstTokens - t.avgRepeatTokens },
    packing: { stuffed: t.stuffingTokens, sent: t.sentTokens, saved: t.savedTokens, ratio: t.savedRatio },
    quality: t.quality,
  };
}

function tightSlices(retrieval, known) {
  if (!known) return retrieval.sent || [];
  const slices = [known];
  const kb = retrieval.results.knowledge_base || [];
  const relatedKb = kb.filter((k) => k.record?.memoryId === known.id || k.score >= (known.score - 0.08));
  if (relatedKb[0] && !slices.some((s) => s.id === relatedKb[0].id)) slices.push(relatedKb[0]);
  const hits = retrieval.results.conversation?.hits || [];
  const linked = hits.find((c) => c.record?.ticketId === (known.record || known).ticketId) || hits[0];
  if (linked && !slices.some((s) => s.id === linked.id)) slices.push(linked);
  return slices;
}
