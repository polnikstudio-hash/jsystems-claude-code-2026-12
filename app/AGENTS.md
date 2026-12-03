# app/ — Hardware Service Decision Copilot

Scoped rules for the Next.js app. The root `AGENTS.md` still applies; specs live in `../docs/PRD.md` and `../docs/ADR/`.

## Commands (run from `app/`, npm only)

| Purpose | Command |
|---|---|
| Lint / types | `npm run lint`, `npm run typecheck` |
| Unit + integration | `npm test` (coverage: `npm run test:coverage`, ≥ 95 % on `src/domain`) |
| E2E (real models, needs `app/.env`) | `npm run test:e2e` |
| Database | `npm run db:setup` (stop `npm run dev` first), `npm run db:migrate` |
| Model captures | `npm run capture -- <step> <scenario>` |
| Evaluation | `npm run eval`, `npm run eval:tune -- <report.json>` |
| Dev server | `npm run dev` |

## Stack facts verified on the installed versions (2026-12-03)

- Next.js 16.5 with Turbopack; bundled docs in `node_modules/next/dist/docs/`. AI SDK docs in `node_modules/ai/docs/`.
- Jev: `experimental_decide` from `ai` 7.0.188 (`experimental_evaluate` is the same function, an alias) with `openrouter.evaluationModel(JEV_MODEL)` from `@openrouter/ai-sdk-provider` 3.1.0. Boolean questions must describe both `true` and `false` criteria or none.
- `node:sqlite` (`DatabaseSync`) for all DB access; no ORM.

## Boundaries

- `src/domain/**` is pure: no Node I/O, Next.js, AI SDK or `src/server` imports (ESLint enforces it).
- Polish UI text only in `src/ui/strings.pl.ts`.
- Unit/integration tests fake only the model layer, from captures in `test/fixtures/captures/`; never touch `data/lab.db` in tests.
- Never read or print `.env` files.
