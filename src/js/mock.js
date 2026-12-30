// SPDX-License-Identifier: GPL-3.0-or-later
// Simulazione della parte Rust, usata solo aprendo l'interfaccia in un browser normale.
// Niente cifratura vera e nessun LLM: risposte finte per provare la grafica.
const listeners = {};
let vault = null; // { password, duress, json }
const cancels = new Set();
const failedOnce = new Set();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const emit = (ev, payload) => (listeners[ev] || []).forEach((cb) => cb({ payload }));

const FAKE = [
  '*Inclina la testa, osservandoti con attenzione.* "Interessante. Non sei come gli altri viaggiatori che passano di qui."',
  '*Un tuono scuote le imposte.* "Se vuoi arrivare alla torre prima dell\'alba, dobbiamo partire adesso. Le strade non sono sicure di notte."',
  '*Sorride appena, poi torna seria.* "Ti avverto: quello che troveremo lassù potrebbe non piacerti."',
];

const commands = {
  vault_exists: () => !!vault,
  vault_create: ({ password, duressPin, json }) => { vault = { password, duress: duressPin || '', json }; },
  vault_unlock: async ({ password }) => {
    await wait(400);
    if (vault?.duress && password === vault.duress) { vault = { password, duress: '', json: '{}' }; return '{}'; }
    if (!vault || password !== vault.password) throw 'wrong_password';
    return vault.json;
  },
  vault_save: ({ json }) => { vault.json = json; },
  vault_lock: () => {},
  app_exit: () => { document.title = 'YourRP (chiuso)'; },
  vault_check_password: ({ password }) => password === vault.password,
  vault_change_password: ({ password, duressPin, json }) => { vault = { password, duress: duressPin || '', json }; },
  vault_set_duress: ({ duressPin, json }) => {
    if (duressPin && duressPin === vault.password) throw 'same_as_password';
    vault.duress = duressPin || ''; vault.json = json;
  },
  vault_info: () => ({ path: '(browser)/yourrp.dat', size: 1048576 }),
  vault_backup: () => null,
  save_text_file: ({ content }) => { console.log(content); return '(console)'; },
  open_text_file: () => null,
  save_image_file: () => '(browser)',
  llm_models: async () => { await wait(300); return ['gemma-4-e4b-it', 'mistral-24b', 'Z-Image-Turbo']; },
  image_models: async () => { await wait(300); return { models: ['flux.2-klein-4b', 'Z-Image-Turbo'], filtered: true }; },
  llm_complete: async ({ body }) => {
    await wait(800);
    const sys = body.messages[0].content;
    const content = sys.includes('archiv') ? '- Riassunto finto della storia.\n- Elara e il giocatore sono nella locanda.' : 'portrait of a mage, raven hair, blue cloak';
    return { content, usage: { prompt_tokens: 500, completion_tokens: 40 }, finish: 'stop' };
  },
  llm_stream: async ({ id, body }) => {
    emit('llm-thinking', { id });
    await wait(600);
    // Per provare gli errori: un messaggio con «#errore» fallisce la prima volta
    const last = body.messages[body.messages.length - 1].content;
    if (last.includes('#errore') && !failedOnce.has(last)) {
      failedOnce.add(last);
      throw 'HTTP 500: errore di prova della simulazione';
    }
    const text = FAKE[Math.floor(Math.random() * FAKE.length)];
    let out = '';
    for (const word of text.split(/(?<= )/)) {
      if (cancels.has(id)) return { content: out, usage: null, finish: 'cancelled' };
      out += word;
      emit('llm-chunk', { id, delta: word });
      await wait(35);
    }
    const chars = body.messages.reduce((n, m) => n + m.content.length, 0);
    return { content: out, usage: { prompt_tokens: Math.round(chars / 3.6), completion_tokens: 60 }, finish: 'stop' };
  },
  llm_cancel: ({ id }) => { cancels.add(id); },
  image_generate: async ({ body }) => {
    window.__lastImageBody = body; // per controllare nelle prove cosa arriva al modello
    await wait(700);
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = `hsl(${Math.random() * 360} 55% 55%)`;
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#fff';
    g.beginPath(); g.arc(128, 100, 50, 0, 7); g.fill();
    g.fillRect(58, 165, 140, 120);
    return c.toDataURL('image/png').split(',')[1];
  },
};

// Per provare l'avviso di una versione nuova: __latest = '9.0.0' nella console
Object.assign(commands, {
  app_info: () => ({ version: '1.1.0', os: 'windows' }),
  update_check: async () => { await wait(300); const latest = window.__latest || '1.1.0'; return { current: '1.1.0', latest, newer: latest !== '1.1.0', flatpak: !!window.__flatpak }; },
  open_site: ({ key, lang }) => { console.log('open_site', key, lang); },
});

export default {
  invoke: async (cmd, args = {}) => {
    if (!commands[cmd]) throw `comando sconosciuto: ${cmd}`;
    return commands[cmd](args);
  },
  listen: async (ev, cb) => {
    (listeners[ev] ||= []).push(cb);
    return () => { listeners[ev] = listeners[ev].filter((x) => x !== cb); };
  },
  setContentProtected: async () => {},
};
