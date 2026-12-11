import { esc } from './dom.js';
// back (right) | title (centre) | logo (left)
export const header = (title, backLabel = 'رجوع') =>
  `<div class="hdr"><button class="back" id="hdrBack">→ ${esc(backLabel)}</button><div class="title">${esc(title)}</div><img class="logo" src="assets/logo.png" alt=""></div>`;
