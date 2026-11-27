/** Synthetic Riverbank Payments support corpus: 32 tickets, repeated issues, runbooks, traces. */
import { embed, embedToArray } from '../engine/embed.js';
import { AGENTS, DATAPACK_META } from './agents.js';

export const DEMO_NOW = Date.parse('2026-11-27T15:00:00Z');

const T = (daysAgo, hours = 12) => new Date(DEMO_NOW - (daysAgo * 86400000 + hours * 3600000)).toISOString();

export const CLUSTERS = {
  'eu-3ds': {
    label: 'EU Visa 3-D Secure timeout',
    entity: 'eu 3ds visa',
    claimKey: 'entity:eu-3ds',
    fix: 'Retry SCA with the v2.14 PSD2 policy: 2s backoff, three attempts, then fall back to challenge URL.',
    firstSteps: 9,
  },
  'klarna-fallback': {
    label: 'Klarna fallback in DE/NL',
    entity: 'klarna fallback',
    claimKey: 'entity:klarna-fallback',
    fix: 'Retry Klarna with a country-specific client token. Do not disable Klarna in the EU.',
    firstSteps: 10,
    startsAsGap: true,
  },
  'ach-r01': {
    label: 'ACH R01 mislabeled as outage',
    entity: 'ach r01',
    claimKey: 'entity:ach-r01',
    fix: 'R01 is insufficient funds at the customer bank, not a Riverbank processor outage. Tell the merchant to retry after the customer funds the account.',
    firstSteps: 8,
  },
  'apple-pay-domain': {
    label: 'Apple Pay domain verification expired',
    entity: 'apple pay domain',
    claimKey: 'entity:apple-pay-domain',
    fix: 'Re-upload the apple-developer-merchantid-domain-association file and re-verify every registered checkout domain. Certificates expire annually.',
    firstSteps: 8,
  },
  'webhook-signature': {
    label: 'Webhook signature mismatch after key rotation',
    entity: 'webhook signature',
    claimKey: 'entity:webhook-signature',
    fix: 'After rotating the webhook secret, verify signatures against both the new and previous secret for 24 hours. 400s in that window are almost always a stale secret.',
    firstSteps: 9,
  },
  'settlement-sunday': {
    label: 'Sunday settlement “missing”',
    entity: 'settlement sunday timezone',
    claimKey: 'entity:settlement-sunday',
    fix: 'Sunday batches close at 00:00 UTC, which is still Saturday evening in US/Eastern. The report appears on the Monday UTC morning export.',
    firstSteps: 7,
  },
  'chargeback-rdr': {
    label: 'Visa RDR representment window',
    entity: 'chargeback rdr visa',
    claimKey: 'entity:chargeback-rdr',
    fix: 'Visa Rapid Dispute Resolution must be submitted within 72 hours of the alert, not the standard representment window. File from the RDR queue, not the chargeback inbox.',
    firstSteps: 8,
  },
  'sepa-mandate': {
    label: 'SEPA mandate missing creditor ID',
    entity: 'sepa mandate creditor',
    claimKey: 'entity:sepa-mandate',
    fix: 'Every SEPA debit requires the Riverbank creditor ID DE98ZZZ09999999999 on the mandate. Recreate the mandate; do not retry the debit.',
    firstSteps: 7,
  },
  'jpy-rounding': {
    label: 'JPY zero-decimal rounding',
    entity: 'jpy rounding',
    claimKey: 'entity:jpy-rounding',
    fix: 'JPY is a zero-decimal currency. Send amounts in yen as integers; never multiply by 100. Off-by-100 charges come from applying the USD minor-unit rule.',
    firstSteps: 6,
  },
  'ofac-payout': {
    label: 'OFAC false positive holding a payout',
    entity: 'ofac payout',
    claimKey: 'entity:ofac-payout',
    fix: 'Name-only OFAC hits with a match score under 0.86 and a mismatched date of birth are false positives. Release via the screening queue with the audit note, do not reissue the payout.',
    firstSteps: 9,
  },
};

