// SPDX-License-Identifier: GPL-3.0-or-later
// Piccole utilità per costruire l'interfaccia senza librerie esterne.
import { icon } from './icons.js';
import { t } from './i18n.js';

// h('div.classe', { attributi, onclick }, ...figli) crea un elemento
export function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = (el.className + ' ' + v).trim();
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (['value', 'checked', 'disabled', 'selected', 'open'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : String(kid));
  }
  return el;
}

export function btn(label, onclick, { cls = '', ic = null, title = null, disabled = false } = {}) {
  return h(`button.btn${cls ? '.' + cls.split(' ').join('.') : ''}`, { type: 'button', onclick, title: title || (label ? null : null), 'aria-label': title, disabled }, ic ? icon(ic, 17) : null, label || null);
}

export function iconBtn(ic, title, onclick, cls = 'ghost') {
  return h(`button.btn.icon-only.${cls.split(' ').join('.')}`, { type: 'button', title, 'aria-label': title, onclick }, icon(ic, 18));
}

export function toast(text, err = false) {
  const el = h('div.toast' + (err ? '.err' : ''), null, icon(err ? 'alert' : 'check', 17), h('span', null, String(text)));
  document.getElementById('toasts').append(el);
  setTimeout(() => el.remove(), err ? 7000 : 2600);
}

// Finestra modale; restituisce { el, close }
export function modal({ title, body, foot, large = false, onclose }) {
  const root = document.getElementById('modal-root');
  const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey); onclose?.(); };
  const onKey = (e) => { if (e.key === 'Escape' && root.lastElementChild === overlay) close(); };
  const overlay = h('div.overlay', { onmousedown: (e) => { if (e.target === overlay) close(); } },
    h('div.dialog' + (large ? '.large' : ''), { role: 'dialog', 'aria-modal': 'true' },
      h('div.dialog-head', null, h('h2', null, title), iconBtn('x', t('close'), () => close())),
      h('div.dialog-body', null, body),
      foot ? h('div.dialog-foot', null, foot) : null));
  root.append(overlay);
  document.addEventListener('keydown', onKey);
  setTimeout(() => overlay.querySelector('input:not([type=checkbox]), textarea')?.focus(), 30);
  return { el: overlay, close };
}

// Domanda con più pulsanti: risolve con il valore del pulsante scelto (null se chiusa)
export function ask(title, text, buttons) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (done) return; done = true; m.close(); resolve(v); };
    const m = modal({
      title,
      body: h('p', null, text),
      foot: buttons.map((b) => btn(b.label, () => finish(b.value), { cls: b.cls || '' })),
      onclose: () => { if (!done) { done = true; resolve(null); } },
    });
  });
}

export const confirmDanger = (title, text, label) =>
  ask(title, text, [{ label: t('cancel'), value: false }, { label, value: true, cls: 'danger' }]).then((v) => v === true);

// Avatar: immagine oppure iniziali su un colore ricavato dal nome
export function avatarEl(entity, size = 36, extra = '') {
  const style = { width: size + 'px', height: size + 'px', fontSize: Math.round(size * 0.38) + 'px' };
  if (extra === 'narrator') return h('div.avatar.narrator', { style }, icon('book', Math.round(size * 0.5)));
  const name = entity?.name || '?';
  if (entity?.avatar) return h('div.avatar', { style, title: name }, h('img', { src: entity.avatar, alt: '' }));
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  // Tinte calde e verdi-azzurre, niente viola
  const hues = [0, 15, 30, 45, 90, 120, 145, 165, 185, 200, 215, 340];
  style.background = `hsl(${hues[hash % hues.length]} 45% 46%)`;
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  return h('div.avatar', { style, title: name }, initials || '?');
}

// Anteprima grande dell'avatar al passaggio del mouse, per tutti gli avatar con immagine dell'app
export function initAvatarPreview() {
  const box = h('div', { id: 'avatar-preview', 'aria-hidden': 'true' });
  document.body.append(box);
  let timer = null;
  let current = null;
  const hide = () => { clearTimeout(timer); current = null; box.classList.remove('show'); };
  const show = (av) => {
    const img = av.querySelector('img');
    // Immagine intera nelle sue proporzioni, lato lungo 360 px (o meno se la finestra è piccola)
    const max = Math.min(360, innerWidth - 40, innerHeight - 80);
    const k = max / Math.max(img.naturalWidth || 1, img.naturalHeight || 1);
    const pw = Math.round((img.naturalWidth || max) * k);
    const ph = Math.round((img.naturalHeight || max) * k);
    box.replaceChildren(h('img', { src: img.src, alt: '', style: { width: pw + 'px', height: ph + 'px' } }), av.title ? h('div.n', null, av.title) : null);
    const r = av.getBoundingClientRect();
    const width = pw + 16;
    // A destra dell'avatar se c'è spazio, altrimenti a sinistra; sempre dentro la finestra
    let left = r.right + 12;
    if (left + width > innerWidth - 8) left = r.left - width - 12;
    left = Math.max(8, Math.min(left, innerWidth - width - 8));
    const height = ph + 16 + (av.title ? 30 : 0);
    const top = Math.max(8, Math.min(r.top + r.height / 2 - height / 2, innerHeight - height - 8));
    box.style.left = left + 'px';
    box.style.top = top + 'px';
    box.classList.add('show');
  };
  document.addEventListener('mouseover', (e) => {
    const av = e.target.closest?.('.avatar');
    if (av === current) return;
    hide();
    if (!av || !av.querySelector('img') || av.closest('#avatar-preview')) return;
    current = av;
    timer = setTimeout(() => show(av), 220);
  });
  document.addEventListener('mousedown', hide);
  document.addEventListener('scroll', hide, true);
}

