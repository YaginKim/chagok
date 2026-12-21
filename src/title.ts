// The title screen: the logo floats like a cloud and now and then shakes off a puff of dust.

const DUST = ['#c9b79c', '#b8a385', '#e2d6c2', '#a8957b', '#d7c7ad'];

export function setupTitle(onFirstTouch: () => void, onStart: () => void) {
  const screen = document.getElementById('title-screen')!;
  const layer = document.getElementById('dust-layer')!;
  const logo = screen.querySelector('.title-logo') as HTMLImageElement;
  let timer = 0;

  const puff = () => {
    const r = logo.getBoundingClientRect();
    if (r.width) {
      // a burst from a random spot along the logo's lower edge or sides
      const side = Math.random();
      const x = side < 0.7 ? r.left + r.width * (0.1 + Math.random() * 0.8) : side < 0.85 ? r.left + 10 : r.right - 10;
      const y = side < 0.7 ? r.bottom - r.height * 0.15 : r.top + r.height * (0.3 + Math.random() * 0.5);
      const n = 8 + Math.floor(Math.random() * 7);
      for (let i = 0; i < n; i++) {
        const d = document.createElement('div');
        d.className = 'dust';
        const a = Math.PI * (0.1 + Math.random() * 0.8) + (side < 0.7 ? 0 : side < 0.85 ? Math.PI / 2 : -Math.PI / 2);
        const dist = 30 + Math.random() * 60;
        d.style.left = `${x + (Math.random() - 0.5) * 30}px`;
        d.style.top = `${y + (Math.random() - 0.5) * 10}px`;
        d.style.setProperty('--dx', `${Math.cos(a) * dist}px`);
        d.style.setProperty('--dy', `${Math.sin(a) * dist * 0.7 - 10}px`);
        d.style.setProperty('--s', `${4 + Math.floor(Math.random() * 3) * 2}px`);
        d.style.setProperty('--c', DUST[Math.floor(Math.random() * DUST.length)]);
        d.style.setProperty('--t', `${0.7 + Math.random() * 0.6}s`);
        layer.appendChild(d);
        d.addEventListener('animationend', () => d.remove());
      }
    }
    timer = window.setTimeout(puff, 1400 + Math.random() * 2200);
  };
  timer = window.setTimeout(puff, 900);

  // music may only start once the player has touched the page: try now, and on every touch
  const touch = () => onFirstTouch();
  screen.addEventListener('pointerdown', touch);
  window.addEventListener('keydown', touch);

  const start = () => {
    onFirstTouch();
    window.clearTimeout(timer);
    screen.classList.add('hide');
    window.setTimeout(() => screen.remove(), 600);
    window.removeEventListener('keydown', key);
    window.removeEventListener('keydown', touch);
    onStart();
  };
  const key = (e: KeyboardEvent) => {
    if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); start(); }
  };
  document.getElementById('btn-start')!.onclick = start;
  window.addEventListener('keydown', key);
}