const TICKET_ROWS = [
  ['RB-4410', 'eu-3ds', 38, 'resolved', 'beck', 'EU Visa checkout stalls on 3-D Secure spinner'],
  ['RB-4421', 'eu-3ds', 31, 'resolved', 'ivy', 'Repeat: German Visa cards fail 3DS challenge'],
  ['RB-4435', 'eu-3ds', 22, 'resolved', 'ivy', 'French Visa issuer times out during SCA'],
  ['RB-4471', 'eu-3ds', 6, 'resolved', 'beck', 'EU card checkout failing for Visa — customers stuck on 3DS'],
  ['RB-4478', 'eu-3ds', 2, 'resolved', 'ivy', 'Same 3DS timeout on NL Visa after the v2.14 deploy'],
  ['RB-4488', 'eu-3ds', 0, 'open', 'ivy', 'Why did checkout fail for EU cards last week?'],

  ['RB-4444', 'klarna-fallback', 18, 'open', 'ivy', 'Klarna session dies in Germany after card decline'],
  ['RB-4490', 'klarna-fallback', 0, 'open', 'ivy', 'Klarna fallback failing in DE — no runbook'],

  ['RB-4402', 'ach-r01', 40, 'resolved', 'beck', 'ACH “processor down” but only some merchants affected'],
  ['RB-4418', 'ach-r01', 28, 'resolved', 'ivy', 'ACH debit failed, merchant thinks Riverbank is out'],
  ['RB-4460', 'ach-r01', 9, 'resolved', 'ivy', 'R01 returns during payroll week'],

  ['RB-4408', 'apple-pay-domain', 36, 'resolved', 'nia', 'Apple Pay button missing on checkout.riverbank.test'],
  ['RB-4452', 'apple-pay-domain', 14, 'resolved', 'ivy', 'Apple Pay domain verification expired again'],

  ['RB-4412', 'webhook-signature', 33, 'resolved', 'beck', 'Webhook 400 storm after secret rotation'],
  ['RB-4448', 'webhook-signature', 16, 'resolved', 'ivy', 'Merchants report unsigned webhook payloads'],
  ['RB-4475', 'webhook-signature', 3, 'resolved', 'ivy', '400s on /webhooks after the Saturday rotation'],

  ['RB-4405', 'settlement-sunday', 37, 'resolved', 'nia', 'Sunday settlement report not in the dashboard'],
  ['RB-4430', 'settlement-sunday', 20, 'resolved', 'ivy', 'US merchant missing Sunday batch'],

  ['RB-4415', 'chargeback-rdr', 30, 'resolved', 'beck', 'Visa dispute auto-lost — we had the evidence'],
  ['RB-4466', 'chargeback-rdr', 8, 'resolved', 'ivy', 'RDR alert not filed in time'],

  ['RB-4409', 'sepa-mandate', 35, 'resolved', 'beck', 'SEPA debit rejected: missing creditor identifier'],
  ['RB-4455', 'sepa-mandate', 12, 'resolved', 'ivy', 'New NL merchant SEPA mandates failing'],

  ['RB-4411', 'jpy-rounding', 34, 'resolved', 'beck', 'JPY charges are 100× too large'],
  ['RB-4462', 'jpy-rounding', 10, 'resolved', 'ivy', 'Tokyo storefront showing yen with extra zeros'],

  ['RB-4419', 'ofac-payout', 29, 'resolved', 'beck', 'Payout stuck in screening for a US contractor'],
  ['RB-4472', 'ofac-payout', 4, 'resolved', 'ivy', 'OFAC hold on a repeated payout to Jordan Hale'],

  ['RB-4420', 'one-off', 27, 'resolved', 'ivy', 'Merchant needs VAT ID on invoices for a Finnish buyer', 'Add the buyer VAT number on the invoice template. This is a billing setting, not a payments defect.'],
  ['RB-4433', 'one-off', 21, 'resolved', 'beck', 'Dashboard CSV export times out above 200k rows', 'Use the async export endpoint /v1/exports. The interactive download is capped at 200k rows by design.'],
  ['RB-4440', 'one-off', 17, 'resolved', 'beck', 'AMEX authorizations declined — SAN not allowlisted', 'Request AMEX to allowlist the Riverbank seller accommodation number before going live. Not a card-network outage.'],
  ['RB-4450', 'one-off', 13, 'resolved', 'ivy', 'Double refund after retried idempotency key', 'Refund idempotency keys must be unique per refund, not reused from the original charge. Reverse the duplicate and issue a new key.'],
  ['RB-4479', 'one-off', 3, 'resolved', 'nia', 'Help center still promises crypto payouts', 'Crypto payouts were removed in October 2026. Update the help article and the dashboard empty state; do not file it as a processor incident.'],
  ['RB-4481', 'one-off', 1, 'resolved', 'beck', 'Rate limit on /v1/intents during a flash sale', 'Burst the sale traffic through the reserved event window, or request a temporary rate-limit raise 48 hours ahead. Default is 30 rps per merchant.'],
];

