// SPDX-License-Identifier: GPL-3.0-or-later
// Costruzione delle richieste all'LLM: istruzioni di sistema, cronologia, riassunti.
import { DEFAULT_PROMPTS, msgText } from './state.js';
import es from './lingue/es.js';
import fr from './lingue/fr.js';
import de from './lingue/de.js';
import nl from './lingue/nl.js';

export const NARRATOR = 'narrator';
export const USER = 'user';

const LABELS = {
  it: { world: 'Mondo', rules: 'Regole del mondo', player: 'personaggio del giocatore', examples: 'Esempi di dialogo', notes: 'Situazione e note della scena', summary: 'Riassunto della storia finora', narrator: 'Narratore', start: '(La scena inizia.)', cont: '(Continua.)', prev: 'Riassunto precedente', none: '(nessuno)', events: 'Nuovi eventi', narratorExtra: 'Indicazioni per il narratore', character: 'Personaggio', desc: 'Descrizione', look: 'Aspetto visivo di', prevImage: "Descrizione dell'immagine precedente",
    ooc: "Indicazioni di regia: il testo tra doppie parentesi ((così)) è un'indicazione del giocatore su come far procedere la storia, non una battuta. Seguila nella tua risposta, ma i personaggi non la sentono e non ne parlano mai. Non scrivere mai tu indicazioni tra doppie parentesi.",
    who: 'Chi fa cosa: ogni messaggio della conversazione inizia con il nome di chi lo scrive tra parentesi quadre, per esempio [{{user}} — giocatore]. Le azioni tra asterischi e le parole di quel messaggio appartengono solo a quella persona. {{user}} è il giocatore e scrive in prima persona: «io», «mi siedo», «prendo la spada» indicano sempre {{user}}, mai te. Non attribuirti mai azioni o parole di {{user}} o di altri personaggi e non ripeterle come se fossero tue: reagisci a esse. Non iniziare la risposta con un nome tra parentesi quadre.',
    third: 'Scrivi le azioni di {{char}} in terza persona (*{{char}} prende il bicchiere*, *si siede*), mai in prima persona: la prima persona («io», «mi siedo») è riservata a {{user}}. Nei dialoghi tra virgolette {{char}} parla normalmente in prima persona.',
    playerTag: 'giocatore',
    turnChar: '(Ora rispondi solo come {name}. Le azioni scritte sopra restano di chi le ha fatte: {name} ci reagisce.)',
    turnNarrator: '(Ora tocca al narratore: racconta in terza persona, senza parlare né agire al posto di {user} e senza cambiare chi ha fatto cosa.)' },
  en: { world: 'World', rules: 'World rules', player: "the player's character", examples: 'Dialogue examples', notes: 'Situation and scene notes', summary: 'Story summary so far', narrator: 'Narrator', start: '(The scene begins.)', cont: '(Continue.)', prev: 'Previous summary', none: '(none)', events: 'New events', narratorExtra: 'Notes for the narrator', character: 'Character', desc: 'Description', look: 'Visual look of', prevImage: 'Previous image description',
    ooc: "Director's notes: text between double parentheses ((like this)) is a note from the player on how the story should go, not a line of dialogue. Follow it in your reply, but the characters do not hear it and never mention it. Never write notes between double parentheses yourself.",
    who: 'Who does what: every message in the conversation starts with the name of its author in square brackets, for example [{{user}} — player]. The actions between asterisks and the words in that message belong only to that person. {{user}} is the player and writes in the first person: "I", "I sit down", "I take the sword" always mean {{user}}, never you. Never take actions or words of {{user}} or of other characters as your own and never repeat them as if they were yours: react to them. Do not start your reply with a name in square brackets.',
    third: 'Write {{char}}\'s actions in the third person (*{{char}} takes the glass*, *sits down*), never in the first person: the first person ("I", "I sit down") is reserved for {{user}}. In dialogue between quotes {{char}} speaks normally in the first person.',
    playerTag: 'player',
    turnChar: '(Now reply only as {name}. The actions written above stay with whoever did them: {name} reacts to them.)',
    turnNarrator: '(Now it is the narrator\'s turn: narrate in the third person, without speaking or acting for {user} and without changing who did what.)' },
};

