// SPDX-License-Identifier: GPL-3.0-or-later
// Pagina delle impostazioni: ogni modifica viene salvata subito nell'archivio cifrato.
import { invoke, setContentProtected } from './api.js';
import { app, save, saveNow, serialize, testerOn } from './core.js';
import { openNewConversation } from './dialogs.js';
import { generateAvatar, testConnection } from './gen.js';
import { t, setLang, LANGS } from './i18n.js';
import { icon } from './icons.js';
import { CONTEXT_SIZES, DEFAULT_PROMPTS, uid } from './state.js';
import { checkUpdates, openSite } from './updates.js';
import { h, btn, iconBtn, avatarEl, toast, confirmDanger, pickImageFile, keepImage, sizeFmt, kfmt, errText, spinnerEl, modal } from './ui.js';

const SECTIONS = [
  ['connection', 'plug'],
  ['characters', 'smile'],
  ['worlds', 'globe'],
  ['personas', 'user'],
  ['llm', 'sliders'],
  ['context', 'layers'],
  ['prompts', 'file'],
  ['security', 'shield'],
  ['appearance', 'drop'],
  ['data', 'database'],
  ['about', 'info'],
];

let root = null;
let current = 'connection';
const selected = {}; // elemento selezionato per personaggi, mondi, giocatori

export function openSettings(section = current) {
  current = section;
  root?.remove();
  root = h('div.settings', { role: 'dialog', 'aria-modal': 'true' });
  document.body.append(root);
  document.addEventListener('keydown', onKey);
  draw();
}

function onKey(e) {
  if (e.key === 'Escape' && !document.getElementById('modal-root').childElementCount) closeSettings();
}

export function closeSettings() {
  root?.remove();
  root = null;
  document.removeEventListener('keydown', onKey);
  app.render();
}

export const settingsOpen = () => !!root;

function draw() {
  if (!root) return;
  const scroll = root.querySelector('main')?.scrollTop || 0;
  // In modalità tester Connessione e Parametri LLM non esistono proprio
  const visible = SECTIONS.filter(([key]) => !(testerOn() && TESTER_SECTIONS.includes(key)));
  if (!visible.some(([key]) => key === current)) current = visible[0][0];
  const nav = h('nav', null,
    h('div.head', null, icon('settings', 20), h('strong', null, t('settings')), iconBtn('x', t('close'), closeSettings)),
    visible.map(([key, ic]) => h('a' + (key === current ? '.on' : ''), { onclick: () => { current = key; draw(); root.querySelector('main').scrollTop = 0; } }, icon(ic, 18), t(key))));
  const main = h('main', null, h('h2', null, t(current)), h('p.lead', null, t(current + 'Lead')), ...SECTION_RENDERERS[current]());
  root.replaceChildren(nav, main);
  main.scrollTop = scroll;
}

// ---------------------------------------------------------------- controlli collegati ai dati

function field(label, control, hint) {
  return h('div.field', null, label ? h('label', null, label) : null, control, hint ? h('div.hint', null, hint) : null);
}

function text(obj, key, { type = 'text', placeholder = '', after } = {}) {
  return h('input', { type, value: obj[key] ?? '', placeholder, spellcheck: 'false', oninput: (e) => { obj[key] = e.target.value; save(); after?.(); } });
}

function secret(obj, key, placeholder = '') {
  const input = text(obj, key, { type: 'password', placeholder });
  return h('div.input-group', null, input, iconBtn('eye', t('show'), () => { input.type = input.type === 'password' ? 'text' : 'password'; }, ''));
}

function number(obj, key, { min, max, step = 1 } = {}) {
  return h('input', { type: 'number', value: obj[key], min, max, step, oninput: (e) => { if (e.target.value !== '') { obj[key] = Number(e.target.value); save(); } } });
}

function area(obj, key, { rows = 4, placeholder = '', cls = '' } = {}) {
  return h('textarea' + (cls ? '.' + cls : ''), { rows, value: obj[key] ?? '', placeholder, oninput: (e) => { obj[key] = e.target.value; save(); } });
}

function sel(obj, key, options, after) {
  return h('select', { onchange: (e) => { obj[key] = e.target.value; save(); after?.(e.target.value); } },
    options.map(([v, l]) => h('option', { value: v, selected: String(obj[key] ?? '') === String(v) }, l)));
}

function range(obj, key, min, max, step, fmt = (v) => v) {
  const out = h('output', null, fmt(obj[key]));
  return h('div.range-row', null,
    h('input', { type: 'range', min, max, step, value: obj[key], oninput: (e) => { obj[key] = Number(e.target.value); out.textContent = fmt(obj[key]); save(); } }),
    out);
}

function chk(obj, key, label, hint, after) {
  return h('label.check', null,
    h('input', { type: 'checkbox', checked: !!obj[key], onchange: (e) => { obj[key] = e.target.checked; save(); after?.(e.target.checked); } }),
    h('span', null, label, hint ? h('small', null, hint) : null));
}

