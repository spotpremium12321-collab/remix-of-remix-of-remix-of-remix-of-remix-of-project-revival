// Ported from the original NoteIQ api/study.js. Prompts, schemas and repair logic are unchanged;
// the model call now goes through the Lovable AI Gateway instead of a Google API key.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { z } from "zod";
import { streamChatCompletion } from "@lovable.dev/ai-gateway";

export type Spec = { schema: z.ZodType; prompt: string; repair?: (o: any) => unknown; strict?: z.ZodType };

// ---- Exact schemas the NoteIQ front-end validates against ----
const ICONS = [
  'Language of the Discipline', 'Details', 'Patterns', 'Unanswered Questions',
  'Rules', 'Ethics', 'Trends', 'Big Idea', 'Over Time', 'Multiple Perspectives',
  'Across Disciplines',
] as const;
const S = z.string().min(1);

const detectSchema = z.object({
  subject: z.string(),
  topic: z.string(),
  questions: z.array(S),
  sticking: z.array(S).length(3),
  readable: z.boolean(),
});
const photoMarkupSchema = z.object({
  question: S,
  sections: z.array(z.object({
    heading: S, body: S, icon: z.enum(ICONS), interaction: S,
    page: z.number().int().min(1),
    x: z.number().min(0).max(90), y: z.number().min(0).max(90),
    w: z.number().min(5).max(100), h: z.number().min(3).max(80),
    added: z.boolean(),
  })).length(3),
  comments: z.array(z.object({ label: S, text: S, color: z.enum(["blue", "green", "orange", "pink"]) })).length(4),
  summary: z.array(S).length(5),
});
const focusNoteSchema = z.object({
  question: S,
  highLevelQuestions: z.array(S).length(3),
  sections: z.array(z.object({
    heading: S, body: S, icon: z.enum(ICONS), interaction: S,
    page: z.number().int().min(1),
    x: z.number().min(0).max(90), y: z.number().min(0).max(90),
    w: z.number().min(5).max(100), h: z.number().min(3).max(80),
    added: z.boolean(),
  })).length(5).refine((sections) => new Set(sections.map((section) => section.icon)).size === 5, {
    message: "Focus Notes require five different Depth & Complexity icons.",
  }),
  comments: z.array(z.object({ label: S, text: S, color: z.enum(["blue", "green", "orange", "pink"]) })).length(5),
  summary: z.array(S).length(5),
  application: S,
});
// Loose copy: models sometimes return pixel coordinates instead of percentages,
// so we validate loosely here, repair the geometry, then strict-validate.
const photoMarkupLooseSchema = z.object({
  question: S,
  sections: z.array(z.object({
    heading: S, body: S, icon: z.enum(ICONS), interaction: S,
    page: z.number(), x: z.number(), y: z.number(), w: z.number(), h: z.number(),
    added: z.boolean(),
  })).length(3),
  comments: z.array(z.object({ label: S, text: S, color: z.enum(["blue", "green", "orange", "pink"]) })).length(4),
  summary: z.array(S),
});

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export function repairPhotoMarkup(o: any) {
  const compact = (value: unknown, max: number) => {
    const text = String(value || '').trim();
    if (text.length <= max) return text;
    const cut = text.slice(0, max);
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
    return (end > max * 0.58 ? cut.slice(0, end + 1) : cut.slice(0, Math.max(1, cut.lastIndexOf(' ')))).trim() + '…';
  };
  const fix = (value: unknown, lo: number, hi: number) => {
    let n = Number(value);
    if (!Number.isFinite(n)) n = lo;
    if (n > hi && n / 10 <= hi) n /= 10;
    return clamp(n, lo, hi);
  };
  const sections = (o.sections || []).map((section: any) => ({
    heading: compact(section.heading, 56), body: compact(section.body, 2400),
    icon: section.icon, interaction: compact(section.interaction, 180),
    page: Math.max(1, Math.round(Number(section.page) || 1)),
    x: fix(section.x, 0, 90), y: fix(section.y, 0, 90),
    w: fix(section.w, 5, 100), h: fix(section.h, 3, 80),
    added: section.added === true,
  }));
  const labels = ['Big Idea', 'Patterns', 'Unanswered Questions', 'Rules'];
  const colors = ['blue', 'green', 'orange', 'pink'];
  const comments = (o.comments || []).slice(0, 4).map((comment: any, index: number) => ({
    label: compact(comment.label || labels[index], 32),
    text: compact(comment.text || sections[index % sections.length]?.interaction || 'Review this area of the source notes.', 240),
    color: colors.includes(comment.color) ? comment.color : colors[index],
  }));
  while (comments.length < 4) {
    const index = comments.length;
    comments.push({ label: labels[index], text: compact(sections[index % sections.length]?.interaction || 'Review this area of the source notes.', 240), color: colors[index] });
  }
  let summary: string[] = (o.summary || []).filter(Boolean).join(' ').replace(/<[^>]*>/g, ' ')
    .split(/(?<=[.!?])\s+/).map((line: string) => compact(line, 280)).filter(Boolean);
  summary = summary.filter((line, index) => summary.findIndex((other) => other.toLowerCase().replace(/[^a-z0-9]/g, '') === line.toLowerCase().replace(/[^a-z0-9]/g, '')) === index).slice(0, 5);
  const fill = [
    `The ${sections[0]?.heading || 'first section'} records an important idea from the source notes.`,
    `The ${sections[1]?.heading || 'next section'} adds a related detail.`,
    `The ${sections[2]?.heading || 'final section'} connects another example from the page.`,
    'I can use these notes to explain the topic more clearly.',
  ];
  let index = 0;
  while (summary.length < 5) {
    const sentence = fill[index++ % fill.length] ?? '';
    if (!summary.includes(sentence)) summary.push(sentence);
  }
  return { question: compact(o.question, 180), sections, comments, summary };
}

