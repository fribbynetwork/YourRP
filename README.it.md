# YourRP

**YourRP** è un programma gratuito e open source per giocare di ruolo con un proprio LLM: tu interpreti un personaggio, il
modello interpreta gli altri. Funziona con qualunque server compatibile OpenAI (LocalAI, llama.cpp, Ollama, LM Studio…),
sul PC o in casa e tiene tutto in un solo file cifrato. Gira su Windows, macOS e Linux e su Windows è un solo
eseguibile portatile.

*[Read in English](README.md)*

- **Personaggi, mondi e giocatori**: un mondo (ambientazione e regole) si scrive una volta e vale per più storie. I
  personaggi e i mondi si esportano e si importano come file JSON (non cifrati). Il giocatore è il personaggio che interpreti tu: l'LLM lo
  conosce ma non parla al posto suo.
- **Conversazioni a due o di gruppo**, con un narratore facoltativo. Nei gruppi si sceglie chi risponde.
- **Regia**: il testo fra ((doppie parentesi)) dice al modello dove deve andare la storia, senza farne parte.
- **Ogni risposta si può rifare**: una nuova al posto della vecchia oppure, per l'ultima, un'altra versione da sfogliare.
  I messaggi si modificano e si eliminano; con la casella vuota Invio fa proseguire la storia.
