# ADR-002: Backend API and Persistence

**Date:** 2026-12-03
**Status:** Accepted
**Relates to:** `docs/ADR/000-main-architecture.md`, PRD AC-01–AC-12, AC-40–AC-47, AC-49–AC-50

---

## 1. Scope

Covers database setup and migrations, app tables, repositories, route handler contracts, upload handling, image storage and the progress stream. The decision logic itself is in ADR-001; UI in ADR-003; Phase 2 tables in ADR-005.

---

## 2. Technology Documentation References

| Library | Context7 ID or official docs | Used for |
|---|---|---|
| Node.js 24 `node:sqlite` | `/websites/nodejs_latest-v24_x_api` | `DatabaseSync`, prepared statements, `readOnly`, `timeout` |
| Next.js 16 | `/vercel/next.js` | Route handlers, `request.formData()`, `serverExternalPackages` |
| AI SDK 7 | `/websites/ai-sdk_dev` | UI message stream response for chat, message persistence |
| sharp | `/lovell/sharp` | `metadata()`, `rotate()`, `resize({fit: inside, withoutEnlargement})`, `jpeg({quality})` |
| Zod 4 | `/colinhacks/zod` | Body and form validation |

---

## 3. Component Design

### 3.1 Database setup
- `scripts/db-setup.ts` (`npm run db:setup`):
  1. Checks that `cases` is empty or `--force` is given.
  2. Checks that no other process holds `lab.db` (opens it exclusively); otherwise exits with "Zatrzymaj serwer (npm run dev) i uruchom ponownie", because on Windows the loader's delete fails with EPERM while the dev server has the file open.
  3. Deletes `lab.db`, `lab.db-wal` and `lab.db-shm` in `app/data`.
  4. Runs the loader resolved from the script location (`path.resolve(scriptDir, '../../course-materials/exercise-data/load-sqlite.mjs')`) with working directory `app/data`, which creates `lab.db`.
  5. Runs migrations and prints row counts.
- `scripts/db-migrate.ts` (`npm run db:migrate`): applies numbered SQL migrations from `src/server/db/migrations/` in order inside a transaction each; records them in `schema_migrations(version, applied_at)`; idempotent.
- Indexes are added by migrations only on app tables and on sample columns used by lookups (`order_items.order_id`, `complaints.order_id`, `orders.customer_id`); the sample `schema.sql` stays unchanged.
- Connection module: `createDb(path)` returns a connection wrapper (`timeout` 5000 ms busy wait, `PRAGMA journal_mode = WAL`, foreign keys on). The app creates one instance from `DATABASE_PATH` lazily and reuses it across requests (stored on `globalThis` in dev to survive hot reload); tests, eval and E2E create their own instances on temp files (ADR-000 D-09).

### 3.2 App tables (conceptual; migration 001)

**`cases`**
| Column | Type | Notes |
|---|---|---|
| id | integer PK | Display number `SPR-{id padded to 6}` |
| type | text | `complaint` \| `return` |
| reason_category | text | one of the 9 categories |
| order_id | integer null | FK `orders.id` when found |
| product_id | integer null | resolved product |
| customer_id | integer null | from order |
| form_json | text (JSON) | all form fields as entered |
| order_snapshot_json | text (JSON) null | snapshot at submission |
| image_original_path | text null | relative to `UPLOADS_DIR`; null only for evaluation cases run with a prefilled image analysis (the form always requires a photo) |
| image_mime, image_bytes | text, integer | original |
| image_analysis_json | text (JSON) null | ADR-001 3.6 |
| rule_results_json | text (JSON) null | rules + `expectedByRules` |
| jev_json | text (JSON) null | judgments or `{unavailable, errors}` |
| routing_json | text (JSON) null | `RoutingResult` (latest) |
| injection_flag | integer (0/1) | heuristic result |
| status | text | `analysing` \| `analysis_error` \| `to_decide` \| `closed` |
| pipeline_json | text (JSON) | per-step status, attempts, error text, timings, model IDs |
| final_decision | text null | `accept` \| `reject` \| `partial_refund` |
| decision_source | text null | `ai` \| `human` |
| override_reason | text null | trimmed, ≥ 10 characters for human decisions |
| decided_proposal_version | integer null | proposal version shown at decision time |
| ai_decision | text null | decision of the proposal version shown at decision time (for override statistics) |
| business_date | text | configured business date at submission; the case's **domain date** for rules, history and analytics |
| decided_business_date | text null | configured business date at decision time |
| created_at, updated_at, closed_at | text | ISO system timestamps (audit only; never used for rules, history or analytics) |

