// SPDX-License-Identifier: GPL-3.0-or-later
// Ponte verso la parte Rust. Fuori da Tauri (per provare l'interfaccia in un browser)
// si usa una simulazione in memoria: mock.js.
const T = window.__TAURI__;

const impl = T
  ? {
      invoke: T.core.invoke,
      listen: T.event.listen,
      setContentProtected: (on) => T.window.getCurrentWindow().setContentProtected(on),
    }
  : (await import('./mock.js')).default;

export const isTauri = !!T;
export const invoke = (cmd, args) => impl.invoke(cmd, args);
export const listen = (event, cb) => impl.listen(event, cb);
export const setContentProtected = (on) => impl.setContentProtected(on).catch(() => {});
