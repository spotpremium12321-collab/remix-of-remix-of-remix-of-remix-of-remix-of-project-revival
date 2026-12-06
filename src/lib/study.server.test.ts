import { describe, expect, it } from "vitest";
import { z } from "zod";
import { buildRequest } from "./study.server";

const section = (icon: string) => ({
  heading: "Key idea",
  body: "Accurate notes from the source page.",
  icon,
  interaction: "Underline the main claim and connect it to the example.",
  page: 1,
  x: 10,
  y: 10,
  w: 50,
  h: 20,
  added: false,
});

const icons = ["Big Idea", "Details", "Patterns", "Unanswered Questions", "Multiple Perspectives"];
const validFocusNote = {
  question: "How did these events shape later developments?",
  highLevelQuestions: ["Why did this change?", "What patterns emerged?", "How might another group respond?"],
  sections: icons.map(section),
  comments: icons.map((label) => ({ label, text: "Connect this detail to the essential question.", color: "blue" })),
  summary: ["One.", "Two.", "Three.", "Four.", "Five."],
  application: "Use the notes to write an evidence-based response and explain it to a partner.",
};

describe("Focus Note generation rules", () => {
  it("requires exactly five Depth & Complexity icon sections", () => {
    const spec = buildRequest("focus-note", { subject: "History", topic: "Reconstruction" });
    expect(spec).not.toBeNull();
    if (!spec) throw new Error("Missing Focus Note specification");
    expect(spec.schema.safeParse(validFocusNote).success).toBe(true);
    expect(spec.schema.safeParse({ ...validFocusNote, sections: validFocusNote.sections.slice(0, 4) }).success).toBe(false);
    expect(spec.schema.safeParse({ ...validFocusNote, sections: [...validFocusNote.sections, section("Ethics")] }).success).toBe(false);
  });

  it("rejects repeated icons instead of counting them as different thinking tools", () => {
    const spec = buildRequest("focus-note", {});
    if (!spec) throw new Error("Missing Focus Note specification");
    const sections = validFocusNote.sections.map((item, index) => ({ ...item, icon: index === 1 ? "Big Idea" : item.icon }));
    expect(spec.schema.safeParse({ ...validFocusNote, sections }).success).toBe(false);
  });

  it("requires all three higher-level connecting questions", () => {
    const spec = buildRequest("focus-note", {});
    if (!spec) throw new Error("Missing Focus Note specification");
    expect(spec.schema.safeParse({ ...validFocusNote, highLevelQuestions: ["Only one question?"] }).success).toBe(false);
  });

  it("requires five summary and reflection sentences", () => {
    const spec = buildRequest("focus-note", {});
    if (!spec) throw new Error("Missing Focus Note specification");
    expect(spec.schema.safeParse({ ...validFocusNote, summary: ["One.", "Two."] }).success).toBe(false);
  });

  it("allows notes without an applying-learning activity", () => {
    const spec = buildRequest("focus-note", {});
    if (!spec) throw new Error("Missing Focus Note specification");
    const { application: _application, ...note } = validFocusNote;
    expect(spec.schema.safeParse(note).success).toBe(true);
  });
});

const validTRF = {
  topic: "Optimization",
  initial: "Find the maximum area.",
  source: "Calculus note",
  question: "How do derivatives locate a maximum?",
  vocabulary: ["Derivative: instantaneous rate of change.", "Maximum: largest value in a domain."],
  know: ["I know that area depends on the side lengths.", "I also know that a derivative gives the slope."],
  steps: [
    { work: "$A=x(10-x)$", description: "Write the area function." },
    { work: "$A'=10-2x$", description: "Differentiate the function." },
    { work: "$10-2x=0$", description: "Set the derivative equal to zero." },
  ],
  confusion: "Review how to verify that the critical point is a maximum.",
  tutorial: "How can I verify a maximum using the second derivative?",
};

describe("TRF study draft rules", () => {
  const spec = buildRequest("trf", { subject: "Calculus" });
  if (!spec) throw new Error("Missing TRF specification");
  it("sends a homogeneous knowledge array supported by Gemini", () => {
    const json = z.toJSONSchema(spec.schema, { target: "draft-7" });
    const knowledge = json.properties?.['know'];
    if (!knowledge || typeof knowledge === "boolean") throw new Error("Missing knowledge schema");
    expect(knowledge.items).toEqual({ type: "string", minLength: 1 });
    expect(knowledge.minItems).toBe(2);
    expect(knowledge.maxItems).toBe(2);
  });
  it("accepts a complete draft", () => {
    expect(spec.schema.safeParse(validTRF).success).toBe(true);
  });
  it("limits topic to one or two words", () => {
    expect(spec.schema.safeParse({ ...validTRF, topic: "Maximum Area" }).success).toBe(true);
    expect(spec.schema.safeParse({ ...validTRF, topic: "Finding Maximum Rectangle Area" }).success).toBe(false);
  });
  it("requires a note source", () => {
    expect(spec.schema.safeParse({ ...validTRF, source: "Calculus" }).success).toBe(false);
  });
  it("requires exactly two vocabulary definitions", () => {
    expect(spec.schema.safeParse({ ...validTRF, vocabulary: [validTRF.vocabulary[0]] }).success).toBe(false);
  });
  it("requires both requested knowledge prefixes", () => {
    expect(spec.schema.safeParse({ ...validTRF, know: ["Area is length times width.", validTRF.know[1]] }).success).toBe(false);
    expect(spec.schema.safeParse({ ...validTRF, know: [validTRF.know[0], "I know the slope."] }).success).toBe(false);
  });
  it("requires exactly three short steps", () => {
    expect(spec.schema.safeParse({ ...validTRF, steps: validTRF.steps.slice(0, 2) }).success).toBe(false);
    expect(spec.schema.safeParse({ ...validTRF, steps: [...validTRF.steps, validTRF.steps[0]] }).success).toBe(false);
    expect(spec.schema.safeParse({ ...validTRF, steps: validTRF.steps.map((step) => ({ ...step, description: "x".repeat(141) })) }).success).toBe(false);
  });
  it("does not return fabricated rubric scores or participation", () => {
    const parsed = spec.schema.parse({ ...validTRF, score: 50, participated: true });
    expect(parsed).not.toHaveProperty("score");
    expect(parsed).not.toHaveProperty("participated");
  });
});
