# Stage 0 — Scaffolding & Tooling

**Roadmap:** [ROADMAP.md](../../ROADMAP.md) · **Estimate:** 0.5 day · **Prerequisites:** none · **Gate:** `npm run dev` shows placeholder page; `npm run build` succeeds.

**Spec references:** §4 (technology stack), §21 Phase 1.

---

## 1. Purpose

Stand up the project skeleton so every later stage has: a reproducible build, strict TypeScript, linting, a test runner, and the three core dependencies (Three.js, Rapier, Zod) pinned. No game code yet.

---

## 2. Tasks

### 2.1 Project creation

- [ ] **T0.1** Initialise with Vite's vanilla-TS template:
  ```bash
  npm create vite@latest . -- --template vanilla-ts
  ```
  (Repo already has files; scaffold into place, keep `siege_by_trebuchet_technical_specification.md`, `ROADMAP.md`, `docs/`, art PNGs.)
- [ ] **T0.2** Set `tsconfig.json` to strict mode: `strict: true`, `noUncheckedIndexedAccess: true`, `noUnusedLocals: true`, `target: ES2022`, `moduleResolution: bundler`.
- [ ] **T0.3** Add ESLint (typescript-eslint, recommended-type-checked) + Prettier; wire `npm run lint` and `npm run format`. Add a pre-commit hook via a lightweight script (husky optional; a `git config core.hooksPath` script is fine).

### 2.2 Dependencies

- [ ] **T0.4** Runtime deps, pinned exact versions:
  | Package | Why | Spec ref |
  |---|---|---|
  | `three` + `@types/three` | rendering | §4.1 |
  | `@dimforge/rapier3d-compat` | physics (compat build: WASM inlined, no asset-server fetch issues on static hosting) | §4.2 |
  | `zod` | level JSON validation | §13 |
- [ ] **T0.5** Dev deps: `vitest`, `@vitest/coverage-v8` (unit), `playwright` + browsers (E2E, used from Stage 4+).
- [ ] **T0.6** Scripts in `package.json`:
  ```json
  {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "preview": "vite preview",
    "lint": "eslint .",
    "test": "vitest run",
    "test:watch": "vitest",
    "test:e2e": "playwright test"
  }
  ```

### 2.3 Base structure

- [ ] **T0.7** Create the directory skeleton from ROADMAP §3 (empty dirs with `.gitkeep` only where needed): `src/core`, `src/physics`, `src/render`, `src/game`, `src/input`, `src/ui`, `src/data`, `src/audio`, `public/assets`, `blender`, `tests/unit`, `tests/e2e`, `docs`.
- [ ] **T0.8** Replace `index.html` body with a minimal loading placeholder (`<div id="app">`, `<canvas id="game">`) and a dark background; delete Vite demo assets.
- [ ] **T0.9** `src/main.ts`: import nothing yet except a console log + canvas grab; verify the page renders.

### 2.4 Repo hygiene

- [ ] **T0.10** `.gitignore`: `node_modules`, `dist`, `coverage`, `test-results`, `playwright-report`, `*.local`.
- [ ] **T0.11** Decide fate of art references: move `art-work.png`, `over-view.png`, `Generate Castle Game Artwork_files/` into `docs/art/` and commit (they define visual direction per spec §6).
- [ ] **T0.12** Commit the spec's pending edits first (git status shows it modified) so the plan baseline is stable.

---

## 3. File Manifest

Created: `package.json`, `package-lock.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/main.ts`, `.gitignore`, eslint/prettier configs, `docs/plans/*`, `ROADMAP.md`.

---

## 4. Verification (the gate)

- [ ] `npm run dev` → page loads, canvas present, no console errors.
- [ ] `npm run build` → exits 0, `dist/` produced.
- [ ] `npm run lint` → clean.
- [ ] `npx vitest run` → runs with 0 tests, exits 0.
- [ ] Commit on branch `stage-0/scaffold`, merge to `main`.

---

## 5. Risks & Notes

- **Rapier WASM loading:** `rapier3d-compat` inlines the WASM as base64 — slightly larger bundle, zero path/config problems on static hosts. Chosen deliberately; do not switch to the non-compat build without solving async init under Vite.
- **Vite template drift:** if the template changes (e.g. new `src/` layout), keep the directory skeleton in ROADMAP §3 as the source of truth.