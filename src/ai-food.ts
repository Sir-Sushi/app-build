import { askGemini } from '@/ai';

export type Estimate = { name: string; grams: number; kcal: number; protein: number; carbs: number; fat: number };

const SCHEMA = {
  type: 'object',
  required: ['items', 'note'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        required: ['name', 'grams', 'kcal', 'protein', 'carbs', 'fat'],
        properties: {
          name: { type: 'string' },
          grams: { type: 'number' },
          kcal: { type: 'number' },
          protein: { type: 'number' },
          carbs: { type: 'number' },
          fat: { type: 'number' },
        },
      },
    },
    note: { type: 'string' },
  },
};

const PROMPT = `This is a photo of food someone is about to eat. List each distinct food you can see with your best estimate of its portion in grams and the energy (kcal) and macros (protein, carbs, fat in grams) for that portion. Use plate, cutlery and packaging for scale. Name foods plainly as they'd appear in a food diary ("Grilled chicken breast", "White rice"). If no food is visible, return an empty list. In "note", say in one short sentence what was hardest to judge (hidden oil, sauce, portion depth), or leave it empty.`;

/** Asks Gemini to identify the foods in a photo and estimate each portion's nutrition. Throws a readable error. */
export async function estimateFromPhoto(apiKey: string, jpegBase64: string): Promise<{ items: Estimate[]; note: string }> {
  const out = await askGemini<{ items: Estimate[]; note: string }>(
    apiKey,
    [
      { type: 'text', text: PROMPT },
      { type: 'image', data: jpegBase64, mime_type: 'image/jpeg' },
    ],
    SCHEMA,
  );
  return { items: (out.items ?? []).filter((i) => i.kcal >= 0 && i.grams > 0), note: out.note ?? '' };
}
