// SPDX-License-Identifier: GPL-3.0-or-later
// Finestre: nuova conversazione, impostazioni della conversazione, riassunto, esportazione.
import { invoke } from './api.js';
import { app, save, saveNow, touch } from './core.js';
import { summarize } from './gen.js';
import { t } from './i18n.js';
import { icon } from './icons.js';
import * as P from './prompt.js';
import { newConversation, newMessage, msgText } from './state.js';
import { h, btn, modal, avatarEl, toast, confirmDanger, errText } from './ui.js';

function field(label, control, hint) {
  return h('div.field', null, h('label', null, label), control, hint ? h('div.hint', null, hint) : null);
}

function select(options, value, onchange) {
  return h('select', { onchange: (e) => onchange(e.target.value) },
    options.map(([v, l]) => h('option', { value: v, selected: v === value }, l)));
}

function check(label, value, onchange, small) {
  return h('label.check', null, h('input', { type: 'checkbox', checked: value, onchange: (e) => onchange(e.target.checked) }), h('span', null, label, small ? h('small', null, small) : null));
}

// Griglia di personaggi selezionabili
function characterPicker(selected, onchange) {
  const grid = h('div.pick-grid');
  const draw = () => {
    grid.replaceChildren(...app.data.characters.map((c) => {
      const on = selected.includes(c.id);
      return h('div.pick' + (on ? '.on' : ''), {
        role: 'checkbox', 'aria-checked': on, tabindex: 0,
        onclick: () => {
          if (on) selected.splice(selected.indexOf(c.id), 1);
          else selected.push(c.id);
          draw();
          onchange();
        },
      }, h('span.tick', null, icon('check', 13)), avatarEl(c, 56), h('span.n', null, c.name));
    }));
  };
  draw();
  return grid;
}

const groupModes = () => [['all', t('groupAll')], ['mention', t('groupMention')]];

export function openNewConversation(preselect = []) {
  const d = app.data;
  if (!d.characters.length) {
    toast(t('createCharacterFirst'), true);
    app.openSettings('characters');
    return;
  }
  // Con un solo personaggio è già scelto: «Inizia» funziona subito
  const sel = preselect.length ? [...preselect] : d.characters.length === 1 ? [d.characters[0].id] : [];
  const state = {
    title: '',
    worldId: d.characters.find((c) => c.id === sel[0])?.worldId || d.worlds[0]?.id || '',
    personaId: d.settings.defaultPersonaId || d.personas[0]?.id,
    narrator: false,
    groupMode: 'all',
    notes: '',
  };
  const groupBox = h('div');
  let worldTouched = false;
  const worldBox = h('div');
  const drawWorld = () => worldBox.replaceChildren(select([['', t('noWorld')], ...d.worlds.map((w) => [w.id, w.name])], state.worldId, (v) => { state.worldId = v; worldTouched = true; }));
  drawWorld();
  const err = h('span.error');
  const refresh = () => {
    groupBox.replaceChildren(sel.length > 1 ? field(t('groupMode'), select(groupModes(), state.groupMode, (v) => (state.groupMode = v)), t('groupModeHint')) : '');
    if (sel.length) err.textContent = '';
    // Il mondo segue il primo personaggio scelto, finché non lo cambi a mano
    const origin = d.characters.find((c) => c.id === sel[0])?.worldId;
    if (!worldTouched && origin && origin !== state.worldId) {
      state.worldId = origin;
      drawWorld();
    }
  };
  const picker = characterPicker(sel, refresh);
  refresh();

  const create = () => {
    if (!sel.length) {
      err.textContent = t('pickCharacter');
      picker.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      picker.classList.remove('shake');
      void picker.offsetWidth;
      picker.classList.add('shake');
      return;
    }
    const names = sel.map((id) => d.characters.find((c) => c.id === id).name).join(', ');
    const conv = newConversation({ ...state, characterIds: [...sel], title: state.title.trim() || names });
    const first = d.characters.find((c) => c.id === sel[0]);
    if (first.firstMessage?.trim()) {
      const vars = { char: first.name, user: P.persona(d, conv).name };
      conv.messages.push(newMessage(first.id, P.fill(first.firstMessage.trim(), vars)));
    }
    d.conversations.push(conv);
    app.currentId = conv.id;
    save();
    m.close();
    app.render();
  };

  const m = modal({
    title: t('newConversation'),
    large: true,
    body: [
      field(t('pickCharacters'), picker, t('pickCharactersHint')),
      groupBox,
      h('div.grid2', null,
        field(t('world'), worldBox),
        field(t('player'), select(d.personas.map((p) => [p.id, p.name]), state.personaId, (v) => (state.personaId = v))),
      ),
      field(t('title'), h('input', { type: 'text', placeholder: t('titlePlaceholder'), oninput: (e) => (state.title = e.target.value) })),
      field(t('sceneNotes'), h('textarea', { rows: 3, placeholder: t('sceneNotesPlaceholder'), oninput: (e) => (state.notes = e.target.value) }), t('sceneNotesHint')),
      check(t('narratorEnable'), false, (v) => (state.narrator = v), t('narratorEnableHint')),
    ],
    // L'errore sta accanto a «Inizia», sempre visibile anche se la finestra scorre
    foot: [err, h('span.spacer'), btn(t('cancel'), () => m.close()), btn(t('startConversation'), create, { cls: 'primary', ic: 'play' })],
  });
}