const section = (title, ic, ...kids) => h('div.section', null, h('h3', null, ic ? icon(ic, 18) : null, title), ...kids);
const result = (ok, msg) => h('div.result.' + (ok ? 'ok' : 'err'), null, msg);

function modelDatalist() {
  return h('datalist', { id: 'models-list' }, app.models.map((m) => h('option', { value: m })));
}

async function loadModels(silent = false) {
  try {
    app.models = await invoke('llm_models', { conn: { baseUrl: app.data.settings.connection.baseUrl, apiKey: app.data.settings.connection.apiKey, insecureTls: !!app.data.settings.connection.insecureTls } });
    if (!silent) toast(t('modelsLoaded', { n: app.models.length }));
    draw();
  } catch (e) {
    if (!silent) toast(errText(e), true);
  }
}

let autoLoaded = false;

// Stili pronti (in inglese: i modelli di immagini li capiscono meglio)
const STYLE_PRESETS = {
  illustration: 'detailed digital illustration, painterly, cinematic lighting',
  anime: 'anime style, cel shading, clean line art, vibrant colors',
  photo: 'photorealistic, 35mm photo, natural lighting, shallow depth of field',
  fantasy: 'dark fantasy concept art, dramatic lighting, moody atmosphere',
  watercolor: 'watercolor painting, soft edges, paper texture, muted colors',
  oil: 'oil painting, visible brush strokes, classical fine art, rich colors',
  comic: 'comic book art, bold ink outlines, flat colors, halftone shading',
  render3d: '3D render, stylized characters, soft global illumination',
  pixel: 'pixel art, 16-bit retro game style, limited palette',
};

function styleSection(c) {
  const ta = h('textarea', { rows: 3, value: c.imageStyle || '', placeholder: t('imageStylePlaceholder'), spellcheck: 'false' });
  const preset = () => Object.keys(STYLE_PRESETS).find((k) => STYLE_PRESETS[k] === (c.imageStyle || '').trim()) || (c.imageStyle?.trim() ? 'custom' : 'none');
  const pick = h('select', {
    onchange: (e) => {
      const v = e.target.value;
      if (v === 'custom') return ta.focus();
      c.imageStyle = v === 'none' ? '' : STYLE_PRESETS[v];
      ta.value = c.imageStyle;
      save();
    },
  });
  const fillPick = () => pick.replaceChildren(...[
    ['none', t('style_none')], ...Object.keys(STYLE_PRESETS).map((k) => [k, t('style_' + k)]), ['custom', t('style_custom')],
  ].map(([v, l]) => h('option', { value: v, selected: v === preset() }, l)));
  ta.addEventListener('input', () => { c.imageStyle = ta.value; save(); fillPick(); });
  fillPick();
  return section(t('imageStyle'), 'drop',
    h('p', null, t('imageStyleText')),
    h('div.grid2', null,
      field(t('imageStylePreset'), pick),
      field(t('imageStyleCustom'), ta, t('imageStyleHint'))));
}

async function loadImageModels(silent = false) {
  const c = app.data.settings.connection;
  try {
    const res = await invoke('image_models', { conn: { baseUrl: c.imageBaseUrl?.trim() || c.baseUrl, apiKey: c.imageApiKey?.trim() || c.apiKey, insecureTls: !!c.insecureTls } });
    app.imageModels = res.models;
    app.imageModelsFiltered = res.filtered;
    if (!silent) toast(t('modelsLoaded', { n: res.models.length }));
    draw();
  } catch (e) {
    if (!silent) toast(errText(e), true);
  }
}

// Menu dei modelli di immagini; prima di caricare l'elenco resta un campo di testo libero.
// emptyLabel: voce per "nessun valore" (per esempio "uguale agli avatar")
function imageModelPicker(obj, key, emptyLabel, placeholder) {
  const list = app.imageModels;
  if (!list?.length) {
    return h('input', { type: 'text', value: obj[key], placeholder, spellcheck: 'false', oninput: (e) => { obj[key] = e.target.value.trim(); save(); } });
  }
  const options = list.map((m) => [m, m]);
  if (obj[key] && !list.includes(obj[key])) options.unshift([obj[key], `${obj[key]} (${t('notOnServer')})`]);
  if (emptyLabel !== null) options.unshift(['', emptyLabel]);
  else if (!obj[key]) options.unshift(['', t('chooseModel')]);
  return sel(obj, key, options);
}

// ---------------------------------------------------------------- sezioni

