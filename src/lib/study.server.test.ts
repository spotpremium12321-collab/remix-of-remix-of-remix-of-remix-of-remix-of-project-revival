import { describe, expect, it } from "vitest";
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
    expect(spec!.schema.safeParse(validFocusNote).success).toBe(true);
    expect(spec!.schema.safeParse({ ...validFocusNote, sections: validFocusNote.sections.slice(0, 4) }).success).toBe(false);
    expect(spec!.schema.safeParse({ ...validFocusNote, sections: [...validFocusNote.sections, section("Ethics")] }).success).toBe(false);
  });

  it("rejects repeated icons instead of counting them as different thinking tools", () => {
    const spec = buildRequest("focus-note", {});
    const sections = validFocusNote.sections.map((item, index) => ({ ...item, icon: index === 1 ? "Big Idea" : item.icon }));
    expect(spec!.schema.safeParse({ ...validFocusNote, sections }).success).toBe(false);
  });

  it("requires all three higher-level connecting questions", () => {
    const spec = buildRequest("focus-note", {});
    expect(spec!.schema.safeParse({ ...validFocusNote, highLevelQuestions: ["Only one question?"] }).success).toBe(false);
  });

  it("requires five summary and reflection sentences", () => {
    const spec = buildRequest("focus-note", {});
    expect(spec!.schema.safeParse({ ...validFocusNote, summary: ["One.", "Two."] }).success).toBe(false);
  });

  it("requires an applying-learning activity", () => {
    const spec = buildRequest("focus-note", {});
    expect(spec!.schema.safeParse({ ...validFocusNote, application: "" }).success).toBe(false);
  });

  it("no longer offers AI TRF generation", () => {
    expect(buildRequest("trf", {})).toBeNull();
  });
});
