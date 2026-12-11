export function toast(msg, bad = false, ms = 2200) {
  document.querySelectorAll('.toast').forEach((x) => x.remove());     // one message at a time
  const t = document.createElement('div');
  t.className = 'toast' + (bad ? ' bad' : '');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}
