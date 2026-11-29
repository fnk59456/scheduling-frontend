# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project at a glance

React 19 + TypeScript frontend for an AI staff-scheduling product aimed at Taiwan
healthcare / long-term-care facilities. Talks to a separate Django backend
(`scheduling-api`, sibling repo) over `/api`, deployed to Firebase Hosting
(project `intelligent-scheduling-system`). Package name is `scheduling-app`.

Most UI copy, toasts, and comments are Traditional Chinese (繁體中文) — match
the existing language when adding user-facing strings or comments, not English.

## Commands

```bash
npm install
npm run dev       # Vite dev server on :3000, proxies /api -> http://localhost:8000
npm run build     # tsc (type-check, noEmit) then vite build -> dist/
npm run preview   # serve the production build locally
npm test          # Vitest unit tests (src/**/*.test.ts)
npm run smoke     # static marker checks + unit tests + build

# API contract smoke against a local/test backend (credentials from env, never committed):
SMOKE_USERNAME=... SMOKE_PASSWORD=... npm run smoke:api
# add SMOKE_ALLOW_WRITES=1 to also exercise overtime calculate (creates records)

# Point the dev proxy at a non-default backend:
VITE_PROXY_TARGET=http://localhost:8001 npm run dev

# Deploy (manual, after npm run build):
firebase deploy --only hosting
```

Automated checks: `npm run smoke` runs `scripts/smoke-frontend.mjs` (source
markers for each handed-off feature), Vitest unit tests for pure logic in
`lib/` and endpoint contracts (with `@/api/client` mocked), then `tsc` + build.
Keep testable logic in `lib/` so tests don't pull in the Axios/Firebase client.
`scripts/smoke-api.mjs` checks the backend response shapes the UI relies on.
Still verify UI changes by running `npm run dev` and exercising the page in a
browser.

### Environment variables

Copy `.env.example` to `.env.local`. Key ones:

| Variable | Notes |
|---|---|
| `VITE_API_BASE_URL` | Default `/api`, proxied by Vite in dev |
| `VITE_AUTH_MODE` | Legacy flag, no longer branches auth logic (see Auth below) |
| `VITE_FIREBASE_*` | 6 fields; if omitted, Google login is hidden and only email/password Token auth works |
| `VITE_BYPASS_AUTH` | `true` skips `ProtectedRoute`/`useAuth` entirely — used for static/demo Firebase builds that shouldn't call a local Docker API |

## Architecture

**Path alias:** `@/` → `src/`

**Layering** (`pages`/`components` never call Axios directly):

```
pages/ + components/    presentation — assemble UI, handle user events
hooks/                  application — React Query queries/mutations, auth side-effects
stores/authStore.ts     application — cross-page client auth state (Zustand + persist)
api/client.ts           infrastructure — Axios instance, auth header injection, 401 retry/logout
api/endpoints/          infrastructure — one file per backend domain (auth, employees, shifts, schedules, ai, billing, ...)
api/errors.ts           infrastructure — parseApiErrorMessage() flattens DRF error shapes for toasts
api/pagination.ts       infrastructure — fetchAllPages() walks DRF `next` cursors
types/                  infrastructure — TS types mirrored from the backend API contracts
lib/                    infrastructure — firebase init, cn(), Excel export, schedule-overlap/version-timeline helpers
```

Data flow rule: a page calls a hook in `hooks/`, the hook calls `api/endpoints/`,
and on mutation success calls `queryClient.invalidateQueries()` to refresh
affected lists. React Query defaults (`App.tsx` → `api/queryClient.ts`):
`staleTime: 5 min`, `retry: 1`.

### Auth (dual-mode: Firebase + DRF Token)

Two independent login paths feed the same `authStore`:

- **Email/password** → `POST /api/auth/login/` returns a DRF token, stored as
  `devApiToken` with `authMethod: 'token'`. Self-registration is a second path:
  `authApi` send-code + register flow in `useAuth().register()`.
  New managers land with `organization: null` and get redirected to
  `/onboarding/organization` by `ProtectedRoute` until they complete it.
- **Google login** → Firebase `signInWithPopup` (falls back to
  `signInWithRedirect` on `auth/popup-blocked`), `authMethod: 'firebase'`.