- **Storie lunghe**: la dimensione del contesto si imposta (64K token all'inizio); quando è quasi pieno la parte più
  vecchia viene riassunta. Il riassunto si può leggere e correggere.
- **Immagini a richiesta**: avatar e immagini della scena, con un server che abbia un modello per le immagini (lo stesso della
  chat o un altro). Niente viene generato da solo.
- **Il ragionamento del modello** non viene mostrato e si può spegnere con i modelli che lo permettono.
- Interfaccia in **italiano, inglese, spagnolo, francese, tedesco e olandese**; le istruzioni per l'LLM seguono la
  lingua. Tema chiaro e scuro.

## Cosa serve

YourRP non contiene un modello: serve un server con un indirizzo compatibile OpenAI, per esempio
`http://localhost:8080/v1` per LocalAI o `http://localhost:11434/v1` per Ollama. Si scrive in **Impostazioni →
Connessione**, si carica l'elenco dei modelli, se ne sceglie uno e si preme **Prova connessione**.

## Dati e sicurezza

Tutto sta in un unico file cifrato, `yourrp.dat`.

- AES-256-GCM; la chiave si ricava dalla password con Argon2id (64 MiB, 3 passaggi).
- La password è facoltativa ma consigliata: senza, il programma si apre da solo e chiunque abbia il file può
  aprirlo con YourRP. **Non esiste un recupero**: se si dimentica la password i dati sono persi.
- **PIN di emergenza**: scritto al posto della password cancella i dati e riapre il programma come appena installato; il PIN
  diventa la nuova password. Il file non cambia dimensione (cresce a blocchi di 1 MiB e non si riduce mai). Serve una
  password e le copie di sicurezza non vengono toccate.
- Con la password: blocco automatico e blocco con Ctrl+Maiusc+L.
- Tasto antipanico (Esc due volte di seguito chiude il programma), finestra nascosta a screenshot e condivisione dello
  schermo (Windows; su macOS dipende dalla versione del sistema, su Linux non c'è), motore web in modalità anonima.
- **Le conversazioni arrivano in chiaro al server dell'LLM**: chi lo gestisce può leggerle. Per storie private usare un
  server proprio.

## Controllo degli aggiornamenti

All'apertura dell'archivio, al massimo una volta al giorno, il programma chiede a `https://www.daticloud.it/checklast/yourrp` il numero
dell'ultima versione: un piccolo file di testo che contiene solo il numero. Non manda dati: il server vede l'indirizzo
IP e, nello User-Agent, nome e versione del programma, come per ogni richiesta a un sito. Se c'è una versione più nuova
una finestra propone **Scarica** (apre la pagina del programma su daticloud.it, un indirizzo scritto nel programma e mai
preso dalla risposta), **Più tardi** o **Salta questa versione**. Si spegne in **Impostazioni → Informazioni**, dove c'è
anche **Controlla ora**. A parte questo, il programma si collega solo ai server impostati da te; se il server delle
immagini risponde con un link invece che con l'immagine, la scarica da quel link. La chiave di accesso va solo al server
impostato.

## Linux: AppImage, .deb o Flatpak

Il Flatpak funziona su tutte le distribuzioni con `flatpak` (su Linux Mint c'è già) e si può installare in due modi.
In tutti e due i casi il runtime GNOME arriva da Flathub la prima volta.

- **Dall'archivio di daticloud.it**, firmato: le versioni nuove arrivano con gli aggiornamenti degli altri programmi o
  con `flatpak update`.

  ```bash
  flatpak install https://flatpak.daticloud.it/yourrp.flatpakref
  ```

- **Dal file `.flatpak`** della pagina delle release: si apre con il gestore dei programmi oppure con il comando qui
  sotto. Non si aggiorna da solo: per una versione nuova si scarica e si apre il file nuovo.

  ```bash
  flatpak install ./YourRP_1.1.0_x86_64.flatpak
  ```

Il pacchetto non ha permessi sui tuoi file: vede solo quelli che scegli nelle finestre «Salva» e «Apri». Usa la rete per
il server del modello e per il controllo degli aggiornamenti.

## Dove stanno i dati

Su Windows il programma è sempre portatile: `yourrp.dat`, `finestra.json` ed `EBWebView\` (il motore web) stanno accanto
all'eseguibile. Su Linux e macOS vanno in `~/.local/share/yourrp` e `~/Library/Application Support/YourRP`; con un file
vuoto chiamato `portable` accanto al programma restano lì accanto anche su questi sistemi (per un AppImage:
accanto al file `.AppImage`). Con il Flatpak stanno in `~/.var/app/net.fribbynetwork.yourrp/data/yourrp`: per passare
dall'AppImage o dal .deb al Flatpak, a programma chiuso, copia lì il tuo `yourrp.dat`.

`finestra.json` ricorda la finestra: misure, posizione e se era massimizzata. Sono solo numeri, in chiaro perché servono
prima della password.

## Sistemi

Windows 10 e 11 (WebView2 c'è già su Windows 11 e quasi sempre su Windows 10), macOS 12.3 o successivi, Linux con WebKitGTK 4.1 (Ubuntu 22.04 o
successivi e simili). Sviluppato e provato su Windows 10.

## Compilare

Servono [Rust](https://rustup.rs) e Node.js; su Windows i Visual Studio Build Tools con il carico C++, su Linux i
pacchetti di sviluppo di WebKitGTK (vedi `.github/workflows/build.yml`).

```bash
npm install
npm run build      # eseguibile portatile in src-tauri/target/release
npm run bundle     # installatori e pacchetti per il sistema in uso
cargo test --manifest-path src-tauri/Cargo.toml
```

Dopo una modifica ai soli file di `src/` va toccato `src-tauri/src/main.rs`, così vengono inclusi di nuovo. Per provare
solo l'interfaccia in un browser, con risposte finte: `node scripts/serve.mjs` e poi http://localhost:8790.

## Struttura

- `src-tauri/src/vault.rs` archivio cifrato, password, PIN di emergenza
- `src-tauri/src/llm.rs` richieste al server (streaming, immagini)
- `src-tauri/src/aggiorna.rs` controllo degli aggiornamenti, `finestra.rs` memoria della finestra, `main.rs` comandi
- `src/js/` interfaccia: `app.js` (avvio, blocco, barra laterale), `chat.js`, `settings.js`, `dialogs.js`, `updates.js`,
  `gen.js` (LLM), `prompt.js` (istruzioni e riassunti), `state.js` (dati), `i18n.js` e `lingue/` (testi)

## Licenza

© 2026 [fribbynetwork](https://www.fribbynetwork.net/). GPL-3.0-or-later: vedi [LICENSE](LICENSE). Le librerie Rust
usate (RustCrypto, Tauri, reqwest…) hanno ognuna la sua licenza, quasi sempre MIT e Apache-2.0.
