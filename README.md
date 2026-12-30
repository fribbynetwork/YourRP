# YourRP

**YourRP** is a free, open-source program for role-playing stories with your own LLM: you play one character, the model
plays the others. It works with any OpenAI-compatible server (LocalAI, llama.cpp, Ollama, LM Studio…), on your PC or at
home, and keeps everything in a single encrypted file. It runs on Windows, macOS and Linux and, on Windows, it is a
single portable executable.

*[Leggi in italiano](README.it.md)*

- **Characters, worlds and players**: a world (setting and rules) is written once and used by many stories. Characters
  and worlds can be exported and imported as JSON files (not encrypted). The player is the character you play: the LLM knows them but does not
  speak for them.
- **One-to-one or group conversations**, with an optional narrator. In a group you choose who answers.
- **Direction**: text between ((double brackets)) tells the model where the story should go, without being part of it.
- **Every reply can be redone**: a new reply in place of the old one or, for the last one, another version to browse.
  Messages can be edited and deleted; with an empty box, Enter moves the story on.
- **Long stories**: the context size is configurable (64K tokens by default); when it is nearly full, the older part is
  summarized. The summary can be read and corrected.
- **Images on request**: avatars and pictures of the scene, with a server that has an image model (the chat one or
  another). Nothing is generated on its own.
- **The model's reasoning** is not shown and can be turned off with the models that allow it.
- Interface in **Italian, English, Spanish, French, German and Dutch**; the instructions for the LLM follow the
  language. Light and dark theme.

## What you need

YourRP does not contain a model: you need a server with an OpenAI-compatible address, for example
`http://localhost:8080/v1` for LocalAI or `http://localhost:11434/v1` for Ollama. Write it in **Settings →
Connection**, load the list of models, choose one and press **Test connection**.

## Data and security

Everything is in one encrypted file, `yourrp.dat`.

- AES-256-GCM; the key comes from the password through Argon2id (64 MiB, 3 passes).
- The password is optional but recommended: without it the program opens by itself and anyone who has the file can
  open it with YourRP.
  **There is no recovery**: if you forget the password, the data is lost.
- **Emergency PIN**: typed in place of the password, it erases the data and reopens the program as newly installed; the
  PIN becomes the new password. The file does not change size (it grows in 1 MiB blocks and never shrinks). It needs a
  password, and backup copies are not touched.
- With a password: automatic lock and lock with Ctrl+Shift+L.
- Panic key (Esc twice in a row closes the program), window hidden from screenshots and screen sharing (Windows; on
  macOS it depends on the system version, on Linux it is not available), web engine in private mode.
- **Conversations reach the LLM server in clear text**: whoever runs that server can read them. For private stories use
  a server of your own.

## Update check

When the vault is opened, at most once a day, the program asks `https://www.daticloud.it/checklast/yourrp` for the number of the
latest version: a small text file that contains only the number. No data is sent: the server sees the IP address and,
in the User-Agent, the program's name and version, as with any request to a website. If there is a newer version a
window offers **Download** (it opens the program's page on daticloud.it, an address written in the program and never
taken from the answer), **Later** or **Skip this version**. It can be turned off in **Settings → About**, where there is
also **Check now**. Apart from this, the program connects only to the servers you set; if the image
server answers with a link instead of the picture, it is downloaded from that link. The access key goes only to the
server you set.

## Linux: AppImage, .deb or Flatpak

The Flatpak works on every distribution that has `flatpak` (Linux Mint already does) and can be installed in two ways.
In both cases the GNOME runtime comes from Flathub the first time.

- **From the daticloud.it repository**, signed: new versions arrive with the updates of your other programs or with
  `flatpak update`.

  ```bash
  flatpak install https://flatpak.daticloud.it/yourrp.flatpakref
  ```

- **From the `.flatpak` file** on the releases page: open it with your software manager or with the command below. It
  does not update by itself: for a new version, download and open the new file.

  ```bash
  flatpak install ./YourRP_1.1.0_x86_64.flatpak
  ```

The package has no permission on your files: it sees only the ones you choose in the “Save” and “Open” windows. It uses
the network for the model server and for the update check.

## Where the data is

On Windows the program is always portable: `yourrp.dat`, `finestra.json` and `EBWebView\` (the web engine) are next to
the executable. On Linux and macOS they go to `~/.local/share/yourrp` and `~/Library/Application Support/YourRP`; with
an empty file named `portable` next to the program they stay next to it there too (for an AppImage: next to
the `.AppImage` file). With the Flatpak it is in `~/.var/app/net.fribbynetwork.yourrp/data/yourrp`: to move from the
AppImage or the .deb to the Flatpak, close the program and copy your `yourrp.dat` there.

`finestra.json` remembers the window: size, position and whether it was maximized. It is only numbers, not encrypted
because it is needed before the password.

## Platforms

Windows 10 and 11 (WebView2 is already in Windows 11 and almost always in Windows 10), macOS 12.3 or later, Linux with WebKitGTK 4.1 (Ubuntu 22.04
or later and similar). Developed and tested on Windows 10.

## Build

You need [Rust](https://rustup.rs) and Node.js; on Windows the Visual Studio Build Tools with the C++ workload, on Linux
the WebKitGTK development packages (see `.github/workflows/build.yml`).

```bash
npm install
npm run build      # portable executable in src-tauri/target/release
npm run bundle     # installers and packages for the current system
cargo test --manifest-path src-tauri/Cargo.toml
```

After editing only files under `src/`, touch `src-tauri/src/main.rs` so they are embedded again. To try the interface
alone in a browser, with fake replies: `node scripts/serve.mjs`, then http://localhost:8790.

## Structure

- `src-tauri/src/vault.rs` encrypted vault, password, emergency PIN
- `src-tauri/src/llm.rs` requests to the server (streaming, images)
- `src-tauri/src/aggiorna.rs` update check, `finestra.rs` window memory, `main.rs` commands
- `src/js/` interface: `app.js` (start, lock, sidebar), `chat.js`, `settings.js`, `dialogs.js`, `updates.js`, `gen.js`
  (LLM), `prompt.js` (instructions and summaries), `state.js` (data), `i18n.js` and `lingue/` (texts)

## License

© 2026 [fribbynetwork](https://www.fribbynetwork.net/). GPL-3.0-or-later: see [LICENSE](LICENSE). The Rust libraries
used (RustCrypto, Tauri, reqwest…) each have their own license, mostly MIT and Apache-2.0.
