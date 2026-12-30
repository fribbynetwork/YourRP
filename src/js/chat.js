// SPDX-License-Identifier: GPL-3.0-or-later
// La chat: intestazione, messaggi, casella di scrittura.
import { app, currentConv, touch, save, testerOn } from './core.js';
import { openConversationSettings, exportConversation, openNewConversation, openSummary } from './dialogs.js';
import { invoke } from './api.js';
import { runSpeakers, stopGeneration, generateSceneImage, retryLast } from './gen.js';
import { t } from './i18n.js';
import { icon } from './icons.js';
import * as P from './prompt.js';
import { msgText, newMessage, IMAGE } from './state.js';
import { h, btn, iconBtn, avatarEl, formatText, autosize, ask, kfmt, toast, modal, errText } from './ui.js';

let built = null; // elementi della chat aperta: { convId, head, list, chips, ta, action }
let editingId = null;

export function contextInfo(conv) {
  const first = conv.characterIds[0] || P.NARRATOR;
  const est = P.estimateTokens(conv, P.buildMessages(app.data, conv, first));
  const size = app.data.settings.context.size;
  return { est, size, pct: Math.min(100, Math.round((est / size) * 100)), warn: est > (size * app.data.settings.context.threshold) / 100 * 0.9 };
}

export function renderChat(opts = {}) {
  const root = document.getElementById('chat');
  if (!root) return;
  if (opts.streaming) return updateStreaming(opts.streaming);
  const conv = currentConv();
  if (!conv) {
    built = null;
    root.replaceChildren(emptyState());
    app.renderScene?.();
    return;
  }
  // Anche dopo un cambio di lingua: i pulsanti sotto la chat nascono qui
  if (!built || built.convId !== conv.id || built.lang !== document.documentElement.lang || !root.contains(built.list)) build(root, conv);
  renderHead(conv);
  renderMessages(conv);
  renderComposer(conv);
  app.renderScene?.();
}

function nearBottom(el) {
  return el.scrollHeight - el.scrollTop - el.clientHeight < 140;
}

function build(root, conv) {
  editingId = null;
  const head = h('div.chat-head');
  const list = h('div.messages', { role: 'log', 'aria-live': 'polite' });
  const chips = h('div.speakers');
  const refresh = () => refreshMarks(ta, marks);
  const ta = h('textarea', {
    rows: 1,
    value: conv._draft || '',
    oninput: () => { conv._draft = ta.value; autosize(ta); refresh(); },
    onkeyup: refresh,
    onclick: refresh,
    onselect: refresh,
    onkeydown: (e) => {
      if (e.ctrlKey && !e.shiftKey && !e.altKey && (e.key.toLowerCase() === 'i' || e.key.toLowerCase() === 'g')) {
        e.preventDefault();
        toggleMark(ta, e.key.toLowerCase() === 'i' ? 'action' : 'direction');
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && app.data.settings.ui.enterSends) {
        e.preventDefault();
        send(conv);
      }
    },
  });
  // Pulsanti premuto/sollevato: mostrano se il cursore è dentro un'azione o una nota di regia
  const markBtn = (kind, sign, label, hint) => h('button.fmt-btn', {
    type: 'button', title: hint, 'aria-pressed': 'false',
    onmousedown: (e) => e.preventDefault(), // il cursore resta nella casella
    onclick: () => toggleMark(ta, kind),
  }, h('span.mk', null, sign), label);
  const marks = {
    action: markBtn('action', '*', t('actionBtn'), t('actionHint')),
    direction: markBtn('direction', '(( ))', t('directionBtn'), t('directionHint')),
  };
  const action = h('div');
  const retry = h('div');
  root.replaceChildren(head, list, h('div.composer', null, retry,
    h('div.compose-tools', null, h('div.fmt', null, marks.action, marks.direction), chips),
    h('div.compose-row', null, ta, action)));
  built = { convId: conv.id, lang: document.documentElement.lang, head, list, chips, ta, action, retry };
  requestAnimationFrame(() => { autosize(ta); list.scrollTop = list.scrollHeight; ta.focus(); refresh(); });
}

