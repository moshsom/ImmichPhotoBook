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

- Added freeform frame editing: pointer/touch movement, eight resize handles, snap guides for page and peer edges/centers, keyboard nudging, layer selection and ordering, and independent new frames. Gesture changes commit once to undo history, preserve existing image references/crops, and render in ordered layers in SVG/PDF. Caption synchronization back to Immich is off by default. Added export preflight (metadata-based estimated effective DPI, invalid and empty frames, letterbox, bleed and page count warnings), optional-by-quality actual original PDF export with a 512 MB source budget, exact original dimension checks, fail-on-image-render-error behavior, and independent cover photo collection/preprocessing. Separate body export now uses consistent duplex parity. Tests cover frame bounds, undo crop identity, SVG layer order, DPI geometry, EXIF, original cover image output and strict failures (62 total). Printer-specific validation and visual browser checks are still required.

### Enable optional AI in Coolify
- Pick one: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` or a private Ollama server. Add it to the environment variables of the resource and redeploy. The first one that is set up is used, in that order; `STUDIO_AI_PROVIDER=anthropic|openai|ollama` decides when several are.
- API use is billed by the provider, separately from a chat subscription. Set a low spending limit there. `STUDIO_ANTHROPIC_MODEL` and `STUDIO_OPENAI_MODEL` replace the default model, for example with a cheaper one.
- With a key, "Describe a look" sends the typed words and up to three color values, and the book designer sends the typed words and layout counts. Photos and photo details stay on the server.
- The AI photo planner sends dates, favorites, captions and recognized names, and small copies of up to 24 photos when visual review is ticked. With Anthropic or OpenAI it stays off until `STUDIO_AI_SEND_PHOTOS=true`.
- Keys are never logged or returned. A failed request shows a plain reason (key, credit, busy, model name) and the look is matched to the words instead.
- All providers share `backend/ai_provider.py`; answers are validated the same way for each.

With Ollama:
- Keep the separate Ollama service private on the Docker network. Install a model that supports structured JSON output. Do not expose Ollama publicly.
- Set `STUDIO_OLLAMA_URL=http://ollama:11434` (or the reachable private service address) and `STUDIO_OLLAMA_MODEL=<your-installed-model-name>` on the PhotoBook container. Restart it.
- Without a model name or a key, AI is off. The configured URL is where the metadata goes, so use a trusted local instance.
- For visual review also set `STUDIO_OLLAMA_VISION_MODEL=<your-installed-vision-model>`. Use a vision-capable Ollama model that accepts images and structured JSON. A text-only model cannot inspect photos. Visual review is separately opt-in per request; the UI shows progress and cancellation. The server runs at most one visual job per process to avoid overwhelming the GPU/CPU. On slower hardware start with a handful of photos. Polling avoids long single HTTP requests; restarting the container discards in-flight jobs.
- The picker is available for one selected book album or a calendar album, with explicit thumbnail review. Existing book generation builds the pages from the shortlist, and manual layout changes remain available.

## Quality gates
- Unit tests and integration tests with demo/sample assets.
- Visual and accessibility checks for desktop/tablet, and reliable PDF preflight.
- Test deployment from the fork; keep upstream main untouched until reviewed.
- No claims of AI model integration, production print readiness, or successful real-world orders without verification.


### Refinement, printer handoff and Coolify preview
- AI Designer can refine its current theme with short follow-up prompts, keep six recent proposals in the session, restore a previous proposal, and target an unlocked facing-page spread. Refinement sends the current theme and bounded prior briefs; photos remain private unless visual curation is explicitly selected.
- Printer package export generates an original-quality interior PDF and one outer cover PDF (back | spine | front), with exterior bleed only. The ZIP includes page count, physical dimensions, SHA-256 hashes and a preflight report. Enter the actual spine width from the printer template; this is not a provider-certified cover for hardcover wraps or specialty bindings. Inside covers are excluded. Verify the exact product-specific template and order a proof. No photos are uploaded automatically, no print job is submitted, no payment is taken. The Lulu calculator link provides product templates and manual ordering is available through the chosen printer.
- Coolify: create a separate Docker Compose resource from this repository and the `studio-next` branch, set compose path `/docker-compose.studio.yml`, set a strong `PHOTOBOOK_TOKEN`, keep `DEMO_MODE=true` first, and route to container port 8000 via private access or HTTPS. Independent `studio_data` volume retains drafts and settings. After checking demo content, set `DEMO_MODE=false`, redeploy and enter the stock Immich URL and a minimally scoped API key in Settings. Do not expose the container, Immich database, or Ollama to the public Internet. Back up the studio volume separately. No Immich changes or second Immich server required.
- Container smoke CI builds the image and checks the authenticated demo server and a calendar PDF. 64 local unit tests pass; image build and live server/real printer proofs still require verification.