**`case_proposals`**: id, case_id FK, version (1..n, unique per case), decision, route, markdown, cited_rule_ids_json, known_issue_quote, conflicts_json, source (`pipeline` \| `chat_revision`), model, created_at.

**`case_messages`**: id, case_id FK, seq (unique per case), role (`assistant` \| `user`), ui_message_json (AI SDK UI message incl. tool parts), proposal_version null, created_at.

**View `all_complaints`** (for history and Phase 2): union of sample `complaints` (source `historical`) and closed app `cases` (source `app`) with the same column names (`order_id`, `product_id`, `type`, `reason_category`, `created_at`, `resolved_at`, `decision`, `decision_source`). For app rows `created_at` = `cases.business_date` and `resolved_at` = `cases.decided_business_date`, so both sources use plain ISO dates on the business-date timeline (sample data ends 2026-06-30, the default business date is 2026-07-01); system timestamps are never exposed through the view. App decisions map `accept` → `accepted`, `reject` → `rejected`, `partial_refund` → `partial refund` to match the sample values.

### 3.3 Repositories (`server/db`)
- `metaRepo`: distinct product categories (`SELECT DISTINCT category FROM products ORDER BY category`).
- `ordersRepo.getSnapshot(orderId)`: order + items joined with products + card availability; `customerHistory(customerId, excludeCaseId?)` from `all_complaints` plus open app cases, always excluding the case being analysed.
- `productsRepo.findByNormalisedName(model)`.
- `casesRepo`: create, update step results, set status, list (filters status/type, newest first, page size 50), get full.
- `proposalsRepo`: insert version, latest.
- `messagesRepo`: append (assigns next seq), list.
- All SQL uses prepared statements with bound parameters; no string concatenation of values.
- Sample tables are only read; a unit test scans migration and repository SQL for `INSERT|UPDATE|DELETE` targeting sample tables.

### 3.4 Upload handling (`server/images`)
- Max request size: photo ≤ 10 MB (10 485 760 bytes); form text fields ≤ 10 000 characters total. Because `request.formData()` buffers the whole body and Next.js route handlers have no body limit, the handler first rejects a missing or larger-than-11 MB `Content-Length` with 413, then parses, then checks the photo size exactly.
- Type check by content via sharp `metadata().format` ∈ {jpeg, png, webp}; the file extension and client MIME are ignored.
- Original saved as `{UPLOADS_DIR}/{caseId}/original.{jpg|png|webp}` after the case row exists.
- Model copy: auto-rotate, fit inside 1568×1568 without enlargement, JPEG quality 80, metadata stripped; kept in memory and passed to the vision step; regenerated from the original on retry.
- `sharp` needs no `serverExternalPackages` entry: Next.js externalises it automatically.

### 3.5 Progress stream
- `POST /api/cases` and `POST /api/cases/{id}/retry` respond with `Content-Type: text/event-stream`, `Cache-Control: no-cache`.
- Events (JSON data): `case {caseId}` (first), `step {step: image|rules|jev|agent, status: running|done|error, message?}`, `done {caseId, status}`, `error {caseId, step, messagePl}`.
- `runPipeline` is started as an independent promise outside the `ReadableStream`; the stream only subscribes to its events. It is not cancelled when the client disconnects (request `signal` is not passed to model calls).
- Only one pipeline run per case at a time: an in-memory lock set; a retry while running returns 409.
- Retry is allowed for status `analysis_error`, and for status `analysing` when the case is not in the lock set (the run was interrupted, e.g. by a server restart). `GET /api/cases/{id}` returns `running: boolean` from the lock set so the UI can tell an active run from an interrupted one.

---

## 4. Data Structures

| Shape | Fields |
|---|---|
| `MetaResponse` | businessDate, categories[], reasonCategories{complaint[], return[]}, upload{maxBytes, formats[]} |
| `OrderLookupResponse` | orderId, orderDate, status, customerId, items[{productId, name, category, quantity, unitPrice, hasCard}], history[{date, productName, type, reasonCategory, source}] |
| `CaseCreateForm` (multipart) | type, orderId?, selectedProductId?, category, model, purchaseDate, reasonCategory, description, photo (file) |
| `CaseListItem` | id, displayNo, createdAt, type, model, reasonCategory, status, finalDecision, decisionSource |
| `CaseDetail` | all `cases` fields parsed, proposals[], messages[], latestProposal, confirmAllowed (boolean), running (boolean), failedStep (step + Polish message, when status is `analysis_error`), customer display name (UI only) |
| `DecisionRequest` | `{action: "confirm"}` or `{action: "override", decision, reason}` |
| `ErrorResponse` | code (machine), messagePl, fieldErrors?{field: messagePl} |

