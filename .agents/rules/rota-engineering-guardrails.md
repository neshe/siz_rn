# ROTA Engineering Guardrails (Always Active)

Before designing, modifying, or verifying **any** feature in this repository:

1. **Read Project Docs First**:
   - Always consult `docs/BLUEPRINTS.md`, `docs/FEATURE_PARITY_MANIFEST.md`, `docs/PERMISSION_MATRIX.md`, and `docs/ERROR_CODES.md` before proposing or coding changes.
   - Every new tab, record type, or feature must comply with `docs/FEATURE_PARITY_MANIFEST.md` unless the user explicitly overrides a rule.

2. **6-Layer Propagation Checklist** (Whenever adding/changing a field or permission):
   1. Oracle SQL migration + `database/00_deploy_final_schema.sql` (verify every `CHECK_USER_ACCESS` call has matching `OUT` params and local `DECLARE` variables).
   2. `backend/InfoTrack.Auth/` (`AuthOracleRepository.cs`).
   3. `backend/InfoTrack.Api/` (`Dtos.cs`, `FiberDtos.cs`, `IFieldRepository.cs`, `OracleFieldRepository*.cs`, `InMemoryFieldRepository.cs`, `Program.cs`).
   4. `admin-web/index.html` (manageable via corporate tables, no server URL exposed in login/topbar).
   5. `mobile/src/types/` AND **`mobile/src/api/infoTrackApiClient.ts`** (never drop new fields in manual JSON parsers like `fetchBootstrap`!).
   6. Mobile screens (`FieldCaptureScreen.tsx`, `FiberSpliceScreen.tsx`, `CaptureLocationMap.tsx`, `AppContext.tsx`).

3. **Unique Error Codes**:
   - Every new user-facing error message in `mobile/` MUST use `withErrorCode(ROTA_ERR.XXX, ...)` or `formatFriendlyError(...)` and be documented in `docs/ERROR_CODES.md`.

4. **Mandatory Pre-Build Verification**:
   - Before declaring any code change done or building an APK, ALWAYS run `./scripts/verify-all.sh` and confirm **0 errors** (TypeScript, inline WebView Leaflet JS undefined-variable & syntax check, `infoTrackApiClient.ts` permission-field parity check, Oracle PL/SQL `CHECK_USER_ACCESS` arg-count check).

5. **Security & UX Invariants**:
   - Never display server URLs or underlying auth technology jargon (`Active Directory`, `LDAP`, `OAuth`, `PKCE`, `OpenIddict`) on end-user or admin login screens.
   - Hide all `Aktar` / upload buttons whenever records are `SYNCED` (never show a stale `"Tamam"` upload button).