// ---------------------------------------------------------------- azioni e regia

const MARKS = { action: ['*', '*'], direction: ['((', '))'] };

// Quali segni sono ancora aperti nel testo che precede il cursore
function openMarks(before) {
  const direction = (before.match(/\(\(/g) || []).length > (before.match(/\)\)/g) || []).length;
  const stars = (before.replace(/\*\*/g, '').match(/\*/g) || []).length;
  return { action: stars % 2 === 1, direction };
}

function refreshMarks(ta, marks) {
  const open = openMarks(ta.value.slice(0, ta.selectionStart));
  for (const k of Object.keys(marks)) marks[k].setAttribute('aria-pressed', String(open[k]));
}

// Apre o chiude un'azione o una nota di regia; con del testo selezionato lo racchiude
function toggleMark(ta, kind) {
  const [open, close] = MARKS[kind];
  const { selectionStart: s, selectionEnd: e, value: v } = ta;
  let text;
  if (s !== e) text = open + v.slice(s, e) + close;
  else if (openMarks(v.slice(0, s))[kind]) text = close + ' ';
  else text = (s > 0 && !/\s/.test(v[s - 1]) ? ' ' : '') + open;
  ta.setRangeText(text, s, e, 'end');
  ta.focus();
  ta.dispatchEvent(new Event('input', { bubbles: true }));
}

// All'invio chiude da solo quello che è rimasto aperto
function closeMarks(text) {
  const open = openMarks(text);
  return text + (open.action ? '*' : '') + (open.direction ? '))' : '');
}

function renderHead(conv) {
  const chars = P.participants(app.data, conv);
  const world = app.data.worlds.find((w) => w.id === conv.worldId);
  const model = testerOn() ? '' : chars.length === 1 && chars[0].model ? chars[0].model : app.data.settings.connection.model;
  const meta = [world?.name, chars.map((c) => c.name).join(', '), model].filter(Boolean).join(' · ');
  const ci = contextInfo(conv);
  built.head.replaceChildren(
    h('div.avatars', null, chars.slice(0, 4).map((c) => avatarEl(c, 38))),
    h('div.titles', null, h('h2', null, conv.title), h('div.meta', null, meta)),
    h('div.ctx' + (ci.warn ? '.warn' : ''), { title: t('contextHint') },
      `${t('context')} ~${kfmt(ci.est)} / ${kfmt(ci.size)}`,
      h('div.bar', null, h('div', { style: { width: ci.pct + '%' } }))),
    iconBtn('image', t('illustrateNow'), () => generateSceneImage(conv)),
    iconBtn('layers', t('summary'), () => openSummary(conv)),
    iconBtn('download', t('export'), () => exportConversation(conv)),
    iconBtn('sliders', t('conversationSettings'), () => openConversationSettings(conv)),
    iconBtn('panel', t('scenePanel'), () => {
      app.data.settings.ui.sidePanel = !app.data.settings.ui.sidePanel;
      save();
      app.render();
    }),
  );
}

function renderMessages(conv) {
  const list = built.list;
  const stick = nearBottom(list);
  const items = [];
  const last = conv.messages.map((m) => m.speaker !== IMAGE).lastIndexOf(true);
  conv.messages.forEach((m, i) => {
    if (i === conv.summarizedUpTo && i > 0) {
      items.push(h('button.summary-mark', { type: 'button', onclick: () => openSummary(conv) }, icon('layers', 15), t('summaryMark', { n: i })));
    }
    items.push(messageEl(conv, m, i, i === last));
  });
  if (app.status && app.busy?.convId === conv.id) items.push(h('div.status-line', null, h('span.spinner'), app.status));
  else if (app.status) items.push(h('div.status-line', null, h('span.spinner'), app.status));
  list.replaceChildren(...items);
  if (stick) list.scrollTop = list.scrollHeight;
}

