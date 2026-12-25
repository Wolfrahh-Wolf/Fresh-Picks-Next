---
name: pdf-documents
description: "Use when reading, extracting text or tables, merging, splitting, rotating, watermarking, OCRing, creating, or filling forms in PDF files."
---

# PDF Documents (.pdf)

Handles all PDF operations: text/table extraction, page manipulation, creation, OCR on scanned documents, encryption, watermarks, and form filling (fillable and annotation-based).

## When to use

- Extracting text, tables, or images from `.pdf` files, or running OCR on scanned PDFs.
- Merging, splitting, rotating, watermarking, encrypting, decrypting, or creating PDFs.
- Inspecting and filling fillable PDF forms or placing text annotations using bundled `scripts/`.

## Do not use for

- Editable Word documents (`.docx`, `.dotx`): load `docx-documents`.
- Slide decks (`.pptx`, `.potx`): load `pptx-presentations`.
- Spreadsheets (`.xlsx`, `.csv`): load `xlsx-spreadsheets`.

## References

Open only what the task needs.

| Read | When |
|---|---|
| [references/pdf-guide.md](references/pdf-guide.md) | Core Python/CLI recipes for reading, merging, splitting, creating, watermarking, OCR, and password protection |
| [references/forms.md](references/forms.md) | Fillable fields and non-fillable annotation-based PDF form workflows (`scripts/` helpers) |
| [references/reference.md](references/reference.md) | Advanced `pypdfium2`, `pdfplumber`, `qpdf`, `pdftotext`, and troubleshooting recipes |

## Standards

- Follow the exact library recipes and form-filling workflows in `pdf-documents/pdf-guide.md`, `pdf-documents/forms.md`, and `pdf-documents/reference.md`.
- Always verify filled forms visually by converting pages to images (`scripts/convert_pdf_to_images.py`) and checking bounding boxes (`scripts/check_bounding_boxes.py`).
- Preserve original PDFs unless instructed to overwrite in place.

## Verification

- [ ] Output PDF opens cleanly and page count matches expectation.
- [ ] Extracted text/tables verified against source pages; OCR applied if scanned.
- [ ] Form fields and annotations visually inspected without overlap or clipping.
