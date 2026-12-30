// SPDX-License-Identifier: GPL-3.0-or-later
// Modello dei dati di YourRP: valori predefiniti, aggiornamento dei dati vecchi, piccole utilità.
// Tutto questo oggetto viene salvato cifrato nel file yourrp.dat.

import es from './lingue/es.js';
import fr from './lingue/fr.js';
import de from './lingue/de.js';
import nl from './lingue/nl.js';

export const uid = () => crypto.randomUUID();
export const now = () => Date.now();

export const CONTEXT_SIZES = [4096, 8192, 16384, 32768, 65536, 131072];

// Istruzioni predefinite per l'LLM. Segnaposto: {{char}} {{user}} {{chars}} {{world}}
export const DEFAULT_PROMPTS = {
  it: {
    single: `Stai partecipando a un gioco di ruolo interattivo con {{user}}. Interpreti esclusivamente {{char}}: parla, agisci e pensa come {{char}}, restando sempre nel personaggio.
Regole:
- Non scrivere mai battute, azioni o pensieri di {{user}}: le decide solo il giocatore.
- Descrivi azioni e gesti in corsivo tra asterischi (*così*) e metti i dialoghi tra virgolette.
- Scrivi risposte vivide ma di lunghezza moderata (da uno a quattro paragrafi) che lascino spazio a {{user}}.
- Resta coerente con il mondo, con i fatti già avvenuti e con il riassunto della storia.
- Rispondi nella stessa lingua usata da {{user}}.`,
    group: `Stai partecipando a un gioco di ruolo interattivo di gruppo con {{user}}. Nella scena sono presenti: {{chars}}. In questo turno interpreti SOLO {{char}}.
Regole:
- Scrivi soltanto la risposta di {{char}}: mai battute, azioni o pensieri di {{user}} o degli altri personaggi.
- Non iniziare con il nome del personaggio seguito dai due punti.
- Descrivi azioni e gesti in corsivo tra asterischi (*così*) e metti i dialoghi tra virgolette.
- Risposte vivide ma brevi (da uno a tre paragrafi), che lascino spazio agli altri.
- Resta coerente con il mondo, con i fatti già avvenuti e con il riassunto della storia.
- Rispondi nella stessa lingua usata da {{user}}.`,
    narrator: `Sei il narratore di un gioco di ruolo interattivo con {{user}}. Personaggi nella scena: {{chars}}.
Il tuo compito è descrivere l'ambiente, l'atmosfera e gli eventi, introdurre imprevisti e far avanzare la trama.
Regole:
- Non parlare e non agire mai al posto di {{user}}.
- Non scrivere le battute dei personaggi: lasciale a loro.
- Scrivi in terza persona, al presente, in uno o due paragrafi.
- Resta coerente con il mondo, con i fatti già avvenuti e con il riassunto della storia.
- Rispondi nella stessa lingua usata da {{user}}.`,
    summary: `Sei l'archivista di un gioco di ruolo. Aggiorna il riassunto della storia unendo il riassunto precedente con i nuovi eventi.
Conserva tutto ciò che serve per continuare la storia senza perdere informazioni:
- fatti e avvenimenti importanti, in ordine cronologico;
- personaggi incontrati: nomi, ruoli, aspetto, carattere e rapporti con {{user}};
- luoghi, oggetti, segreti, promesse, debiti e obiettivi ancora aperti;
- situazione attuale: dove si trovano i personaggi, cosa stanno facendo, umore e tensioni;
- tono e stile della storia.
Scrivi in terza persona, in modo compatto ma completo, con elenchi puntati divisi in sezioni. Non inventare nulla. Rispondi solo con il riassunto.`,
    avatar: `Scrivi un prompt in inglese per un generatore di immagini: un ritratto del personaggio descritto, mezzo busto, sguardo verso l'osservatore, illuminazione curata. Includi aspetto fisico, età apparente, abiti, espressione e un accenno di sfondo coerente con il mondo. Massimo 70 parole, senza testo nell'immagine. Non indicare lo stile artistico: viene aggiunto a parte. Rispondi solo con il prompt.`,
    scene: `Scrivi un prompt in inglese per un generatore di immagini che illustri il momento attuale della storia: luogo, luce, atmosfera, personaggi presenti con il loro aspetto e cosa stanno facendo in questo istante. Inquadratura cinematografica, coerente con il mondo. Non indicare lo stile artistico: viene aggiunto a parte.
Per la continuità fra le immagini: se è indicato l'aspetto visivo di un personaggio, ripeti gli stessi tratti (viso, capelli, abiti, colori); se è indicata la descrizione dell'immagine precedente, mantieni lo stesso stile e, se la scena non è cambiata, lo stesso luogo.
Massimo 100 parole, senza testo nell'immagine. Rispondi solo con il prompt.`,
  },
  en: {
    single: `You are taking part in an interactive role-play with {{user}}. You play only {{char}}: speak, act and think as {{char}}, always staying in character.
Rules:
- Never write lines, actions or thoughts for {{user}}: only the player decides them.
- Describe actions and gestures in italics between asterisks (*like this*) and put dialogue in quotes.
- Write vivid replies of moderate length (one to four paragraphs) that leave room for {{user}}.
- Stay consistent with the world, with past events and with the story summary.
- Reply in the same language {{user}} uses.`,
    group: `You are taking part in an interactive group role-play with {{user}}. Present in the scene: {{chars}}. In this turn you play ONLY {{char}}.
Rules:
- Write only {{char}}'s reply: never lines, actions or thoughts of {{user}} or of the other characters.
- Do not start with the character's name followed by a colon.
- Describe actions and gestures in italics between asterisks (*like this*) and put dialogue in quotes.
- Vivid but short replies (one to three paragraphs) that leave room for the others.
- Stay consistent with the world, with past events and with the story summary.
- Reply in the same language {{user}} uses.`,
    narrator: `You are the narrator of an interactive role-play with {{user}}. Characters in the scene: {{chars}}.
Your job is to describe the surroundings, the atmosphere and events, introduce twists and move the plot forward.
Rules:
- Never speak or act for {{user}}.
- Do not write the characters' lines: leave them to the characters.
- Write in the third person, present tense, in one or two paragraphs.
- Stay consistent with the world, with past events and with the story summary.
- Reply in the same language {{user}} uses.`,
    summary: `You are the archivist of a role-play. Update the story summary by merging the previous summary with the new events.
Keep everything needed to continue the story without losing information:
- important facts and events, in chronological order;
- characters met: names, roles, looks, personality and relationship with {{user}};
- places, items, secrets, promises, debts and open goals;
- current situation: where the characters are, what they are doing, mood and tensions;
- tone and style of the story.
Write in the third person, compact but complete, as bullet lists split into sections. Do not invent anything. Reply only with the summary.`,
    avatar: `Write an English prompt for an image generator: a portrait of the described character, half body, looking at the viewer, careful lighting. Include physical appearance, apparent age, clothing, expression and a hint of background consistent with the world. At most 70 words, no text in the image. Do not state the art style: it is added separately. Reply only with the prompt.`,
    scene: `Write an English prompt for an image generator that illustrates the current moment of the story: place, lighting, atmosphere, the characters present with their looks and what they are doing right now. Cinematic framing, consistent with the world. Do not state the art style: it is added separately.
For continuity between images: if a character's visual look is given, repeat the same traits (face, hair, clothes, colours); if the previous image description is given, keep the same style and, if the scene has not changed, the same place.
At most 100 words, no text in the image. Reply only with the prompt.`,
  },
};