const studySchema = z.object({
  items: z.array(z.object({ question: S, answer: S, hint: S })).length(5),
});
const rewriteSchema = z.object({ text: S });

const SYSTEM = [
  "You are NoteIQ's study assistant for a high-school AVID student.",
  'Base everything ONLY on the provided photos of the student\'s notes.',
  'Never guess unreadable handwriting — write [unclear] instead.',
  'Label any useful information added beyond the photos as added=true.',
  'Format math and science correctly (fractions, exponents, roots, subscripts, arrows) and double-check calculations.',
  'Use clear, student-level wording. Never invent the student\'s name, class, or period.',
  'Return only the JSON object described by the schema.',
].join(' ');

export function buildRequest(action: unknown, data: unknown): Spec | null {
  const d = (data && typeof data === "object" ? data : {}) as any;
  switch (action) {
    case 'detect':
      return {
        schema: detectSchema,
        prompt: `These are photos of a student's class notes. The student's classes are: ${JSON.stringify(d.classes || [])}. `
          + 'Identify the subject (use the matching class name when it fits), the topic, the short questions visible in the notes (questions), '
          + 'and exactly 3 possible sticking points (sticking) a student might have. Set readable=false if the notes are too blurry or dark to read. '
          + 'Base everything only on what is visible.',
      };
    case 'photo-markup':
      return {
        schema: photoMarkupLooseSchema,
        repair: repairPhotoMarkup,
        strict: photoMarkupSchema,
        prompt: `Analyze the uploaded handwritten class notes for a Photo Markup document in class \"${d.subject}\", topic \"${d.topic}\". `
          + 'question: one concise question that captures the lesson. '
          + 'sections: exactly 3 useful visual anchor regions from the original pages. For each, provide a short heading, a concise student-friendly interaction/explanation, the page number, and a percentage bounding box that surrounds the relevant source writing. Pick a suitable classroom thinking icon. Preserve what is actually visible; use [unclear] rather than guessing. '
          + 'comments: exactly 4 brief observations or questions based only on the source. '
          + 'summary: exactly 5 short, distinct reflection sentences based on the notes. '
          + 'Do not create a Cornell page or a typed Focus Note; this mode annotates the original source pages. Use only the uploaded photos, never invent text. Return coordinates as percentages (x/y 0–90, w 5–100, h 3–80), and set added=true only for genuinely useful information beyond the photos.',
      };
    case 'focus-note':
      return {
        schema: focusNoteSchema,
        prompt: `Create a complete AVID Focus Note for class "${d.subject}", topic "${d.topic}", using only the uploaded photos. `
          + 'Follow all five phases of the AVID Focused Note-Taking Process so the result is ready for full points. '
          + 'TAKING NOTES: question is one essential question; sections contain accurate, organized notes with the important vocabulary, details and explanations from the source. Each section body must use 3–5 concise bullet points and cover all relevant visible detail without padding or inventing information. '
          + 'PROCESSING NOTES: each section interaction gives a specific revision action such as underlining, highlighting, circling, chunking, questioning, adding or deleting; comments identify important ideas and evaluate the notes. '
          + 'CONNECTING THINKING: highLevelQuestions contains exactly 3 higher-level questions; section interactions and comments make meaningful connections and identify gaps or confusion. '
          + 'SUMMARIZING AND REFLECTING ON LEARNING: summary contains exactly 5 complete sentences that synthesize the whole lesson and reflect on its meaning and importance. '
          + 'APPLYING LEARNING: application gives one specific, useful way to revisit or use these notes to demonstrate or apply what was learned. '
          + 'Use exactly 5 sections and exactly 5 different Depth & Complexity icons, choosing the five most relevant to this lesson. Every section must include substantive notes and a meaningful interaction. '
          + 'Give each section a relevant source page and percentage bounding box (x/y 0–90, w 5–100, h 3–80) around related writing when visible. '
          + 'Write exactly 5 margin comments, one per section. Use [unclear] for unreadable writing and set added=true only for useful information added beyond the photos. Do not create a TRF.',
      };
    case 'rewrite':
      return {
        schema: rewriteSchema,
        prompt: `Rewrite the following text. Instruction: "${d.instruction || 'Make simpler'}". Section: "${d.section || ''}". `
          + `Original text:\n${d.text || ''}\n\nReturn only the rewritten text in {text}. Keep the meaning, use student-level wording, `
          + 'preserve math formatting and any [unclear] markers.',
      };
    case 'study': {
      const type = d.type || 'Flashcards';
      const guidance = ({
        Flashcards: 'question = a term or prompt, answer = its definition or explanation, hint = a memory aid.',
        '5-question quiz': 'question = a quiz question, answer = the correct answer, hint = a helpful hint.',
        'Tutorial practice': 'question = a question a tutor or group might ask about the Point of Confusion, answer = a strong response, hint = a hint.',
        'Test study guide': 'Combine the notes into 5 review questions with answers and hints.',
      } as Record<string, string>)[type] || 'question, answer, and hint for each item.';
      return {
        schema: studySchema,
        prompt: `Create study material of type "${type}" from these saved notes: ${JSON.stringify(d.notes || [])}. `
          + `Return exactly 5 items. ${guidance} Base everything on the notes.`,
      };
    }
    default:
      return null;
  }
}


