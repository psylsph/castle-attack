# Backlog

Everything cut from the MVP, with a one-line rationale (ROADMAP §7). Nothing
has been cut so far; the candidates below arrived during stage 7.

| Item | Rationale |
|---|---|
| Code-split the bundle (Three.js / Rapier chunks) | The 500 kB chunk warning is cosmetic while first load stays under 3 s (422 ms measured). |
| Spec §23 expansions (more weapons, level editor, multiplayer, backend, procedural levels) | Out of MVP scope (spec §22); they only influenced architecture (SaveStore interface, JSON levels). |