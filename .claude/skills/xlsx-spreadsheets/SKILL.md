---
name: xlsx-spreadsheets
description: "Use when creating, reading, editing, cleaning, charting, or recalculating spreadsheets (.xlsx, .xlsm, .xltx, .csv, .tsv) with Excel formulas."
---

# Spreadsheets (.xlsx / .csv / .tsv)

Builds, cleans, formats, charts, and audits spreadsheets using `openpyxl`/`pandas` with live formulas and LibreOffice recalculation verification.

## When to use

- Creating workbooks with formulas, charts, formatting, summaries, or financial/data models as `.xlsx`.
- Reading, editing, cleaning messy tabular files (`.xlsx`, `.xlsm`, `.csv`, `.tsv`), or converting between tabular formats.
- Recalculating and auditing formula errors (`#REF!`, `#DIV/0!`, `#VALUE!`, `#NAME?`, `#N/A`, `#NUM!`).

## Do not use for

- Word documents (`.docx`): load `docx-documents`.
- PDFs (`.pdf`): load `pdf-documents`.
- Slide decks (`.pptx`): load `pptx-presentations`.
- Database schemas or SQL pipelines: load `database-engineering`.

## References

Open only what the task needs.

| Read | When |
|---|---|
| [references/xlsx-guide.md](references/xlsx-guide.md) | Complete rules for Excel formulas, styling, data cleaning, LibreOffice recalculation, and zero-error verification (`scripts/` helpers) |

## Standards

- Always use Excel formulas for calculated values — never hardcode computed results.
- Follow the formatting, formula, and error-check rules in `xlsx-spreadsheets/xlsx-guide.md`.
- Recalculate via LibreOffice (bundled `scripts/recalc.py` when present) and inspect for formula errors before finalizing.

## Verification

- [ ] Workbook opens cleanly and recalculates with zero formula errors (`#REF!`, `#DIV/0!`, `#VALUE!`, `#NAME?`, `#N/A`, `#NUM!`).
- [ ] All calculated cells use dynamic formulas referencing inputs.
- [ ] Column widths, number formats, headers, and charts inspected cleanly.
