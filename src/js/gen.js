// SPDX-License-Identifier: GPL-3.0-or-later
// Operazioni con l'LLM: risposte in streaming, riassunti automatici, avatar.
import { invoke, listen } from './api.js';
import { app, conn, imageConn, save, saveNow, testerOn } from './core.js';
import { t } from './i18n.js';
import * as P from './prompt.js';
import { newMessage, newImageMessage, uid } from './state.js';
import { keepImage, resizeImage, fitImage, toast, errText } from './ui.js';

// Fa parlare, uno dopo l'altro, i personaggi indicati (id o P.NARRATOR).
// target + mode: rigenera un messaggio esistente, aggiungendo una variante ('variant')
// oppure sostituendo la risposta ('replace').
// Se una risposta fallisce, conv._error ricorda l'errore e chi doveva ancora parlare,
// così la chat può offrire «Riprova».
export async function runSpeakers(conv, speakers, target = null, mode = 'variant') {
  if (app.busy || !speakers.length) return;
  if (!app.data.settings.connection.model) {
    toast(t(testerOn() ? 'noModelTester' : 'noModel'), true);
    return;
  }
  delete conv._error;
  app.busy = { stop: false, id: null, convId: conv.id };
  app.renderChat();
  try {
    for (let i = 0; i < speakers.length; i++) {
      if (app.busy.stop) break;
      const res = await generate(conv, speakers[i], i === 0 ? target : null, mode);
      if (res.error) {
        const stillThere = target && conv.messages.includes(target);
        conv._error = { text: res.error, speakers: speakers.slice(i), targetId: i === 0 && stillThere ? target.id : null, mode };
      }
      if (!res.ok) break;
    }
  } finally {
    app.busy = null;
    app.status = '';
    conv.updated = Date.now();
    await saveNow();
    app.renderChat();
  }
}

export function stopGeneration() {
  if (!app.busy) return;
  app.busy.stop = true;
  if (app.busy.id) invoke('llm_cancel', { id: app.busy.id });
}

function updateRatio(conv, messages, usage) {
  const pt = Number(usage?.prompt_tokens);
  if (!pt) return;
  const r = pt / Math.max(1, P.charsOf(messages));
  if (r > 0.05 && r < 1.5) conv.tokRatio = conv.tokRatio ? conv.tokRatio * 0.4 + r * 0.6 : r;
  conv.lastPromptTokens = pt + (Number(usage.completion_tokens) || 0);
}

// Riprova dopo un errore: stessi personaggi e stesso messaggio da rigenerare
export function retryLast(conv) {
  const e = conv._error;
  if (!e) return;
  const target = e.targetId ? conv.messages.find((m) => m.id === e.targetId) : null;
  runSpeakers(conv, e.speakers, target, e.mode);
}

