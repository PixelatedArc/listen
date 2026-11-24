# Listen

A Windows desktop app to rest your eyes: paste text, and it reads it aloud and summarizes it.

- **Read aloud** with your PC's own voices (David, Zira, Mark…), fully offline.
- **Speeds** 0.25× to 2×, like YouTube. The sentence being read is highlighted; click any sentence to jump there.
- **Summary**, two modes, switch any time:
  - **Online · Groq**: fast (a few seconds). Needs internet and a Groq API key.
  - **Offline · this PC**: a small AI model (Llama 3.2 3B) running on your own computer. Private, no internet needed, slower (about 1 minute on a 2-core laptop).
  - In Online mode, if there's no internet or Groq fails, it automatically uses the offline model (if downloaded).

## Shortcuts
| Key | Action |
| --- | --- |
| Space | Play / pause |
| `>` or `.` | Faster |
| `<` or `,` | Slower |
| → / ← | Next / previous sentence |
| Esc | Stop and go back to editing |

## Run from source
```
cd listen
npm install
npm run dev
```

> If the window doesn't open and you see `does not provide an export named 'BrowserWindow'`, your terminal has `ELECTRON_RUN_AS_NODE` set (VS Code sometimes does this). Run `Remove-Item Env:ELECTRON_RUN_AS_NODE` in PowerShell, then try again.

## Build the installer (for this PC or another one)
```
cd listen
npm install
npm run dist
```
The installer is created at `listen/dist/Listen Setup 1.0.0.exe`. Copy that one file to any Windows PC and run it.

## Where things are stored
Everything personal stays on the PC and is never committed to git:
- Settings and your Groq key (encrypted with Windows' data protection): `%APPDATA%\Listen\settings.json`
- Offline model (~1.9 GB): `%APPDATA%\Listen\models\`

On a second PC you can skip the 1.9 GB download: copy the `.gguf` file over, then use **I already have the file…** in Offline mode.

## More voices
Windows Settings → Time & language → Speech → Add voices. New voices appear in the Voice dropdown after restarting the app.