### Premium light redesign (roadmap P1)
- New light design system in `frontend/src/styles/main.css`: white surfaces, one green accent, bundled Hanken Grotesk (no Google Fonts request), visible focus, reduced-motion support. Printed fonts and colors are separate from the interface.
- Home shows Books, Calendars, Cards and Prints. Saved projects of every kind reopen from Home and can be deleted there.
- Guided book flow: choose albums, choose size and style, edit, review and export. The chosen style is applied to pages, captions, cover, spine and section pages, and kept when pages are recalculated.
- Editor: large canvas, collapsible page and photo panels, undo/redo and zoom always visible, phone layout with overlay panels. English and Italian labels are checked for parity by a test.
- Fixed: calendar page crash; custom page sizes exported at the wrong size; a new book could auto-save over the previously open project; saving a layout could overwrite the shared print format's cover; the default quality filter dropped every photo below 5 MP; white edges and Italian-only text on printed section pages.
- Still open: Italian-only text in the page-type editor, cover editor and developer log; live Immich, AI models and real printer proofs are not verified.
- Phone access: `docker-compose.studio.yml` binds the host port to 127.0.0.1 by default. In Coolify, attach a domain to container port 8000, or set `STUDIO_BIND_IP` to the server's LAN address.

### Import birthdays into calendars
- "Import birthdays" in the calendar workspace reads contact files (.vcf), calendar files (.ics) and Google Calendar's .zip export from iPhone, Google or Mac. Files are parsed in the browser and never uploaded; only the dates picked in the review step are saved with the calendar.
- Yearly dates are preselected, one-off events of that year are optional, and weekly or monthly routines are skipped. Labels follow the calendar's language and are limited to 40 characters per day. It is a one-time import, not a live sync.

### Designed calendars, cards, prints and book covers
- Calendars, cards and wall prints share one editor (`frontend/src/studio/`). Picking albums is enough: the server drops screenshots and near-duplicates, ranks the photos, finds faces and main colors, and the browser deals photos to the month they were taken in and lays out every page.
- `buildScene()` turns a page into rectangles, paths, photos and lines of text in points. `SceneView.jsx` draws that list on screen and `backend/scene_pdf.py` draws the same list in the PDF, with the same bundled fonts (`backend/print_fonts`, SIL OFL). There is no second layout engine to keep in step.
- Eleven looks, three looks made from the colors of the chosen photos, and "Describe a look". With an AI provider set up, the model receives the words and up to three color values, never photos. Without it, or if it fails, the words are matched to a look and its colors.
- One to nine photos per page (snapshots, full page, edge to edge or with margins), pan and zoom, swap, text in ten fonts, stickers, photos on single days, imported birthdays, undo and redo, automatic saving, low-resolution warnings on export. Calendars saved by the first version are converted when opened.
- Books use the same looks for cover, spine, section pages, paper and captions, both when a book is made and in the designer. The cover uses the best photo of the albums and an editable title that shrinks to fit.
- Fixed: a moved photo on a cover or section page printed in a different position than shown.
- Not tested yet: a live AI model (Anthropic, OpenAI or Ollama; tests use stand-in servers), a real Immich library and a printed proof. The PDF of calendars, cards and prints is trim size without bleed.

## Starting from people

Calendars, cards, prints and books start with "Who is it about?" when Immich has named people. Albums remain one tap away.

- `POST /api/people-album` searches Immich for the chosen people and period and saves up to 240 photos as a fixed album in `/data/people_albums`. The rest of the app reads it like any album. If the last 12 months hold fewer than 24 photos, earlier ones are added and the page says so.
- Birthdays come from the birth date saved with a person in Immich. They are put on new calendars with a small round portrait, and can be switched off under Details or added later in the Dates tab.
- Tapping a photo on a page shows alternatives from the same month and the same day. "Never use this photo" is stored in `/data/never_use.json`. It can be undone there and then, or in Settings. Nothing is changed in Immich.
- The Immich API key needs `album.read`, `asset.read`, `asset.view`, `asset.download`, `person.read` and `face.read`. Without `person.read` the app starts from albums. Without `face.read` on Immich 3 or later, photos are framed without knowing where the faces are and birthdays have no portrait.
- Immich 3 and later return albums without their photos. `get_album_detail` then finds them through search.

The quiet style of these screens is in `frontend/src/components/fine.css`. The other screens still use the previous style.

### Phone layout
- `utils/phone.js` decides what counts as a phone and sets a `phone` class on `<html>`; phone styles hang off that class. Desktop keeps every control.
- Calendar, card and print editor: the page fills the screen, tools open in a panel from the bottom, swipe changes the page, tap selects, drag moves and pinch zooms the selected photo.
- Book editor: Pages, Style and More at the bottom. Tapping a photo opens its actions, including swapping two photos by tapping. Frame handles appear after "Resize photos". Captions are typed in a panel at the top so the keyboard does not cover them.
- All drag handles use pointer events, so they work with a finger, a pen or a mouse. Mark anything draggable with `data-drag` so it does not turn the page.
- The home screen icon opens the normal browser (`display: browser`): a PDF download is unreliable in an iPhone's full-screen web app mode. Checked in Chromium with phone emulation and touch events, not in Safari on a real iPhone.

### Photos of people together
"Only photos together with" takes a second set of people. Every photo then shows at least one person from each side, for example a grandchild with either grandparent. `/api/people-album` takes them as `together_with`. Used combinations are kept in `/data/people_groups.json` (the last six) and offered as one-tap choices; photos are searched again each time.

### Sample pictures
Demo photos come from picsum.photos. When that site does not answer, `demo_pictures.py` draws them, people included. Drawings are never saved in the cache, so the photos return when the site does. Anyone whose picture cannot be loaded, in the demo or from Immich, is shown with their initial.