function bubbleContent(bubble, m) {
  const text = msgText(m);
  bubble.classList.toggle('cursor', !!m._pending && !!text);
  if (m._pending && !text) {
    bubble.replaceChildren(h('span.thinking', null, h('span.dots', null, h('span'), h('span'), h('span')), m._thinking ? t('thinking') : t('writing')));
  } else {
    bubble.innerHTML = formatText(text);
  }
}

function saveImage(m) {
  const [, b64] = m.image.split(',');
  invoke('save_image_file', { fileName: `yourrp-${new Date(m.ts).toISOString().slice(0, 10)}.webp`, base64: b64, ext: 'webp' })
    .then((p) => p && toast(t('exported')))
    .catch((e) => toast(errText(e), true));
}

function viewImage(m) {
  const v = modal({
    title: t('sceneImage'),
    large: true,
    body: [h('img', { src: m.image, alt: m.prompt || '', style: { width: '100%', borderRadius: '10px' } }), m.prompt ? h('div.hint', null, m.prompt) : null],
    foot: [btn(t('saveImage'), () => saveImage(m), { ic: 'download' }), btn(t('close'), () => v.close(), { cls: 'primary' })],
  });
}

function imageEl(conv, m, i) {
  const b = (ic, title, fn) => h('button', { type: 'button', title, 'aria-label': title, onclick: fn }, icon(ic, 15));
  return h('div.msg.scene-img', { 'data-id': m.id },
    h('div.body', null,
      h('img', { src: m.image, alt: m.prompt || t('sceneImage'), title: t('enlarge'), onclick: () => viewImage(m) }),
      h('div.msg-actions', null,
        b('eye', t('enlarge'), () => viewImage(m)),
        b('download', t('saveImage'), () => saveImage(m)),
        b('trash', t('delete'), () => deleteMessage(conv, i)))));
}

function messageEl(conv, m, i, isLast) {
  if (m.speaker === IMAGE) return imageEl(conv, m, i);
  const isUser = m.speaker === P.USER;
  const isNarr = m.speaker === P.NARRATOR;
  const ent = isUser ? P.persona(app.data, conv) : app.data.characters.find((c) => c.id === m.speaker);
  const kind = isUser ? 'user' : isNarr ? 'narrator' : 'char';
  const bodyEl = h('div.body');

  if (!isUser) bodyEl.append(h('div.who', null, P.speakerName(app.data, conv, m.speaker)));

  if (editingId === m.id) {
    const ta = h('textarea', { value: msgText(m), rows: 6 });
    const finish = (saveIt) => {
      if (saveIt) {
        m.variants[m.vi] = ta.value.trim() || msgText(m);
        touch(conv);
      }
      editingId = null;
      renderChat();
    };
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); finish(false); }
      if (e.key === 'Enter' && e.ctrlKey) finish(true);
    });
    bodyEl.append(h('div.edit-box', null, ta, h('div.row', null, h('span.spacer'), btn(t('cancel'), () => finish(false), { cls: 'small' }), btn(t('save'), () => finish(true), { cls: 'small primary' }))));
    requestAnimationFrame(() => { autosize(ta, 500); ta.focus(); });
  } else {
    const bubble = h('div.bubble');
    bubbleContent(bubble, m);
    bodyEl.append(bubble);
    if (!m._pending) bodyEl.append(actionsEl(conv, m, i, isLast));
  }

  const el = h(`div.msg.${kind}`, { 'data-id': m.id });
  if (!isNarr) el.append(avatarEl(ent, 38));
  el.append(bodyEl);
  return el;
}

