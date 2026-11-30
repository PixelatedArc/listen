import { app, BrowserWindow, ipcMain, dialog, safeStorage, shell } from 'electron';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Summarizer } from './summarizer.js';
import { summarizeOnline } from './online.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.join(here, '..');

const dataDir = app.getPath('userData');
const modelsDir = path.join(dataDir, 'models');
const settingsFile = path.join(dataDir, 'settings.json');
mkdirSync(modelsDir, { recursive: true });

type Mode = 'online' | 'offline';
type Settings = { modelPath?: string; mode?: Mode; groqKey?: string /* encrypted, base64 */ };

const readSettings = (): Settings => {
  try {
    return JSON.parse(readFileSync(settingsFile, 'utf8'));
  } catch {
    return {};
  }
};
const updateSettings = (patch: Partial<Settings>) =>
  writeFileSync(settingsFile, JSON.stringify({ ...readSettings(), ...patch }, null, 2));

// The Groq key is encrypted with Windows' own data protection and never leaves this PC.
function getKey(): string | undefined {
  const enc = readSettings().groqKey;
  if (!enc) return undefined;
  try {
    return safeStorage.decryptString(Buffer.from(enc, 'base64'));
  } catch {
    return undefined;
  }
}

const summarizer = new Summarizer(modelsDir);
const modelPath = () => readSettings().modelPath ?? summarizer.defaultModelPath();
const mode = (): Mode => readSettings().mode ?? 'online';

let win: BrowserWindow;
let busy = false;

function createWindow() {
  win = new BrowserWindow({
    width: 1100,
    height: 800,
    minWidth: 700,
    minHeight: 500,
    backgroundColor: '#15171c',
    title: 'Listen',
    icon: path.join(appRoot, 'assets', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(appRoot, 'renderer', 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  // Links open in the user's browser, never inside the app window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(appRoot, 'renderer', 'index.html'));
}

const send = (channel: string, data: unknown) => win.webContents.send(channel, data);

const status = () => ({
  mode: mode(),
  hasKey: !!getKey(),
  modelReady: existsSync(modelPath()),
});

ipcMain.handle('settings:get', status);

ipcMain.handle('settings:setMode', async (_e, m: Mode) => {
  updateSettings({ mode: m });
  // Free ~2 GB of RAM when the local model isn't needed; preload it when it is.
  if (m === 'offline') summarizer.warm(modelPath());
  else if (!busy) await summarizer.unload();
  return status();
});

ipcMain.handle('settings:setKey', (_e, key: string) => {
  key = key.trim();
  updateSettings({
    groqKey: key ? safeStorage.encryptString(key).toString('base64') : undefined,
  });
  return status();
});

ipcMain.handle('model:download', async () => {
  if (busy) throw new Error('Busy, please wait.');
  busy = true;
  try {
    const p = await summarizer.download(({ downloaded, total }) =>
      send('model:progress', { downloaded, total }),
    );
    updateSettings({ modelPath: p });
    if (mode() === 'offline') summarizer.warm(p);
    return status();
  } finally {
    busy = false;
  }
});

ipcMain.handle('model:choose', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Choose a GGUF model file',
    filters: [{ name: 'GGUF model', extensions: ['gguf'] }],
    properties: ['openFile'],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  updateSettings({ modelPath: r.filePaths[0] });
  if (mode() === 'offline') summarizer.warm(r.filePaths[0]);
  return status();
});

function runOffline(text: string, fallbackReason?: string) {
  if (!existsSync(modelPath())) {
    throw new Error('The offline model is not downloaded yet. Switch to Offline and download it first.');
  }
  send('summary:engine', fallbackReason ? `offline:${fallbackReason}` : 'offline');
  return summarizer.summarize(
    modelPath(),
    text,
    (chunk) => send('summary:chunk', chunk),
    (s) => send('summary:status', s),
  );
}

ipcMain.handle('summarize', async (_e, text: string) => {
  if (busy) throw new Error('Busy, please wait.');
  busy = true;
  try {
    if (mode() === 'offline') return await runOffline(text);

    const key = getKey();
    if (!key) {
      if (existsSync(modelPath())) {
        return await runOffline(text, 'no Groq key saved');
      }
      throw new Error('Add your Groq API key, or switch to Offline.');
    }

    try {
      send('summary:engine', 'online');
      send('summary:status', 'Summarizing with Groq…');
      return await summarizeOnline(key, text, (chunk) => send('summary:chunk', chunk));
    } catch (err) {
      // No internet, Groq down, rate limit, bad key… fall back to the local model.
      if (!existsSync(modelPath())) throw err;
      send('summary:reset', null);
      return await runOffline(text, shortError(err));
    }
  } finally {
    busy = false;
  }
});

function shortError(err: unknown) {
  const msg = String((err as Error)?.message ?? err);
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|network/i.test(msg)) return 'no internet';
  if (/abort|timeout/i.test(msg)) return 'timed out';
  if (/401|invalid api key|unauthorized/i.test(msg)) return 'invalid API key';
  if (/429|rate limit/i.test(msg)) return 'rate limit reached';
  return msg.slice(0, 80);
}

app.whenReady().then(() => {
  createWindow();
  if (mode() === 'offline') summarizer.warm(modelPath());
});

app.on('window-all-closed', async () => {
  await summarizer.unload();
  app.quit();
});