const SAMPLE = {
  it: {
    world: {
      name: 'Regni di Vael',
      description: 'Un mondo fantasy a magia scarsa: la magia è rara, costosa e temuta. Il continente è diviso in piccoli regni in pace instabile dopo la Guerra delle Torri. Le città sono murate, le strade fra un regno e l\'altro sono pericolose e piene di briganti.',
      rules: 'Ogni incantesimo stanca chi lo lancia e lascia segni sul corpo. Nessuno resuscita i morti. La Chiesa del Sole perseguita i maghi senza licenza.',
    },
    character: {
      name: 'Elara',
      description: 'Maga di 34 anni, capelli corvini raccolti, occhi grigi, un mantello blu consumato. Ironica, diffidente, protettiva con chi si guadagna la sua fiducia. Ha lasciato l\'Accademia delle Torri per motivi di cui non vuole parlare. Ha la licenza da maga, ma scaduta.',
      firstMessage: '*La pioggia batte sulle finestre della locanda quando Elara entra e scuote il mantello fradicio. Ti nota subito, l\'unico tavolo con una sedia libera.* "Posso? Il resto della sala puzza di birra e di guai." *Si siede senza aspettare la risposta.*',
      examples: '',
    },
    persona: { name: 'Tu', description: '' },
    notes: '',
  },
  en: {
    world: {
      name: 'Kingdoms of Vael',
      description: 'A low-magic fantasy world: magic is rare, costly and feared. The continent is split into small kingdoms living in an unstable peace after the War of the Towers. Cities are walled, and the roads between kingdoms are dangerous and full of bandits.',
      rules: 'Every spell tires the caster and leaves marks on the body. Nobody can raise the dead. The Church of the Sun hunts unlicensed mages.',
    },
    character: {
      name: 'Elara',
      description: '34-year-old mage, raven hair tied back, grey eyes, a worn blue cloak. Ironic, wary, protective of those who earn her trust. She left the Academy of the Towers for reasons she won\'t talk about. She holds a mage licence, but it has expired.',
      firstMessage: '*Rain drums on the inn windows as Elara walks in and shakes out her soaked cloak. She spots you at once, the only table with a free chair.* "May I? The rest of the room smells of beer and trouble." *She sits down without waiting for an answer.*',
      examples: '',
    },
    persona: { name: 'You', description: '' },
  },
};

