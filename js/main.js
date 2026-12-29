import { Ascii } from './ascii.js';
import { Graph } from './graph.js';
import { initWindows } from './windows.js';

const root = document.documentElement;
const canvas = document.getElementById('screen');
const stage = document.getElementById('stage');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const mix = (a, b, t) => a + (b - a) * t;
const ease = (t) => (t = clamp(t, 0, 1), t * t * (3 - 2 * t));
const outExpo = (t) => (t >= 1 ? 1 : 1 - 2 ** (-10 * clamp(t, 0, 1)));
const span = (t, a, b) => clamp((t - a) / (b - a), 0, 1);

// Rotation yaw * pitch * roll, as rows.
function rotation(yaw, pitch, roll) {
  const [cy, sy, cx, sx, cz, sz] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch), Math.cos(roll), Math.sin(roll)];
  return [
    [cy * cz + sy * sx * sz, -cy * sz + sy * sx * cz, sy * cx],
    [cx * sz, cx * cz, -sx],
    [-sy * cz + cy * sx * sz, sy * sz + cy * sx * cz, cy * cx],
  ];
}
// GL reads column-major, so flattening rows uploads the transpose: the world-to-local matrix.
const upload = (m) => new Float32Array(m.flat());
const apply = (m, v) => m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
const unapply = (m, v) => [0, 1, 2].map((i) => m[0][i] * v[0] + m[1][i] * v[1] + m[2][i] * v[2]);

const PIVOT = [0, -0.55, -0.15];
const STRIKE = 2.7; // the moment the gamepad's last press sets off the change

const graph = new Graph(document.getElementById('graph'));
let openDialog = null;
const windows = initWindows({
  originFor(id) {
    const head = document.querySelector(`.head[href="#${id}"]`);
    return head.getBoundingClientRect();
  },
  onChange(d) {
    openDialog = d;
    root.classList.toggle('window-open', !!d);
  },
});

// The menu with his photo: used when the graphics can't run, and while they are slow to start.
function plain() {
  root.classList.add('plain');
  showStage();
}

const showStage = () => {
  stage.classList.add('shown-stage');
  root.classList.remove('intro-on');
};

