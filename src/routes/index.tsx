import { createFileRoute } from "@tanstack/react-router";
import noteiqHtml from "../static/noteiq.html?raw";

// NoteIQ ships as a prebuilt web app (files in public/); / serves its original page as-is.
export const Route = createFileRoute("/")({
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
