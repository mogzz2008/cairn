/**
 * Load the Riverbank seed into YugabyteDB or PostgreSQL.
 *   DATABASE_URL=postgres://yugabyte@127.0.0.1:5433/yugabyte node scripts/load-yb.mjs
 * Requires `pg`. The interactive web demo does not need this step.
 */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSeed } from '../src/data/seed.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Set DATABASE_URL to a YugabyteDB or Postgres connection string.');
  process.exit(1);
}

const { default: pg } = await import('pg');
const client = new pg.Client({ connectionString: url });
await client.connect();
const schema = readFileSync(resolve(root, 'sql/001_schema.sql'), 'utf8');
await client.query(schema);
const seed = buildSeed();
await client.query('INSERT INTO datapacks (id, name, description, created_at) VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name', [
  seed.meta.id, seed.meta.name, seed.meta.description, seed.meta.seededAt,
]);
for (const a of seed.agents) {
  await client.query(
    'INSERT INTO agents (id, name, role, color, human) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name',
    [a.id, a.name, a.role, a.color, !!a.human],
  );
}
const embedJson = (r) => JSON.stringify(r.embeddingArray || []);
for (const t of seed.tickets) {
  await client.query(
    `INSERT INTO tickets (id, datapack_id, cluster, title, body, status, assignee, resolved_by, entity, fix, memory_id, linked_ticket, created_at, updated_at, resolved_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
     ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status`,
    [t.id, seed.meta.id, t.cluster, t.title, t.body, t.status, t.assignee, t.resolvedBy, t.entity, t.fix, t.memoryId, t.linkedTicket, t.createdAt, t.updatedAt, t.resolvedAt],
  );
}
for (const m of seed.memories) {
  await client.query(
    `INSERT INTO memories (id, datapack_id, title, body, agent_id, ticket_id, entity, claim_key, cluster, status, approved, confidence, reuse_count, corroboration, knowledge_id, superseded_by, embedding_json, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18,$19)
     ON CONFLICT (id) DO UPDATE SET body = EXCLUDED.body`,
    [m.id, seed.meta.id, m.title, m.text, m.agentId, m.ticketId, m.entity, m.claimKey, m.cluster, m.status, m.approved, m.confidence, m.reuseCount, m.corroboration, m.knowledgeId, m.supersededBy || null, embedJson(m), m.createdAt, m.updatedAt],
  );
}
for (const k of seed.knowledge) {
  await client.query(
    `INSERT INTO knowledge_documents (id, datapack_id, title, kind, body, ticket_id, memory_id, artifact_id, embedding_json, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10)
     ON CONFLICT (id) DO UPDATE SET body = EXCLUDED.body`,
    [k.id, seed.meta.id, k.title, k.kind, k.text, k.ticketId, k.memoryId, k.artifactId || null, embedJson(k), k.createdAt],
  );
}
console.log(`Loaded ${seed.tickets.length} tickets, ${seed.memories.length} memories, ${seed.knowledge.length} knowledge docs into ${url}`);
await client.end();
