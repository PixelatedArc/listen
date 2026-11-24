import { existsSync } from 'node:fs';
import path from 'node:path';
import {
  getLlama,
  createModelDownloader,
  LlamaChatSession,
  type Llama,
  type LlamaModel,
  type LlamaContext,
} from 'node-llama-cpp';

// Small instruct model that runs fine on a normal laptop CPU (~2 GB).
export const MODEL_FILE = 'Llama-3.2-3B-Instruct-Q4_K_M.gguf';
const MODEL_URL =
  'https://huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF/resolve/main/' + MODEL_FILE;

const CONTEXT_SIZE = 8192;
const CHUNK_CHARS = 9000; // ~2.2k tokens per chunk, leaves room for the answer

export const SYSTEM_PROMPT =
  'You summarize study material so it can be listened to. ' +
  'Write plain sentences only: no markdown, no asterisks, no tables, no headings. ' +
  'Be accurate and only use information from the text.';

export type Progress = (p: { downloaded: number; total: number }) => void;

export class Summarizer {
  private llama?: Llama;
  private model?: LlamaModel;
  private context?: LlamaContext;
  private loadedPath?: string;

  constructor(private modelsDir: string) {}

  defaultModelPath() {
    return path.join(this.modelsDir, MODEL_FILE);
  }

  async download(onProgress: Progress): Promise<string> {
    const downloader = await createModelDownloader({
      modelUri: MODEL_URL,
      dirPath: this.modelsDir,
      fileName: MODEL_FILE,
      onProgress: (s) => onProgress({ downloaded: s.downloadedSize, total: s.totalSize }),
    });
    return downloader.download();
  }

  private loading?: Promise<void>;

  /** Loads the model in the background so the first summary starts faster. */
  warm(modelPath: string) {
    if (existsSync(modelPath)) this.load(modelPath).catch(() => {});
  }

  private load(modelPath: string): Promise<void> {
    if (this.loadedPath === modelPath && this.context) return Promise.resolve();
    this.loading ??= this.doLoad(modelPath).finally(() => (this.loading = undefined));
    return this.loading;
  }

  private async doLoad(modelPath: string) {
    await this.release();
    if (!existsSync(modelPath)) throw new Error('Model file not found: ' + modelPath);
    this.llama ??= await pickBackend();
    this.model = await this.llama.loadModel({ modelPath });
    this.context = await this.model.createContext({ contextSize: CONTEXT_SIZE });
    this.loadedPath = modelPath;
  }

  async unload() {
    if (this.loading) await this.loading.catch(() => {});
    await this.release();
  }

  private async release() {
    await this.context?.dispose();
    await this.model?.dispose();
    this.context = undefined;
    this.model = undefined;
    this.loadedPath = undefined;
  }

  /** Summarizes text. Long text is summarized in parts, then the parts are combined. */
  async summarize(
    modelPath: string,
    text: string,
    onChunk: (t: string) => void,
    onStatus: (s: string) => void,
  ): Promise<string> {
    onStatus('Loading model…');
    await this.load(modelPath);

    const sequence = this.context!.getSequence();
    const session = new LlamaChatSession({ contextSequence: sequence, systemPrompt: SYSTEM_PROMPT });
    try {
      const chunks = splitIntoChunks(text, CHUNK_CHARS);

      if (chunks.length === 1) {
        onStatus('Summarizing…');
        return cleanSummary(
          await session.prompt(finalPrompt(chunks[0]), { onTextChunk: onChunk, maxTokens: 900 }),
        );
      }

      const partials: string[] = [];
      for (let i = 0; i < chunks.length; i++) {
        onStatus(`Reading part ${i + 1} of ${chunks.length}…`);
        session.resetChatHistory();
        partials.push(
          await session.prompt(
            'Summarize this part of a longer text in 4 to 6 sentences, keeping key facts, terms and numbers.\n\n<text>\n' +
              chunks[i] +
              '\n</text>',
            { maxTokens: 400 },
          ),
        );
      }

      onStatus('Combining…');
      session.resetChatHistory();
      return cleanSummary(
        await session.prompt(
          finalPrompt(partials.map((p, i) => `Part ${i + 1}: ${p}`).join('\n\n'), true),
          { onTextChunk: onChunk, maxTokens: 900 },
        ),
      );
    } finally {
      session.dispose({ disposeSequence: true });
    }
  }
}

/**
 * Uses the GPU only when it is a real graphics card. Built-in Intel graphics
 * share system RAM and measured ~1.6x slower than the CPU on an i7-7500U.
 */
async function pickBackend(): Promise<Llama> {
  const auto = await getLlama();
  if (auto.gpu === false) return auto;
  const names = await auto.getGpuDeviceNames();
  const integratedOnly = names.length > 0 && names.every((n) => /intel/i.test(n) && !/arc/i.test(n));
  if (!integratedOnly) return auto;
  await auto.dispose();
  return getLlama({ gpu: false });
}

/** Removes filler like "Here is a summary of the text:" and markdown symbols. */
export function cleanSummary(s: string) {
  return s
    .trim()
    .replace(/^(here('s| is)|below is)[^\n]*summary[^\n]*:\s*/i, '')
    .replace(/\*\*|__|^#+\s*/gm, '')
    .replace(/^\s*[*•]\s+/gm, '- ')
    .trim();
}

export function finalPrompt(body: string, fromParts = false) {
  return (
    (fromParts
      ? 'Below are summaries of consecutive parts of one text. Write one summary of the whole text.\n'
      : 'Summarize the text below.\n') +
    'Start with a two or three sentence overview. Then give the key points, one per line, each starting with "- ".\n\n<text>\n' +
    body +
    '\n</text>'
  );
}

function splitIntoChunks(text: string, max: number): string[] {
  const paragraphs = text.split(/\n\s*\n/);
  const chunks: string[] = [];
  let current = '';
  const push = () => {
    if (current.trim()) chunks.push(current.trim());
    current = '';
  };
  for (const para of paragraphs) {
    if (para.length > max) {
      push();
      // Very long paragraph: split on sentence ends.
      for (const sentence of para.match(/[^.!?]+[.!?]*\s*/g) ?? [para]) {
        if (current.length + sentence.length > max) push();
        current += sentence;
      }
      push();
    } else {
      if (current.length + para.length > max) push();
      current += para + '\n\n';
    }
  }
  push();
  return chunks.length ? chunks : [text];
}
