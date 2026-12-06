// The one place the app calls an AI model (PLAN.md: swap the provider here).
const MODEL = 'gemini-3.5-flash-lite'; // free tier, image input, the fastest 3.5 model

export type AiPart = { type: 'text'; text: string } | { type: 'image'; data: string; mime_type: string };

type Part = { type?: string; text?: string };
type Interaction = { status?: string; steps?: { type?: string; content?: Part[] }[]; outputs?: Part[]; errors?: { code?: string; message?: string }[]; error?: { code?: string | number; message?: string } };

/** Sends text/image parts to Gemini (Interactions API) and returns the JSON answer shaped by `schema`. Throws a readable error. */
export async function askGemini<T>(apiKey: string, input: AiPart[], schema: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json', 'Api-Revision': '2026-05-20' },
      body: JSON.stringify({
        model: MODEL,
        input,
        response_format: { type: 'text', mime_type: 'application/json', schema },
        generation_config: { thinking_level: 'minimal' },
        store: false, // nothing kept server-side between requests
      }),
    });
  } catch {
    throw new Error('No connection. Check your internet and try again.');
  }
  const raw = await res.json().catch(() => ({}));
  const body = (Array.isArray(raw) ? raw[0] : raw) as Interaction; // Google's gateway errors come wrapped in an array
  if (!res.ok) {
    const code = String(body.error?.code ?? '');
    if (res.status === 401 || res.status === 403 || code === 'authentication' || JSON.stringify(body).includes('API_KEY_INVALID'))
      throw new Error('Gemini didn’t accept the AI key. Check it under Food → ··· → AI photo key.');
    if (res.status === 429) throw new Error('The free Gemini quota is used up for now. Try again in a minute, or tomorrow.');
    throw new Error(body.error?.message ?? `Gemini error ${res.status}.`);
  }
  if (body.errors?.length) throw new Error(body.errors[0].message ?? 'Gemini couldn’t answer. Try again.');
  // text lives in steps[type=model_output].content[type=text]; one docs example reads outputs[] instead, so accept both
  const parts = [...(body.steps ?? []).filter((s) => s.type === 'model_output').flatMap((s) => s.content ?? []), ...(body.outputs ?? [])];
  const text = parts
    .filter((p) => p.type === 'text' && p.text)
    .map((p) => p.text)
    .join('');
  if (!text) throw new Error(body.status === 'incomplete' ? 'The answer was cut short. Try again.' : 'No answer came back. Try again.');
  return JSON.parse(text) as T;
}
