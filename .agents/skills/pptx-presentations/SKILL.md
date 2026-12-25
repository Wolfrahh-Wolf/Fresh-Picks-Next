---
name: pptx-presentations
description: "Use when creating, reading, editing, templating, or converting PowerPoint slide decks (.pptx, .potx), layouts, charts, or speaker notes."
---

# Presentations (.pptx / .potx)

Builds, reads, edits, templates, and visually checks slide decks using `pptxgenjs`, OOXML helpers, LibreOffice rendering, and bundled `scripts/`.

## When to use

- Creating slide decks, pitch decks, college/seminar presentations, or project demos as `.pptx`.
- Reading, extracting text, editing, adding/reordering slides, applying themes, or updating speaker notes on `.pptx`/`.potx` files.
- Generating slide thumbnails for visual QA.

## Do not use for

- Word documents and reports (`.docx`): load `docx-documents`.
- PDFs (`.pdf`): load `pdf-documents`.
- Spreadsheets (`.xlsx`, `.csv`): load `xlsx-spreadsheets`.
- Reusable color/font palettes alone: load `theme-factory`.

## References

Open only what the task needs.

| Read | When |
|---|---|
| [references/pptx-guide.md](references/pptx-guide.md) | Complete workflows for reading, creating from scratch (`pptxgenjs`), editing templates, charts, themes, cleaning, validation, and visual QA (`scripts/` helpers) |

## Standards

- Follow the design, layout, typography, OOXML, and QA instructions in `pptx-presentations/pptx-guide.md`.
- Always run `scripts/office/validate.py` and render slide thumbnails (`scripts/thumbnail.py` or LibreOffice + `pdftoppm`) to catch overlap, clipping, or blank slides before finalizing.
- Preserve template masters, layouts, and themes unless asked to restyle.

## Verification

- [ ] Output `.pptx` passes `scripts/office/validate.py`.
- [ ] Every slide inspected visually as rendered images (no text overflow, overlap, or broken charts).
- [ ] Speaker notes and requested slide order verified.