function actionsEl(conv, m, i, isLast) {
  const isUser = m.speaker === P.USER;
  const b = (ic, title, fn) => h('button', { type: 'button', title, 'aria-label': title, onclick: fn }, icon(ic, 15));
  const row = h('div.msg-actions');
  if (m.variants.length > 1) {
    row.append(
      b('left', t('prevVariant'), () => { m.vi = (m.vi - 1 + m.variants.length) % m.variants.length; touch(conv); renderChat(); }),
      h('span.vi', null, `${m.vi + 1}/${m.variants.length}`),
      b('right', t('nextVariant'), () => { m.vi = (m.vi + 1) % m.variants.length; touch(conv); renderChat(); }),
    );
  }
  if (!isUser) {
    // Nuova risposta dello stesso personaggio al posto di questa (la vecchia viene cancellata)
    row.append(b('replace', t('replaceReply'), () => runSpeakers(conv, [m.speaker], m, 'replace')));
    // Solo sull'ultima: un'altra versione da sfogliare con le frecce, tenendo anche questa
    if (isLast) row.append(b('refresh', t('regenerate'), () => runSpeakers(conv, [m.speaker], m, 'variant')));
  }
  row.append(
    b('image', t('illustrateMoment'), () => generateSceneImage(conv, m.id)),
    b('copy', t('copy'), () => navigator.clipboard.writeText(msgText(m)).then(() => toast(t('copied')))),
    b('edit', t('edit'), () => { if (app.busy) return; editingId = m.id; renderChat(); }),
    b('trash', t('delete'), () => deleteMessage(conv, i)),
  );
  return row;
}

async function deleteMessage(conv, i) {
  if (app.busy) return;
  const isLast = i === conv.messages.length - 1;
  const buttons = [{ label: t('cancel'), value: null }];
  if (!isLast) buttons.push({ label: t('deleteFollowing'), value: 'after', cls: 'danger' });
  buttons.push({ label: t('deleteOne'), value: 'one', cls: 'danger' });
  const choice = await ask(t('deleteMsgTitle'), t('deleteMsgText'), buttons);
  if (!choice) return;
  const count = choice === 'one' ? 1 : conv.messages.length - i;
  conv.messages.splice(i, count);
  if (i < conv.summarizedUpTo) conv.summarizedUpTo = choice === 'one' ? conv.summarizedUpTo - 1 : i;
  touch(conv);
  renderChat();
}

function updateStreaming(m) {
  if (!built) return;
  const bubble = built.list.querySelector(`.msg[data-id="${m.id}"] .bubble`);
  if (!bubble) return renderChat();
  const stick = nearBottom(built.list);
  bubbleContent(bubble, m);
  if (stick) built.list.scrollTop = built.list.scrollHeight;
}