export function ticketRecords() {
  return TICKET_ROWS.map((row) => {
    const [id, cluster, daysAgo, status, assignee, title, oneOffFix] = row;
    const meta = CLUSTERS[cluster] || { label: title, fix: oneOffFix, entity: cluster, claimKey: `entity:${cluster}` };
    const createdAt = T(daysAgo, 9);
    const resolvedAt = status === 'resolved' ? T(Math.max(0, daysAgo - 1), 4) : null;
    const first = isFirstOfCluster(id, cluster);
    return {
      id,
      cluster,
      title,
      body: bodyFor(id, cluster, title, meta),
      status,
      assignee,
      resolvedBy: status === 'resolved' ? assignee : null,
      createdAt,
      updatedAt: resolvedAt || createdAt,
      resolvedAt,
      linkedTicket: cluster !== 'one-off' && !first ? firstId(cluster) : null,
      memoryId: status === 'resolved' && cluster !== 'klarna-fallback' ? `mem_${cluster}` : null,
      entity: meta.entity,
      fix: meta.fix || oneOffFix,
      firstOfCluster: first,
    };
  });
}

function isFirstOfCluster(id, cluster) {
  return firstId(cluster) === id;
}

function firstId(cluster) {
  const row = TICKET_ROWS.find((r) => r[1] === cluster);
  return row ? row[0] : null;
}

function bodyFor(id, cluster, title, _meta) {
  if (cluster === 'eu-3ds') {
    return `${title}. Merchants in the EU report Visa checkout hanging on the 3-D Secure challenge. Customers see a spinner, then a timeout. Reproduces more often on German and French issuers. Ticket ${id}.`;
  }
  if (cluster === 'klarna-fallback') {
    return `${title}. After a card decline, the checkout tries Klarna as a fallback and the session dies with client_token_invalid in DE and NL. No runbook in the knowledge base. Ticket ${id}.`;
  }
  return `${title}. Reported by a Riverbank merchant. Ticket ${id}.`;
}

