// SPDX-License-Identifier: GPL-3.0-or-later
// Controllo dell'ultima versione su daticloud.it. Le impostazioni stanno nell'archivio cifrato.
import { invoke } from './api.js';
import { app, save } from './core.js';
import { t } from './i18n.js';
import { ask, toast, errText } from './ui.js';

const DAY_MS = 24 * 3600 * 1000;

/** Apre una delle pagine del programma: «pagina», «licenza», «codice», «network» */
export const openSite = (key) => invoke('open_site', { key, lang: app.data.settings.ui.language }).catch((e) => toast(errText(e), true));

/**
 * Chiede il numero dell'ultima versione. Da solo: ad archivio aperto, se acceso e se l'ultimo controllo
 * riuscito ha più di un giorno; la versione saltata non si ripropone. Con «Controlla ora» (say) sempre,
 * con l'esito scritto nelle impostazioni.
 */
export async function checkUpdates(say = null) {
  const u = app.data?.settings.updates;
  if (!u || (!say && (!u.auto || Math.abs(Date.now() - u.lastCheck) < DAY_MS))) return;
  say?.(t('updChecking'));
  let r;
  try {
    r = await invoke('update_check');
  } catch (e) {
    say?.(errText(e));
    return;
  }
  // Intanto il programma può essere stato chiuso con il tasto antipanico
  if (!app.data) return;
  u.lastCheck = Date.now();
  save();
  say?.(r.newer ? t('updAvailable', { v: r.latest }) : t('updLatest', { v: r.current }));
  if (!r.newer || (!say && u.skipped === r.latest)) return;
  const choice = await ask(t('updTitle'), t(r.flatpak ? 'updTextFlatpak' : 'updText', { v: r.latest, mine: r.current }), [
    { label: t('updSkip'), value: 'skip' },
    { label: t('updLater'), value: null },
    { label: t('updDownload'), value: 'get', cls: 'primary' },
  ]);
  if (choice === 'get') openSite('pagina');
  if (choice === 'skip' && app.data) { u.skipped = r.latest; save(); }
}