const SECTION_RENDERERS = {
  connection() {
    const c = app.data.settings.connection;
    const out = h('div');
    // Una sola richiesta automatica per sessione: se fallisce o l'elenco è vuoto non si riprova da sola
    if (!autoLoaded && c.baseUrl) {
      autoLoaded = true;
      if (!app.models.length) loadModels(true);
      if (!app.imageModels) loadImageModels(true);
    }
    return [
      h('div.notice', null, icon('shield', 18), h('span', null, t('privacyServerLong'))),
      section(t('llmServer'), 'plug',
        h('p', null, t('llmServerText')),
        h('div.grid2', null,
          field(t('baseUrl'), text(c, 'baseUrl', { placeholder: 'http://localhost:8080/v1' }), t('baseUrlHint')),
          field(t('apiKey'), secret(c, 'apiKey', t('optional'))),
        ),
        field(t('model'), h('div.input-group', null,
          h('input', { type: 'text', list: 'models-list', value: c.model, placeholder: 'gemma-4-e4b-it', spellcheck: 'false', oninput: (e) => { c.model = e.target.value.trim(); save(); } }),
          btn(t('loadModels'), () => loadModels(), { ic: 'refresh' })), t('modelHint')),
        modelDatalist(),
        chk(c, 'insecureTls', t('insecureTls'), t('insecureTlsHint')),
        h('div.row', null, btn(t('testConnection'), async (e) => {
          const b = e.currentTarget;
          b.disabled = true;
          out.replaceChildren(h('div.row', null, spinnerEl(), t('testing')));
          try {
            const r = await testConnection();
            out.replaceChildren(result(true, t('testOk', { ms: r.ms, text: r.text.slice(0, 80) })));
          } catch (err) {
            out.replaceChildren(result(false, errText(err)));
          }
          b.disabled = false;
        }, { cls: 'primary', ic: 'play' })),
        out,
      ),
      section(t('imageServer'), 'image',
        h('p', null, t('imageServerText')),
        h('div.grid2', null,
          field(t('baseUrl'), text(c, 'imageBaseUrl', { placeholder: t('sameAsAbove') })),
          field(t('apiKey'), secret(c, 'imageApiKey', t('sameAsAbove'))),
        ),
        h('div.row.wrap', null,
          btn(t('loadImageModels'), () => loadImageModels(), { ic: 'refresh' }),
          h('span.hint', null, app.imageModels
            ? t(app.imageModelsFiltered ? 'imageModelsFound' : 'imageModelsAll', { n: app.imageModels.length })
            : t('imageModelsHint'))),
        h('div.grid2', null,
          field(t('imageModel'), imageModelPicker(c, 'imageModel', null, 'Z-Image-Turbo')),
          field(t('imageSteps'), number(c, 'imageSteps', { min: 0, max: 100 }), t('imageStepsHint')),
          field(t('imageSize'), sel(c, 'imageSize', ['256x256', '512x512', '768x768', '1024x1024'].map((s) => [s, s]))),
        ),
      ),
      styleSection(c),
      section(t('sceneImages'), 'image',
        h('p', null, t('sceneImagesText')),
        h('div.grid2', null,
          field(t('sceneModel'), imageModelPicker(c, 'sceneModel', t('sameAsAvatar'), t('sameAsAvatar')), t('sceneModelHint')),
          field(t('sceneImageSize'), sel(c, 'sceneImageSize', [['1024x576', '1024×576 (16:9)'], ['768x432', '768×432 (16:9)'], ['768x512', '768×512 (3:2)'], ['768x768', '768×768'], ['576x1024', '576×1024 (9:16)'], ['1024x1024', '1024×1024']]), t('sceneImageSizeHint')),
          field(t('refMode'), sel(c, 'refMode', [['none', t('refNone')], ['ref_images', t('refImages')], ['file', t('refFile')]]), t('refModeHint')),
          field(t('refMax'), sel(c, 'refMax', [[1, '1'], [2, '2'], [3, '3'], [4, '4']], () => { c.refMax = Number(c.refMax); }), t('refMaxHint')),
        ),
      ),
    ];
  },

  characters: () => entitySection('characters'),
  worlds: () => entitySection('worlds'),
  personas: () => entitySection('personas'),

  llm() {
    const l = app.data.settings.llm;
    const effortBox = h('div');
    const drawEffort = () => effortBox.replaceChildren(l.reasoning === 'on' ? field(t('reasoningEffort'), sel(l, 'reasoningEffort', [['low', t('low')], ['medium', t('medium')], ['high', t('high')]])) : '');
    drawEffort();
    let jsonErr = h('div.error');
    const checkJson = () => {
      try { if (l.extraJson.trim()) JSON.parse(l.extraJson); jsonErr.textContent = ''; } catch { jsonErr.textContent = t('invalidJson'); }
    };
    const extra = area(l, 'extraJson', { rows: 3, placeholder: '{"min_p": 0.05, "repeat_penalty": 1.1}' });
    extra.addEventListener('input', checkJson);
    checkJson();
    return [
      section(t('reasoning'), 'sparkle',
        h('p', null, t('reasoningText')),
        h('div.grid2', null,
          field(t('reasoningMode'), sel(l, 'reasoning', [['off', t('reasoningOff')], ['on', t('reasoningOn')], ['default', t('reasoningDefault')]], drawEffort)),
          effortBox),
      ),
      section(t('sampling'), 'sliders',
        h('div.grid2', null,
          field(t('temperature'), range(l, 'temperature', 0, 2, 0.05, (v) => Number(v).toFixed(2)), t('temperatureHint')),
          field(t('topP'), range(l, 'topP', 0, 1, 0.01, (v) => Number(v).toFixed(2)), t('topPHint')),
          field(t('presencePenalty'), range(l, 'presencePenalty', -2, 2, 0.1, (v) => Number(v).toFixed(1)), t('presencePenaltyHint')),
          field(t('frequencyPenalty'), range(l, 'frequencyPenalty', -2, 2, 0.1, (v) => Number(v).toFixed(1)), t('frequencyPenaltyHint')),
          field(t('maxTokens'), number(l, 'maxTokens', { min: 64, max: 32768, step: 64 }), t('maxTokensHint')),
        ),
      ),
      section(t('extraParams'), 'file',
        field(null, extra, t('extraParamsHint')),
        jsonErr,
      ),
    ];
  },

  context() {
    const c = app.data.settings.context;
    const sizes = CONTEXT_SIZES.includes(c.size) ? CONTEXT_SIZES : [...CONTEXT_SIZES, c.size].sort((a, b) => a - b);
    return [
      section(t('contextLength'), 'layers',
        h('p', null, t('contextLengthText')),
        h('div.grid2', null,
          field(t('contextPreset'), h('select', { onchange: (e) => { c.size = Number(e.target.value); save(); draw(); } },
            sizes.map((s) => h('option', { value: s, selected: s === c.size }, kfmt(s) + ' token')))),
          field(t('contextCustom'), h('input', { type: 'number', min: 2048, step: 1024, value: c.size, onchange: (e) => { const v = Number(e.target.value); if (v >= 2048) { c.size = v; save(); draw(); } } })),
        ),
      ),
      section(t('summaries'), 'layers',
        h('p', null, t('summariesText')),
        h('div.grid2', null,
          field(t('threshold'), range(c, 'threshold', 50, 95, 5, (v) => v + '%'), t('thresholdHint')),
          field(t('keepRecent'), range(c, 'keepRecent', 10, 60, 5, (v) => v + '%'), t('keepRecentHint')),
        ),
      ),
    ];
  },

  prompts() {
    const p = app.data.settings.prompts;
    const lang = app.data.settings.ui.language;
    const block = (key) => {
      const def = (DEFAULT_PROMPTS[lang] || DEFAULT_PROMPTS.en)[key];
      const ta = h('textarea.big-text', { rows: 9, value: p[key] || def, oninput: (e) => { p[key] = e.target.value === def ? '' : e.target.value; save(); } });
      return section(t('prompt_' + key), 'file',
        h('p', null, t('prompt_' + key + 'Text')),
        ta,
        h('div.row', null, h('div.hint', null, t('placeholders')), h('span.spacer'),
          btn(t('restoreDefault'), () => { p[key] = ''; ta.value = def; save(); }, { cls: 'small', ic: 'refresh' })));
    };
    return ['single', 'group', 'narrator', 'summary', 'avatar', 'scene'].map(block);
  },

  security() {
    const s = app.data.settings.security;
    return [passwordSection(), duressSection(), testerSection(),
      section(t('protection'), 'shield',
        s.hasPassword ? null : h('div.hint', null, t('protectionNoPassword')),
        field(t('autoLock'), sel(s, 'autoLockMin', [[0, t('never')], [1, '1 min'], [5, '5 min'], [10, '10 min'], [15, '15 min'], [30, '30 min'], [60, '60 min']], () => { s.autoLockMin = Number(s.autoLockMin); }), t('autoLockHint')),
        chk(s, 'lockOnMinimize', t('lockOnMinimize'), t('lockOnMinimizeHint')),
        // Su Linux il sistema non lo permette: meglio non prometterlo
        /Linux/.test(navigator.userAgent) ? null : chk(s, 'contentProtection', t('contentProtection'), t('contentProtectionHint'), (v) => setContentProtected(v)),
        chk(s, 'panicKey', t('panicKey'), t('panicKeyHint')),
        s.hasPassword ? h('div.row', null, btn(t('lockNow'), () => app.lock(), { ic: 'lock' })) : null,
      )];
  },

  appearance() {
    const u = app.data.settings.ui;
    return [section(t('appearance'), 'drop',
      h('div.grid2', null,
        field(t('language'), sel(u, 'language', LANGS, (v) => { setLang(v); draw(); app.render(); })),
        field(t('theme'), sel(u, 'theme', [['system', t('themeSystem')], ['light', t('themeLight')], ['dark', t('themeDark')]], () => app.applyTheme())),
        field(t('fontSize'), range(u, 'fontSize', 13, 20, 1, (v) => v + ' px')),
      ),
      chk(u, 'serif', t('serif'), t('serifHint'), () => app.render()),
      chk(u, 'enterSends', t('enterSends'), t('enterSendsHint')),
      chk(u, 'sidePanel', t('sidePanel'), t('sidePanelHint'), () => app.render()),
    )].map((el) => { el.querySelector('input[type=range]')?.addEventListener('input', () => app.applyTheme()); return el; });
  },

  data() {
    const info = h('p', null, '…');
    invoke('vault_info').then((i) => info.replaceChildren(t('dataFile'), ' ', h('strong', null, i.path), ` (${sizeFmt(i.size)})`));
    return [
      section(t('dataFileTitle'), 'database', info, h('div.hint', null, t('dataFileHint'))),
      section(t('backup'), 'download',
        h('p', null, t('backupText')),
        h('div.row', null, btn(t('backupNow'), async () => {
          try {
            await saveNow();
            const p = await invoke('vault_backup', { fileName: `yourrp-backup-${new Date().toISOString().slice(0, 10)}.dat` });
            if (p) toast(t('backupDone'));
          } catch (e) { toast(errText(e), true); }
        }, { ic: 'download', cls: 'primary' }))),
    ];
  },

  about() {
    const version = h('span');
    invoke('app_info').then((i) => { version.textContent = i.version; });
    const out = h('span.hint', { role: 'status' });
    const link = (key, label) => h('a', { href: '#', onclick: (e) => { e.preventDefault(); openSite(key); } }, label);
    return [
      section(t('updSection'), 'refresh',
        chk(app.data.settings.updates, 'auto', t('updAuto'), t('updAutoHint')),
        h('div.row', null, btn(t('updCheckNow'), () => checkUpdates((s) => { out.textContent = s; })), out)),
      section('YourRP', 'info', h('div.about', null,
        h('strong', null, 'YourRP ', version),
        h('span', null, link('licenza', t('aboutLicense')), ' · ', link('codice', t('aboutSource')), ' · ', link('pagina', t('aboutPage'))),
        h('span.made', null, 'Made in Bologna ', h('img', { src: 'img/cuore.svg', alt: '❤' }), ' by ', link('network', 'fribbynetwork')))),
    ];
  },
};