---

## 5. Interface Contracts

| Endpoint | Input | Output | Errors |
|---|---|---|---|
| `GET /api/meta` | — | `MetaResponse` | — |
| `GET /api/orders/{orderId}` | path integer | `OrderLookupResponse` | 400 non-integer; 404 `ORDER_NOT_FOUND` "Nie znaleziono zamówienia" |
| `POST /api/cases` | `CaseCreateForm` | SSE (3.5) | 400 field errors (AC-03–AC-07, purchase date after business date; complaint without description); 413 "Plik przekracza limit 10 MB" (also for `Content-Length` > 11 MB, checked before parsing); 415 "Dozwolone formaty: JPEG, PNG, WebP"; 400 when order has several items and `selectedProductId` missing or not in the order |
| `POST /api/cases/{id}/retry` | — | SSE | 404; 409 "Analiza jest już w toku" when running; 409 when status is `to_decide` or `closed` (allowed: `analysis_error`, interrupted `analysing`) |
| `GET /api/cases` | `status?`, `type?`, `page?` | `{items: CaseListItem[], total}` | 400 invalid filter |
| `GET /api/cases/{id}` | — | `CaseDetail` | 404 |
| `GET /api/cases/{id}/image` | — | original bytes with stored MIME | 404 |
| `POST /api/cases/{id}/chat` | `{message: UIMessage}` (last user message only) | AI SDK UI message stream; persisted on finish | 404; 409 case not `to_decide` (closed or still analysing); 400 empty text or > 4000 chars |
| `POST /api/cases/{id}/decision` | `DecisionRequest` | `CaseDetail` | 400 invalid body / reason shorter than 10 characters after trimming whitespace; 409 closed; 409 confirm when latest proposal route ≠ `auto` |

Decision semantics: `confirm` → `final_decision` = latest proposal decision, `decision_source = ai`. `override` → given decision, `decision_source = human`, reason required. Both set status `closed`, `closed_at`, `decided_proposal_version`, `ai_decision` and `decided_business_date`, in one transaction that re-checks status (prevents double decisions).

---

## 6. Technical Decisions

### D-201 JSON columns for step results
**Status:** Accepted **Date:** 2026-12-03
**Context:** Step outputs are nested, versioned with the prompts and read whole by the case view; analytics needs a few scalar columns.
**Decision:** Scalars needed for filtering and analytics are columns (type, reason, product, status, final decision, source); step outputs are JSON text validated by Zod on read.
**Rejected alternatives:**
- Fully normalised tables per rule/judgment: more migrations, no PoC benefit.
**Consequences:** (+) Simple writes and resumable steps. (-) Phase 2 queries on judgments need `json_extract`.
**Review trigger:** Analytics needs frequent queries over individual judgments.

### D-202 `all_complaints` view instead of writing to the sample table
**Status:** Accepted **Date:** 2026-12-03
**Context:** PRD AC-50 forbids changing sample tables, but history and analytics should include app decisions.
**Decision:** A view unions both sources with a `source` column.
**Rejected alternatives:**
- Inserting closed cases into `complaints`: breaks AC-50 and would be wiped by `db:setup`.
**Consequences:** (+) Sample data stays reproducible. (-) Queries must use the view to see app data.
**Review trigger:** App cases replace the sample data entirely.

### D-203 Last-message chat transport with server-side history
**Status:** Accepted **Date:** 2026-12-03
**Context:** The agent needs the full history (AC-36); the client must not be able to rewrite earlier messages.
**Decision:** `useChat` sends only the last message (`prepareSendMessagesRequest`); the server loads stored history and context from SQLite and persists new messages on finish.
**Rejected alternatives:**
- Client sends whole history: client could alter the first message.
**Consequences:** (+) Server is the source of truth. (-) Message IDs must be generated server-side consistently.
**Review trigger:** Multi-user editing of the same case.

---

## 7. Diagrams

