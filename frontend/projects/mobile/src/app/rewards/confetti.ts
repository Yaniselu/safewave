const COLORS = ['#d6f33c', '#ff4fd8', '#4fd8ff', '#ffd166', '#2fe09b', '#ff8a3d', '#ffffff'];

/** A short confetti burst from the centre of `el` (DOM only, removed after it falls). */
export function burst(el: HTMLElement | null, count = 40) {
  if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const r = el.getBoundingClientRect();
  const layer = document.createElement('div');
  layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:9999;overflow:hidden';
  document.body.appendChild(layer);
  const cx = r.left + r.width / 2, cy = r.top + Math.min(r.height / 2, 180);
  for (let i = 0; i < count; i++) {
    const p = document.createElement('i');
    const size = 5 + Math.random() * 6;
    p.style.cssText = `position:absolute;left:${cx}px;top:${cy}px;width:${size}px;height:${size * (Math.random() > 0.5 ? 1 : 0.45)}px;` +
      `background:${COLORS[i % COLORS.length]};border-radius:${Math.random() > 0.6 ? '50%' : '2px'}`;
    layer.appendChild(p);
    const a = Math.random() * Math.PI * 2, v = 120 + Math.random() * 220;
    const dx = Math.cos(a) * v, dy = Math.sin(a) * v - 160;
    p.animate(
      [
        { transform: 'translate(-50%,-50%) rotate(0deg)', opacity: 1 },
        { transform: `translate(${dx}px, ${dy}px) rotate(${360 * Math.random()}deg)`, opacity: 1, offset: 0.45 },
        { transform: `translate(${dx * 1.2}px, ${dy + 420}px) rotate(${720 * Math.random()}deg)`, opacity: 0 },
      ],
      { duration: 1400 + Math.random() * 700, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' },
    );
  }
  setTimeout(() => layer.remove(), 2300);
}
