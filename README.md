# Listen

A Windows desktop app to rest your eyes: paste text, and it reads it aloud and summarizes it.

- **Read aloud** with your PC's own voices (David, Zira, Mark…), fully offline.
- **Speeds** 0.25× to 2×, like YouTube. The sentence being read is highlighted; click any sentence to jump there.
- **Summary**, two modes, switch any time:
  - **Online · Groq**: fast (a few seconds). Needs internet and a Groq API key.
  - **Offline · this PC**: a small AI model (Llama 3.2 3B) running on your own computer. Private, no internet needed, slower (about 1 minute on a 2-core laptop).
  - In Online mode, if there's no internet or Groq fails, it automatically uses the offline model (if downloaded).

Created by ZFR Studio.

## Install (Windows 10 / 11)
1. Download **Listen Setup 1.1.0.exe** and run it.
2. Windows may show "Windows protected your PC", because the app isn't code-signed. Click **More info** → **Run anyway**.
3. Choose an install folder. Listen opens when setup finishes, and a desktop shortcut is added.

**First use**
- **Online summaries:** get a free Groq API key at [console.groq.com/keys](https://console.groq.com/keys) and paste it into the app. Each person uses their own key.
- **Offline summaries:** switch to **Offline · this PC** and click **Download model** (a one-time 1.9 GB download, then no internet needed).
- Reading aloud works straight away with no key and no download.

To uninstall: Windows Settings → Apps → Installed apps → Listen → Uninstall.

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
The installer is created at `listen/dist/Listen Setup <version>.exe`. Copy that one file to any Windows PC and run it.

The installer leaves out node-llama-cpp's CUDA libraries (~570 MB). On PCs with a graphics card the offline model uses Vulkan instead, which works on NVIDIA, AMD and Intel Arc cards.

## Where things are stored
Everything personal stays on the PC and is never committed to git:
- Settings and your Groq key (encrypted with Windows' data protection): `%APPDATA%\Listen\settings.json`
- Offline model (~1.9 GB): `%APPDATA%\Listen\models\`

On a second PC you can skip the 1.9 GB download: copy the `.gguf` file over, then use **I already have the file…** in Offline mode.

## More voices
Windows Settings → Time & language → Speech → Add voices. New voices appear in the Voice dropdown after restarting the app.