export function knowledgeRecords() {
  return [
    {
      id: 'kb_psd2_sca',
      title: 'Runbook: PSD2 SCA retry policy',
      kind: 'runbook',
      ticketId: 'RB-4471',
      memoryId: 'mem_eu-3ds',
      artifactId: 'art_psd2_sca',
      createdAt: T(6, 2),
      text: 'Runbook: PSD2 SCA retry policy. For EU Visa and Mastercard checkout, if the 3-D Secure (3DS) challenge times out, retry strong customer authentication with a 2 second backoff, up to three attempts, then fall back to the issuer challenge URL. Shipped in Riverbank checkout v2.14. Do not disable SCA. Applies to tickets about EU card checkout failures and 3DS timeouts.',
    },
    {
      id: 'kb_ach_r01',
      title: 'ACH return codes: R01 is customer funds',
      kind: 'policy',
      ticketId: 'RB-4402',
      memoryId: 'mem_ach-r01',
      createdAt: T(39, 1),
      text: 'ACH return code R01 means insufficient funds at the customer bank. It is not a Riverbank processor outage. Advise the merchant to notify the customer and retry after funds are available. Other merchants will be unaffected.',
    },
    {
      id: 'kb_apple_pay',
      title: 'Apple Pay domain verification checklist',
      kind: 'runbook',
      ticketId: 'RB-4408',
      memoryId: 'mem_apple-pay-domain',
      createdAt: T(35, 2),
      text: 'Apple Pay buttons disappear when the domain association file expires. Re-upload apple-developer-merchantid-domain-association to every checkout domain and re-verify in the Apple merchant portal. Verification expires annually.',
    },
    {
      id: 'kb_webhook',
      title: 'Webhook secret rotation guide',
      kind: 'runbook',
      ticketId: 'RB-4412',
      memoryId: 'mem_webhook-signature',
      createdAt: T(32, 3),
      text: 'After rotating a webhook secret, verify incoming signatures against both the new and the previous secret for 24 hours. A burst of 400s in that window is almost always a stale secret on a merchant worker, not a platform outage.',
    },
    {
      id: 'kb_settlement',
      title: 'Settlement calendar: UTC vs US/Eastern',
      kind: 'policy',
      ticketId: 'RB-4405',
      memoryId: 'mem_settlement-sunday',
      createdAt: T(36, 2),
      text: 'Sunday settlement batches close at 00:00 UTC. For US/Eastern merchants that is still Saturday evening, so the Sunday report appears on the Monday UTC morning export. The batch is not missing.',
    },
    {
      id: 'kb_rdr',
      title: 'Visa Rapid Dispute Resolution windows',
      kind: 'policy',
      ticketId: 'RB-4415',
      memoryId: 'mem_chargeback-rdr',
      createdAt: T(29, 2),
      text: 'Visa RDR alerts must be answered within 72 hours of the alert, which is shorter than the standard representment window. File from the RDR queue, not the general chargeback inbox, or the dispute is auto-lost.',
    },
    {
      id: 'kb_sepa',
      title: 'SEPA mandate creditor ID requirements',
      kind: 'policy',
      ticketId: 'RB-4409',
      memoryId: 'mem_sepa-mandate',
      createdAt: T(34, 1),
      text: 'Every SEPA direct debit requires the Riverbank creditor ID DE98ZZZ09999999999 on the mandate. If it is missing, recreate the mandate. Retrying the debit without a valid mandate will fail again.',
    },
    {
      id: 'kb_jpy',
      title: 'Zero-decimal currencies (JPY, KRW)',
      kind: 'runbook',
      ticketId: 'RB-4411',
      memoryId: 'mem_jpy-rounding',
      createdAt: T(33, 2),
      text: 'JPY and KRW are zero-decimal currencies. Amounts must be sent as integers in yen or won. Never multiply by 100 as you would for USD cents. Off-by-100 charges are almost always this mistake.',
    },
    {
      id: 'kb_ofac',
      title: 'OFAC screening false-positive playbook',
      kind: 'runbook',
      ticketId: 'RB-4419',
      memoryId: 'mem_ofac-payout',
      createdAt: T(28, 2),
      text: 'Name-only OFAC hits with a match score under 0.86 and a mismatched date of birth are treated as false positives. Release the payout from the screening queue with an audit note. Do not reissue a second payout.',
    },
    {
      id: 'kb_taxonomy',
      title: 'Checkout error taxonomy',
      kind: 'reference',
      createdAt: T(50, 0),
      text: 'Checkout errors group into SCA/3DS, wallet (Apple Pay, Google Pay), BNPL (Klarna, Afterpay), ACH/SEPA, webhooks, and settlement. Search collective memory by group before opening a new investigation.',
    },
  ];
}

