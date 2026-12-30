// SPDX-License-Identifier: GPL-3.0-or-later
// Avvio di YourRP: schermata di blocco, struttura della finestra, barra laterale, sicurezza.
import { invoke, setContentProtected } from './api.js';
import { renderChat, contextInfo } from './chat.js';
import { app, save, saveNow, currentConv, touch, testerOn } from './core.js';
import { openNewConversation, openSummary, openConversationSettings } from './dialogs.js';
import { stopGeneration } from './gen.js';
import { t, setLang, guessLang, LANGS } from './i18n.js';
import { icon } from './icons.js';
import * as P from './prompt.js';
import { defaultData, migrate } from './state.js';
import { openSettings } from './settings.js';
import { checkUpdates } from './updates.js';
import { h, btn, iconBtn, avatarEl, fmtDate, kfmt, toast, errText, spinnerEl, ask, initAvatarPreview } from './ui.js';

const rootEl = document.getElementById('root');
const media = matchMedia('(prefers-color-scheme: dark)');
let collapsed = new Set();
let filter = '';

// ---------------------------------------------------------------- tema

function applyTheme() {
  const ui = app.data?.settings.ui;
  const pref = ui?.theme || 'system';
  document.documentElement.dataset.theme = pref === 'system' ? (media.matches ? 'dark' : 'light') : pref;
  document.documentElement.style.setProperty('--fs', (ui?.fontSize || 15) + 'px');
}
media.addEventListener('change', applyTheme);

// ---------------------------------------------------------------- blocco

async function lock() {
  stopGeneration();
  try { await saveNow(); } catch { /* si blocca comunque */ }
  await invoke('vault_lock');
  // Ricaricare la pagina cancella dalla memoria tutto quello che era stato decifrato
  location.reload();
}

async function showLock() {
  applyTheme();
  const exists = await invoke('vault_exists');
  setLang(guessLang());
  if (exists) {
    // Archivio senza password: si apre da solo (i dati restano comunque cifrati nel file)
    try {
      return await start(await invoke('vault_unlock', { password: '' }));
    } catch { /* ha una password: si chiede */ }
  }
  rootEl.replaceChildren(exists ? unlockCard() : setupCard());
  setTimeout(() => rootEl.querySelector('input')?.focus(), 50);
}

function lockShell(...kids) {
  return h('div.lock-screen', null, h('div.lock-card', null,
    h('img.logo', { src: 'img/icon.svg', alt: '' }),
    h('h1', null, 'YourRP'),
    ...kids,
    h('div.foot', null, icon('shield', 14), t('lockFoot'))));
}

function unlockCard() {
  const pw = h('input', { type: 'password', autocomplete: 'current-password', 'aria-label': t('password'), placeholder: t('password') });
  const err = h('div.field', null);
  const go = h('button.btn.primary.wide', { type: 'submit' }, t('unlock'));
  const form = h('form', {
    style: { display: 'flex', flexDirection: 'column', gap: '12px' },
    onsubmit: async (e) => {
      e.preventDefault();
      if (!pw.value) return;
      go.disabled = true;
      go.replaceChildren(spinnerEl(), t('unlocking'));
      err.replaceChildren();
      try {
        const json = await invoke('vault_unlock', { password: pw.value });
        pw.value = '';
        await start(json);
      } catch (ex) {
        go.disabled = false;
        go.replaceChildren(t('unlock'));
        err.replaceChildren(h('div.error', null, errText(ex)));
        card.classList.remove('shake');
        void card.offsetWidth;
        card.classList.add('shake');
        pw.select();
      }
    },
  }, pw, err, go);
  const shell = lockShell(h('p.sub', null, t('unlockSub')), form);
  const card = shell.querySelector('.lock-card');
  return shell;
}