const MODEL = "google/gemini-3.8-flash";
const DAILY_LIMIT = 150;

// Approximate per-instance daily counter (no passcode; this protects the quota).
let counterDay = "";
let counter = 0;
export function withinLimit() {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== counterDay) { counterDay = today; counter = 0; }
  if (counter >= DAILY_LIMIT) return false;
  counter += 1;
  return true;
}

function imageParts(images: unknown) {
  return (Array.isArray(images) ? images : [])
    .filter((u): u is string => typeof u === "string" && u.startsWith("data:"))
    .slice(0, 8)
    .map((u) => ({ type: "image_url" as const, image_url: { url: u } }));
}

function extractJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const a = t.indexOf("{"); const b = t.lastIndexOf("}");
  return JSON.parse(a >= 0 && b > a ? t.slice(a, b + 1) : t);
}

export async function runSpec(spec: Spec, images: unknown) {
  const jsonSchema = z.toJSONSchema(spec.schema, { target: "draft-7" }) as Record<string, unknown>;
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let text = "";
    try {
      const stream = await streamChatCompletion({
        model: MODEL,
        temperature: 0.3,
        max_tokens: 8192,
        response_format: { type: "json_schema", json_schema: { name: "result", schema: jsonSchema } },
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: [{ type: "text", text: spec.prompt }, ...imageParts(images)] },
        ],
      });
      for await (const ev of stream as AsyncIterable<any>) {
        const piece = ev?.choices?.[0]?.delta?.content;
        if (typeof piece === "string") text += piece;
      }
    } catch (e) {
      // Network/gateway failures are not replayed automatically (generation may have run).
      throw e;
    }
    try {
      const object = spec.schema.parse(extractJson(text));
      const repaired = spec.repair ? spec.repair(object) : object;
      return spec.strict ? spec.strict.parse(repaired) : repaired;
    } catch (e) {
      lastErr = e; // invalid JSON/shape: ask again, like the original
    }
  }
  throw lastErr;
}
