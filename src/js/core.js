// SPDX-License-Identifier: GPL-3.0-or-later
// Stato condiviso dell'app sbloccata e salvataggio nell'archivio cifrato.
import { invoke } from './api.js';
import { toast, errText } from './ui.js';

export const app = {
  data: null, // tutti i dati (decifrati solo in memoria)
  currentId: null, // conversazione aperta
  busy: null, // generazione in corso: { stop, id, convId }
  status: '', // riga di stato nella chat (per esempio "Riassunto in corso…")
  models: [], // modelli letti dal server
  imageModels: null, // modelli di immagini letti dal server (null = non ancora chiesti)
  imageModelsFiltered: false,
  render: () => {}, // ridisegna tutto (impostato da app.js)
  renderChat: () => {}, // ridisegna la chat (impostato da chat.js)
};

// I campi che iniziano con "_" restano solo in memoria
export const serialize = () => JSON.stringify(app.data, (k, v) => (k.startsWith('_') ? undefined : v));

let timer = null;
let saving = Promise.resolve();

export function save() {
  clearTimeout(timer);
  timer = setTimeout(saveNow, 700);
}

export function saveNow() {
  clearTimeout(timer);
  if (!app.data) return saving;
  const json = serialize();
  saving = saving
    .then(() => invoke('vault_save', { json }))
    .catch((e) => toast(errText(e), true));
  return saving;
}

export const conn = () => {
  const c = app.data.settings.connection;
  return { baseUrl: c.baseUrl, apiKey: c.apiKey, insecureTls: !!c.insecureTls };
};

export const imageConn = () => {
  const c = app.data.settings.connection;
  return { baseUrl: c.imageBaseUrl?.trim() || c.baseUrl, apiKey: c.imageApiKey?.trim() || c.apiKey, insecureTls: !!c.insecureTls };
};

// Modalità tester: connessione, parametri LLM e modelli non si vedono e non si cambiano
export const testerOn = () => !!app.data?.settings.tester?.active;

export const currentConv = () => app.data?.conversations.find((c) => c.id === app.currentId) || null;

export function touch(conv) {
  conv.updated = Date.now();
  save();
}