function setupCard(lang = guessLang()) {
  const f = { lang, pw: '', pw2: '', pin: '' };
  const err = h('div.error');
  const go = h('button.btn.primary.wide', { type: 'submit' }, t('createVault'));
  const inp = (k, label, ac = 'new-password') => h('div.field', null, h('label', null, label), h('input', { type: 'password', autocomplete: ac, oninput: (e) => (f[k] = e.target.value) }));
  const form = h('form', {
    style: { display: 'flex', flexDirection: 'column', gap: '12px' },
    onsubmit: async (e) => {
      e.preventDefault();
      err.textContent = '';
      if (f.pw && f.pw.length < 4) return (err.textContent = t('passwordShort'));
      if (f.pw !== f.pw2) return (err.textContent = t('passwordMismatch'));
      if (!f.pw) {
        f.pin = '';
        const ok = await ask(t('noPasswordTitle'), t('noPasswordText'), [
          { label: t('setPasswordBack'), value: false, cls: 'primary' },
          { label: t('continueNoPassword'), value: true },
        ]);
        if (!ok) return;
      }
      if (f.pin && f.pin.length < 4) return (err.textContent = t('pinShort'));
      if (f.pin && f.pin === f.pw) return (err.textContent = t('err_same_as_password'));
      go.disabled = true;
      go.replaceChildren(spinnerEl(), t('creating'));
      const data = defaultData(f.lang);
      data.settings.security.duressPin = f.pin;
      data.settings.security.hasPassword = !!f.pw;
      try {
        await invoke('vault_create', { password: f.pw, duressPin: f.pin || null, json: JSON.stringify(data) });
        await start(JSON.stringify(data));
      } catch (ex) {
        go.disabled = false;
        go.replaceChildren(t('createVault'));
        err.textContent = errText(ex);
      }
    },
  },
  h('div.field', null, h('label', null, t('language')),
    h('select', { onchange: (e) => { f.lang = e.target.value; setLang(f.lang); const c = setupCard(f.lang); rootEl.replaceChildren(c); } },
      LANGS.map(([c, n]) => h('option', { value: c, selected: f.lang === c }, n)))),
  h('div.privacy', null,
    h('div.row', null, icon('lock', 18), h('span', null, t('privacyPassword'))),
    h('div.row', null, icon('plug', 18), h('span', null, t('privacyServer')))),
  inp('pw', t('choosePasswordOptional')),
  inp('pw2', t('confirmPassword')),
  h('details', null, h('summary', null, t('duressOptional')),
    h('div.field', null, h('div.hint', null, t('duressShort')), h('input', { type: 'password', autocomplete: 'off', placeholder: t('newPin'), oninput: (e) => (f.pin = e.target.value) }))),
  h('div.hint', null, t('setupWarning')),
  err,
  go);
  return lockShell(h('p.sub', null, t('setupSub')), form);
}

// ---------------------------------------------------------------- avvio dopo lo sblocco

async function start(json) {
  const fresh = json === '{}';
  const data = fresh ? defaultData(guessLang()) : JSON.parse(json);
  app.data = migrate(data, guessLang());
  setLang(app.data.settings.ui.language);
  if (fresh) await saveNow();
  setContentProtected(!!app.data.settings.security.contentProtection);
  app.currentId = null;
  startSecurity();
  buildLayout();
  // Solo ad archivio aperto: da bloccato il programma non si collega a niente
  setTimeout(checkUpdates, 3000);
}

function buildLayout() {
  applyTheme();
  rootEl.replaceChildren(
    h('div.app', null,
      h('aside.sidebar', { id: 'sidebar' }),
      h('main.chat', { id: 'chat' }),
      h('aside.scene', { id: 'scene' })));
  render();
}

function render() {
  if (!app.data) return;
  applyTheme();
  const layout = rootEl.querySelector('.app');
  if (!layout) return buildLayout();
  const ui = app.data.settings.ui;
  layout.classList.toggle('serif', !!ui.serif);
  layout.classList.toggle('no-scene', !ui.sidePanel || !currentConv());
  document.getElementById('scene').classList.toggle('hidden', !ui.sidePanel || !currentConv());
  renderSidebar();
  renderChat();
}

// ---------------------------------------------------------------- barra laterale

