# ROTA — Unique Error Codes Catalog

All user-facing errors in the mobile app append `[ROTA-XXX-NNN]` via `mobile/src/utils/errorCodes.ts` and `mobile/src/utils/friendlyError.ts`.

| Code | Category | Meaning / Cause |
|---|---|---|
| `ROTA-AUTH-101` | Auth | Session expired, token invalid, or logged in from another device (HTTP 401) |
| `ROTA-AUTH-102` | Auth | Forbidden action (HTTP 403) |
| `ROTA-AUTH-103` | Auth | User lacks `APPROVAL` (`canChangeRecordStatus`) permission |
| `ROTA-SYNC-201` | Sync | HTTP request timed out / aborted |
| `ROTA-SYNC-202` | Sync | Server unreachable / DNS / socket / network failure |
| `ROTA-SYNC-203` | Sync | Unexpected non-JSON response from server |
| `ROTA-FBR-301` | Fiber | Attempted Save/Sync on ODF with 0 OFDC/OFSD rafs |
| `ROTA-FBR-302` | Fiber | OFEB raf has 0 splice cassettes |
| `ROTA-FBR-303` | Fiber | OFBB raf has 0 patch ports |
| `ROTA-FBR-304` | Fiber | OFSB/OTHER raf has neither patch ports nor splice cassettes |
| `ROTA-FBR-305` | Fiber | Fiber photo count below `FIBER_MIN_PHOTO_COUNT` |
| `ROTA-FBR-306` | Fiber | `PATCH /api/v1/fiber/enclosures/{guid}/status` failed |
| `ROTA-LOC-401` | Location | User lacks `UPDATETT` (`canEditSavedFiberLocation`) to relocate saved Fiber record |
| `ROTA-API-500` | API | Server rejected payload validation (HTTP 400) |
| `ROTA-API-504` | API | Endpoint or resource not found (HTTP 404) |
| `ROTA-API-505` | API | Server internal error (HTTP 5xx) |
| `ROTA-API-599` | API | Unclassified fallback error |