async function start() {
  await Promise.all([
    document.fonts.load('500 20px "Martian Mono"'),
    document.fonts.load('800 80px "Anybody"'),
  ]).catch(() => {});

  const css = getComputedStyle(root);
  const color = (n) => css.getPropertyValue(n).trim();
  const ascii = new Ascii(canvas, {
    uNight: color('--night'), uGround: color('--ground'), uLightInk: color('--chalk'),
    uDarkInk: color('--ink'), uAccent: color('--signal'),
  });
  await ascii.ready();
  let bust = false;
  const loading = ascii.bust().then(() => {
    bust = true;
    if (new URLSearchParams(location.search).has('perf')) report(ascii);
  });

  let W, H, cx, cy, unit;
  let coarse = 1; // grows if the GPU can't keep up
  function layout() {
    W = innerWidth;
    H = canvas.clientHeight;
    const small = W <= 820;
    unit = small ? Math.min(W * 0.36, H * 0.185) : Math.min(H * 0.3, W * 0.17);
    cx = W / 2;
    cy = H * (small ? 0.415 : 0.45);
    ascii.resize(W, H, Math.min(devicePixelRatio || 1, 3), clamp(unit / 52, 3.7, 9) * coarse);
    graph.resize(ascii.cols, ascii.rows);
  }
  layout();
  let pending = 0;
  addEventListener('resize', () => {
    clearTimeout(pending);
    pending = setTimeout(layout, 60);
  });
  let lost = false;
  canvas.addEventListener('webglcontextlost', () => { lost = true; plain(); });

  // Where he is looking
  const look = { x: cx, y: cy, at: -1e9 };
  let last = null;
  const see = (x, y, now) => { look.x = x; look.y = y; look.at = now; };
  addEventListener('pointermove', (e) => {
    see(e.clientX, e.clientY, performance.now());
    if (!reduced && last && stage.classList.contains('shown-stage')) {
      const d = Math.hypot(e.clientX - last[0], e.clientY - last[1]);
      if (d > 3) graph.splash(e.clientX / ascii.cellW, e.clientY / ascii.cellH, Math.min(0.32, d * 0.012), 1);
    }
    last = [e.clientX, e.clientY];
  });
  document.addEventListener('focusin', (e) => {
    if (!e.target.matches(':focus-visible')) return;
    const r = e.target.getBoundingClientRect();
    see(r.left + r.width / 2, r.top + Math.min(r.height, 60) / 2, performance.now());
  });

  const pose = { yaw: 0, pitch: 0, vy: 0, vp: 0, roll: 0, vr: 0, gx: 0, gy: 0 };
  let nextBlink = 1.5;
  let blinkAt = -1;
  let squint = 0;

  const skipIntro = reduced || location.hash.length > 1 || root.classList.contains('plain');
  if (skipIntro) await loading;
  loading.catch((err) => { lost = true; console.error(err); plain(); });
  let t = skipIntro ? 99 : 0;
  if (skipIntro) { root.classList.remove('plain'); showStage(); }
  else root.classList.add('intro-on');
  let hurry = false;
  const skip = () => { hurry = true; };
  addEventListener('keydown', skip);
  addEventListener('pointerdown', (e) => {
    if (t < STRIKE) return skip();
    if (e.target !== canvas) return;
    see(e.clientX, e.clientY, performance.now());
    if (!reduced) graph.splash(e.clientX / ascii.cellW, e.clientY / ascii.cellH, 2.6, 3);
    if (Math.hypot(e.clientX - cx - graph.pan, e.clientY - cy) < unit) {
      // poke him
      pose.vy += ((e.clientX - cx - graph.pan) / unit) * -7;
      pose.vp += 3;
      pose.vr += 4 * Math.sign(cx + graph.pan - e.clientX || 1);
      squint = 1;
    }
  });

  if (matchMedia('(pointer: coarse)').matches) document.getElementById('skip').textContent = 'Tap to skip';
  const speed = +new URLSearchParams(location.search).get('speed') || 1;
  let shown = skipIntro;
  let prev = performance.now();
  let pan = 0;
  let pressed = -1;
  const timing = { sum: 0, n: 0 };

  function frame(now) {
    const raw = (now - prev) / 1000;
    prev = now;
    const dt = Math.min(raw, 0.05);
    const clock = now / 1000;
    if (lost) return;
    t += Math.min(raw, 0.12) * speed;
    if (t < STRIKE && bust && hurry) t = STRIKE;
    if (!bust && t > 2.2) { t -= 1.12; pressed = -1; } // keep tapping buttons until the head is ready
    if (root.classList.contains('plain') && bust) { // the menu went up without him; bring him in quietly
      root.classList.remove('plain');
      t = 99;
      shown = true;
    }

    if (raw < 0.2 && t > STRIKE + 3 && document.hasFocus()) {
      timing.sum += raw;
      if (++timing.n === 50) {
        if (timing.sum / 50 > (coarse > 1 ? 0.045 : 0.03) && coarse < 1.5) { coarse *= 1.25; layout(); }
        timing.sum = timing.n = 0;
      }
    }

    // Opening a window slides the graph aside so he stays in view
    const panTo = openDialog && W > 1100 ? W * 0.185 - cx : 0;
    pan = reduced ? panTo : mix(pan, panTo, 1 - Math.exp(-dt * 7));
    graph.setPan(Math.abs(pan) < 0.1 ? 0 : pan);
    const nameShift = `${pan}px 0`;
    if (stage.dataset.pan !== nameShift) {
      stage.dataset.pan = nameShift;
      stage.querySelectorAll('h1, .role').forEach((e) => (e.style.translate = nameShift));
    }
    const hx = cx + pan;

    // Gamepad: drop in, run through the buttons, wind up, strike
    const enter = outExpo(span(t, 0.1, 1.3));
    const wind = ease(span(t, 2.25, 2.55)) - ease(span(t, 2.55, STRIKE));
    const strike = ease(span(t, 2.55, STRIKE));
    const press = [0, 1, 2, 3].map((i) => {
      const s = 1.0 + i * 0.28;
      return Math.max(ease(span(t, s, s + 0.07)) * (1 - ease(span(t, s + 0.2, s + 0.36))), strike);
    });
    press.forEach((p, i) => { if (p > 0.6 && pressed < i && t < STRIKE) { pressed = i; graph.splash(hx / ascii.cellW, cy / ascii.cellH, 1.6, 4); } });
    const padYaw = mix(-2.4, -0.28, enter) + Math.sin(clock * 1.3) * 0.12 * enter - wind * 0.3;
    const padPitch = mix(0.9, 0.12, enter) + Math.sin(clock * 1.7) * 0.05 - wind * 0.55;
    const padPos = [0, mix(-3.4, 0.1, enter) + wind * 0.12, wind * -0.5];
    const stick = [Math.sin(clock * 5) * enter, Math.cos(clock * 5) * enter];

    const morph = ease(span(t, STRIKE, STRIKE + 1.15));
    const k = span(t, STRIKE, STRIKE + 1.7);
    const far = Math.hypot(W, H);
    const wave = t < STRIKE ? 0 : k >= 1 ? far * 4 : far * (1 - (1 - k) ** 2.2);
    if (!shown && t > STRIKE + 0.75) { shown = true; showStage(); }

    // Head follows the target on a spring; the eyes get there first
    const idle = now - look.at > 12000 && !reduced;
    let tx = look.x;
    let ty = look.y;
    if (idle) {
      tx = hx + Math.sin(clock * 0.43) * unit * 1.5 + Math.sin(clock * 1.1) * unit * 0.3;
      ty = cy + Math.sin(clock * 0.31 + 1) * unit * 0.6;
    }
    const wx = (tx - hx) / unit;
    const wy = (cy - ty) / unit;
    const yawTo = clamp(Math.atan(wx / 2.3) * 0.92, -0.85, 0.85);
    const pitchTo = clamp(Math.atan(-wy / 2.6) * 0.8, -0.42, 0.45);
    pose.vy += ((yawTo - pose.yaw) * 62 - pose.vy * 13) * dt;
    pose.vp += ((pitchTo - pose.pitch) * 62 - pose.vp * 13) * dt;
    pose.vr += ((-pose.yaw * 0.12 - pose.roll) * 70 - pose.vr * 10) * dt;
    pose.yaw += pose.vy * dt;
    pose.pitch += pose.vp * dt;
    pose.roll += pose.vr * dt;
    const spin = (1 - morph) * 1.4;
    const head = rotation(pose.yaw - spin, pose.pitch, pose.roll);
    const body = rotation(pose.yaw * 0.16 - spin, 0, 0);

    const g = unapply(head, [wx, wy, 2.3]);
    const gl = Math.hypot(...g);
    const e = 1 - Math.exp(-dt * 22);
    pose.gx = mix(pose.gx, clamp(g[0] / gl, -0.42, 0.42), e);
    pose.gy = mix(pose.gy, clamp(g[1] / gl, -0.26, 0.24), e);

    if (clock > nextBlink) {
      blinkAt = clock;
      nextBlink = clock + (Math.random() < 0.2 ? 0.28 : 2 + Math.random() * 4);
    }
    const b = (clock - blinkAt) / 0.16;
    squint *= Math.exp(-dt * 3);
    const blink = Math.max(b < 1 ? Math.sin(b * Math.PI) : 0, clamp(squint * 1.4, 0, 0.95));

    const project = (side, y) => {
      const p = apply(head, [side * 0.8 - PIVOT[0], y - PIVOT[1], -0.03 - PIVOT[2]]).map((v, i) => v + PIVOT[i]);
      const f = 6 / (6 - p[2]);
      return [hx + p[0] * f * unit, cy - p[1] * f * unit];
    };

    ascii.over.fill(0);
    graph.ripples(ascii);
    const reveal = skipIntro ? 1 : outExpo(span(t, STRIKE + 0.7, STRIKE + 2.1));
    if (reveal > 0) graph.wires(ascii, project, dt, reveal);

    ascii.render({
      x: hx, y: cy, unit: mix(unit * (W <= 820 ? 1.05 : 1.3), unit, morph),
      headR: upload(head), bodyR: upload(body), padR: upload(rotation(padYaw, padPitch, 0)), padPos,
      gaze: [pose.gx, pose.gy, Math.sqrt(1 - pose.gx ** 2 - pose.gy ** 2)],
      light: [-0.5 + clamp(wx, -3, 3) * 0.1, 0.5 + clamp(wy, -2, 2) * 0.1, 0.85],
      press, stick, blink, morph, wave,
      band: k > 0 && k < 1 ? mix(70, 190, k) : 0,
      time: clock % 600,
      breath: reduced ? 0 : Math.sin(clock * 1.5) * 0.008,
    });
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

// Open the site with ?perf to see startup times on a given machine.
function report(ascii) {
  const info = ascii.gl.getExtension('WEBGL_debug_renderer_info');
  const el = document.createElement('pre');
  el.id = 'perf';
  el.textContent = [
    `ready after ${(performance.now() / 1000).toFixed(1)}s`,
    ...Object.entries(ascii.times).map(([k, v]) => `${k}: ${v} ms`),
    ascii.gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : ascii.gl.RENDERER),
  ].join('\n');
  document.body.append(el);
}

windows.route();

start().catch((err) => {
  console.error(err);
  plain();
});