function renderSidebar() {
  const d = app.data;
  const lang = d.settings.ui.language;
  const q = filter.trim().toLowerCase();
  const sorted = [...d.conversations].sort((a, b) => b.updated - a.updated);
  const matches = (conv) => !q || conv.title.toLowerCase().includes(q) || P.participants(d, conv).some((c) => c.name.toLowerCase().includes(q));
  const convRow = (conv) => h('div.tree-conv' + (conv.id === app.currentId ? '.active' : ''), { onclick: () => openConv(conv.id), title: conv.title },
    h('span.t', null, conv.title),
    h('span.d', null, [d.worlds.find((w) => w.id === conv.worldId)?.name, fmtDate(conv.updated, lang)].filter(Boolean).join(' · ')));

  const tree = h('div.tree');
  tree.append(h('div.tree-title', null, h('span.spacer', null, t('characters'))));
  let shown = 0;
  for (const c of d.characters) {
    const convs = sorted.filter((v) => v.characterIds.length === 1 && v.characterIds[0] === c.id && matches(v));
    if (q && !convs.length && !c.name.toLowerCase().includes(q)) continue;
    shown++;
    const closed = collapsed.has(c.id);
    tree.append(h('div.tree-char' + (closed ? '.closed' : ''), { onclick: () => { closed ? collapsed.delete(c.id) : collapsed.add(c.id); renderSidebar(); } },
      h('span.chev', null, icon('down', 15)),
      avatarEl(c, 30),
      h('span.name', null, c.name),
      convs.length ? h('span.count', null, convs.length) : null,
      h('button.btn.ghost.small.icon-only.add', { type: 'button', title: t('newConversationWith', { name: c.name }), onclick: (e) => { e.stopPropagation(); openNewConversation([c.id]); } }, icon('plus', 16))));
    if (!closed && convs.length) tree.append(h('div.tree-convs', null, convs.map(convRow)));
  }
  if (!shown) tree.append(h('div.tree-empty', null, q ? t('noResults') : t('noCharacters')));

  const groups = sorted.filter((v) => v.characterIds.length > 1 && matches(v));
  if (groups.length) {
    tree.append(h('div.tree-title', null, t('groups')));
    for (const g of groups) {
      tree.append(h('div.tree-group' + (g.id === app.currentId ? '.active' : ''), { onclick: () => openConv(g.id) },
        h('div.avatars', null, P.participants(d, g).slice(0, 3).map((c) => avatarEl(c, 26))),
        h('div.info', null, h('div.tree-conv', { style: { padding: 0 } }, h('span.t', null, g.title), h('span.d', null, fmtDate(g.updated, lang))))));
    }
  }

  const search = h('input', { type: 'search', placeholder: t('search'), value: filter, oninput: (e) => { filter = e.target.value; renderSidebar(); const s = document.querySelector('.side-search input'); s.focus(); s.setSelectionRange(filter.length, filter.length); } });
  const dark = document.documentElement.dataset.theme === 'dark';
  document.getElementById('sidebar').replaceChildren(
    h('div.side-head', null, h('img', { src: 'img/icon.svg', alt: '' }), h('strong.spacer', null, 'YourRP'),
      btn(null, () => openNewConversation(), { ic: 'plus', cls: 'primary small icon-only', title: t('newConversation') })),
    h('div.side-search', null, icon('search', 16), search),
    tree,
    h('div.side-foot', null,
      btn(t('settings'), () => openSettings(), { ic: 'settings', cls: 'small' }),
      iconBtn(dark ? 'sun' : 'moon', t('toggleTheme'), () => { app.data.settings.ui.theme = dark ? 'light' : 'dark'; save(); render(); }, 'small'),
      d.settings.security.hasPassword ? iconBtn('lock', t('lockNow'), lock, 'small') : null));
}

function openConv(id) {
  if (app.currentId === id) return;
  app.currentId = id;
  render();
}

// ---------------------------------------------------------------- pannello della scena