// Risolve con { ok, error }: ok = si può passare al personaggio successivo
async function generate(conv, speaker, target, mode = 'variant') {
  await ensureContext(conv, speaker);
  if (app.busy?.stop) return { ok: false };

  const upTo = target ? conv.messages.indexOf(target) : conv.messages.length;
  const messages = P.buildMessages(app.data, conv, speaker, upTo);
  const character = app.data.characters.find((c) => c.id === speaker);
  const name = P.speakerName(app.data, conv, speaker);
  const body = P.requestBody(app.data, messages, { model: character?.model, stop: P.stopWords(app.data, conv, speaker) });

  let msg = target;
  // In sostituzione la risposta vecchia si toglie subito, ma resta da parte per l'errore
  const before = msg ? { variants: [...msg.variants], vi: msg.vi } : null;
  if (msg && mode === 'replace') {
    msg.variants = [''];
    msg.vi = 0;
  } else if (msg) {
    msg.variants.push('');
    msg.vi = msg.variants.length - 1;
  } else {
    msg = newMessage(speaker, '');
    conv.messages.push(msg);
  }
  msg._pending = true;
  msg._thinking = false;
  app.renderChat();

  const id = uid();
  app.busy.id = id;
  let raw = '';
  const offChunk = await listen('llm-chunk', (e) => {
    if (e.payload.id !== id) return;
    raw += e.payload.delta;
    msg.variants[msg.vi] = P.cleanReply(raw, name);
    msg._thinking = false;
    app.renderChat({ streaming: msg });
  });
  const offThink = await listen('llm-thinking', (e) => {
    if (e.payload.id !== id || raw) return;
    msg._thinking = true;
    app.renderChat({ streaming: msg });
  });

  let error = null;
  let cancelled = false;
  try {
    const res = await invoke('llm_stream', { id, conn: conn(), body });
    cancelled = res.finish === 'cancelled';
    const text = P.cleanReply(res.content || raw, name);
    if (!text) {
      if (!cancelled) error = t(res.finish === 'length' ? 'emptyLength' : 'emptyReply');
    } else {
      msg.variants[msg.vi] = text;
      updateRatio(conv, messages, res.usage);
    }
  } catch (e) {
    error = errText(e);
  } finally {
    offChunk();
    offThink();
    delete msg._pending;
    delete msg._thinking;
  }

  // Interrotta da te: si tiene quello che è arrivato. Errore: si toglie la risposta a metà.
  const failed = !!error || !msg.variants[msg.vi];
  if (failed) {
    if (before) {
      msg.variants = before.variants;
      msg.vi = before.vi;
    } else {
      conv.messages.splice(conv.messages.indexOf(msg), 1);
    }
  }
  // L'errore lo mostra la barra sotto la chat, con il pulsante «Riprova»
  return { ok: !failed && !app.busy?.stop, error };
}

// Se la conversazione si avvicina al limite del contesto, riassume la parte più vecchia
async function ensureContext(conv, speaker) {
  const ctx = app.data.settings.context;
  const maxTok = Number(app.data.settings.llm.maxTokens) || 1024;
  const limit = Math.min((ctx.size * ctx.threshold) / 100, ctx.size - maxTok - 256);
  for (let i = 0; i < 3; i++) {
    const est = P.estimateTokens(conv, P.buildMessages(app.data, conv, speaker));
    if (est <= limit) return;
    if (!(await summarize(conv))) return;
  }
}

export async function summarize(conv, manual = false) {
  const cut = P.summaryCut(app.data, conv);
  if (cut < 0) {
    if (manual) toast(t('nothingToSummarize'));
    return false;
  }
  app.status = t('summarizing');
  app.renderChat();
  try {
    const maxTokens = Math.max(2048, Number(app.data.settings.llm.maxTokens) || 0);
    const body = P.requestBody(app.data, P.summaryMessages(app.data, conv, cut), { maxTokens });
    const res = await invoke('llm_complete', { conn: conn(), body });
    const text = P.cleanReply(res.content || '');
    if (!text) throw t('emptyReply');
    conv.summary = text;
    conv.summarizedUpTo = cut;
    save();
    if (manual) toast(t('summaryDone'));
    return true;
  } catch (e) {
    toast(t('summaryFailed') + ' ' + errText(e), true);
    return false;
  } finally {
    app.status = '';
    app.renderChat();
  }
}

// Lo stile scelto nelle impostazioni va prima della descrizione: i modelli danno più peso all'inizio
function withStyle(prompt) {
  const style = app.data.settings.connection.imageStyle?.trim().replace(/[.,;\s]+$/, '');
  return style ? `${style}. ${prompt}` : prompt;
}

