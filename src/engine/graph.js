/** Context graph: tickets, memories, knowledge, agents, and the edges between them. */
import { unique } from './util.js';

export function nodeId(kind, id) {
  return `${kind}:${id}`;
}

export function buildGraph({ tickets = [], memories = [], knowledge = [], conversations = [], agents = [], artifacts = [], gaps = [] }) {
  const nodes = [];
  const edges = [];
  const addNode = (node) => {
    nodes.push({ id: nodeId(node.kind, node.ref), ...node });
  };
  for (const a of agents) addNode({ kind: 'agent', ref: a.id, label: a.name, group: a.role, color: a.color });
  for (const t of tickets) addNode({ kind: 'ticket', ref: t.id, label: t.id, title: t.title, cluster: t.cluster, status: t.status });
  for (const m of memories) addNode({ kind: 'memory', ref: m.id, label: m.title || m.id, status: m.status, entity: m.entity });
  for (const k of knowledge) addNode({ kind: 'knowledge', ref: k.id, label: k.title, kind2: k.kind });
  for (const c of conversations) addNode({ kind: 'conversation', ref: c.id, label: c.title || c.id, ticketId: c.ticketId });
  for (const f of artifacts) addNode({ kind: 'artifact', ref: f.id, label: f.filename });
  for (const g of gaps) addNode({ kind: 'gap', ref: g.id, label: g.label, status: g.status });

  const link = (aKind, a, bKind, b, type, weight = 1) => {
    if (!a || !b) return;
    edges.push({
      id: `${aKind}:${a}->${type}->${bKind}:${b}`,
      source: nodeId(aKind, a),
      target: nodeId(bKind, b),
      type,
      weight,
    });
  };

  for (const m of memories) {
    if (m.agentId) link('memory', m.id, 'agent', m.agentId, 'authored_by');
    if (m.ticketId) link('memory', m.id, 'ticket', m.ticketId, 'learned_from', 1.2);
    if (m.knowledgeId) link('memory', m.id, 'knowledge', m.knowledgeId, 'promoted_to', 1.4);
    for (const other of m.supersedes || []) link('memory', m.id, 'memory', other, 'supersedes', 0.8);
    for (const other of m.conflictsWith || []) link('memory', m.id, 'memory', other, 'conflicts_with', 0.6);
    for (const cid of m.conversationIds || []) link('memory', m.id, 'conversation', cid, 'cited_in');
  }
  for (const t of tickets) {
    if (t.assignee) link('ticket', t.id, 'agent', t.assignee, 'assigned_to');
    if (t.resolvedBy) link('ticket', t.id, 'agent', t.resolvedBy, 'fixed_by', 1.3);
    if (t.linkedTicket) link('ticket', t.id, 'ticket', t.linkedTicket, 'same_root_cause', 1.5);
    if (t.memoryId) link('ticket', t.id, 'memory', t.memoryId, 'resolved_by');
    if (t.cluster) {
      for (const other of tickets) {
        if (other.id !== t.id && other.cluster === t.cluster) {
          link('ticket', t.id, 'ticket', other.id, 'same_cluster', 0.9);
        }
      }
    }
  }
  for (const c of conversations) {
    if (c.ticketId) link('conversation', c.id, 'ticket', c.ticketId, 'about');
    if (c.agentId) link('conversation', c.id, 'agent', c.agentId, 'held_by');
  }
  for (const k of knowledge) {
    if (k.ticketId) link('knowledge', k.id, 'ticket', k.ticketId, 'documents');
    if (k.memoryId) link('knowledge', k.id, 'memory', k.memoryId, 'promoted_from');
    if (k.artifactId) link('knowledge', k.id, 'artifact', k.artifactId, 'has_artifact');
  }
  for (const g of gaps) {
    if (g.ticketId) link('gap', g.id, 'ticket', g.ticketId, 'surfaced_on');
    if (g.filledBy) link('gap', g.id, 'knowledge', g.filledBy, 'filled_by', 1.4);
  }

  const uniqEdges = [];
  const seen = new Set();
  for (const e of edges) {
    const key = e.type === 'same_cluster' || e.type === 'same_root_cause' || e.type === 'conflicts_with'
      ? [e.type, ...[e.source, e.target].sort()].join('|')
      : e.id;
    if (seen.has(key)) continue;
    seen.add(key);
    uniqEdges.push(e);
  }
  return { nodes, edges: uniqEdges };
}

export function neighbors(graph, nodeRef, hops = 1) {
  const found = new Set([nodeRef]);
  let frontier = [nodeRef];
  for (let h = 0; h < hops; h += 1) {
    const next = [];
    for (const id of frontier) {
      for (const e of graph.edges) {
        const other = e.source === id ? e.target : e.target === id ? e.source : null;
        if (other && !found.has(other)) {
          found.add(other);
          next.push(other);
        }
      }
    }
    frontier = next;
  }
  found.delete(nodeRef);
  return [...found];
}

export function graphBoost(graph, candidateId, queryNodeIds) {
  if (!queryNodeIds.length) return 0;
  let boost = 0;
  for (const q of queryNodeIds) {
    if (q === candidateId) boost += 1;
    else if (neighbors(graph, q, 1).includes(candidateId)) boost += 0.45;
    else if (neighbors(graph, q, 2).includes(candidateId)) boost += 0.15;
  }
  return boost / queryNodeIds.length;
}

export function seedPositions(graph, width = 800, height = 520) {
  const groups = unique(graph.nodes.map((n) => n.kind));
  const cx = width / 2;
  const cy = height / 2;
  return graph.nodes.map((n, i) => {
    const g = groups.indexOf(n.kind);
    const ring = 70 + g * 58;
    const count = graph.nodes.filter((x) => x.kind === n.kind).length;
    const idx = graph.nodes.filter((x) => x.kind === n.kind).indexOf(n);
    const angle = (idx / Math.max(1, count)) * Math.PI * 2 + g * 0.35;
    const jitter = ((i * 17) % 13) - 6;
    return { ...n, x: cx + Math.cos(angle) * ring + jitter, y: cy + Math.sin(angle) * (ring * 0.72) + jitter * 0.4 };
  });
}
