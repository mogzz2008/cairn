export const VOICE = 'en-US-JennyNeural';
export const RATE = '-3%';

export const scenes = [
  {
    id: 'hook',
    segs: [
      {
        text: 'Support agents forget. The same checkout failure gets solved again, and again.',
        act: async (h) => {
          await h.reset();
          await h.move('[data-qa="stage-title"]', 190, 0, 700);
        },
      },
      {
        text: 'This is Cairn, shared memory for a payments team, built on Meko. Four agents share one Meko datapack: Ivy on triage, Beck on incidents, Nia on runbooks, and Jules, the human who approves what gets remembered.',
        act: async (h) => {
          await h.move('[data-qa="agents"]', 0, 0, 900);
        },
      },
      {
        text: 'If one agent fixed it yesterday, every agent knows it today.',
        act: async (h) => {
          await h.move('[data-qa="graph"]', 20, 10, 900);
        },
      },
    ],
  },
  {
    id: 'search',
    segs: [
      {
        text: 'Ivy never guesses. She calls Meko context search on the datapack first.',
        act: async (h) => {
          await h.click('[data-qa="hint-eu"]');
          await h.wait(400);
        },
      },
      {
        text: 'Memory: a three D S timeout on E U issuers, already fixed in version 2.14.',
        act: async (h) => {
          await h.move('[data-qa="buckets"]', -200, 10, 700);
        },
      },
      {
        text: 'Knowledge: the P S D two retry policy. A past conversation where Beck resolved the same root cause.',
        act: async (h) => {
          await h.move('[data-qa="buckets"]', 40, 10, 800);
        },
      },
      {
        text: 'The health-check log is rejected. Noise, not sent to the model. Fourteen hundred tokens, not the whole pack.',
        act: async (h) => {
          await h.move('[data-qa="token-meter"]', 0, 0, 700);
        },
      },
    ],
  },
  {
    id: 'reuse',
    segs: [
      {
        text: 'A new E U checkout ticket comes in.',
        act: async (h) => {
          await h.eval(() => window.__cairn.selectTicket('RB-4488'));
          await h.move('[data-ticket="RB-4488"]', 0, 0, 600);
        },
      },
      {
        text: 'Ivy reuses the approved learning from agent Beck. Three steps, instead of seven.',
        act: async (h) => {
          await h.eval(() => window.__cairn.runSelected({ autoApprove: true, ticketId: 'RB-4488' }));
          await h.wait(400);
        },
      },
      {
        text: 'The decision trace shows exactly why she did it. Anyone can follow the decision in under two minutes.',
        act: async (h) => {
          await h.eval(() => window.__cairn.setTab('trace'));
          await h.move('[data-qa="trace-card"]', 0, 0, 800);
        },
      },
    ],
  },
  {
    id: 'gap',
    segs: [
      {
        text: 'Now a harder one. Klarna fallback is failing in Germany, and there is no runbook.',
        act: async (h) => {
          await h.eval(() => window.__cairn.selectTicket('RB-4490'));
          await h.wait(350);
        },
      },
      {
        text: 'A stale memory says to disable Klarna in the E U. Then agent Beck investigates, and proposes a better fix: retry with a country-specific client token.',
        act: async (h) => {
          await h.eval(() => window.__cairn.runSelected({ autoApprove: false, ticketId: 'RB-4490' }));
          await h.eval(() => window.__cairn.setTab('learnings'));
          await h.wait(300);
        },
      },
      {
        text: 'Jules, the human lead, approves it. Nia promotes it into the knowledge base. The stale advice is superseded.',
        act: async (h) => {
          await h.move('[data-qa="approve"]', 0, 0, 500);
          await h.click('[data-qa="approve"]');
          await h.wait(400);
        },
      },
    ],
  },
  {
    id: 'metrics',
    segs: [
      {
        text: 'We measured this on thirty-two synthetic tickets. First-time work takes seven steps. Repeats take three.',
        act: async (h) => {
          await h.eval(() => window.__cairn.setTab('metrics'));
          await h.move('[data-qa="panel-body"]', 0, 40, 800);
        },
      },
      {
        text: 'Repeat tickets send two hundred seventy-two tokens, not fifteen hundred. Against stuffing the whole datapack, this saves eighty-four percent of tokens, with quality held at one hundred percent.',
        act: async (h) => {
          await h.move('[data-qa="metrics-strip"]', 0, 0, 900);
        },
      },
      {
        text: 'Every memory, trace, and artifact maps to Postgres tables in YugabyteDB. Leave a marker the next agent can follow, and nobody solves it twice.',
        act: async (h) => {
          await h.move('[data-qa="stage-title"]', 190, 0, 700);
        },
      },
    ],
  },
  {
    id: 'end',
    extra: 1.4,
    segs: [
      {
        text: 'Cairn. Shared memory for support agents, built on Meko.',
        act: async (h) => {
          await h.endCard();
        },
      },
    ],
  },
];