export function memoryRecords() {
  const rows = [
    ['mem_eu-3ds', 'eu-3ds', 'beck', 'RB-4471', 'promoted', 0.94, 6, 4, '3DS timeout on EU issuers, fixed in v2.14', true],
    ['mem_ach-r01', 'ach-r01', 'beck', 'RB-4402', 'promoted', 0.9, 39, 3, 'ACH R01 is customer insufficient funds, not a processor outage', true],
    ['mem_apple-pay-domain', 'apple-pay-domain', 'nia', 'RB-4408', 'promoted', 0.88, 35, 2, 'Apple Pay domain association expires annually and hides the button', true],
    ['mem_webhook-signature', 'webhook-signature', 'beck', 'RB-4412', 'promoted', 0.91, 32, 3, 'Webhook 400s after a secret rotation are stale-signature mismatches', true],
    ['mem_settlement-sunday', 'settlement-sunday', 'nia', 'RB-4405', 'promoted', 0.86, 36, 2, 'Sunday settlements are not missing; they close at 00:00 UTC', true],
    ['mem_chargeback-rdr', 'chargeback-rdr', 'beck', 'RB-4415', 'promoted', 0.89, 29, 2, 'Visa RDR must be filed within 72 hours from the RDR queue', true],
    ['mem_sepa-mandate', 'sepa-mandate', 'beck', 'RB-4409', 'promoted', 0.87, 34, 2, 'SEPA debits fail without creditor ID DE98ZZZ09999999999 on the mandate', true],
    ['mem_jpy-rounding', 'jpy-rounding', 'beck', 'RB-4411', 'promoted', 0.92, 33, 2, 'JPY is zero-decimal; never multiply amounts by 100', true],
    ['mem_ofac-payout', 'ofac-payout', 'beck', 'RB-4419', 'promoted', 0.9, 28, 2, 'Low-score OFAC name-only hits with mismatched DOB can be released with an audit note', true],
    ['mem_vat_invoice', 'one-off', 'ivy', 'RB-4420', 'shared', 0.8, 27, 1, 'Finnish invoices need the buyer VAT ID on the template, not a payments fix', true],
    ['mem_csv_export', 'one-off', 'beck', 'RB-4433', 'shared', 0.78, 21, 1, 'CSV exports over 200k rows must use the async /v1/exports endpoint', true],
    ['mem_amex_san', 'one-off', 'beck', 'RB-4440', 'shared', 0.82, 17, 1, 'AMEX declines at go-live usually mean the seller accommodation number is not allowlisted', true],
    ['mem_refund_idem', 'one-off', 'ivy', 'RB-4450', 'shared', 0.84, 13, 1, 'Refund idempotency keys must be unique per refund, never reused from the charge', true],
    ['mem_crypto_copy', 'one-off', 'nia', 'RB-4479', 'shared', 0.76, 3, 1, 'Crypto payouts were removed in October 2026; update help copy instead of filing an incident', true],
    ['mem_rate_limit', 'one-off', 'beck', 'RB-4481', 'shared', 0.85, 1, 1, 'Flash sales need a reserved event window or a temporary raise above the 30 rps default', true],
    // Stale advice that will conflict with the new Klarna learning once Jules approves it.
    ['mem_klarna_disable_stale', 'klarna-fallback', 'beck', 'RB-4444', 'shared', 0.62, 55, 0, 'Disable Klarna in the EU after the 2025 chargeback spike. Do not retry Klarna fallback.', false],
  ];
  return rows.map(([id, cluster, agentId, ticketId, status, confidence, daysAgo, reuse, title, approved]) => {
    const meta = CLUSTERS[cluster] || { entity: cluster, claimKey: `entity:${cluster}`, fix: title };
    const createdAt = T(daysAgo, 3);
    return {
      id,
      title,
      text: cluster === 'klarna-fallback' && id.includes('stale')
        ? `${title} This 2025 policy is still in personal memory and has not been re-approved.`
        : `${title}. ${meta.fix}`,
      agentId,
      ticketId,
      cluster,
      entity: meta.entity,
      claimKey: meta.claimKey,
      status,
      approved,
      confidence,
      reuseCount: reuse,
      corroboration: reuse,
      createdAt,
      updatedAt: createdAt,
      knowledgeId: status === 'promoted' ? knowledgeRecords().find((k) => k.memoryId === id)?.id : null,
      conversationIds: [`conv_${ticketId}`],
    };
  });
}

