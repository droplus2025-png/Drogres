// A pressed button changes colour at once (on touch screens :active is too short to see).
document.addEventListener('pointerdown', (e) => {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  b.classList.add('pressed');
  setTimeout(() => b.classList.remove('pressed'), 280);
}, true);