for (const [l, x] of Object.entries({ es, fr, de, nl })) LABELS[l] = x.labels;

export const labels = (lang) => LABELS[lang] || LABELS.en;

export function template(data, key) {
  const lang = data.settings.ui.language;
  return data.settings.prompts[key]?.trim() || (DEFAULT_PROMPTS[lang] || DEFAULT_PROMPTS.en)[key];
}

export function fill(text, vars) {
  return text.replace(/\{\{(\w+)\}\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));
}

export function participants(data, conv) {
  return conv.characterIds.map((id) => data.characters.find((c) => c.id === id)).filter(Boolean);
}

export function persona(data, conv) {
  return data.personas.find((p) => p.id === conv.personaId) || data.personas[0] || { name: 'User', description: '' };
}

export function speakerName(data, conv, speaker) {
  if (speaker === USER) return persona(data, conv).name;
  if (speaker === NARRATOR) return labels(data.settings.ui.language).narrator;
  return data.characters.find((c) => c.id === speaker)?.name || '?';
}

// Istruzioni di sistema per chi deve parlare (id di un personaggio o NARRATOR)
export function systemPrompt(data, conv, speaker) {
  const L = labels(data.settings.ui.language);
  const chars = participants(data, conv);
  const user = persona(data, conv);
  const world = data.worlds.find((w) => w.id === conv.worldId);
  const isGroup = chars.length > 1;
  const self = chars.find((c) => c.id === speaker);
  const vars = { user: user.name, char: self?.name || L.narrator, chars: chars.map((c) => c.name).join(', '), world: world?.name || '' };

  const key = speaker === NARRATOR ? 'narrator' : isGroup ? 'group' : 'single';
  // Le regole su chi fa cosa e sulla regia sono sempre presenti, anche con istruzioni personalizzate
  const parts = [fill(template(data, key), vars), fill(L.who, vars)];
  if (speaker !== NARRATOR) parts.push(fill(L.third, vars));
  parts.push(L.ooc);

  if (world) {
    parts.push(`## ${L.world}: ${world.name}\n${world.description || ''}`.trim());
    if (world.rules?.trim()) parts.push(`## ${L.rules}\n${world.rules.trim()}`);
  }
  for (const c of chars) {
    parts.push(`## ${c.name}\n${fill(c.description || '', vars)}`.trim());
    if (c.id === speaker && c.examples?.trim()) parts.push(`## ${L.examples}\n${fill(c.examples.trim(), vars)}`);
  }
  if (user.description?.trim()) parts.push(`## ${user.name} (${L.player})\n${fill(user.description.trim(), vars)}`);
  if (speaker === NARRATOR && conv.narrator.instructions?.trim()) parts.push(`## ${L.narratorExtra}\n${conv.narrator.instructions.trim()}`);
  if (conv.notes?.trim()) parts.push(`## ${L.notes}\n${fill(conv.notes.trim(), vars)}`);
  if (conv.summary?.trim()) parts.push(`## ${L.summary}\n${conv.summary.trim()}`);
  return parts.join('\n\n');
}

// Etichetta di chi scrive, su una riga a sé: [Dario — giocatore], [Elara], [Narratore]
export function speakerTag(data, conv, speaker) {
  const L = labels(data.settings.ui.language);
  const name = speakerName(data, conv, speaker);
  return speaker === USER ? `[${name} — ${L.playerTag}]` : `[${name}]`;
}

