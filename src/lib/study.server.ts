// Ported from the original NoteIQ api/study.js. Prompts, schemas and repair logic are unchanged;
// the model call now goes through the Lovable AI Gateway instead of a Google API key.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { z } from "zod";
import { streamChatCompletion } from "@lovable.dev/ai-gateway";

export type Spec = { schema: z.ZodType; prompt: string; repair?: (o: any) => unknown; strict?: z.ZodType };

// ---- Exact schemas the NoteIQ front-end validates against ----
const ICONS = [
  'Details', 'Patterns', 'Unanswered Questions', 'Rules', 'Trends', 'Big Idea',
] as const;
const S = z.string().min(1);
const noteProse = S.refine((text) => !/<\/?sub\b/i.test(text) && !/[δΔ]/.test(text), {
  message: 'Use plain note prose without subscript markup or delta symbols.',
});
const sentenceCount = (text: string) => (text.replace(/<[^>]+>/g, ' ').match(/[.!?](?:\s|$)/g) || []).length;
const highlightedProse = noteProse.refine((text) => (text.match(/<mark\b/gi) || []).length >= 2, {
  message: 'Highlight at least two important phrases in each lesson note.',
});
const lessonNoteProse = highlightedProse.refine((text) => sentenceCount(text) === 3, {
  message: 'Use exactly three sentences in each numbered lesson note.',
});
const focusBody = noteProse.refine((text) => {
  const bullets = text.match(/<li\b[^>]*>[\s\S]*?<\/li>/gi) || [];
  return bullets.length >= 3 && bullets.length <= 5
    && bullets.every((bullet) => (bullet.match(/<mark\b/gi) || []).length >= 2);
}, {
  message: 'Use three to five bullets with at least two highlighted phrases in every bullet.',
});
const iconExplanation = noteProse.refine((text) => sentenceCount(text) >= 1 && sentenceCount(text) <= 2, {
  message: 'Explain each icon in one or two sentences.',
});
const summarySchema = z.array(noteProse).length(5).refine(
  (lines) => /^I learned that\b/.test(lines[3] ?? '') && /^I also learned that\b/.test(lines[4] ?? ''),
  { message: 'End with I learned that and I also learned that reflection sentences.' },
);

