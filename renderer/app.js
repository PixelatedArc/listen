// Listen: reads text aloud with the PC's own voices, sentence by sentence.
// Reading one sentence at a time keeps long texts from cutting out and lets
// speed changes take effect right away.

const $ = (id) => document.getElementById(id);
const api = window.listenApi;
const synth = window.speechSynthesis;

const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v === null ? fallback : JSON.parse(v);
    } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
  },
};

const state = {
  speed: store.get('speed', 1),
  voiceName: store.get('voice', null),
  fontSize: store.get('fontSize', 20),
  sentences: [],   // { text, el }
  index: 0,
  playing: false,
  source: 'text',  // 'text' | 'summary'
  token: 0,        // bumps on every restart so stale "end" events are ignored
};

/* ---------- voices ---------- */

let voices = [];

function loadVoices() {
  voices = synth.getVoices();
  if (!voices.length) return;
  const select = $('voiceSelect');
  select.innerHTML = '';
  for (const v of voices) {
    const opt = document.createElement('option');
    opt.value = v.name;
    opt.textContent = v.name.replace(/^Microsoft /, '').replace(/ - .*$/, '') + ` (${v.lang})`;
    select.append(opt);
  }
  const preferred =
    voices.find((v) => v.name === state.voiceName) ||
    voices.find((v) => v.default && v.lang.startsWith('en')) ||
    voices.find((v) => v.lang.startsWith('en')) ||
    voices[0];
  state.voiceName = preferred.name;
  select.value = preferred.name;
}

synth.addEventListener('voiceschanged', loadVoices);
loadVoices();

$('voiceSelect').addEventListener('change', (e) => {
  state.voiceName = e.target.value;
  store.set('voice', state.voiceName);
  if (state.playing) speakCurrent();
});

/* ---------- speed ---------- */

function renderSpeeds() {
  const wrap = $('speeds');
  wrap.innerHTML = '';
  for (const s of SPEEDS) {
    const b = document.createElement('button');
    b.textContent = s === 1 ? 'Normal' : `${s}×`;
    b.classList.toggle('active', s === state.speed);
    b.addEventListener('click', () => setSpeed(s));
    wrap.append(b);
  }
}

function setSpeed(s) {
  state.speed = s;
  store.set('speed', s);
  renderSpeeds();
  if (state.playing) speakCurrent(); // restart the current sentence at the new speed
}

function stepSpeed(dir) {
  const i = SPEEDS.indexOf(state.speed) + dir;
  if (i >= 0 && i < SPEEDS.length) setSpeed(SPEEDS[i]);
}

renderSpeeds();

/* ---------- reader view ---------- */

const segmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' });

function buildReader(text) {
  const reader = $('reader');
  reader.innerHTML = '';
  state.sentences = [];
  for (const { segment } of segmenter.segment(text)) {
    const el = document.createElement('span');
    el.textContent = segment;
    if (segment.trim()) {
      el.className = 's';
      const i = state.sentences.length;
      el.addEventListener('click', () => jumpTo(i));
      state.sentences.push({ text: segment.trim(), el });
    }
    reader.append(el);
  }
}

function showReader(show) {
  $('reader').hidden = !show;
  $('input').hidden = show;
  $('editBtn').hidden = !show;
}

