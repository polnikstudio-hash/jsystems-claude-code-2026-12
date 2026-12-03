# ADR-003: Frontend

**Date:** 2026-12-03
**Status:** Accepted
**Relates to:** `docs/ADR/000-main-architecture.md`, PRD section 9, AC-01–AC-12, AC-30–AC-48

---

## 1. Scope

Pages, components, client-side validation, the progress view, the case chat and decision panel, the case list, Polish strings and brand styling. Phase 2 screens are listed in ADR-005. API contracts are in ADR-002.

---

## 2. Technology Documentation References

| Library | Context7 ID or official docs | Used for |
|---|---|---|
| Next.js 16 App Router | `/vercel/next.js` | Routes, layouts, client components, `next/image` for the logo |
| AI SDK UI (`@ai-sdk/react`) | `/websites/ai-sdk_dev_ai-sdk-ui` | `useChat`, `DefaultChatTransport`, initial messages, status |
| Tailwind CSS 4 | https://tailwindcss.com/docs | Utility styling, theme variables from tokens |
| react-markdown | https://github.com/remarkjs/react-markdown | Agent Markdown in bubbles (no raw HTML) |
| Zod 4 | `/colinhacks/zod` | Shared form schema |

---

## 3. Component Design

### 3.1 Routes

| Route | Page | Data |
|---|---|---|
| `/` | New case form (`CaseFormPage`) | `GET /api/meta` |
| `/cases` | Case list | `GET /api/cases` |
| `/cases/[id]` | Case view | `GET /api/cases/{id}` |
| `/analytics`, `/stats` | Phase 2 (ADR-005) | — |

Root layout: header with logo (`public/logo.png` from `assets/logo.png`), app name, navigation (Nowe zgłoszenie, Zgłoszenia; Phase 2 links hidden until enabled by a feature flag `NEXT_PUBLIC_PHASE2=1`), business date from `/api/meta`. Favicon from `assets/favicon.png`.

### 3.2 Components

| Component | Responsibility |
|---|---|
| `CaseForm` | Controlled form state, field order per PRD AC-01, type segmented control resets reason category, description "(wymagany)" for complaints, client validation with the shared Zod schema, focus first invalid field |
| `OrderLookup` | Order number input + "Wczytaj zamówienie"; calls `GET /api/orders/{id}`; renders order box, radio list for multi-item orders, history expander; pre-fills empty fields; computes mismatch warnings (form vs selected item/date) |
| `MismatchWarnings` | One line per difference "Formularz: …, zamówienie: …" |
| `PhotoInput` | Drop zone + picker, client pre-check of size/type for fast feedback (server re-validates), thumbnail with name/size, "Usuń", replacing on second selection |
| `ProgressView` | Reads the SSE stream from `fetch` response body; shows the 4 steps with waiting/running/done/error; on `done` navigates to `/cases/{id}`; on `error` shows step, message and "Ponów" (calls retry endpoint and resumes reading) |
| `CaseView` | Two-column layout (chat ≈ 2/3, panel ≈ 1/3, min width 1280 px) |
| `ChatPane` | `useChat` with `id = caseId`, initial messages from `CaseDetail.messages`, transport sending only the last message to `/api/cases/{id}/chat`; renders Markdown bubbles, "Zaktualizowana propozycja" label for revision messages, typing indicator while status is submitted/streaming, per-message error with "Ponów"; input disabled when case is closed |
| `DecisionPanel` | Photo thumbnail + lightbox, collapsible image description, rules table, known-issue box, Jev table (value, probability %, threshold %, "niepewne"), routing box with reasons and conflicts, buttons |
| `DecisionDialog` | Modal: three decision radios, reason textarea (≥ 10 characters), "Zapisz"/"Anuluj"; Polish validation message "Podaj uzasadnienie (min. 10 znaków)" |
| `FinalDecisionBox` | Decision, source (AI/pracownik), reason, date for closed cases |
| `CasesTable` | Columns per AC-45, filters by status and type, row click navigation, empty state "Brak zgłoszeń" with link to `/` |
| `StatusBadge` | W analizie / Błąd analizy / Do decyzji / Zamknięta |

### 3.3 State management
- No global store. Server data is fetched per page; after a decision the panel replaces its `CaseDetail` with the response. After each completed chat reply the panel refetches `GET /api/cases/{id}` so a revised proposal updates the panel and the "Potwierdź" state.
- The form keeps values in component state; on SSE `error` the progress view keeps the case ID so retry does not resubmit the form.
- Unsent chat input is kept in `localStorage` per case ID (wrapped in try/catch); no other browser storage.

### 3.4 Strings and formatting
- All texts in `src/ui/strings.pl.ts`, including error messages returned by the API mapped by `code` when the client shows them.
- Dates displayed as `DD.MM.RRRR`; probabilities as whole percentages; decision labels: Akceptacja, Odrzucenie, Częściowy zwrot, Wymaga Twojej decyzji, Potrzebne dodatkowe informacje.

### 3.5 Styling
- Tailwind theme variables generated from `assets/design-tokens.json` (brand primary `#003468`, accent `#007AC3`, etc.) per `docs/design-guidelines.md`; primary buttons accent blue, headings navy.
- Desktop only, minimum supported width 1280 px; no mobile layout work.
- Accessibility: labels for all inputs, `aria-live="polite"` on the progress list and the streaming bubble, dialog focus trap, buttons reachable by keyboard.

---

## 4. Data Structures