function renderComposer(conv) {
  const busy = !!app.busy;
  const chars = P.participants(app.data, conv);
  const chips = [];
  // Con un solo personaggio e senza narratore i pulsanti servono solo se l'hai escluso dalle risposte
  if (chars.length > 1 || conv.narrator.enabled || P.selectedResponders(app.data, conv).length < chars.length) {
    // Ogni pulsante ha due parti: il nome si preme e si solleva (risponde o no dopo i tuoi
    // messaggi), la freccia lo fa parlare subito
    const chip = (id, name, av, on, toggle) => h('span.rchip' + (on ? '.on' : ''), null,
      h('button.tog', { type: 'button', 'aria-pressed': String(on), title: t(on ? 'respondOn' : 'respondOff', { name }), onclick: toggle },
        h('span.box', null, on ? icon('check', 13) : null), av, name),
      h('button.now', { type: 'button', disabled: busy, title: t('speakNow', { name }), 'aria-label': t('speakNow', { name }), onclick: () => runSpeakers(conv, [id]) }, icon('play', 13)));
    chips.push(h('span.lbl', null, t('responders')));
    const sel = P.selectedResponders(app.data, conv).map((c) => c.id);
    for (const c of chars) {
      chips.push(chip(c.id, c.name, avatarEl(c, 22), sel.includes(c.id), () => {
        conv.responders = sel.includes(c.id) ? sel.filter((x) => x !== c.id) : [...sel, c.id];
        touch(conv);
        renderComposer(conv);
      }));
    }
    if (conv.narrator.enabled) {
      chips.push(chip(P.NARRATOR, t('narrator'), avatarEl(null, 22, 'narrator'), P.narratorResponds(conv), () => {
        conv.narrator.auto = !conv.narrator.auto;
        touch(conv);
        renderComposer(conv);
        app.renderScene?.();
      }));
    }
  }
  built.chips.replaceChildren(...chips);
  built.chips.classList.toggle('hidden', !chips.length);

  // Barra sotto la chat: errore con «Riprova», oppure ultimo messaggio rimasto senza risposta
  let bar = null;
  if (!busy && conv._error) {
    bar = h('div.retry-bar.err', null, icon('alert', 18),
      h('span', null, t('replyFailed'), ' ', h('small', null, conv._error.text)),
      btn(t('retry'), () => retryLast(conv), { ic: 'refresh', cls: 'small primary' }),
      iconBtn('x', t('close'), () => { delete conv._error; renderChat(); }, 'small ghost'));
  } else if (!busy && (P.selectedResponders(app.data, conv).length || P.narratorResponds(conv))) {
    const lastMsg = [...conv.messages].reverse().find((m) => m.speaker !== IMAGE);
    if (lastMsg?.speaker === P.USER) {
      bar = h('div.retry-bar', null, icon('info', 18),
        h('span', null, t('noReplyYet')),
        btn(t('resend'), () => runSpeakers(conv, P.nextSpeakers(app.data, conv, msgText(lastMsg))), { ic: 'send', cls: 'small primary' }));
    }
  }
  built.retry.replaceChildren(...(bar ? [bar] : []));
  built.ta.placeholder = t('composePlaceholder', { name: P.persona(app.data, conv).name });
  built.action.replaceChildren(
    busy
      ? h('button.btn.danger', { type: 'button', title: t('stop'), 'aria-label': t('stop'), onclick: stopGeneration }, icon('stop', 18))
      : h('button.btn.primary', { type: 'button', title: t('send'), 'aria-label': t('send'), onclick: () => send(conv) }, icon('send', 18)),
  );
}

async function send(conv) {
  if (app.busy) return;
  const text = closeMarks(built.ta.value.trim());
  if (text) {
    conv.messages.push(newMessage(P.USER, text));
    built.ta.value = '';
    built.ta.dispatchEvent(new Event('input', { bubbles: true }));
  } else if (!conv.messages.length) return;
  touch(conv);
  renderChat();
  built.list.scrollTop = built.list.scrollHeight;
  const speakers = P.nextSpeakers(app.data, conv, text);
  if (speakers.length) await runSpeakers(conv, speakers);
}

function emptyState() {
  const d = app.data;
  const start = (ic, title, text, fn) => h('button.start-card', { type: 'button', onclick: fn }, icon(ic, 24), h('strong', null, title), h('span', null, text));
  return h('div.empty', null,
    h('div.empty-card', null,
      h('img', { src: 'img/icon.svg', alt: '' }),
      h('h2', null, t('welcome')),
      h('p', null, t('welcomeText')),
      !d.settings.connection.model && !testerOn()
        ? h('div.notice', null, icon('alert', 18), h('span', null, t('setupConnection')))
        : null,
      h('div.start-grid', null,
        start('message', t('newConversation'), t('newConversationText'), () => openNewConversation()),
        start('smile', t('characters'), t('charactersText'), () => app.openSettings('characters')),
        start('globe', t('worlds'), t('worldsText'), () => app.openSettings('worlds')),
        testerOn() ? null : start('plug', t('connection'), t('connectionText'), () => app.openSettings('connection')),
      )));
}