// Avatar generato: l'LLM scrive la descrizione, il modello di immagini la disegna
export async function generateAvatar(entity) {
  const c = app.data.settings.connection;
  if (!c.imageModel) throw t('noImageModel');
  const world = app.data.worlds.find((w) => w.id === entity.worldId);
  const res = await invoke('llm_complete', {
    conn: conn(),
    body: P.requestBody(app.data, P.avatarMessages(app.data, entity, world), { maxTokens: 1500 }),
  });
  const prompt = P.cleanReply(res.content || '');
  if (!prompt) throw t('emptyReply');
  const body = { model: c.imageModel, prompt: withStyle(prompt), size: c.imageSize || '512x512' };
  if (Number(c.imageSteps)) body.step = Number(c.imageSteps);
  const b64 = await invoke('image_generate', { conn: imageConn(), body });
  // La descrizione resta salvata: le immagini delle scene la riusano per disegnare il personaggio uguale
  entity.avatarPrompt = prompt;
  return keepImage('data:image/png;base64,' + b64);
}

// Immagine di un momento della storia, solo a richiesta: viene inserita dopo il messaggio indicato
export async function generateSceneImage(conv, afterId = null) {
  const c = app.data.settings.connection;
  if (!c.imageModel) return toast(t('noImageModel'), true);
  if (app.drawing) return toast(t('alreadyDrawing'));
  app.drawing = true;
  app.status = t('drawingScene');
  app.renderChat();
  try {
    const idx = afterId ? conv.messages.findIndex((m) => m.id === afterId) : conv.messages.length - 1;
    const res = await invoke('llm_complete', {
      conn: conn(),
      body: P.requestBody(app.data, P.sceneMessages(app.data, conv, idx), { maxTokens: 1500 }),
    });
    const prompt = P.cleanReply(res.content || '');
    if (!prompt) throw t('emptyReply');
    const body = { model: c.sceneModel || c.imageModel, prompt: withStyle(prompt) };
    let [w, hgt] = (c.sceneImageSize || '1024x576').split('x').map(Number);
    const prev = conv.messages.slice(0, idx + 1).filter((m) => m.image).pop();
    if (c.refMode === 'ref_images') {
      // Riferimenti: prima gli avatar dei personaggi presenti, poi l'ultima scena
      const user = P.persona(app.data, conv);
      const srcs = [...P.participants(app.data, conv).map((x) => x.avatar), user.avatar, prev?.image].filter(Boolean).slice(0, Number(c.refMax) || 2);
      if (srcs.length) {
        // FLUX.2 klein regge circa 1,2 megapixel fra immagine e riferimenti: se serve rimpicciolisco
        const budget = 1.2e6 / (srcs.length + 1);
        if (w * hgt > budget) {
          const k = Math.sqrt(budget / (w * hgt));
          w = Math.floor((w * k) / 16) * 16;
          hgt = Math.floor((hgt * k) / 16) * 16;
        }
        body.ref_images = await Promise.all(srcs.map((s) => fitImage(s, w, hgt)));
      }
    } else if (c.refMode === 'file' && prev?.image) {
      body.file = await fitImage(prev.image, w, hgt, 'cover');
    }
    body.size = `${w}x${hgt}`;
    if (Number(c.imageSteps)) body.step = Number(c.imageSteps);
    const b64 = await invoke('image_generate', { conn: imageConn(), body });
    const image = await resizeImage('data:image/png;base64,' + b64, 1024);
    // Il messaggio potrebbe essere stato spostato o cancellato nel frattempo
    const pos = afterId ? conv.messages.findIndex((m) => m.id === afterId) : -1;
    const msg = newImageMessage(image, prompt);
    if (pos >= 0) conv.messages.splice(pos + 1, 0, msg);
    else conv.messages.push(msg);
    conv.updated = Date.now();
    save();
  } catch (e) {
    toast(t('sceneFailed') + ' ' + errText(e), true);
  } finally {
    app.drawing = false;
    app.status = '';
    app.renderChat();
  }
}

export async function testConnection() {
  const started = performance.now();
  const body = P.requestBody(app.data, [{ role: 'user', content: 'Reply with just: OK' }], { maxTokens: 256 });
  const res = await invoke('llm_complete', { conn: conn(), body });
  return { ms: Math.round(performance.now() - started), text: P.cleanReply(res.content || '') };
}