function renderScene() {
  const el = document.getElementById('scene');
  const conv = currentConv();
  if (!el || !conv || !app.data.settings.ui.sidePanel) return;
  const d = app.data;
  const world = d.worlds.find((w) => w.id === conv.worldId);
  const user = P.persona(d, conv);
  const ci = contextInfo(conv);
  const notes = h('textarea', { value: conv.notes, placeholder: t('sceneNotesPlaceholder'), oninput: (e) => { conv.notes = e.target.value; touch(conv); } });
  el.replaceChildren(
    h('div', null, h('h3', null, icon('globe', 14), t('world')),
      world ? h('div.card', null, h('strong', null, world.name), h('p', null, world.description)) : h('div.card', null, h('p', null, t('noWorld')))),
    h('div', null, h('h3', null, icon('users', 14), t('participants')),
      h('div.who-list', null,
        P.participants(d, conv).map((c) => h('div.who-item', null, avatarEl(c, 40), h('div', null, h('div.n', null, c.name), h('div.r', null, testerOn() ? t('character') : c.model || t('defaultModel'))))),
        conv.narrator.enabled ? h('div.who-item', null, avatarEl(null, 40, 'narrator'), h('div', null, h('div.n', null, t('narrator')), h('div.r', null, conv.narrator.auto ? t('narratorAutoShort') : t('narratorManualShort')))) : null,
        h('div.who-item', null, avatarEl(user, 40), h('div', null, h('div.n', null, user.name), h('div.r', null, t('you')))))),
    h('div', null, h('h3', null, icon('layers', 14), t('context')),
      h('div.ctx-big', null, `~${kfmt(ci.est)} / ${kfmt(ci.size)} token (${ci.pct}%)`, h('div.bar', null, h('div', { style: { width: ci.pct + '%', background: ci.warn ? 'var(--warn)' : '' } })),
        h('div.hint', null, conv.summarizedUpTo ? t('summaryInfoShort', { n: conv.summarizedUpTo }) : t('summaryNoneShort')))),
    h('div', null, h('h3', null, icon('layers', 14), t('summary')),
      h('div.card', { style: { cursor: 'pointer' }, onclick: () => openSummary(conv) }, h('p', null, conv.summary?.trim() || t('summaryEmpty')))),
    h('div', null, h('h3', null, icon('file', 14), t('sceneNotes')), notes),
    btn(t('conversationSettings'), () => openConversationSettings(conv), { ic: 'sliders', cls: 'small' }),
  );
}

// ---------------------------------------------------------------- sicurezza: blocco automatico e tasto antipanico

let lastActivity = Date.now();
let lastEsc = 0;

function startSecurity() {
  const bump = () => (lastActivity = Date.now());
  for (const ev of ['pointerdown', 'keydown', 'wheel', 'mousemove']) addEventListener(ev, bump, { passive: true });
  // Senza password bloccare non serve: l'app si riaprirebbe da sola
  const sec = () => (app.data?.settings.security.hasPassword ? app.data.settings.security : null);
  setInterval(() => {
    const min = Number(sec()?.autoLockMin) || 0;
    if (min && Date.now() - lastActivity > min * 60000) lock();
  }, 10000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && sec()?.lockOnMinimize) lock();
  });
  addEventListener('keydown', (e) => {
    if (sec()?.panicKey && e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'l') { e.preventDefault(); lock(); }
  });
}

// Tasto antipanico: Esc due volte di seguito chiude subito il programma, anche senza password
// e anche dalla schermata di sblocco. Salvataggio veloce, ma senza aspettare più di 300 ms.
async function panicExit() {
  stopGeneration();
  if (app.data) await Promise.race([saveNow().catch(() => {}), new Promise((r) => setTimeout(r, 300))]);
  app.data = null;
  rootEl.replaceChildren();
  await invoke('app_exit').catch(() => {});
}

addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.repeat) return;
  const enabled = app.data ? app.data.settings.security.panicKey : true;
  if (enabled && Date.now() - lastEsc < 500) panicExit();
  lastEsc = Date.now();
}, true);

// ---------------------------------------------------------------- collegamenti fra i moduli

Object.assign(app, { render, renderChat, renderScene, openSettings, applyTheme, lock });
addEventListener('contextmenu', (e) => { if (!e.target.closest('input, textarea')) e.preventDefault(); });
initAvatarPreview();
showLock().catch((e) => toast(errText(e), true));
