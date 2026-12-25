---
name: docx-documents
description: "Use when creating, reading, editing, commenting on, or converting Word documents (.docx, .dotx) with formatting, tables, headers, or tracked changes."
---

# Word Documents (.docx / .dotx)

Creates, inspects, edits, comments on, and validates Word documents while preserving OOXML structure, styles, tracked changes, and visual fidelity.

## When to use

- Creating reports, memos, letters, academic writeups, assignments, or templates as `.docx` or `.dotx`.
- Extracting, reorganizing, find-and-replacing, commenting on, or editing existing Word documents.
- Working with tracked changes, redlines, tables of contents, headings, page numbers, headers/footers, or embedded images.

## Do not use for

- PDF generation, extraction, merging, or forms: load `pdf-documents`.
- Slide decks and presentations: load `pptx-presentations`.
- Spreadsheets and tabular workbooks: load `xlsx-spreadsheets`.
- Markdown README/CHANGELOG or technical specs: load `technical-documentation`.

## References

Open only what the task needs.

| Read | When |
|---|---|
| [references/docx-guide.md](references/docx-guide.md) | Complete guide for reading, creating (`docx-js`), editing OOXML, comments, tracked changes, validation, and visual verification (`scripts/` helpers) |

## Standards

- Follow the exact workflows, XML patterns, and validation commands in `docx-documents/docx-guide.md`.
- Always validate modified or newly created `.docx` files using the bundled `scripts/office/validate.py` helper and verify rendered pages visually via LibreOffice + `pdftoppm` when layout matters.
- Never silently drop tracked changes, comments, headers/footers, or existing styles when editing an existing document.

## Verification

- [ ] Output file opens cleanly and passes `scripts/office/validate.py`.
- [ ] Tracked changes, comments, and formatting match requested edits.
- [ ] Rendered page previews checked when creating or reformatting layouts.