const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Formattazione leggera dei messaggi: ((regia)), *azioni*, **grassetto**, "dialoghi", paragrafi
export function formatText(text) {
  let s = esc(text.trim());
  // La regia prima di tutto il resto, così gli asterischi al suo interno restano testo normale
  const notes = [];
  s = s.replace(/\(\(((?:(?!\n\n)[\s\S])+?)\)\)/g, (m, inner) => {
    notes.push(`<span class="ooc"><span class="ooc-l">${t('directionBtn')}</span>${inner.trim().replace(/\n/g, '<br>')}</span>`);
    return `\u0000${notes.length - 1}\u0000`;
  });
  s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*(?!\s)([^*\n]+?)\*(?!\*)/g, '$1<em>$2</em>');
  s = s.replace(/(^|[^\w])_(?!\s)([^_\n]+?)_(?!\w)/g, '$1<em>$2</em>');
  // Le virgolette tedesche si chiudono con il segno che altrove apre: „così“
  s = s.replace(/„[^\n]*?[“”]|(?:&quot;|“|«)[^\n]*?(?:&quot;|”|»)/g, '<span class="q">$&</span>');
  s = s.replace(/\u0000(\d+)\u0000/g, (m, i) => notes[i]);
  return s.split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
}

export function autosize(ta, max = 240) {
  ta.style.height = 'auto';
  ta.style.height = Math.min(ta.scrollHeight + 2, max) + 'px';
}

// Avatar nella dimensione originale: JPEG e WebP restano come sono,
// gli altri formati (PNG dei generatori) diventano WebP di alta qualità, molto più leggeri
export function keepImage(src) {
  if (/^data:image\/(jpeg|webp);/.test(src)) return Promise.resolve(src);
  return resizeImage(src, Infinity, 0.92);
}

// Riduce un'immagine alla larghezza massima indicata, mantenendo le proporzioni (WebP)
export function resizeImage(src, maxW = 1024, quality = 0.86) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxW / img.width);
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/webp', quality));
    };
    img.onerror = () => reject(new Error('image'));
    img.src = src;
  });
}

// Adatta un'immagine a w×h senza deformarla ('contain' con bordi neutri, 'cover' ritagliata).
// Restituisce PNG in base64 puro, come lo vuole LocalAI.
export function fitImage(src, w, hgt, mode = 'contain') {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = hgt;
      const g = c.getContext('2d');
      g.fillStyle = '#808080';
      g.fillRect(0, 0, w, hgt);
      const s = mode === 'cover' ? Math.max(w / img.width, hgt / img.height) : Math.min(w / img.width, hgt / img.height);
      const dw = img.width * s;
      const dh = img.height * s;
      g.drawImage(img, (w - dw) / 2, (hgt - dh) / 2, dw, dh);
      resolve(c.toDataURL('image/png').split(',')[1]);
    };
    img.onerror = () => reject(new Error('image'));
    img.src = src;
  });
}

export function pickImageFile() {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept: 'image/*' });
    input.onchange = () => {
      const f = input.files[0];
      if (!f) return resolve(null);
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.readAsDataURL(f);
    };
    input.click();
  });
}

export function fmtDate(ts, lang) {
  const d = new Date(ts);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return d.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString(lang, { day: 'numeric', month: 'short', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

export const kfmt = (n) => (n >= 1000 ? (n / 1024).toFixed(n >= 10240 ? 0 : 1) + 'K' : String(n));
export const sizeFmt = (b) => {
  const o = document.documentElement.lang === 'fr' ? 'o' : 'B'; // in francese i byte sono «octets»
  return b >= 1048576 ? (b / 1048576).toFixed(1) + ' M' + o : Math.round(b / 1024) + ' K' + o;
};

export function spinnerEl() { return h('span.spinner'); }

export function errText(e) {
  const s = typeof e === 'string' ? e : e?.message || String(e);
  // Dalla parte Rust: «codice» oppure «codice|dettaglio» («agg|rete|dettaglio» per gli aggiornamenti)
  const parts = s.split('|');
  const code = parts[0] === 'agg' ? parts.splice(0, 2).join('_') : parts.shift();
  const key = 'err_' + code;
  const tr = t(key, { d: parts.join('|') });
  return tr === key ? s : tr;
}
