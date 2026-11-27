/** 60fps canvas memory graph with idle breathing and retrieval pulses. */
import { seedPositions } from '../engine/graph.js';

const COLORS = {
  memory: '#e2b15a',
  knowledge: '#6ec4c4',
  conversation: '#a89be8',
  ticket: '#8aa0b5',
  agent: '#9dbe7a',
  gap: '#e07a5f',
  artifact: '#c5e09a',
};

export function mountGraph(canvas, getGraph, options = {}) {
  const reduced = options.reducedMotion || (globalThis.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const ctx = canvas.getContext('2d');
  let nodes = [];
  let edges = [];
  let hover = null;
  let highlight = new Set();
  let pulse = 0;
  let running = true;
  let raf = 0;
  const dpr = () => Math.min(2, globalThis.devicePixelRatio || 1);

  function resize() {
    const rec = canvas.getBoundingClientRect();
    const px = dpr();
    canvas.width = Math.max(1, Math.floor(rec.width * px));
    canvas.height = Math.max(1, Math.floor(rec.height * px));
    ctx.setTransform(px, 0, 0, px, 0, 0);
    layout();
  }

  function layout() {
    const rec = canvas.getBoundingClientRect();
    const graph = getGraph();
    const seeded = seedPositions(graph, rec.width, rec.height);
    const prev = new Map(nodes.map((n) => [n.id, n]));
    nodes = seeded.map((n) => {
      const p = prev.get(n.id);
      return { ...n, x: p?.x ?? n.x, y: p?.y ?? n.y, vx: p?.vx || 0, vy: p?.vy || 0, r: radius(n) };
    });
    edges = graph.edges || [];
  }

  function radius(n) {
    if (n.kind === 'agent') return 9;
    if (n.kind === 'memory') return 8;
    if (n.kind === 'gap') return 7;
    return 6;
  }

  function tick(t) {
    if (!running) return;
    const rec = canvas.getBoundingClientRect();
    const breath = reduced ? 0 : Math.sin(t / 900) * 0.8;
    ctx.clearRect(0, 0, rec.width, rec.height);

    for (const e of edges) {
      const a = nodes.find((n) => n.id === e.source);
      const b = nodes.find((n) => n.id === e.target);
      if (!a || !b) continue;
      const hot = highlight.has(a.id) && highlight.has(b.id);
      ctx.beginPath();
      ctx.strokeStyle = hot ? 'rgba(197, 224, 154, 0.55)' : 'rgba(136, 146, 156, 0.18)';
      ctx.lineWidth = hot ? 1.6 : 1;
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      if (hot && !reduced) {
        const u = ((t / 700) + (e.id.length % 7) * 0.1) % 1;
        ctx.beginPath();
        ctx.fillStyle = 'rgba(197, 224, 154, 0.9)';
        ctx.arc(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    for (const n of nodes) {
      const lit = highlight.has(n.id) || hover === n.id;
      const r = n.r + (lit ? 2 : 0) + (n.kind === 'memory' ? breath : breath * 0.4);
      ctx.beginPath();
      ctx.fillStyle = COLORS[n.kind] || '#8aa0b5';
      ctx.globalAlpha = n.status === 'decayed' ? 0.35 : 1;
      ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
      ctx.fill();
      if (lit) {
        ctx.strokeStyle = '#f4efe6';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      const showLabel = hover === n.id || n.kind === 'agent';
      if (showLabel) {
        ctx.font = '11px "Source Sans 3", sans-serif';
        ctx.fillStyle = '#ece6db';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        const label = (n.label || n.ref || '').slice(0, 22);
        const tw = ctx.measureText(label).width;
        const lx = Math.min(rec.width - tw / 2 - 8, Math.max(tw / 2 + 8, n.x));
        const ly = Math.min(rec.height - 26, n.y + r + 3);
        if (ly + 12 < rec.height - 8) ctx.fillText(label, lx, ly);
      }
    }

    if (pulse > 0) pulse -= 1;
    raf = requestAnimationFrame(tick);
  }

  function pick(ev) {
    const rec = canvas.getBoundingClientRect();
    const x = ev.clientX - rec.left;
    const y = ev.clientY - rec.top;
    let best = null;
    let dist = 14;
    for (const n of nodes) {
      const d = Math.hypot(n.x - x, n.y - y);
      if (d < dist) {
        dist = d;
        best = n;
      }
    }
    return best;
  }

  canvas.addEventListener('mousemove', (ev) => {
    const n = pick(ev);
    hover = n?.id || null;
    canvas.style.cursor = n ? 'pointer' : 'default';
    if (options.onHover) options.onHover(n, ev);
  });
  canvas.addEventListener('mouseleave', () => {
    hover = null;
    if (options.onHover) options.onHover(null);
  });
  canvas.addEventListener('click', (ev) => {
    const n = pick(ev);
    if (n && options.onClick) options.onClick(n);
  });

  const ro = new ResizeObserver(() => resize());
  ro.observe(canvas.parentElement || canvas);
  resize();
  raf = requestAnimationFrame(tick);

  return {
    refresh() { layout(); },
    setHighlight(ids) {
      highlight = new Set(ids || []);
      pulse = 48;
    },
    stop() {
      running = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
    },
  };
}