const detectSchema = z.object({
  subject: z.string(),
  topic: z.string(),
  questions: z.array(S),
  sticking: z.array(S).length(3),
  readable: z.boolean(),
});
const photoMarkupSchema = z.object({
  question: noteProse,
  highLevelQuestions: z.array(noteProse).length(3),
  lessonNotes: z.array(z.object({ heading: S, body: lessonNoteProse })).length(4),
  sections: z.array(z.object({
    heading: S, body: S, icon: z.enum(ICONS), interaction: iconExplanation,
    page: z.number().int().min(1),
    x: z.number().min(0).max(90), y: z.number().min(0).max(90),
    w: z.number().min(5).max(100), h: z.number().min(3).max(80),
    added: z.boolean(),
  })).min(4).max(6).refine((sections) => new Set(sections.map((section) => section.icon)).size === sections.length),
  comments: z.array(z.object({ label: S, text: S, color: z.enum(["blue", "green", "orange", "pink"]) })).length(4),
  summary: summarySchema,
});
const focusNoteSchema = z.object({
  question: noteProse,
  highLevelQuestions: z.array(noteProse).length(3),
  sections: z.array(z.object({
    heading: S, body: focusBody, icon: z.enum(ICONS), interaction: iconExplanation,
    page: z.number().int().min(1),
    x: z.number().min(0).max(90), y: z.number().min(0).max(90),
    w: z.number().min(5).max(100), h: z.number().min(3).max(80),
    added: z.boolean(),
  })).min(4).max(6).refine((sections) => new Set(sections.map((section) => section.icon)).size === sections.length, {
    message: "Focus Notes require four to six different allowed icons.",
  }),
  comments: z.array(z.object({ label: S, text: S, color: z.enum(["blue", "green", "orange", "pink"]) })).length(5),
  summary: summarySchema,
});
// Loose copy: models sometimes return pixel coordinates instead of percentages,
// so we validate loosely here, repair the geometry, then strict-validate.
const photoMarkupLooseSchema = z.object({
  question: noteProse,
  highLevelQuestions: z.array(noteProse).length(3),
  lessonNotes: z.array(z.object({ heading: S, body: lessonNoteProse })).length(4),
  sections: z.array(z.object({
    heading: S, body: S, icon: z.enum(ICONS), interaction: iconExplanation,
    page: z.number(), x: z.number(), y: z.number(), w: z.number(), h: z.number(),
    added: z.boolean(),
  })).min(4).max(6).refine((sections) => new Set(sections.map((section) => section.icon)).size === sections.length),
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
  if (!/^I learned that\b/.test(summary[3] ?? '')) summary[3] = `I learned that ${(summary[3] || 'the lesson connected its main ideas.').replace(/^I (?:learned|can)\b[,:]?\s*/i, '')}`;
  if (!/^I also learned that\b/.test(summary[4] ?? '')) summary[4] = `I also learned that ${(summary[4] || 'the details support the main idea.').replace(/^I (?:also )?(?:learned|can)\b[,:]?\s*/i, '')}`;
  return { question: compact(o.question, 180), sections, comments, summary,
    highLevelQuestions: o.highLevelQuestions,
    lessonNotes: o.lessonNotes.map((part: any) => ({ heading: compact(part.heading, 56), body: compact(part.body, 2400) })),
  };
}

const trfSchema = z.object({
  topic: S.refine((text) => text.trim().split(/\s+/).length <= 2, "Use a one- or two-word topic."),
  initial: S.refine((text) => !/\[unclear\]/i.test(text), 'Always provide a lesson-grounded initial question.'),
  source: S.endsWith(" note"),
  question: S,
  vocabulary: z.array(S).length(2),
  // Gemini supports homogeneous arrays, not JSON Schema tuple-style items arrays.
  know: z.array(S).length(2).refine(
    (lines) => /^I know\b/.test(lines[0] ?? '') && /^I also know that\b/.test(lines[1] ?? ''),
    'Use the requested I know / I also know that prefixes.',
  ),
  steps: z.array(z.object({
    work: S.refine((text) => !/\[unclear\]/i.test(text), 'Provide reviewable work rather than an unclear marker.'),
    description: S.refine((text) => {
      const words = text.trim().split(/\s+/).length;
      return words >= 2 && words <= 5;
    }, 'Use two to five words per step.'),
  })).length(3),
  confusion: S,
  tutorial: S,
});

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
          + 'Identify the subject (use the matching class name when it fits), the topic, the short questions visible in the notes (questions), ordered from easiest to most difficult, '
          + 'and exactly 3 possible sticking points (sticking) a student might have. Set readable=false if the notes are too blurry or dark to read. '
          + 'Base everything only on what is visible.',
      };
    case 'photo-markup':
      return {
        schema: photoMarkupLooseSchema,
        repair: repairPhotoMarkup,
        strict: photoMarkupSchema,
        prompt: `Create a Photo Focus Note from the uploaded notes for class "${d.subject}", topic "${d.topic}". `
          + 'question: a concise essential question. For a gas production lab using vinegar and tablets, use exactly: How is the volume of gas produced in a vinegar and tablet reaction systematically tested and measured? '
          + 'sections: 4–6 distinct icons chosen only from Details, Big Idea, Patterns, Unanswered Questions, Rules and Trends; use five whenever the lesson supports five. Each interaction is 1–2 sentences explaining what that icon reveals about the lesson content, never WHERE it appears in the pictures. These are numbered icon explanations, separate from lessonNotes. '
          + 'lessonNotes: exactly 4 different important lesson parts. Each has a short heading and a body of exactly 3 sentences explaining what was taught and learned, with at least 2 important phrases wrapped in <mark data-color="yellow|green|blue|pink|orange|purple">...</mark>. The interface numbers these 1–4 under Notes and places Icons below them. '
          + 'highLevelQuestions: exactly 3 higher-level questions. comments: 4 brief source-grounded observations. summary: exactly 5 distinct sentences; sentences 1–3 summarize the lesson, sentence 4 starts exactly "I learned that", and sentence 5 starts exactly "I also learned that". '
          + 'Use plain prose without subscript markup or Greek/special math symbols: write Ea rather than E with a subscript, and spell out or omit delta rather than using δ. Use only visible content; write [unclear] rather than guessing unreadable source text. Keep valid percentage coordinates for compatibility, but no outlines will be displayed. Set added=true for added information.',
      };
    case 'focus-note':
      return {
        schema: focusNoteSchema,
        prompt: `Create a Focus Note for class "${d.subject}", topic "${d.topic}", based only on the uploaded photos. `
          + 'question: one essential question. For a gas production lab using vinegar and tablets, use exactly: How is the volume of gas produced in a vinegar and tablet reaction systematically tested and measured? '
          + 'sections: 4–6 sections using distinct icons chosen ONLY from Details, Big Idea, Patterns, Unanswered Questions, Rules and Trends; use five whenever the lesson supports five. Include a short content heading and 3–5 concise bullet points of accurate lesson notes in body using <ul><li>...</li></ul>. Highlight 2–3 important terms or claims in EVERY bullet with <mark data-color="yellow|blue|green|pink|orange|purple">...</mark>, using a different main color per section in order yellow, blue, green, pink, orange, purple. Do not highlight whole paragraphs. '
          + 'interaction: 1–2 sentences explaining what the icon reveals about the lesson content, never a photo location or revision instruction. Use the canonical icon name in the interface, with Big Idea displayed as Big Ideas. comments: exactly 5 concise explanations; interaction is used for any remaining section. '
          + 'highLevelQuestions: exactly 3 thoughtful higher-level questions. summary: exactly 5 concise sentences; sentences 1–3 synthesize the lesson, sentence 4 starts exactly "I learned that", and sentence 5 starts exactly "I also learned that". Do NOT include connection/revision space, an applying-learning activity, or those phase headings. The interface places Source pictures after all notes, then HLQ, then Summary. '
          + 'Use plain prose without subscript markup or Greek/special math symbols: write Ea rather than E with a subscript, and spell out or omit delta rather than using δ. Include source page and valid percentage coordinates for compatibility. Do not invent facts, personal details, measurements or results. Use [unclear] for unreadable source text and added=true for added information.',
      };
    case 'trf':
      return {
        schema: trfSchema,
        prompt: `Prepare an editable TRF STUDY DRAFT for class "${d.subject}", topic "${d.topic}" from the uploaded photos. `
          + `Visible questions: ${JSON.stringify(d.questions || [])}. Student's selected initial question: ${d.initial || ''}. Student's stated confusion: ${d.stuck || ''}. `
          + 'topic: exactly one or two words (e.g. Optimization). initial: ALWAYS provide a usable question. Choose the easiest equation/calculation question actually present in the source, favoring simple math work such as mole-to-mole conversions for AP Chemistry, unless the student selected another question. If no calculation problem is present use the easiest visible question. If there is no visible question, create the easiest lesson-grounded study question from the topic and visible concepts; never write [unclear] for initial and never invent numerical givens. source: the exact class name followed by " note". question: retain a short internal lesson description for compatibility; no EQ is displayed. '
          + 'vocabulary: exactly two strings, each a relevant academic word followed by its definition. know: exactly two factual statements, first starting "I know", second "I also know that". Use plain-language sentences for know, vocabulary, and descriptions; keep LaTeX equations only in steps.work. These are suggested statements for student review, not claims of personal participation. '
          + 'steps: exactly three corresponding work/description pairs. For math/chemistry show correctly solved equations in work, with proper LaTeX inside $...$ for fractions, exponents, subscripts and units, never computer-style raw syntax. For conceptual lessons give concrete reasoning or a diagram description grounded in the notes. Never use [unclear] as work. Each description is exactly 2–5 words, such as "Write area function" or "Differentiate both sides". Double-check calculations; never invent numerical givens. '
          + 'confusion: preserve the student\'s stated confusion if provided; otherwise suggest a gap to REVIEW, not an invented personal experience. Do not prefix confusion with a question mark. tutorial: a question based on that confusion, different from the initial question, with no EQ label. The interface adds one ! arrow anchored to the work, labels the left column Work: and the right column Steps:, and does not display an EQ or question-mark markers. '
          + 'Do not assign scores, check tutorial participation boxes, claim a tutorial happened, or imitate handwriting. Use [unclear] when missing evidence prevents completion.',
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
