# Fidel v1 — remaining scope & open decisions

Product scope agreed 2026-11-26. Schema, seed, quiz engine, backups, and learner flow are implemented in code and enforced by tests/lints; only unbuilt v1 work, non-obvious product trade-offs, and open content questions remain here.

## Remaining v1 work

1. **Admin (`/admin`, Fidel only):** custom UI (not a CMS) so Daniel (content lead, non-coder) can manage lessons without code:
   - Lessons: list with status/position, move up/down, create (slug immutable once created), publish/unpublish. No delete in v1.
   - Lesson editor: title, intro video (parse YouTube link to video ID), plain-text transcript, and ፊደል ገበታ character grid (grey out characters owned by another lesson; warn when a draft hides characters from learners).
   - Characters: full ፊደል ገበታ grid with inline romanization editing.
   - Course validation: run `validateCourse()` inside the transaction of every publish, unpublish, move, published-lesson edit, and romanization edit.
2. **Audio:** R2 bucket on a custom subdomain (not `r2.dev`), presigned audio-only size-capped uploads in `/admin`, copy legacy Cloudinary audio over, then grant Daniel admin access.

## Product trade-offs (intentional)

- Out of scope in v1: Conversation, Numbers, version history, rich text, handwriting, freeform mode, lesson deletion.
- No extra rate limits on Test answers: the answer key is the alphabet, and cheating only unlocks lessons for the cheater.
- Frontend stays minimal (shadcn on placeholder theme) until the designer restyles it.

## Open content questions (for Daniel, not blocking build)

- **Notation:** BGN/PCGN (seeded) vs IPA (data edit in `/admin` later).
- **ቨ (34th family):** omitted for now (no legacy audio).
- **Remaining families split:** seeded with the September split (lessons 5–8).
