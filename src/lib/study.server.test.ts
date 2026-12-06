import { describe, expect, it } from "vitest";
import { z } from "zod";
import { buildRequest } from "./study.server";

const focusBody = `<ul>
  <li><mark data-color="yellow">Cell membranes</mark> regulate transport while <mark data-color="yellow">selective permeability</mark> controls movement.</li>
  <li><mark data-color="yellow">Passive transport</mark> needs no energy and <mark data-color="yellow">diffusion</mark> follows a gradient.</li>
  <li><mark data-color="yellow">Active transport</mark> uses energy when <mark data-color="yellow">protein pumps</mark> move particles.</li>
</ul>`;

const section = (icon: string) => ({
  heading: "Membrane transport",
  body: focusBody,
  icon,
  interaction: "These details identify the parts involved in transport. They explain how each part contributes to movement.",
  page: 1,
  x: 10,
  y: 10,
  w: 50,
  h: 20,
  added: false,
});

const icons = ["Big Idea", "Details", "Patterns", "Unanswered Questions", "Rules", "Trends"];
const validFocusNote = {
  question: "How do cells control movement across membranes?",
  highLevelQuestions: ["Why does transport matter?", "What patterns connect the methods?", "How might a cell respond to change?"],
  sections: icons.map(section),
  comments: icons.slice(0, 5).map((label) => ({ label, text: "Connect this detail to the essential question.", color: "blue" })),
  summary: [
    "Cells regulate materials through their membranes.",
    "Passive and active transport use different energy requirements.",
    "Proteins and concentration gradients affect particle movement.",
    "I learned that membrane structure supports transport.",
    "I also learned that transport methods maintain cell balance.",
  ],
};

const getSpec = (action: string) => {
  const spec = buildRequest(action, { subject: "Biology", topic: "Membranes" });
  if (!spec) throw new Error(`Missing ${action} specification`);
  return spec;
};

describe("Focus Note generation rules", () => {
  it("allows four to six allowed Depth & Complexity icon sections", () => {
    const spec = getSpec("focus-note");
    expect(spec.schema.safeParse(validFocusNote).success).toBe(true);
    expect(spec.schema.safeParse({ ...validFocusNote, sections: validFocusNote.sections.slice(0, 4) }).success).toBe(true);
    expect(spec.schema.safeParse({ ...validFocusNote, sections: validFocusNote.sections.slice(0, 3) }).success).toBe(false);
    expect(spec.schema.safeParse({ ...validFocusNote, sections: [...validFocusNote.sections, section("Ethics")] }).success).toBe(false);
  });

  it("rejects icons outside the six requested choices", () => {
    const spec = getSpec("focus-note");
    for (const icon of ["Language of the Discipline", "Ethics", "Multiple Perspectives", "Over Time", "Across Disciplines"]) {
      expect(spec.schema.safeParse({ ...validFocusNote, sections: [section(icon), ...validFocusNote.sections.slice(1)] }).success).toBe(false);
    }
  });

  it("rejects repeated icons instead of counting them as different thinking tools", () => {
    const spec = getSpec("focus-note");
    const sections = validFocusNote.sections.map((item, index) => ({ ...item, icon: index === 1 ? "Big Idea" : item.icon }));
    expect(spec.schema.safeParse({ ...validFocusNote, sections }).success).toBe(false);
  });

  it("requires three to five bullets with at least two highlights per bullet", () => {
    const spec = getSpec("focus-note");
    const oneHighlight = "<ul><li><mark>One phrase</mark> is highlighted but another is not.</li><li><mark>Two</mark> and <mark>three</mark>.</li><li><mark>Four</mark> and <mark>five</mark>.</li></ul>";
    expect(spec.schema.safeParse({ ...validFocusNote, sections: [{ ...section("Details"), body: oneHighlight }, ...validFocusNote.sections.slice(1)] }).success).toBe(false);
    const sixBullets = `<ul>${Array.from({ length: 6 }, () => "<li><mark>First phrase</mark> and <mark>second phrase</mark>.</li>").join("")}</ul>`;
    expect(spec.schema.safeParse({ ...validFocusNote, sections: [{ ...section("Details"), body: sixBullets }, ...validFocusNote.sections.slice(1)] }).success).toBe(false);
  });

  it("limits icon explanations to one or two sentences", () => {
    const spec = getSpec("focus-note");
    const tooLong = { ...section("Details"), interaction: "One sentence. Two sentences. Three sentences." };
    expect(spec.schema.safeParse({ ...validFocusNote, sections: [tooLong, ...validFocusNote.sections.slice(1)] }).success).toBe(false);
  });

  it("requires all three higher-level connecting questions", () => {
    const spec = getSpec("focus-note");
    expect(spec.schema.safeParse({ ...validFocusNote, highLevelQuestions: ["Only one question?"] }).success).toBe(false);
  });

  it("requires five summary sentences with the requested final prefixes", () => {
    const spec = getSpec("focus-note");
    expect(spec.schema.safeParse({ ...validFocusNote, summary: ["One.", "Two."] }).success).toBe(false);
    expect(spec.schema.safeParse({ ...validFocusNote, summary: validFocusNote.summary.map((line, index) => index === 3 ? "I can explain transport." : line) }).success).toBe(false);
    expect(spec.schema.safeParse({ ...validFocusNote, summary: validFocusNote.summary.map((line, index) => index === 4 ? "I understand gradients." : line) }).success).toBe(false);
  });

  it("omits an applying-learning activity from generated output", () => {
    const spec = getSpec("focus-note");
    const parsed = spec.schema.parse({ ...validFocusNote, application: "Complete an extra activity." }) as Record<string, unknown>;
    expect(parsed).not.toHaveProperty("application");
  });
});