export function conversationRecords(tickets) {
  return tickets.map((t) => {
    const msgs = [];
    msgs.push({ role: 'customer', agentId: null, text: t.body, at: t.createdAt });
    if (t.status === 'resolved') {
      const who = t.resolvedBy || t.assignee;
      if (t.cluster !== 'one-off' && !t.firstOfCluster) {
        msgs.push({
          role: 'agent',
          agentId: 'ivy',
          text: `I searched collective memory first. This matches ${t.linkedTicket || 'the earlier ticket'} (${CLUSTERS[t.cluster]?.label}). Reusing the approved fix.`,
          at: t.updatedAt,
        });
      } else if (who === 'beck' || who === 'nia') {
        msgs.push({
          role: 'agent',
          agentId: who,
          text: `First-time investigation on ${t.id}. Root cause documented. Proposed learning for Jules to approve: ${t.fix}`,
          at: t.updatedAt,
        });
      } else {
        msgs.push({
          role: 'agent',
          agentId: who,
          text: `Resolved ${t.id}: ${t.fix}`,
          at: t.updatedAt,
        });
      }
      if (t.id === 'RB-4471') {
        msgs.push({
          role: 'agent',
          agentId: 'beck',
          text: 'Same root cause as the earlier EU 3DS timeouts. Shipped the PSD2 SCA retry policy in v2.14. Nia promoted it to the knowledge base.',
          at: t.resolvedAt,
        });
      }
    } else {
      msgs.push({
        role: 'agent',
        agentId: t.assignee,
        text: t.cluster === 'klarna-fallback'
          ? 'Searched memory, knowledge, and past conversations. No runbook on Klarna fallback. Escalating and flagging a knowledge gap.'
          : 'Ticket is open. Searching collective memory before investigating.',
        at: t.createdAt,
      });
    }
    return {
      id: `conv_${t.id}`,
      ticketId: t.id,
      agentId: t.assignee,
      title: t.title,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
      messages: msgs,
      text: msgs.map((m) => `${m.role}: ${m.text}`).join('\n'),
    };
  });
}

export function logRecords() {
  return [
    { id: 'log_health', title: 'GET /health 200 OK × 4,102', text: 'GET /health 200 OK x 4102 from kube-probe. No customer impact. Routine liveness.', createdAt: T(0, 0.2), kind: 'log', confidence: 0.1 },
    { id: 'log_metrics', title: 'metrics flush ok', text: 'metrics flush ok, prometheus scrape 200, 15s interval, all pods ready.', createdAt: T(0, 0.1), kind: 'log', confidence: 0.1 },
    { id: 'log_redis', title: 'redis ping', text: 'redis ping PONG, cache hit ratio 0.97, no evictions in the last hour.', createdAt: T(0, 0.3), kind: 'log', confidence: 0.1 },
    { id: 'log_cron', title: 'nightly vacuum', text: 'nightly vacuum completed on reporting replica, 2.1 minutes, no locks.', createdAt: T(1, 5), kind: 'log', confidence: 0.1 },
  ];
}

export function gapRecords() {
  return [
    {
      id: 'gap_klarna',
      label: 'no doc on Klarna fallback',
      action: 'ingest requested',
      triggers: 'klarna fallback bnpl client_token_invalid germany de nl',
      ticketId: 'RB-4490',
      status: 'open',
    },
  ];
}

export function artifactRecords() {
  return [
    {
      id: 'art_psd2_sca',
      filename: 'psd2-sca-retry-policy-v2.14.md',
      contentType: 'text/markdown',
      contentHash: 'sha256:psd2-sca-v214',
      text: '# PSD2 SCA retry policy (v2.14)\n\nRetry 3DS/SCA with a 2s backoff, three attempts, then issuer challenge URL. Never disable SCA in the EU.',
      createdAt: T(6, 1),
      agentId: 'nia',
    },
  ];
}

function withVectors(records) {
  return records.map((r) => {
    const text = r.text || '';
    const vec = embed(text);
    return { ...r, embedding: vec, embeddingArray: embedToArray(vec) };
  });
}

export function buildSeed({ includeStaleKlarna = true } = {}) {
  const tickets = ticketRecords();
  let memories = memoryRecords();
  if (!includeStaleKlarna) memories = memories.filter((m) => m.id !== 'mem_klarna_disable_stale');
  const knowledge = knowledgeRecords();
  const conversations = conversationRecords(tickets);
  const logs = logRecords();
  const gaps = gapRecords();
  const artifacts = artifactRecords();
  return {
    meta: { ...DATAPACK_META, seededAt: new Date(DEMO_NOW).toISOString() },
    agents: AGENTS,
    tickets,
    memories: withVectors(memories),
    knowledge: withVectors(knowledge),
    conversations: withVectors(conversations),
    logs: withVectors(logs),
    gaps,
    artifacts,
    pendingLearnings: [],
    traces: [],
    now: DEMO_NOW,
  };
}

export function datapackSize(seed) {
  return (seed.tickets?.length || 0);
}
