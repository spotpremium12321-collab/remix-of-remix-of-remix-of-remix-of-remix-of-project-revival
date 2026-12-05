import { createFileRoute } from "@tanstack/react-router";
import noteiqHtml from "../static/noteiq.html?raw";

// NoteIQ ships as a prebuilt web app (files in public/); / serves its original page as-is.
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "NoteIQ — Student workspace" },
      { name: "description", content: "Turn class notes into five-phase Focus Notes, Photo Markups, and personal study materials." },
      { property: "og:title", content: "NoteIQ — Student workspace" },
      { property: "og:description", content: "Create complete Focus Notes with Depth & Complexity icons, Photo Markups, and study tools." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  server: {
    handlers: {
      GET: () =>
        new Response(noteiqHtml, {
          headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" },
        }),
    },
  },
  component: () => null,
});