### Entity relationship
```mermaid
erDiagram
    customers ||--o{ orders : places
    orders ||--|{ order_items : contains
    products ||--o{ order_items : "sold as"
    orders ||--o{ complaints : "historical"
    products ||--o{ complaints : "historical"
    orders ||--o{ cases : "optional"
    products ||--o{ cases : "resolved"
    cases ||--|{ case_proposals : versions
    cases ||--o{ case_messages : chat
    cases {
        int id PK
        text type
        text reason_category
        int order_id FK
        int product_id FK
        text status
        text final_decision
        text decision_source
        text business_date
    }
    case_proposals {
        int id PK
        int case_id FK
        int version
        text decision
        text route
        text source
    }
    case_messages {
        int id PK
        int case_id FK
        int seq
        text role
        text ui_message_json
    }
```

### Sequence: submit with validation failure
```mermaid
sequenceDiagram
    participant UI as Browser
    participant API as POST /api/cases
    participant IMG as sharp
    UI->>API: multipart
    API->>API: Zod validation of fields
    alt field errors
        API-->>UI: 400 {fieldErrors}
    else ok
        API->>IMG: metadata(photo)
        alt not jpeg/png/webp
            API-->>UI: 415 "Dozwolone formaty: JPEG, PNG, WebP"
        else ok
            API-->>UI: SSE stream starts with event case
        end
    end
```

### Sequence: order lookup
```mermaid
sequenceDiagram
    participant UI as Form
    participant API as GET /api/orders/{id}
    participant DB as SQLite
    participant KB as server/kb
    UI->>API: orderId
    API->>DB: order + items + products
    alt not found
        API-->>UI: 404 "Nie znaleziono zamówienia"
    else found
        API->>KB: hasCard(productId) per item
        API->>DB: history from all_complaints by customer
        API-->>UI: OrderLookupResponse
    end
```

---

## 8. Testing Strategy

### Test scenarios for this area

| Scenario | Type | Input | Expected output | Edge cases |
|---|---|---|---|---|
| DB setup | Integration (script) | Clean `data/` | lab.db with sample counts + app tables | Rerun with cases present → refuses without `--force` |
| Migrations idempotent | Integration | Run migrate twice | No error, one row per version | Partial failure rolls back |
| Order lookup | Integration | Existing single-item, multi-item, cancelled, unknown order | Correct JSON / 404 | Order ID "abc" → 400 |
| Upload validation | Integration | 10 485 760 B vs 10 485 761 B; GIF; PNG named `.jpg` | Accept / 413; 415; accepted as PNG | Corrupted JPEG → 415; `Content-Length` 50 MB → 413 without parsing |
| Interrupted run | Integration | Case left `analysing`, lock set empty | Retry allowed, resumes from first incomplete step | Case in lock set → 409 |
| History excludes current case | Integration | Customer with 2 earlier cases + current case | `CUSTOMER_HISTORY` count 2 | — |
| Domain dates in view | Integration | Closed app case, business date 2026-07-01 | `all_complaints.created_at` = 2026-07-01 | System clock in 2026-12 not visible |
| Image compression | Integration | 4000×3000 JPEG with EXIF orientation 6 | Sent copy ≤ 1568 px longer side, upright, no EXIF | 800×600 image not enlarged |
| Case creation | Integration | Valid form + fakes | Row with status `to_decide`, image file exists | Multi-item order without selected product → 400 |
| Decision endpoint | Integration | confirm on auto; confirm on human; override; second decision | 200 ai; 409; 200 human; 409 | Parallel double confirm → one succeeds |
| Chat persistence | Integration | Message to `to_decide` case with mock model | user + assistant messages stored with seq | Closed case → 409 |
| Sample tables untouched | Integration | Full pipeline + decision | Row counts and checksum of sample tables unchanged | — |

### Technical acceptance criteria

- TAC-002-01: After any test run, the checksum of the five sample tables equals the value right after `db:setup`.
- TAC-002-02: Every API error response contains `code` and a Polish `messagePl`; field validation errors map 1:1 to form fields.
- TAC-002-03: A case's step outputs are readable and resumable after a server restart in the middle of the pipeline (integration test restarts the module between steps).
- TAC-002-04: Two simultaneous decision requests on one case produce exactly one closed decision and one 409.
- TAC-002-05: The model copy of the image is never written to disk; originals exist for every case row created through the form.
- TAC-002-06: `npm run db:setup` run from any working directory finds the loader, and with the dev server running it exits with the Polish "stop the server" message without deleting anything.