// Messaggi effettivi da inviare (solo quelli dopo l'ultimo riassunto).
// Le battute di chi deve rispondere vanno come «assistant»; tutte le altre come «user»,
// ognuna nel suo blocco con l'etichetta di chi l'ha scritta, così il modello non confonde chi fa cosa.
export function buildMessages(data, conv, speaker, upTo = conv.messages.length) {
  const L = labels(data.settings.ui.language);
  const out = [{ role: 'system', content: systemPrompt(data, conv, speaker) }];
  const hist = [];
  for (const m of conv.messages.slice(conv.summarizedUpTo, upTo)) {
    const text = msgText(m).trim();
    if (!text) continue;
    if (m.speaker === speaker) hist.push({ role: 'assistant', content: text });
    else hist.push({ role: 'user', content: `${speakerTag(data, conv, m.speaker)}\n${text}` });
  }
  // Molti modelli vogliono l'alternanza utente/assistente e la prima battuta dell'utente
  const merged = [];
  for (const h of hist) {
    const last = merged[merged.length - 1];
    if (last && last.role === h.role) last.content += '\n\n' + h.content;
    else merged.push({ ...h });
  }
  if (!merged.length || merged[0].role === 'assistant') merged.unshift({ role: 'user', content: L.start });
  if (merged[merged.length - 1].role === 'assistant') merged.push({ role: 'user', content: L.cont });
  // Promemoria finale: chi deve rispondere adesso
  const vars = { name: speakerName(data, conv, speaker), user: persona(data, conv).name };
  merged[merged.length - 1].content += '\n\n' + (speaker === NARRATOR ? L.turnNarrator : L.turnChar).replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m);
  return out.concat(merged);
}

// Il modello si ferma se comincia a scrivere il blocco di qualcun altro
export function stopWords(data, conv, speaker) {
  const names = [persona(data, conv).name, ...participants(data, conv).filter((c) => c.id !== speaker).map((c) => c.name)];
  return names.slice(0, 4).map((n) => `\n[${n}`);
}

// Parametri della richiesta presi dalle impostazioni
export function requestBody(data, messages, { model, maxTokens, stop } = {}) {
  const { llm, connection } = data.settings;
  const body = {
    model: model || connection.model,
    messages,
    temperature: Number(llm.temperature),
    top_p: Number(llm.topP),
    max_tokens: Number(maxTokens || llm.maxTokens),
  };
  if (Number(llm.presencePenalty)) body.presence_penalty = Number(llm.presencePenalty);
  if (Number(llm.frequencyPenalty)) body.frequency_penalty = Number(llm.frequencyPenalty);
  if (llm.reasoning === 'off') body.reasoning_effort = 'none';
  if (llm.reasoning === 'on') body.reasoning_effort = llm.reasoningEffort || 'medium';
  if (stop?.length) body.stop = stop;
  if (llm.extraJson?.trim()) {
    try { Object.assign(body, JSON.parse(llm.extraJson)); } catch { /* JSON non valido: lo segnala la pagina impostazioni */ }
  }
  return body;
}

// Toglie il ragionamento scritto nel testo (<think>…</think>) e il nome all'inizio
export function cleanReply(text, name) {
  let t = text;
  if (t.includes('</think>')) t = t.slice(t.lastIndexOf('</think>') + 8);
  t = t.replace(/<think>[\s\S]*$/, '');
  // Le note di regia le scrive solo il giocatore
  t = t.replace(/\(\([\s\S]*?\)\)/g, '');
  t = t.trim();
  // Etichetta imitata all'inizio della risposta, per esempio «[Elara]»
  t = t.replace(/^\[[^\]\n]{1,60}\]\s*/, '');
  if (name) {
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp(`^(\\*\\*)?${esc}(\\*\\*)?\\s*:\\s*`, 'i'), '');
  }
  return t;
}

export const charsOf = (messages) => messages.reduce((n, m) => n + m.content.length + 12, 0);
export const estimateTokens = (conv, messages) => Math.round(charsOf(messages) * (conv.tokRatio || 0.3));

// Dove tagliare per il riassunto: si tengono parola per parola gli ultimi messaggi
// che stanno nella percentuale "keepRecent" del contesto
export function summaryCut(data, conv) {
  const keepTok = (data.settings.context.size * data.settings.context.keepRecent) / 100;
  const ratio = conv.tokRatio || 0.3;
  let acc = 0;
  let cut = conv.messages.length;
  while (cut > conv.summarizedUpTo) {
    const len = msgText(conv.messages[cut - 1]).length * ratio + 4;
    if (acc + len > keepTok) break;
    acc += len;
    cut--;
  }
  cut = Math.min(cut, conv.messages.length - 2);
  return cut > conv.summarizedUpTo ? cut : -1;
}

