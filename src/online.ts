import { streamText } from 'ai';
import { createGroq } from '@ai-sdk/groq';
import { SYSTEM_PROMPT, finalPrompt, cleanSummary } from './summarizer.js';

// Same model the rest of ai-journey uses. Large context, so no chunking needed.
const GROQ_MODEL = 'openai/gpt-oss-120b';

export async function summarizeOnline(
  apiKey: string,
  text: string,
  onChunk: (t: string) => void,
): Promise<string> {
  const groq = createGroq({ apiKey });
  let error: unknown;
  const result = streamText({
    model: groq(GROQ_MODEL),
    system: SYSTEM_PROMPT,
    prompt: finalPrompt(text),
    maxRetries: 1,
    abortSignal: AbortSignal.timeout(90_000),
    onError: ({ error: e }) => { error = e; },
  });

  let out = '';
  for await (const part of result.textStream) {
    out += part;
    onChunk(part);
  }
  if (error) throw error;
  if (!out.trim()) throw new Error('Groq returned an empty summary');
  return cleanSummary(out);
}
