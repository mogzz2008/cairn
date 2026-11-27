export const AGENTS = [
  {
    id: 'ivy',
    name: 'Ivy',
    role: 'Tier-1 triage',
    pronoun: 'she',
    color: '#9dbe7a',
    blurb: 'Searches collective memory before touching a ticket. Never invents a fix.',
  },
  {
    id: 'beck',
    name: 'Beck',
    role: 'Payments specialist',
    pronoun: 'he',
    color: '#e2b15a',
    blurb: 'Investigates novel incidents and writes the first durable learning.',
  },
  {
    id: 'nia',
    name: 'Nia',
    role: 'Knowledge curator',
    pronoun: 'she',
    color: '#6ec4c4',
    blurb: 'Promotes approved memories into runbooks every agent can search.',
  },
  {
    id: 'jules',
    name: 'Jules',
    role: 'Human support lead',
    pronoun: 'they',
    color: '#e8e0d4',
    blurb: 'Approves fixes before they become shared memory. Human in the loop.',
    human: true,
  },
];

export const DATAPACK_META = {
  id: 'dp_riverbank',
  name: 'Riverbank Payments',
  isolation: 'project',
  description: 'Governed context for Riverbank’s checkout, issuing, and payout support agents.',
};