export function summaryMessages(data, conv, cut) {
  const L = labels(data.settings.ui.language);
  const user = persona(data, conv);
  const transcript = conv.messages
    .slice(conv.summarizedUpTo, cut)
    .filter((m) => msgText(m).trim())
    .map((m) => `${speakerName(data, conv, m.speaker)}: ${msgText(m).trim()}`)
    .join('\n\n');
  return [
    { role: 'system', content: fill(template(data, 'summary'), { user: user.name }) },
    { role: 'user', content: `## ${L.prev}\n${conv.summary?.trim() || L.none}\n\n## ${L.events}\n${transcript}` },
  ];
}

export function avatarMessages(data, character, world) {
  const L = labels(data.settings.ui.language);
  let desc = `${L.character}: ${character.name}\n${L.desc}: ${character.description || ''}`;
  if (world) desc += `\n${L.world}: ${world.name}. ${world.description || ''}`;
  return [
    { role: 'system', content: template(data, 'avatar') },
    { role: 'user', content: desc },
  ];
}

// Richiesta per descrivere l'immagine di un momento della storia (fino al messaggio upTo compreso)
export function sceneMessages(data, conv, upTo = conv.messages.length - 1) {
  const L = labels(data.settings.ui.language);
  const world = data.worlds.find((w) => w.id === conv.worldId);
  const user = persona(data, conv);
  const cut = (s, n) => (s && s.length > n ? s.slice(0, n) + '…' : s || '');
  const parts = [];
  if (world) parts.push(`## ${L.world}: ${world.name}\n${cut(world.description, 800)}`);
  for (const c of participants(data, conv)) {
    parts.push(`## ${c.name}\n${cut(c.description, 700)}`);
    if (c.avatarPrompt) parts.push(`${L.look} ${c.name}: ${c.avatarPrompt}`);
  }
  if (user.description?.trim()) parts.push(`## ${user.name} (${L.player})\n${cut(user.description, 500)}`);
  if (user.avatarPrompt) parts.push(`${L.look} ${user.name}: ${user.avatarPrompt}`);
  if (conv.summary?.trim()) parts.push(`## ${L.summary}\n${cut(conv.summary, 1200)}`);
  const prev = conv.messages.slice(0, upTo + 1).filter((m) => m.image).pop();
  if (prev?.prompt) parts.push(`## ${L.prevImage}\n${prev.prompt}`);
  const recent = conv.messages
    .slice(0, upTo + 1)
    .filter((m) => msgText(m).trim())
    .slice(-8)
    .map((m) => `${speakerName(data, conv, m.speaker)}: ${msgText(m).trim()}`)
    .join('\n\n');
  parts.push(`## ${L.events}\n${recent || L.start}`);
  return [
    { role: 'system', content: template(data, 'scene') },
    { role: 'user', content: parts.join('\n\n') },
  ];
}

// Personaggi scelti per rispondere ai messaggi del giocatore (conv.responders; assente = tutti)
export function selectedResponders(data, conv) {
  return participants(data, conv).filter((c) => !conv.responders || conv.responders.includes(c.id));
}

export const narratorResponds = (conv) => !!(conv.narrator.enabled && conv.narrator.auto);

// Chi risponde dopo un messaggio del giocatore: solo fra quelli selezionati.
// In gruppo: tutti i selezionati, oppure chi viene nominato e altrimenti uno a turno.
export function nextSpeakers(data, conv, userText) {
  const sel = selectedResponders(data, conv);
  let list;
  if (sel.length <= 1 || conv.groupMode === 'all') list = sel.map((c) => c.id);
  else {
    const low = (userText || '').toLowerCase();
    const named = sel
      .map((c) => ({ id: c.id, pos: low.indexOf(c.name.toLowerCase()) }))
      .filter((x) => x.pos >= 0)
      .sort((a, b) => a.pos - b.pos)
      .map((x) => x.id);
    if (named.length) list = named;
    else {
      list = [sel[conv.rr % sel.length].id];
      conv.rr = (conv.rr + 1) % sel.length;
    }
  }
  if (narratorResponds(conv)) list.push(NARRATOR);
  return list;
}