Both paths converge on `GET /api/auth/users/me/` to populate `authStore.user`.
`api/client.ts`'s request interceptor picks the header by `authMethod`:
`Bearer <firebase idToken>` or `Token <devApiToken>`. On a 401 from a
Firebase-authed request it force-refreshes the ID token once and retries;
on a 401 from a Token-authed request (or a failed Firebase refresh) it clears
the query cache and logs out. `useAuth()` must run once at the `App` root
(skipped entirely when `VITE_BYPASS_AUTH=true`) or `ProtectedRoute`'s
`isLoading` never resolves.

**Role gating:** `authStore.hasRole(roles)` treats an empty/missing
`role_name` as superuser (full access) — only a non-empty role that isn't in
the allowed list is denied. `Sidebar.tsx` filters nav items by
`roles: ['admin', 'manager']` etc.; `ProtectedRoute requiredRoles=[...]`
renders a 403 panel instead of the page.

### Schedules domain (the most complex page cluster)

`pages/schedules/` + `lib/scheduleExcelExport.ts`, `lib/scheduleOverlap.ts`,
`lib/scheduleVersionTimeline.ts`, and `hooks/useSchedules.ts` implement the
roster grid. Backend cell identity is the
`(employee_id, schedule_date, shift_template_id)` triple, not a row ID — any
new schedule-grid code should key off that triple the same way the existing
diff/compare and drag-and-drop logic does. The grid talks to the backend's
unified AI endpoints (full generate / gap-fill / derive-legal) and to
`check-compliance/`; see `scheduling-api/CLAUDE.md` for what those actions
mean server-side. "A/B schedule" is explanatory language for one roster plus
two AI actions (auto-schedule, generate-compliant-version) — don't model it
as two separately-maintained entities in new UI.

National holidays, rest-day consent (`rest_day_work_ok`), and per-employee
holiday-work preference (`holiday_work`: forbid/allow/prefer/avoid) feed both
the schedule grid (drag/drop blocking, badges) and the AI rest-quota panel
(`GET /api/ai/schedule/rest-quota/`). When editing employee availability or
the schedule grid, check whether these fields need to flow through too —
they were added incrementally and are easy to miss in one spot while updating
another.

### Mobile layout

The sidebar/drawer is controlled by React state in `MainLayout.tsx` /
`Sidebar.tsx`, not direct DOM class manipulation — route changes and overlay
clicks close it, and it locks background scroll while open. `DataTable.tsx`
(components/common) has an opt-in mobile mode (horizontal scroll hint +
sticky first column); enable it on new data-heavy tables rather than
building a bespoke responsive table.

## Key conventions

- **No direct Axios in pages/components** — go through `hooks/` → `api/endpoints/`.
- **Invalidate after mutate** — call `queryClient.invalidateQueries()` for every list a mutation affects.
- **Cell identity** — `(employee_id, schedule_date, shift_template_id)`, matching the backend; never assume a stable row/cell DB id in schedule-grid code.
- **Error messages** — use `parseApiErrorMessage(error, fallback)` to turn DRF error payloads into a toast string instead of hand-rolling error parsing.
- **User-facing strings** — Traditional Chinese, consistent with the rest of the app.
- **Firebase optional** — code must degrade gracefully when `VITE_FIREBASE_*` is unset (`isFirebaseConfigured` guards Google-login UI); don't assume `auth` is non-null.
- **Type contracts** — `types/*.ts` mirror the backend's serializers; when the backend API changes, update the matching type file and check `scheduling-api/docs/FRONTEND_API.md` for the new shape.

## Cross-repo context

The backend lives in the sibling repo `scheduling-api/` (own CLAUDE.md, own
git history). API contracts are documented there in
`docs/FRONTEND_API.md` (flat endpoint reference) and
`docs/PHASE_{1,2,3}_FRONTEND_GUIDE.md` (per-phase context/UX notes); Swagger
is served at `/api/docs/` when the backend dev server is running. Recent
cross-repo handoffs for this frontend are tracked in dated files at the repo
root (e.g. `FRONTEND_HANDOFF_2026-10-31.md`) — check the most recent one
before assuming a feature is unimplemented.
