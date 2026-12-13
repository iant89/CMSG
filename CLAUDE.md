# CLAUDE.md

Instructions for every Claude session working on this repo.

## First and last steps of every session

1. **Read [MEMORY.md](MEMORY.md) before starting.** It is the running todo/issue log and the notes left by earlier sessions.
2. **Update MEMORY.md before you finish**, in the same PR as your work:
   - Add an entry whenever Ian mentions something that is a bug, behaves wrongly, needs looking into, or should be enhanced. Add it even if you are not fixing it now.
   - When you fix, partly fix, or learn more about an entry, update its status, done date, why, and PR link.
   - Add anything a future session should know to "Notes to future sessions".

## Project

Coal Operations: a browser-based, mobile-first 3D coal mining simulation (Vite + React + TypeScript, three.js WebGPU with WebGL 2 fallback). Spec in `docs/SRS.md`. Deployed to GitHub Pages at `/CMSG/` from `main`. Ian merges PRs himself.

## Structure

- `src/sim/` pure simulation (terrain, roads, weather, vehicles, AI, save). No three.js imports. Unit tests in `src/sim/__tests__`.
- `src/render/` three.js rendering: terrain chunks, machine models, particles.
- `src/ui/` React HUD, panels, map, touch controls.
- `src/input/` touch, keyboard, mouse, gamepad. `src/game/` frame-loop controller and settings.
- `docs/` SRS, ARCHITECTURE, ROADMAP, IMPLEMENTATION_STATUS (source of truth for what works), KNOWN_ISSUES.

## Build and test

```bash
npm install
npm run dev         # dev server; add ?renderer=webgl to force the WebGL backend
npm run typecheck
npm test            # vitest, simulation tests
npm run build       # typecheck + production build
```

Run typecheck and tests before opening a PR. The WebGPU path cannot run in the cloud sandbox; use `?renderer=webgl` for headless checks.

## Conventions

- Keep simulation logic out of `src/render` and `src/ui`; add a vitest test for sim behavior changes.
- Open small, focused PRs from your session branch. Do not push to `main`.
- Keep docs in sync: update `docs/IMPLEMENTATION_STATUS.md` / `docs/KNOWN_ISSUES.md` when behavior changes.
- Do not claim something is verified in a browser unless you actually ran it.