// ---------------------------------------------------------------- modalità tester
// Con la modalità attiva le sezioni Connessione e Parametri LLM e il modello dei personaggi
// non si vedono. Il PIN è salvato come hash (SHA-256 con sale) dentro l'archivio cifrato.

const TESTER_SECTIONS = ['connection', 'llm'];
const testerLocked = testerOn;

async function pinHash(pin, salt) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pin));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function askTesterPin() {
  const input = h('input', { type: 'password', autocomplete: 'off', placeholder: 'PIN' });
  const err = h('div.error');
  const go = async () => {
    const tst = app.data.settings.tester;
    if ((await pinHash(input.value, tst.salt)) !== tst.hash) {
      await new Promise((r) => setTimeout(r, 1000));
      err.textContent = t('testerWrongPin');
      input.select();
      return;
    }
    tst.active = false;
    save();
    m.close();
    toast(t('testerOff'));
    draw();
    app.render();
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  const m = modal({
    title: t('testerUnlock'),
    body: [h('p', null, t('testerUnlockText')), input, err],
    foot: [btn(t('cancel'), () => m.close()), btn(t('testerUnlock'), go, { cls: 'primary', ic: 'lock' })],
  });
}

function testerSection() {
  if (testerLocked()) {
    return section(t('testerMode'), 'lock',
      h('div.result.ok', null, t('testerActive')),
      h('div.row', null, btn(t('testerUnlock'), askTesterPin, { cls: 'primary', ic: 'lock' })));
  }
  const f = { pin: '', pin2: '' };
  const out = h('div');
  const activate = async () => {
    if (f.pin.length < 4) return out.replaceChildren(result(false, t('pinShort')));
    if (f.pin !== f.pin2) return out.replaceChildren(result(false, t('testerPinMismatch')));
    const salt = crypto.randomUUID();
    app.data.settings.tester = { active: true, salt, hash: await pinHash(f.pin, salt) };
    save();
    toast(t('testerOn'));
    draw();
    app.render();
  };
  const input = (k, label) => field(label, h('input', { type: 'password', autocomplete: 'off', oninput: (e) => (f[k] = e.target.value) }));
  return section(t('testerMode'), 'lock',
    h('p', null, t('testerText')),
    h('div.grid2', null, input('pin', t('testerPin')), input('pin2', t('testerPinRepeat'))),
    h('div.row', null, btn(t('testerActivate'), activate, { cls: 'primary', ic: 'lock' })),
    out);
}

// ---------------------------------------------------------------- password e PIN

function passwordSection() {
  const s = app.data.settings.security;
  const has = !!s.hasPassword;
  const f = { current: '', next: '', confirm: '' };
  const out = h('div');
  // remove = true toglie la password (e il PIN di emergenza, che senza password non ha senso)
  const go = async (b, remove = false) => {
    const fail = (k) => out.replaceChildren(result(false, t(k)));
    if (!remove) {
      if (f.next.length < 4) return fail('passwordShort');
      if (f.next !== f.confirm) return fail('passwordMismatch');
      if (f.next === s.duressPin) return fail('err_same_as_password');
    } else if (!(await confirmDanger(t('removePassword'), t('removePasswordText'), t('removePassword')))) return;
    b.disabled = true;
    out.replaceChildren(h('div.row', null, spinnerEl(), t('working')));
    try {
      if (!(await invoke('vault_check_password', { password: has ? f.current : '' }))) { b.disabled = false; return fail('wrongCurrent'); }
      const before = { hasPassword: s.hasPassword, duressPin: s.duressPin };
      s.hasPassword = !remove;
      if (remove) s.duressPin = '';
      try {
        await invoke('vault_change_password', { password: remove ? '' : f.next, duressPin: s.duressPin || null, json: serialize() });
      } catch (err) {
        Object.assign(s, before);
        throw err;
      }
      toast(t(remove ? 'passwordRemoved' : has ? 'passwordChanged' : 'passwordSet'));
      draw();
      app.render();
    } catch (err) {
      out.replaceChildren(result(false, errText(err)));
      b.disabled = false;
    }
  };
  const input = (k, label) => field(label, h('input', { type: 'password', oninput: (e) => (f[k] = e.target.value) }));
  if (!has) {
    return section(t('setPassword'), 'lock',
      h('div.result.err', null, t('noPasswordActive')),
      h('div.grid2', null, input('next', t('newPassword')), input('confirm', t('confirmPassword'))),
      h('div.row', null, btn(t('setPassword'), (e) => go(e.currentTarget), { cls: 'primary', ic: 'lock' })),
      out);
  }
  return section(t('changePassword'), 'lock',
    h('p', null, t('changePasswordText')),
    h('div.grid3', null, input('current', t('currentPassword')), input('next', t('newPassword')), input('confirm', t('confirmPassword'))),
    h('div.row', null,
      btn(t('changePassword'), (e) => go(e.currentTarget), { cls: 'primary', ic: 'lock' }),
      h('span.spacer'),
      btn(t('removePassword'), (e) => go(e.currentTarget, true), { cls: 'danger small' })),
    h('div.hint', null, t('removePasswordHint')),
    out);
}

function duressSection() {
  const s = app.data.settings.security;
  if (!s.hasPassword) return section(t('duressPin'), 'alert', h('p', null, t('duressText')), h('div.result.err', null, t('duressNeedsPassword')));
  const f = { current: '', pin: '' };
  const out = h('div');
  const apply = async (b, pin) => {
    const fail = (k) => out.replaceChildren(result(false, t(k)));
    if (pin && pin.length < 4) return fail('pinShort');
    b.disabled = true;
    try {
      if (!(await invoke('vault_check_password', { password: f.current }))) { b.disabled = false; return fail('wrongCurrent'); }
      const old = s.duressPin;
      s.duressPin = pin;
      try {
        await invoke('vault_set_duress', { duressPin: pin || null, json: serialize() });
      } catch (err) {
        s.duressPin = old;
        throw err;
      }
      toast(t(pin ? 'pinSet' : 'pinRemoved'));
      draw();
    } catch (err) {
      out.replaceChildren(result(false, errText(err)));
      b.disabled = false;
    }
  };
  return section(t('duressPin'), 'alert',
    h('p', null, t('duressText')),
    h('div.result.' + (s.duressPin ? 'ok' : 'err'), null, s.duressPin ? t('duressActive') : t('duressInactive')),
    h('div.grid2', null,
      field(t('currentPassword'), h('input', { type: 'password', oninput: (e) => (f.current = e.target.value) })),
      field(t('newPin'), h('input', { type: 'password', oninput: (e) => (f.pin = e.target.value) }), t('newPinHint'))),
    h('div.row', null,
      btn(s.duressPin ? t('changePin') : t('setPin'), (e) => apply(e.currentTarget, f.pin), { cls: 'primary', ic: 'shield' }),
      s.duressPin ? btn(t('removePin'), (e) => apply(e.currentTarget, ''), { cls: 'danger', ic: 'trash' }) : null),
    out);
}

// ---------------------------------------------------------------- personaggi, mondi, giocatori

const KIND = {
  characters: { make: () => ({ id: uid(), name: t('newCharacterName'), avatar: '', description: '', firstMessage: '', examples: '', model: '', worldId: app.data.worlds[0]?.id || null }), avatar: true, importable: true },
  worlds: { make: () => ({ id: uid(), name: t('newWorldName'), description: '', rules: '' }), avatar: false, importable: true },
  personas: { make: () => ({ id: uid(), name: t('newPersonaName'), avatar: '', description: '' }), avatar: true, importable: false },
};

function entitySection(kind) {
  const list = app.data[kind];
  if (!list.find((x) => x.id === selected[kind])) selected[kind] = list[0]?.id;
  const item = list.find((x) => x.id === selected[kind]);
  const conf = KIND[kind];
  const add = () => { const n = conf.make(); list.push(n); selected[kind] = n.id; save(); draw(); };
  const listEl = h('div.entity-list', null,
    h('div.tools', null,
      btn(t('new'), add, { ic: 'plus', cls: 'small primary' }),
      conf.importable ? btn(t('import'), () => importEntity(kind), { ic: 'upload', cls: 'small' }) : null),
    list.length ? list.map((x) => h('div.entity-item' + (x.id === selected[kind] ? '.on' : ''), { onclick: () => { selected[kind] = x.id; draw(); } },
      conf.avatar ? avatarEl(x, 30) : h('span', { style: { color: 'var(--accent)' } }, icon('globe', 20)), h('span', null, x.name))) : h('div.tree-empty', null, t('emptyList')));
  const editor = item ? EDITORS[kind](item) : h('div.section', null, h('p', null, t('emptyList')));
  return [h('div.entity', null, listEl, h('div', null, editor))];
}

function avatarEditor(entity) {
  const wrap = h('div.avatar-edit');
  const status = h('div.hint');
  const drawA = () => wrap.replaceChildren(avatarEl(entity, 96), h('div', null,
    h('div.btns', null,
      btn(t('generateAvatar'), async (e) => {
        const b = e.currentTarget;
        b.disabled = true;
        status.replaceChildren(h('span.row', null, spinnerEl(), t('generating')));
        try {
          entity.avatar = await generateAvatar(entity);
          save();
          status.textContent = '';
          drawA();
          app.render();
        } catch (err) {
          status.textContent = errText(err);
          b.disabled = false;
        }
      }, { ic: 'sparkle', cls: 'small' }),
      btn(t('uploadImage'), async () => {
        const src = await pickImageFile();
        if (!src) return;
        entity.avatar = await keepImage(src);
        entity.avatarPrompt = '';
        save();
        drawA();
        app.render();
      }, { ic: 'upload', cls: 'small' }),
      entity.avatar ? btn(t('remove'), () => { entity.avatar = ''; save(); drawA(); app.render(); }, { ic: 'trash', cls: 'small danger' }) : null),
    status));
  drawA();
  return wrap;
}

function nameInput(entity) {
  return text(entity, 'name', { after: () => { const el = root.querySelector('.entity-item.on span'); if (el) el.textContent = entity.name; } });
}

const EDITORS = {
  characters(c) {
    const uses = app.data.conversations.filter((v) => v.characterIds.includes(c.id)).length;
    return section(c.name, 'smile',
      avatarEditor(c),
      h('div.grid2', null,
        field(t('name'), nameInput(c)),
        field(t('originWorld'), sel(c, 'worldId', [['', t('noWorld')], ...app.data.worlds.map((w) => [w.id, w.name])]), t('originWorldHint')),
      ),
      field(t('avatarPrompt'), area(c, 'avatarPrompt', { rows: 2, placeholder: t('avatarPromptPlaceholder') }), t('avatarPromptHint')),
      field(t('characterDescription'), area(c, 'description', { rows: 10, cls: 'big-text', placeholder: t('characterDescriptionPlaceholder') }), t('characterDescriptionHint')),
      field(t('firstMessage'), area(c, 'firstMessage', { rows: 4, placeholder: t('firstMessagePlaceholder') }), t('firstMessageHint')),
      field(t('examples'), area(c, 'examples', { rows: 4, placeholder: t('examplesPlaceholder') }), t('examplesHint')),
      testerLocked() ? null : field(t('characterModel'), h('input', { type: 'text', list: 'models-list', value: c.model, placeholder: t('defaultModel'), spellcheck: 'false', oninput: (e) => { c.model = e.target.value.trim(); save(); } }), t('characterModelHint')),
      testerLocked() ? null : modelDatalist(),
      h('div.row.wrap', null,
        btn(t('startWith'), () => { closeSettings(); openNewConversation([c.id]); }, { ic: 'message', cls: 'primary' }),
        btn(t('duplicate'), () => duplicate('characters', c), { ic: 'copy' }),
        btn(t('export'), () => exportEntity('characters', c), { ic: 'download' }),
        h('span.spacer'),
        btn(t('delete'), () => deleteCharacter(c, uses), { ic: 'trash', cls: 'danger' })),
    );
  },

  worlds(w) {
    const uses = app.data.conversations.filter((v) => v.worldId === w.id).length;
    return section(w.name, 'globe',
      field(t('name'), nameInput(w)),
      field(t('worldDescription'), area(w, 'description', { rows: 10, cls: 'big-text', placeholder: t('worldDescriptionPlaceholder') }), t('worldDescriptionHint')),
      field(t('worldRules'), area(w, 'rules', { rows: 6, placeholder: t('worldRulesPlaceholder') }), t('worldRulesHint')),
      h('div.hint', null, t('worldUses', { n: uses })),
      h('div.row.wrap', null,
        btn(t('duplicate'), () => duplicate('worlds', w), { ic: 'copy' }),
        btn(t('export'), () => exportEntity('worlds', w), { ic: 'download' }),
        h('span.spacer'),
        btn(t('delete'), async () => {
          if (!(await confirmDanger(t('deleteWorld'), t('deleteWorldText', { name: w.name, n: uses }), t('delete')))) return;
          app.data.worlds.splice(app.data.worlds.indexOf(w), 1);
          for (const v of app.data.conversations) if (v.worldId === w.id) v.worldId = null;
          for (const c of app.data.characters) if (c.worldId === w.id) c.worldId = null;
          save();
          draw();
        }, { ic: 'trash', cls: 'danger' })),
    );
  },

  personas(p) {
    const s = app.data.settings;
    return section(p.name, 'user',
      h('p', null, t('personaText')),
      avatarEditor(p),
      field(t('name'), nameInput(p)),
      field(t('personaDescription'), area(p, 'description', { rows: 6, placeholder: t('personaDescriptionPlaceholder') }), t('personaDescriptionHint')),
      field(t('avatarPrompt'), area(p, 'avatarPrompt', { rows: 2, placeholder: t('avatarPromptPlaceholder') }), t('avatarPromptHint')),
      h('label.check', null,
        h('input', { type: 'checkbox', checked: s.defaultPersonaId === p.id, onchange: (e) => { if (e.target.checked) { s.defaultPersonaId = p.id; save(); } } }),
        h('span', null, t('defaultPersona'))),
      h('div.row.wrap', null,
        btn(t('duplicate'), () => duplicate('personas', p), { ic: 'copy' }),
        h('span.spacer'),
        app.data.personas.length > 1 ? btn(t('delete'), async () => {
          if (!(await confirmDanger(t('deletePersona'), t('deletePersonaText', { name: p.name }), t('delete')))) return;
          app.data.personas.splice(app.data.personas.indexOf(p), 1);
          const other = app.data.personas[0].id;
          for (const v of app.data.conversations) if (v.personaId === p.id) v.personaId = other;
          if (s.defaultPersonaId === p.id) s.defaultPersonaId = other;
          save();
          draw();
        }, { ic: 'trash', cls: 'danger' }) : null),
    );
  },
};

function duplicate(kind, x) {
  const copy = { ...structuredClone(x), id: uid(), name: x.name + ' ' + t('copySuffix') };
  app.data[kind].push(copy);
  selected[kind] = copy.id;
  save();
  draw();
}

async function deleteCharacter(c, uses) {
  if (!(await confirmDanger(t('deleteCharacter'), t('deleteCharacterText', { name: c.name, n: uses }), t('delete')))) return;
  const d = app.data;
  d.characters.splice(d.characters.indexOf(c), 1);
  d.conversations = d.conversations.filter((v) => {
    v.characterIds = v.characterIds.filter((id) => id !== c.id);
    return v.characterIds.length > 0;
  });
  if (!d.conversations.find((v) => v.id === app.currentId)) app.currentId = null;
  await saveNow();
  draw();
}

async function exportEntity(kind, x) {
  const { id, ...rest } = x;
  const content = JSON.stringify({ yourrp: kind === 'worlds' ? 'world' : 'character', version: 1, data: rest }, null, 2);
  const name = (x.name || kind).replace(/[\\/:*?"<>|]+/g, '').trim();
  try {
    if (await invoke('save_text_file', { fileName: name + '.json', content, ext: 'json' })) toast(t('exported'));
  } catch (e) { toast(errText(e), true); }
}

// Importa file di YourRP o schede personaggio in formato SillyTavern / Character Card (JSON)
async function importEntity(kind) {
  let raw;
  try { raw = await invoke('open_text_file', { ext: 'json' }); } catch (e) { return toast(errText(e), true); }
  if (!raw) return;
  let obj;
  try { obj = JSON.parse(raw); } catch { return toast(t('invalidJson'), true); }
  let item = null;
  if (kind === 'worlds') {
    if (obj.yourrp === 'world') item = { ...KIND.worlds.make(), ...obj.data };
  } else if (obj.yourrp === 'character') {
    item = { ...KIND.characters.make(), ...obj.data };
  } else {
    const card = obj.spec && obj.data ? obj.data : obj;
    if (card.name && (card.description || card.first_mes || card.personality)) {
      const parts = [card.description, card.personality && `${t('personality')}: ${card.personality}`, card.scenario && `${t('scenario')}: ${card.scenario}`].filter(Boolean);
      item = { ...KIND.characters.make(), name: card.name, description: parts.join('\n\n'), firstMessage: card.first_mes || '', examples: card.mes_example || '' };
    }
  }
  if (!item) return toast(t('importUnknown'), true);
  item.id = uid();
  if (testerLocked() && 'model' in item) item.model = ''; // in modalità tester il modello non si cambia nemmeno importando
  app.data[kind].push(item);
  selected[kind] = item.id;
  save();
  draw();
  toast(t('imported', { name: item.name }));
}
