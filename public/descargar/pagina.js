const $ = (s) => document.querySelector(s);
const video = $('#demo'), sound = $('#sound');
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) video.play().catch(() => {});
else video.controls = true;
sound.onclick = () => { video.muted = !video.muted; sound.textContent = video.muted ? 'Activar sonido' : 'Silenciar'; video.play(); };

for (const b of document.querySelectorAll('[data-copy]')) b.onclick = async () => {
  const el = $(b.dataset.copy);
  try { await navigator.clipboard.writeText(el.textContent); b.textContent = 'Copiado'; } catch { getSelection().selectAllChildren(el); b.textContent = 'Seleccionado'; }
  setTimeout(() => { b.textContent = 'Copiar'; }, 1800);
};

const zoom = $('#zoom');
for (const a of document.querySelectorAll('a[href$=".webp"]')) a.onclick = (e) => {
  e.preventDefault();
  const i = zoom.querySelector('img');
  i.src = a.href; i.alt = a.querySelector('img').alt; zoom.showModal();
};
zoom.onclick = (e) => { if (e.target === zoom) zoom.close(); };

const links = [...document.querySelectorAll('.toc a')];
const seen = new IntersectionObserver((es) => es.forEach((e) => {
  if (e.isIntersecting) links.forEach((l) => l.classList.toggle('on', l.hash === `#${e.target.id}`));
}), { rootMargin: '-30% 0px -60%' });
document.querySelectorAll('.step').forEach((s) => seen.observe(s));
