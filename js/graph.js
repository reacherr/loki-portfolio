// The node graph around the head: draggable DOM nodes, wires and ripples drawn as characters.
import { glyph } from './ascii.js';

const LIGHT = 0;
const ACCENT = 2;
const RIPPLE = [...".':;=*"].map(glyph);
const PULSE = [...'@#$%&'].map(glyph);

const canHover = matchMedia('(hover: hover)');

export class Graph {
  constructor(root) {
    this.nodes = [...root.querySelectorAll('.node')].map((el, i) => {
      el.style.setProperty('--i', i + 2);
      return { el, side: el.dataset.side === 'left' ? -1 : 1, anchor: +el.dataset.anchor, dx: 0, dy: 0, hot: 0, phase: i * 0.37, live: false };
    });
    this.pan = 0;
    this.nodes.forEach((n) => this.wireEvents(n));
  }

  wireEvents(n) {
    const { el } = n;
    const on = () => (n.live = true);
    const off = () => (n.live = canHover.matches && el.matches(':hover') || el.contains(document.activeElement) && document.activeElement.matches(':focus-visible'));
    // hover is for mice only: on iOS a hover reaction can swallow the first tap
    el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') on(); });
    el.addEventListener('pointerleave', off);
    el.addEventListener('focusin', off);
    el.addEventListener('focusout', () => requestAnimationFrame(off));

    let drag = null;
    let moved = false;
    el.addEventListener('pointerdown', (e) => {
      moved = false;
      if (innerWidth <= 820) { n.live = true; return; }
      if (e.button) return;
      drag = { x: e.clientX - n.dx, y: e.clientY - n.dy, sx: e.clientX, sy: e.clientY };
    });
    addEventListener('pointermove', (e) => {
      if (!drag) return;
      if (!moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6) return;
      if (!moved) { moved = true; this.nodes.forEach((o) => (o.el.style.zIndex = o === n ? 1 : '')); el.classList.add('held'); el.setPointerCapture(e.pointerId); }
      const r = n.box;
      n.dx = Math.max(-r.left, Math.min(innerWidth - r.left - r.width, e.clientX - drag.x));
      n.dy = Math.max(-r.top, Math.min(innerHeight - r.top - 44, e.clientY - drag.y));
      this.place(n);
    });
    const end = () => { drag = null; el.classList.remove('held'); };
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
    el.addEventListener('click', (e) => { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; } }, true);
    el.addEventListener('dragstart', (e) => e.preventDefault());
  }

  place(n) {
    n.el.style.setProperty('--dx', `${n.dx + this.pan}px`);
    n.el.style.setProperty('--dy', `${n.dy}px`);
  }

  setPan(px) {
    if (Math.abs(px - this.pan) < 0.05) return;
    this.pan = px;
    this.nodes.forEach((n) => this.place(n));
  }

  resize(cols, rows) {
    this.stacked = innerWidth <= 820;
    this.nodes.forEach((n) => {
      n.dx = n.dy = 0;
      n.el.style.removeProperty('--dx');
      n.el.style.removeProperty('--dy');
      const r = n.el.getBoundingClientRect();
      n.box = { left: r.left, top: r.top, width: r.width, height: r.height };
      this.place(n);
    });
    // the lowest button takes the outermost lane, so cables never cross
    for (const side of [-1, 1]) this.nodes.filter((n) => n.side === side).sort((p, q) => p.box.top - q.box.top).forEach((n, i) => (n.lane = i));
    this.cols = cols;
    this.rows = rows;
    this.h = new Float32Array(cols * rows);
    this.v = new Float32Array(cols * rows);
    this.calm = true;
  }

  splash(col, row, power, radius = 2) {
    this.calm = false;
    for (let y = -radius; y <= radius; y++) {
      for (let x = -radius * 2; x <= radius * 2; x++) {
        const c = Math.round(col) + x;
        const r = Math.round(row) + y;
        if (c < 1 || r < 1 || c >= this.cols - 1 || r >= this.rows - 1) continue;
        const d = Math.hypot(x / 2, y) / (radius + 0.5);
        if (d < 1) this.h[r * this.cols + c] += power * (1 - d);
      }
    }
  }

  ripples(a) {
    if (this.calm) return;
    const { h, v, cols, rows } = this;
    // cells are about twice as tall as wide, so horizontal coupling is weighted up
    for (let y = 1; y < rows - 1; y++) {
      for (let i = y * cols + 1, e = i + cols - 2; i < e; i++) {
        v[i] = (v[i] + (h[i - 1] + h[i + 1]) * 0.30 + (h[i - cols] + h[i + cols]) * 0.09 - h[i] * 0.78) * 0.965;
      }
    }
    let peak = 0;
    for (let y = 1; y < rows - 1; y++) {
      for (let x = 1; x < cols - 1; x++) {
        const i = y * cols + x;
        const k = (h[i] = (h[i] + v[i]) * 0.985);
        const m = k < 0 ? -k : k;
        if (m > peak) peak = m;
        if (m > 0.05) a.put(x, y, RIPPLE[Math.min(5, (m * 9) | 0)], LIGHT, Math.min(0.75, 0.2 + m));
      }
    }
    if (peak < 0.02) { h.fill(0); v.fill(0); this.calm = true; }
  }

  // project(side, y) gives the on-screen point of the headphone cup
  wires(a, project, dt, reveal) {
    for (const n of this.nodes) {
      n.hot += ((n.live ? 1 : 0) - n.hot) * Math.min(1, dt * 9);
      n.phase = (n.phase + dt * (0.16 + n.hot * 0.75)) % 1;
      const p0 = project(n.side, this.stacked ? n.lane * 0.16 - 0.16 : n.anchor);
      const { box } = n;
      const x = box.left + n.dx + this.pan;
      const y = box.top + n.dy;
      if (this.stacked) {
        this.trace(a, this.cable(p0, n), n, reveal);
        continue;
      }
      // whichever side of the node faces the head
      const right = x + box.width / 2 < p0[0];
      const p3 = [right ? x + box.width : x, y + 22];
      const out = Math.max(50, Math.abs(p3[0] - p0[0]) * 0.5);
      // a wire with almost no drop hangs slack instead of running straight
      const slack = Math.max(0, 50 - Math.abs(p3[1] - p0[1]));
      this.trace(a, [[p0, [p0[0] + n.side * out, p0[1] + slack], [p3[0] + (right ? out : -out), p3[1] + slack], p3]], n, reveal);
    }
  }

  // Phones: a headphone cable that swings out to the screen edge, runs down it in its own
  // lane and plugs into the outer side of its button.
  cable(p0, n) {
    const { box, side } = n;
    const edge = side < 0 ? box.left : box.left + box.width;
    const gap = side < 0 ? box.left : innerWidth - edge;
    const lane = edge + side * gap * (0.3 + n.lane * 0.26);
    const port = box.top + box.height / 2;
    const r = Math.min(12, Math.abs(edge - lane));
    const turn = port - r;
    const land = Math.min(turn, p0[1] + Math.max(120, Math.abs(p0[0] - lane) * 1.1));
    const drop = land - p0[1];
    return [
      [p0, [p0[0] + side * Math.abs(p0[0] - lane) * 0.75, p0[1] + drop * 0.05], [lane, p0[1] + drop * 0.3], [lane, land]],
      [[lane, land], [lane, land], [lane, turn], [lane, turn]],
      [[lane, turn], [lane, port], [lane, port], [edge, port]],
    ];
  }

  // Draws a chain of cubic curves as characters, with a pulse running along it.
  trace(a, path, n, reveal) {
    const lens = path.map(([p, c, d, q]) => (Math.hypot(q[0] - p[0], q[1] - p[1]) + Math.hypot(c[0] - p[0], c[1] - p[1]) + Math.hypot(d[0] - c[0], d[1] - c[1]) + Math.hypot(q[0] - d[0], q[1] - d[1])) / 2);
    const len = lens.reduce((s, l) => s + l, 0);
    const steps = Math.ceil((len * 1.3) / (a.cellW * 0.45));
    let lc = -1;
    let lr = -1;
    let k = 0;
    let before = 0;
    for (let i = 0; i <= steps * reveal; i++) {
      const t = i / steps;
      while (k < path.length - 1 && t * len > before + lens[k]) before += lens[k++];
      a.front = k > 0;
      const [p0, c1, c2, p3] = path[k];
      const w = lens[k] ? Math.min(1, (t * len - before) / lens[k]) : 1;
      const u = 1 - w;
      const b = [u * u * u, 3 * u * u * w, 3 * u * w * w, w * w * w];
      const x = b[0] * p0[0] + b[1] * c1[0] + b[2] * c2[0] + b[3] * p3[0];
      const y = b[0] * p0[1] + b[1] * c1[1] + b[2] * c2[1] + b[3] * p3[1];
      const col = Math.floor(x / a.cellW);
      const row = Math.floor(y / a.cellH);
      if (col === lc && row === lr) continue;
      lc = col;
      lr = row;
      const dx = u * u * (c1[0] - p0[0]) + 2 * u * w * (c2[0] - c1[0]) + w * w * (p3[0] - c2[0]);
      const dy = u * u * (c1[1] - p0[1]) + 2 * u * w * (c2[1] - c1[1]) + w * w * (p3[1] - c2[1]);
      const s = Math.abs(dy) / (Math.abs(dx) + 1e-6);
      const ch = s < 0.45 ? '=' : s > 2.6 ? '|' : dx * dy > 0 ? '\\' : '/';
      const front = reveal < 1 && t > reveal - 0.06;
      const d = Math.abs(t - n.phase) * len;
      const near = d < (n.hot > 0.3 ? 34 : 14);
      if (front || near) {
        const g = PULSE[(col * 7 + row * 3) % PULSE.length];
        a.put(col, row, g, ACCENT, 1);
        if (n.hot > 0.3) { a.put(col, row - 1, g, ACCENT, 0.9 * n.hot); a.put(col, row + 1, g, ACCENT, 0.9 * n.hot); }
      } else {
        a.put(col, row, glyph(ch), n.hot > 0.5 ? ACCENT : LIGHT, 0.95);
      }
    }
    a.front = false;
  }
}