for (const [l, x] of Object.entries({ es, fr, de, nl })) {
  DEFAULT_PROMPTS[l] = x.prompts;
  SAMPLE[l] = x.sample;
}

export function defaultData(lang) {
  const s = SAMPLE[lang] || SAMPLE.en;
  const world = { id: uid(), ...s.world };
  const persona = { id: uid(), avatar: '', ...s.persona };
  const character = { id: uid(), avatar: '', avatarPrompt: '', model: '', worldId: world.id, ...s.character };
  return {
    version: 2,
    settings: {
      connection: {
        baseUrl: 'http://localhost:8080/v1',
        apiKey: '',
        model: '',
        insecureTls: false,
        imageBaseUrl: '',
        imageApiKey: '',
        imageModel: '',
        imageSize: '512x512',
        sceneModel: '',
        sceneImageSize: '1024x576',
        refMode: 'none', // 'none' | 'ref_images' (FLUX.2 klein) | 'file' (parte dall'ultima scena)
        refMax: 2,
        imageSteps: 8,
        // Stile messo davanti a ogni descrizione di avatar e scene
        imageStyle: 'detailed digital illustration, painterly, cinematic lighting',
      },
      llm: {
        temperature: 0.9,
        topP: 0.95,
        maxTokens: 1024,
        presencePenalty: 0,
        frequencyPenalty: 0,
        reasoning: 'off', // 'default' | 'off' | 'on'
        reasoningEffort: 'low',
        extraJson: '',
      },
      context: { size: 65536, threshold: 80, keepRecent: 30 },
      prompts: { single: '', group: '', narrator: '', summary: '', avatar: '', scene: '' },
      ui: { language: lang, theme: 'system', fontSize: 15, serif: true, enterSends: true, sidePanel: true },
      security: { hasPassword: true, autoLockMin: 15, lockOnMinimize: false, contentProtection: true, panicKey: true, duressPin: '' },
      // Controllo della versione su daticloud.it: acceso, ora dell'ultimo riuscito, versione da non riproporre
      updates: { auto: true, lastCheck: 0, skipped: '' },
      defaultPersonaId: persona.id,
    },
    worlds: [world],
    characters: [character],
    personas: [persona],
    conversations: [],
  };
}

// Completa i dati salvati con i campi aggiunti nelle versioni successive
export function migrate(data, lang) {
  const def = defaultData(lang);
  const fill = (target, source) => {
    for (const [k, v] of Object.entries(source)) {
      if (target[k] === undefined) target[k] = structuredClone(v);
      else if (v && typeof v === 'object' && !Array.isArray(v) && typeof target[k] === 'object') fill(target[k], v);
    }
  };
  fill(data.settings ??= {}, def.settings);
  for (const k of ['worlds', 'characters', 'personas', 'conversations']) data[k] ??= [];
  for (const c of data.conversations) {
    c.messages ??= [];
    c.characterIds ??= [];
    c.narrator ??= { enabled: false, auto: false, instructions: '' };
    c.groupMode ??= 'all';
    // La vecchia modalità «solo chi scelgo io» diventa: nessuno selezionato per rispondere
    if (c.groupMode === 'manual') {
      c.groupMode = 'all';
      c.responders ??= [];
    }
    // Versione 2: rispondono tutti i selezionati (prima di serie ne rispondeva uno a turno)
    if ((data.version || 1) < 2) c.groupMode = 'all';
    c.summary ??= '';
    c.summarizedUpTo ??= 0;
    c.tokRatio ??= 0.3;
    c.notes ??= '';
    c.rr ??= 0;
  }
  data.version = 2;
  return data;
}

export function newConversation({ title, worldId, characterIds, personaId, narrator, groupMode, notes }) {
  return {
    id: uid(),
    title,
    worldId: worldId || null,
    characterIds,
    personaId,
    // Il narratore parte presente ma non selezionato: interviene quando lo scegli tu
    narrator: { enabled: !!narrator, auto: false, instructions: '' },
    groupMode: groupMode || 'all',
    notes: notes || '',
    rr: 0,
    messages: [],
    summary: '',
    summarizedUpTo: 0,
    tokRatio: 0.3,
    lastPromptTokens: 0,
    created: now(),
    updated: now(),
  };
}

export const newMessage = (speaker, text) => ({ id: uid(), speaker, variants: [text], vi: 0, ts: now() });
// Immagine della scena: resta nella chat ma non viene mai mandata all'LLM
export const IMAGE = 'image';
export const newImageMessage = (image, prompt) => ({ id: uid(), speaker: IMAGE, variants: [''], vi: 0, image, prompt, ts: now() });
export const msgText = (m) => m.variants[m.vi] ?? '';