The frontend consumes `MetaResponse`, `OrderLookupResponse`, `CaseListItem`, `CaseDetail` from ADR-002 and shares the Zod `CaseFormSchema` from `domain/schemas` (same rules as the server: complaint requires non-whitespace description; purchase date ≤ business date; required fields; one photo).

---

## 5. Interface Contracts

| UI action | Call | Success | Failure display |
|---|---|---|---|
| Load meta | `GET /api/meta` | Populate selects, header date | Full-page error "Nie udało się wczytać konfiguracji" + reload |
| Wczytaj zamówienie | `GET /api/orders/{id}` | Order box | 404 → "Nie znaleziono zamówienia" under the field |
| Analizuj zgłoszenie | `POST /api/cases` | Progress view → case view | 400 → field errors back on the form; 413/415 → photo field error; SSE error → failed step + Ponów |
| Ponów | `POST /api/cases/{id}/retry` | Progress continues | 409 → "Analiza jest już w toku" |
| Wyślij (chat) | `POST /api/cases/{id}/chat` | Streamed reply | Message error + Ponów |
| Potwierdź / Zapisz | `POST /api/cases/{id}/decision` | Final decision box, inputs disabled | 409 → message and refetch |

---

## 6. Technical Decisions

### D-301 Plain fetch + SSE for progress, `useChat` only for chat
**Status:** Accepted **Date:** 2026-12-03
**Context:** Progress events are not chat messages; the chat needs streaming and history.
**Decision:** The progress view parses the `text/event-stream` body of the `POST` response; `useChat` is used only in `ChatPane`.
**Rejected alternatives:**
- `EventSource`: does not support POST with multipart.
**Consequences:** (+) No extra dependency. (-) Small custom SSE parser to unit test.
**Review trigger:** Progress moves to a background job.

### D-302 No form library
**Status:** Accepted **Date:** 2026-12-03
**Context:** One form with ~9 fields and a shared Zod schema.
**Decision:** Controlled components + Zod `safeParse` on submit and on blur.
**Rejected alternatives:**
- React Hook Form: extra abstraction for one form.
**Consequences:** (+) Fewer dependencies. (-) Manual error mapping.
**Review trigger:** More than two forms of this size.

### D-303 Markdown rendering without raw HTML
**Status:** Accepted **Date:** 2026-12-03
**Context:** Agent output may contain text copied from customer input.
**Decision:** react-markdown with raw HTML disabled; links open in a new tab with `rel="noopener noreferrer"`.
**Rejected alternatives:**
- `dangerouslySetInnerHTML`: XSS risk from model output.
**Consequences:** (+) Safe rendering. (-) No custom HTML in messages.
**Review trigger:** Need for tables or charts inside messages (Phase 2 uses a separate table component).

---

## 7. Diagrams

### Component tree
```mermaid
flowchart TD
    L[RootLayout: header, nav, business date] --> P1[/ : CaseForm/]
    P1 --> OL[OrderLookup] --> MW[MismatchWarnings]
    P1 --> PI[PhotoInput]
    P1 --> PV[ProgressView]
    L --> P2[/cases : CasesTable/]
    L --> P3[/cases/id : CaseView/]
    P3 --> CP[ChatPane - useChat]
    P3 --> DP[DecisionPanel]
    DP --> DD[DecisionDialog]
    DP --> FD[FinalDecisionBox]
```

### Sequence: form to case view
```mermaid
sequenceDiagram
    actor SA as Support agent
    participant F as CaseForm
    participant PV as ProgressView
    participant API as API
    SA->>F: Submit
    F->>F: Zod validation
    alt invalid
        F-->>SA: Field errors, focus first
    else valid
        F->>API: POST /api/cases (multipart)
        API-->>PV: event case, step events
        PV-->>SA: Step list updates
        API-->>PV: event done
        PV->>PV: router.push(/cases/id)
    end
```

---

## 8. Testing Strategy

### Test scenarios for this area

| Scenario | Type | Input | Expected output | Edge cases |
|---|---|---|---|---|
| Form schema | Unit | Complaint with spaces-only description | Error "Opis jest wymagany dla reklamacji" | Return with empty description valid |
| Reason list | Unit/component | Switch type | Reason options change, selection reset | — |
| Mismatch | Unit | Form model "Nexon X13 Air", order item "Nexon X15" | One warning line | Date differs only → date warning |
| SSE parser | Unit | Chunked events split across reads | All events parsed in order | Final event without trailing newline |
| Happy path return | E2E (real models) | Return, order from a completed 1-item order bought ≤ 14 days before business date, clean device photo | Case view, first message with "## Decyzja", panel rows, Confirm closes case | Reload shows same messages |
| Human route | E2E | Complaint without order number | "Wymaga Twojej decyzji", Confirm disabled, override saved as human | Reason < 10 chars blocked |
| Chat follow-up | E2E | Ask "Ile wcześniejszych zgłoszeń ma klient?" | Streamed Polish reply | Input disabled after close |
| Validation | E2E | Submit empty form; 11 MB photo | Polish field messages | GIF rejected |

E2E photos: `test/fixtures/images/` holds a small set of photos supplied by the team (undamaged laptop in box, cracked phone screen, unrelated object); they are not generated and contain no personal data.

### Technical acceptance criteria

- TAC-003-01: No Polish UI string is hard-coded outside `src/ui/strings.pl.ts` (ESLint rule or test scanning `src/components` for Polish diacritics in JSX literals).
- TAC-003-02: The page has no console errors during the E2E happy path.
- TAC-003-03: The chat request body contains only the last message and the case ID.
- TAC-003-04: Manual QA screenshots of form, progress, case view (open and closed) and case list are compared with `assets/homepage.png` and the token values.
