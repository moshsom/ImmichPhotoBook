# Studio Next — development roadmap

Keep the upstream MIT license and stock Immich server. Work on the studio-next branch and deploy a separate test container using sample data before connecting a real library.

## Product direction
- Start from a natural-language brief or manual selections. Support photo books and calendars with a shared editor.
- Keep a structured, editable document model for every page, spread, cover, calendar grid, photo, text, decoration, crop and lock. Persist the project without copying originals.
- Treat AI output as a proposed edit, never an irreversible operation. Provide undo/redo, version history, partial regeneration, and locked photos/pages.
- Use existing album IDs and Immich read-only API credentials; no duplicate library or schema changes.

## Milestones
1. **Curation foundation** — opt-in photo budget, date coverage, quality heuristics, exact duplicate handling, and preservation of manually pinned images at the engine level. Integrate with existing album generation. Next: visual picker, near-duplicate clustering, selection explanations, semantic search and multi-album global budgeting.
2. **Editor redesign** — spread workspace, thumbnail filmstrip, layers, alignment guides, direct manipulation, typography, templates, flexible page geometry and undo/redo. Save and reopen projects. Retain the existing PDF engine until replacement is validated.
3. **AI creative workflow** — provider interface with optional local Ollama or external API. Ground results in existing asset IDs and structured document schemas; reject invalid IDs and geometry. Support text prompts, suggested titles, event grouping, photo shortlists, theme variants and selective regeneration. No provider sends photos or metadata externally without explicit opt-in.
4. **Calendars** — twelve months, multiple grid types, configurable week starts, years, holidays and manually entered dates; month/spread template controls; printable calendar PDF.
5. **Print preflight** — real original dimensions, effective DPI after crop, margins/bleed, safe zones, trim, cover/spine and paper profiles. Audit the original-image path: upstream get_asset_original currently attempts a preview first. Verify final exports against printer requirements.
6. **Ordering** — provider abstraction; evaluate Lulu and other print services for photo-quality output and calendars, quote and shipping, explicit approval before submitting an order, sandbox testing, status/tracking. Only publish finished print files as required by the provider with limited-lived access; never expose the Immich library or credentials.

## Development progress
- Added opt-in local curation with an album photo budget, date diversity and thumbnail quality scoring; six backend unit tests.
- Added an in-session document history to the existing editor: 50 undo/redo steps, keyboard shortcuts, coalesced crop gestures, and crop remapping when photos, slots or pages move. Eight frontend unit tests. Existing project saving and PDF export still use the current document. This is the editor foundation; a full layout redesign, persistent version history and AI providers remain future work.

- Added adaptive page-layout suggestions for one to eight photos: aspect-matched rows and columns, balanced grids, a hero image, a gallery inset, and single-photo options. The editor previews the actual photos and ranks suggestions by estimated crop fit using print-page dimensions, margins and gaps. The change is undoable and preserves source order, crop settings and overflow; mixed-content pages are deliberately excluded. Six layout-engine tests (14 frontend tests total). This is deterministic local composition, not a generative AI provider.

- Added a dedicated calendar workspace in the same app: twelve editable months, two photo compositions, three themes, three print sizes, English/Italian month and day labels, week-start setting, family dates, album photo picker and non-destructive auto-fill. Separate server-persisted calendar projects and a twelve-page PDF export use an original-only download path (demo assets excepted), EXIF rotation, center crop and effective-resolution warnings. HEIC decoder added to container requirements; real Immich originals and print provider formats still need integration testing. Eight new tests (28 total). Calendar previews approximate PDF typography and do not yet provide custom per-month crops, multi-photo grids, holidays or print-service ordering.

- Added an opt-in Ollama metadata planner for single-album books and calendar empty months. It sends a bounded sample of dates, favorites, captions and available recognized names, plus a user brief, to the configured model; no image bytes, file paths, GPS or actual asset IDs are transmitted. The model returns numbered photo references, which are validated before users review and selectively apply thumbnails. Five new tests (33 total), including a mocked Ollama request. This is a metadata-based shortlist, not visual understanding or fully automatic storytelling.

- Added opt-in actual visual review to both AI photo pickers. A metadata shortlist limits the review to at most 24 preview images per job; the vision model receives individual JPEGs resized to at most 640 pixels on the long side and stripped of EXIF, plus the creative brief and metadata. Each model response is validated for a scene description, estimated technical quality, brief fit and composition observation. A second text-model pass proposes up to 12 visually reviewed photos with review notes; user approval is still required. Cancellable background jobs expose progress and discard completed results after a bounded retention period; no originals or new image files are stored by the planner. Seven new mocked-provider/image/job tests (40 total). Larger library indexing, cached visual descriptors, automatic page regeneration and vision-guided crop adjustment remain future work.

- Promoted art direction to the main AI Designer in the book editor. Generate a custom paper/ink palette, caption font and layout direction from a brief, with the model choosing only from prevalidated layout candidates on up to 80 sampled pages. It receives layout counts and crop-fit scores, not photo bytes or asset IDs; optional visual curation remains separate. Six offline themes and custom controls work without a model. Preview current vs proposed pages, apply to the current page or unlocked body pages in one undoable edit, and lock individual pages. Layout choices with a large fit penalty fall back to the best-fitting composition. Actual page background and caption styles persist in project data and are rendered in PDF/SVG exports. Calendar theme generation also uses this validated palette and title typography in its PDF. Eleven new tests (51 total), including PDF/SVG color export, calendar round-trip and mocked AI request. Larger page reflow, cover/spine design, vision-guided layout and live model/browser tests remain future work.

### Enable optional AI in Coolify
- Keep the separate Ollama service private on the Docker network. Install a model that supports structured JSON output. Do not expose Ollama publicly.
- Set `STUDIO_OLLAMA_URL=http://ollama:11434` (or the reachable private service address) and `STUDIO_OLLAMA_MODEL=<your-installed-model-name>` on the PhotoBook container. Restart it.
- Without a model name the AI planner is disabled. No external provider is selected by default. The configured URL is where the metadata goes, so use a trusted local instance.
- For visual review also set `STUDIO_OLLAMA_VISION_MODEL=<your-installed-vision-model>`. Use a vision-capable Ollama model that accepts images and structured JSON. A text-only model cannot inspect photos. Visual review is separately opt-in per request; the UI shows progress and cancellation. The server runs at most one visual job per process to avoid overwhelming the GPU/CPU. On slower hardware start with a handful of photos. Polling avoids long single HTTP requests; restarting the container discards in-flight jobs.
- The picker is available for one selected book album or a calendar album, with explicit thumbnail review. Existing book generation builds the pages from the shortlist, and manual layout changes remain available.

## Quality gates
- Unit tests and integration tests with demo/sample assets.
- Visual and accessibility checks for desktop/tablet, and reliable PDF preflight.
- Test deployment from the fork; keep upstream main untouched until reviewed.
- No claims of AI model integration, production print readiness, or successful real-world orders without verification.