export function openConversationSettings(conv) {
  const d = app.data;
  const sel = [...conv.characterIds];
  const groupBox = h('div');
  const refresh = () => {
    groupBox.replaceChildren(sel.length > 1 ? field(t('groupMode'), select(groupModes(), conv.groupMode, (v) => { conv.groupMode = v; touch(conv); }), t('groupModeHint')) : '');
  };
  const picker = characterPicker(sel, () => {
    if (sel.length) {
      // Chi entra nella scena risponde subito; chi esce non è più selezionabile
      if (conv.responders) conv.responders = sel.filter((id) => conv.responders.includes(id) || !conv.characterIds.includes(id));
      conv.characterIds = [...sel];
      touch(conv);
      app.renderChat();
    }
    refresh();
  });
  refresh();
  const narrBox = h('div.field');
  const drawNarr = () => {
    narrBox.replaceChildren(
      check(t('narratorEnable'), conv.narrator.enabled, (v) => { conv.narrator.enabled = v; touch(conv); drawNarr(); app.renderChat(); }, t('narratorEnableHint')),
      conv.narrator.enabled ? check(t('narratorAuto'), conv.narrator.auto, (v) => { conv.narrator.auto = v; touch(conv); }, t('narratorAutoHint')) : '',
      conv.narrator.enabled ? field(t('narratorInstructions'), h('textarea', { rows: 3, value: conv.narrator.instructions, placeholder: t('narratorInstructionsPlaceholder'), oninput: (e) => { conv.narrator.instructions = e.target.value; touch(conv); } })) : '',
    );
  };
  drawNarr();

  const m = modal({
    title: t('conversationSettings'),
    large: true,
    body: [
      field(t('title'), h('input', { type: 'text', value: conv.title, oninput: (e) => { conv.title = e.target.value || conv.title; touch(conv); app.render(); } })),
      field(t('participants'), picker, t('participantsHint')),
      groupBox,
      h('div.grid2', null,
        field(t('world'), select([['', t('noWorld')], ...d.worlds.map((w) => [w.id, w.name])], conv.worldId || '', (v) => { conv.worldId = v || null; touch(conv); app.renderChat(); })),
        field(t('player'), select(d.personas.map((p) => [p.id, p.name]), conv.personaId, (v) => { conv.personaId = v; touch(conv); app.renderChat(); })),
      ),
      field(t('sceneNotes'), h('textarea', { rows: 4, value: conv.notes, placeholder: t('sceneNotesPlaceholder'), oninput: (e) => { conv.notes = e.target.value; touch(conv); } }), t('sceneNotesHint')),
      narrBox,
    ],
    foot: [
      btn(t('deleteConversation'), async () => {
        if (!(await confirmDanger(t('deleteConversation'), t('deleteConversationText', { title: conv.title }), t('delete')))) return;
        d.conversations.splice(d.conversations.indexOf(conv), 1);
        app.currentId = null;
        await saveNow();
        m.close();
        app.render();
      }, { cls: 'danger', ic: 'trash' }),
      h('span.spacer'),
      btn(t('close'), () => m.close(), { cls: 'primary' }),
    ],
    onclose: () => app.render(),
  });
}

export function openSummary(conv) {
  const ta = h('textarea.big-text', { rows: 14, value: conv.summary, placeholder: t('summaryEmpty'), oninput: (e) => { conv.summary = e.target.value; touch(conv); } });
  const info = h('p', null, conv.summarizedUpTo ? t('summaryInfo', { n: conv.summarizedUpTo, total: conv.messages.length }) : t('summaryNone'));
  const m = modal({
    title: t('summary'),
    large: true,
    body: [info, ta, h('div.hint', null, t('summaryHint'))],
    foot: [
      btn(t('summarizeNow'), async () => {
        if (app.busy) return;
        m.close();
        await summarize(conv, true);
      }, { ic: 'layers' }),
      h('span.spacer'),
      btn(t('close'), () => m.close(), { cls: 'primary' }),
    ],
  });
}

export async function exportConversation(conv) {
  const d = app.data;
  const world = d.worlds.find((w) => w.id === conv.worldId);
  const lines = [`# ${conv.title}`, ''];
  const meta = [world ? `${t('world')}: ${world.name}` : '', `${t('participants')}: ${P.participants(d, conv).map((c) => c.name).join(', ')}`, new Date(conv.created).toLocaleString(d.settings.ui.language)];
  lines.push(meta.filter(Boolean).join(' · '), '');
  if (conv.summary?.trim()) lines.push(`## ${t('summary')}`, '', conv.summary.trim(), '');
  lines.push('---', '');
  for (const m of conv.messages) if (m.image) lines.push(`*[${t('sceneImage')}]*`, ''); else lines.push(`**${P.speakerName(d, conv, m.speaker)}:** ${msgText(m).trim()}`, '');
  const name = conv.title.replace(/[\\/:*?"<>|]+/g, '').trim() || 'conversazione';
  try {
    const path = await invoke('save_text_file', { fileName: name + '.md', content: lines.join('\n'), ext: 'md' });
    if (path) toast(t('exported'));
  } catch (e) {
    toast(errText(e), true);
  }
}

export { field, select, check };
