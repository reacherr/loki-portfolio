// Windows are native <dialog>s addressed by the URL hash: #projects or #projects/boat.
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const EASE = 'cubic-bezier(.16,1,.3,1)';

export function initWindows({ originFor, onChange }) {
  const dialogs = [...document.querySelectorAll('dialog')];
  let current = null;
  let pushed = false; // did a click on this site open the window (so Back can close it)?

  document.querySelectorAll('.video').forEach((v) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-label', `Play video: ${v.dataset.title}`);
    b.innerHTML = '<span>Play video</span>';
    b.onclick = () => {
      const f = document.createElement('iframe');
      f.src = `https://www.youtube-nocookie.com/embed/${v.dataset.yt}?autoplay=1&rel=0`;
      f.title = v.dataset.title;
      f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      f.allowFullscreen = true;
      v.append(f);
      f.focus();
    };
    v.append(b);
  });

  document.querySelectorAll('.copy').forEach((b) => {
    b.onclick = async () => {
      try {
        await navigator.clipboard.writeText(b.dataset.copy);
        b.textContent = 'Copied';
      } catch {
        b.textContent = 'Couldn’t copy';
      }
      setTimeout(() => (b.textContent = 'Copy'), 1600);
    };
  });

  // Clip from the node that opened the window out to its full rectangle.
  function clips(d) {
    const r = d.getBoundingClientRect();
    const o = originFor(d.id);
    const px = (n) => `${Math.round(n)}px`;
    return [
      `inset(${px(o.top - r.top)} ${px(r.right - o.right)} ${px(r.bottom - o.bottom)} ${px(o.left - r.left)} round 4px)`,
      'inset(0px 0px 0px 0px round 6px)',
    ];
  }

  function hide(d) {
    d.querySelectorAll('iframe').forEach((f) => f.remove());
    d.close();
  }

  function show(id, part) {
    const d = dialogs.find((x) => x.id === id);
    if (d !== current) {
      if (current) hide(current);
      current = d ?? null;
      onChange(current);
      if (d) {
        d.style.removeProperty('--wx');
        d.style.removeProperty('--wy');
        d.showModal();
        d.querySelector('.scroll').scrollTop = 0;
        if (!reduced.matches) d.animate({ clipPath: clips(d) }, { duration: 520, easing: EASE });
      }
    }
    if (d && part) document.getElementById(part)?.scrollIntoView({ block: 'start' });
  }

  function route() {
    const [id, part] = decodeURIComponent(location.hash.slice(1)).split('/');
    show(id, part);
  }

  function leave() {
    if (pushed) {
      pushed = false;
      history.back();
    } else {
      history.replaceState(null, '', location.pathname + location.search);
      route();
    }
  }

  async function close() {
    const d = current;
    if (!d || d.dataset.closing) return;
    if (!reduced.matches) {
      d.dataset.closing = '1';
      await d.animate({ clipPath: clips(d).reverse(), opacity: [1, 1, 0] }, { duration: 260, easing: 'ease-in', fill: 'none' }).finished.catch(() => {});
      delete d.dataset.closing;
    }
    hide(d);
    current = null;
    onChange(null);
    leave();
  }

  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href^="#"]');
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    const url = a.getAttribute('href');
    if (current) history.replaceState(null, '', url);
    else {
      history.pushState(null, '', url);
      pushed = true;
    }
    route();
  });

  dialogs.forEach((d) => {
    d.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
    d.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); close(); });
    d.addEventListener('pointerdown', (e) => {
      const r = d.getBoundingClientRect();
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (e.target === d && !inside) close();
    });

    const bar = d.querySelector('header');
    bar.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button') || innerWidth <= 820) return;
      bar.setPointerCapture(e.pointerId);
      const x0 = e.clientX - (parseFloat(d.style.getPropertyValue('--wx')) || 0);
      const y0 = e.clientY - (parseFloat(d.style.getPropertyValue('--wy')) || 0);
      const r = d.getBoundingClientRect();
      const move = (m) => {
        const cx = Math.max(80 - r.right, Math.min(innerWidth - 80 - r.left, m.clientX - e.clientX));
        const cy = Math.max(-r.top, Math.min(innerHeight - 60 - r.top, m.clientY - e.clientY));
        d.style.setProperty('--wx', `${e.clientX - x0 + cx}px`);
        d.style.setProperty('--wy', `${e.clientY - y0 + cy}px`);
      };
      bar.addEventListener('pointermove', move);
      bar.addEventListener('lostpointercapture', () => bar.removeEventListener('pointermove', move), { once: true });
    });
  });

  addEventListener('popstate', () => { pushed = false; route(); });
  return { route };
}