function highlight() {
  for (const s of state.sentences) s.el.classList.remove('current');
  const cur = state.sentences[state.index];
  if (cur) {
    cur.el.classList.add('current');
    cur.el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}

/* ---------- playback ---------- */

function speakCurrent() {
  const token = ++state.token;
  synth.cancel();
  const sentence = state.sentences[state.index];
  if (!sentence) return finish();

  highlight();
  const u = new SpeechSynthesisUtterance(sentence.text);
  u.rate = state.speed;
  const voice = voices.find((v) => v.name === state.voiceName);
  if (voice) { u.voice = voice; u.lang = voice.lang; }
  u.onend = () => {
    if (token !== state.token || !state.playing) return;
    state.index++;
    speakCurrent();
  };
  u.onerror = (e) => {
    if (token !== state.token || e.error === 'interrupted' || e.error === 'canceled') return;
    state.index++;
    speakCurrent();
  };
  synth.speak(u);
}

function start(source) {
  const text = source === 'summary' ? $('summary').textContent : $('input').value;
  if (!text.trim()) return;
  if (state.source !== source || !state.sentences.length) {
    state.source = source;
    state.index = 0;
  }
  $('sourceLabel').textContent = source === 'summary' ? 'Reading: summary' : 'Your text';
  buildReader(text);
  showReader(true);
  if (state.index >= state.sentences.length) state.index = 0;
  state.playing = true;
  updatePlayButton();
  speakCurrent();
}

// Pause stops after cancelling the current sentence; resume restarts that sentence.
// This is more reliable with Windows voices than speechSynthesis.pause().
function pause() {
  state.playing = false;
  state.token++;
  synth.cancel();
  updatePlayButton();
}

function stop() {
  pause();
  state.index = 0;
  state.sentences = [];
  showReader(false);
  $('sourceLabel').textContent = 'Your text';
}

function finish() {
  state.playing = false;
  state.index = 0;
  for (const s of state.sentences) s.el.classList.remove('current');
  updatePlayButton();
}

function jumpTo(i) {
  state.index = i;
  state.playing = true;
  updatePlayButton();
  speakCurrent();
}

function togglePlay() {
  if (state.playing) pause();
  else if (state.sentences.length && !$('reader').hidden) {
    state.playing = true;
    updatePlayButton();
    speakCurrent();
  } else start('text');
}

function updatePlayButton() {
  $('playBtn').textContent = state.playing ? '❚❚ Pause' : '▶ Play';
}

$('playBtn').addEventListener('click', togglePlay);
$('stopBtn').addEventListener('click', stop);
$('editBtn').addEventListener('click', stop);
$('clearBtn').addEventListener('click', () => {
  stop();
  $('input').value = '';
  updateCount();
  $('input').focus();
});

/* ---------- keyboard ---------- */

document.addEventListener('keydown', (e) => {
  const typing = e.target === $('input') && !$('input').hidden;
  if (typing || e.target.tagName === 'SELECT') return;
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
  else if (e.key === '>' || e.key === '.') stepSpeed(1);
  else if (e.key === '<' || e.key === ',') stepSpeed(-1);
  else if (e.key === 'ArrowRight' && state.sentences.length) jumpTo(Math.min(state.index + 1, state.sentences.length - 1));
  else if (e.key === 'ArrowLeft' && state.sentences.length) jumpTo(Math.max(state.index - 1, 0));
  else if (e.key === 'Escape') stop();
});

/* ---------- font size ---------- */

function applyFont() {
  document.documentElement.style.setProperty('--font-size', state.fontSize + 'px');
  store.set('fontSize', state.fontSize);
}
$('fontUp').addEventListener('click', () => { state.fontSize = Math.min(36, state.fontSize + 2); applyFont(); });
$('fontDown').addEventListener('click', () => { state.fontSize = Math.max(14, state.fontSize - 2); applyFont(); });
applyFont();

/* ---------- word count ---------- */

function updateCount() {
  const words = $('input').value.trim().split(/\s+/).filter(Boolean).length;
  $('countLabel').textContent = words ? `${words.toLocaleString()} words` : '';
}
$('input').addEventListener('input', updateCount);

/* ---------- summary: Online (Groq) or Offline (local model) ---------- */

let settings = { mode: 'online', hasKey: false, modelReady: false };
let editingKey = false;

function renderSettings() {
  const { mode, hasKey, modelReady } = settings;
  $('modeOnline').classList.toggle('active', mode === 'online');
  $('modeOffline').classList.toggle('active', mode === 'offline');

  const online = mode === 'online';
  $('keySetup').hidden = !online || (hasKey && !editingKey);
  $('keySaved').hidden = !online || !hasKey || editingKey;
  $('modelSetup').hidden = online || modelReady;

  $('modeHint').textContent = online
    ? (modelReady
        ? 'Fast. If there is no internet, it switches to the offline model automatically.'
        : 'Fast. Tip: download the offline model too, so summaries still work without internet.')
    : 'Private and works without internet. Slower on this PC (a minute or two).';

  const canRun = online ? hasKey || modelReady : modelReady;
  $('summarizeBtn').hidden = !canRun;
}

async function refreshSettings(next) {
  settings = next || (await api.getSettings());
  renderSettings();
}

for (const b of document.querySelectorAll('.mode button')) {
  b.addEventListener('click', async () => refreshSettings(await api.setMode(b.dataset.mode)));
}

$('keySave').addEventListener('click', async () => {
  const key = $('keyInput').value.trim();
  if (!key) return;
  editingKey = false;
  $('keyInput').value = '';
  await refreshSettings(await api.setKey(key));
});
$('keyInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('keySave').click(); });
$('keyChange').addEventListener('click', () => {
  editingKey = true;
  renderSettings();
  $('keyInput').focus();
});

const gb = (n) => (n / 1024 ** 3).toFixed(2) + ' GB';

$('downloadBtn').addEventListener('click', async () => {
  $('downloadBtn').disabled = $('chooseBtn').disabled = true;
  $('progressWrap').hidden = false;
  $('progressText').textContent = 'Starting download…';
  try {
    await refreshSettings(await api.downloadModel());
    $('progressText').textContent = 'Done.';
  } catch (err) {
    $('progressText').textContent = 'Download failed: ' + cleanError(err) + '. Check your internet and try again.';
  } finally {
    $('downloadBtn').disabled = $('chooseBtn').disabled = false;
  }
});

api.onDownloadProgress(({ downloaded, total }) => {
  const pct = total ? (downloaded / total) * 100 : 0;
  $('progressBar').style.width = pct.toFixed(1) + '%';
  $('progressText').textContent = `${gb(downloaded)} of ${gb(total)} (${pct.toFixed(0)}%)`;
});

$('chooseBtn').addEventListener('click', async () => {
  const next = await api.chooseModel();
  if (next) await refreshSettings(next);
});

$('summarizeBtn').addEventListener('click', async () => {
  const text = $('input').value.trim();
  if (!text) { $('summaryStatus').textContent = 'Paste some text first.'; return; }
  $('summarizeBtn').disabled = true;
  $('readSummaryBtn').disabled = true;
  $('summary').textContent = '';
  $('engineLabel').textContent = '';
  const t0 = Date.now();
  summarizing = true;
  try {
    const result = await api.summarize(text);
    summarizing = false;
    $('summary').textContent = result.trim();
    $('summaryStatus').textContent = '';
    $('engineLabel').textContent += ` · ${Math.round((Date.now() - t0) / 1000)}s`;
    $('readSummaryBtn').disabled = false;
  } catch (err) {
    $('summaryStatus').textContent = 'Could not summarize: ' + cleanError(err);
  } finally {
    summarizing = false;
    $('summarizeBtn').disabled = false;
  }
});

// Streamed text can arrive just after the final result; ignore it then.
let summarizing = false;
api.onSummaryStatus((s) => { if (summarizing) $('summaryStatus').textContent = s; });
api.onSummaryEngine((e) => {
  const [engine, reason] = e.split(/:(.*)/);
  $('engineLabel').textContent =
    engine === 'online' ? 'Summarized online by Groq'
    : reason ? `Summarized offline on this PC (online unavailable: ${reason})`
    : 'Summarized offline on this PC';
});
api.onSummaryReset(() => { $('summary').textContent = ''; });
api.onSummaryChunk((t) => {
  if (!summarizing) return;
  if (!/Writing/.test($('summaryStatus').textContent)) $('summaryStatus').textContent = 'Writing summary…';
  $('summary').textContent += t;
});

$('readSummaryBtn').addEventListener('click', () => {
  pause();
  state.sentences = [];
  start('summary');
});

function cleanError(err) {
  return String(err?.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

updateCount();
refreshSettings();