describe("Photo Focus Note rules", () => {
  const spec = getSpec("photo-markup");
  if (!spec.strict) throw new Error("Missing strict Photo Focus Note specification");
  const strict = spec.strict;
  const lessonNote = {
    heading: "Ionic lattice",
    body: "<mark data-color=\"blue\">Alternating ions</mark> form a grid. <mark data-color=\"blue\">Opposite charges</mark> attract neighboring ions. This structure explains the lesson example.",
  };
  const photo = {
    ...validFocusNote,
    comments: validFocusNote.comments.slice(0, 4),
    lessonNotes: Array.from({ length: 4 }, () => lessonNote),
  };

  it("allows four to six distinct icons", () => {
    expect(strict.safeParse(photo).success).toBe(true);
    expect(strict.safeParse({ ...photo, sections: photo.sections.slice(0, 4) }).success).toBe(true);
    expect(strict.safeParse({ ...photo, sections: photo.sections.slice(0, 3) }).success).toBe(false);
    expect(strict.safeParse({ ...photo, sections: [...photo.sections, section("Details")] }).success).toBe(false);
  });

  it("requires exactly four separate numbered lesson notes", () => {
    expect(strict.safeParse({ ...photo, lessonNotes: photo.lessonNotes.slice(0, 3) }).success).toBe(false);
    expect(strict.safeParse({ ...photo, lessonNotes: [...photo.lessonNotes, lessonNote] }).success).toBe(false);
  });

  it("requires exactly three sentences and two highlights in every lesson note", () => {
    const twoSentences = { heading: "Ionic lattice", body: "<mark>One idea</mark> is here. <mark>Another idea</mark> follows." };
    expect(strict.safeParse({ ...photo, lessonNotes: [twoSentences, ...photo.lessonNotes.slice(1)] }).success).toBe(false);
    const oneHighlight = { heading: "Ionic lattice", body: "<mark>One idea</mark> is here. Another idea follows. A third idea finishes it." };
    expect(strict.safeParse({ ...photo, lessonNotes: [oneHighlight, ...photo.lessonNotes.slice(1)] }).success).toBe(false);
  });

  it("requires three higher-level questions", () => {
    expect(strict.safeParse({ ...photo, highLevelQuestions: [] }).success).toBe(false);
  });

  it("requires the same five-sentence reflection structure", () => {
    expect(strict.safeParse({ ...photo, summary: photo.summary.slice(0, 4) }).success).toBe(false);
    expect(strict.safeParse({ ...photo, summary: photo.summary.map((line, index) => index === 4 ? "I understand the lattice." : line) }).success).toBe(false);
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
    { work: "$A=x(10-x)$", description: "Write area function" },
    { work: "$A'=10-2x$", description: "Differentiate both sides" },
    { work: "$10-2x=0$", description: "Solve for x" },
  ],
  confusion: "Review how to verify that the critical point is a maximum.",
  tutorial: "How can I verify a maximum using the second derivative?",
};

describe("TRF study draft rules", () => {
  const spec = getSpec("trf");

  it("sends a homogeneous knowledge array supported by Gemini", () => {
    const json = z.toJSONSchema(spec.schema, { target: "draft-7" });
    const knowledge = json.properties?.["know"];
    if (!knowledge || typeof knowledge === "boolean") throw new Error("Missing knowledge schema");
    expect(knowledge.items).toEqual({ type: "string", minLength: 1 });
    expect(knowledge.minItems).toBe(2);
    expect(knowledge.maxItems).toBe(2);
  });

  it("accepts a complete draft", () => {
    expect(spec.schema.safeParse(validTRF).success).toBe(true);
  });

  it("always requires a usable initial question", () => {
    expect(spec.schema.safeParse({ ...validTRF, initial: "[unclear]" }).success).toBe(false);
    expect(spec.schema.safeParse({ ...validTRF, initial: "" }).success).toBe(false);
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

  it("requires exactly three steps of two to five words", () => {
    expect(spec.schema.safeParse({ ...validTRF, steps: validTRF.steps.slice(0, 2) }).success).toBe(false);
    expect(spec.schema.safeParse({ ...validTRF, steps: [...validTRF.steps, validTRF.steps[0]] }).success).toBe(false);
    const oneWord = validTRF.steps.map((step) => ({ ...step, description: "Differentiate" }));
    const sixWords = validTRF.steps.map((step) => ({ ...step, description: "Now solve this equation for x" }));
    expect(spec.schema.safeParse({ ...validTRF, steps: oneWord }).success).toBe(false);
    expect(spec.schema.safeParse({ ...validTRF, steps: sixWords }).success).toBe(false);
  });

  it("requires reviewable work instead of an unclear marker", () => {
    const steps = validTRF.steps.map((step) => ({ ...step, work: "[unclear]" }));
    expect(spec.schema.safeParse({ ...validTRF, steps }).success).toBe(false);
  });

  it("does not return fabricated rubric scores or participation", () => {
    const parsed = spec.schema.parse({ ...validTRF, score: 50, participated: true });
    expect(parsed).not.toHaveProperty("score");
    expect(parsed).not.toHaveProperty("participated");
  });
});
