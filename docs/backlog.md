# Backlog

Everything cut from the MVP, with a one-line rationale (ROADMAP §7). Nothing
has been cut so far; the candidates below arrived during stage 7.

| Item | Rationale |
|---|---|
| Code-split the bundle (Three.js / Rapier chunks) | The 500 kB chunk warning is cosmetic while first load stays under 3 s (422 ms measured). |
| Plague barrel wears off too early | Its 10 s run while the castle settles, so little or nothing is left when the next shot lands. Quake shot avoids this by starting its clock when its own shot ends; doing the same for plague would change the balance of the released levels. |
| Spec §23 expansions (catapults and ballistae, new environments, level editor, multiplayer, backend, procedural levels) | Out of MVP scope (spec §22); they only influenced architecture (SaveStore interface, JSON levels). |