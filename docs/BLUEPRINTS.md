# ROTA — Agreed Architecture & Blueprints Index

Always review this index and the linked documents before starting any new feature or modification.

1. **[Feature Parity & Architecture Manifest](FEATURE_PARITY_MANIFEST.md)**: Mandatory cross-module parity rules (RBAC, Map/Location, Durum, Photos, Offline/Background Sync, Admin Panel, UI/UX).
2. **[Corporate RBAC Permission Matrix](PERMISSION_MATRIX.md)**: Authoritative mapping of `WEB_REPORT.TTRESOURCEACTION` (`APPLICATIONID = 89999`) columns (`READTT`, `INSERTT`, `UPDATETT`, `DELETETT`, `EXECUTETT`, `APPROVAL`) and `SCOPETYPE`/`SUBID`.
3. **[Unique Error Codes Catalog](ERROR_CODES.md)**: Canonical `[ROTA-XXX-NNN]` codes displayed in mobile UI for fast user-report debugging.

## Key Architectural Decisions (Locked)
- **3-Tier Separation** (branch `feature/api-separation`):
  - `backend/InfoTrack.Auth/` (`:30501`): OAuth2/OIDC PKCE login + token server, pure PEM RSA-2048 keys (`keys/signing-public.cer` + `keys/signing-private.key`), strict absolute 16h `session_exp`, zero tech jargon on login HTML, no server URL displayed.
  - `backend/InfoTrack.Api/` (`:30500`): Pure JSON Resource API (zero HTML, zero `wwwroot/`, zero LDAP; validates JWTs locally with `keys/signing-public.cer`).
  - `admin-web/` (`:30502`): Standalone static SPA authenticated via `rota-admin` PKCE; reads endpoints from `config.js` without displaying server URL in topbar.
- **Mobile Environments**:
  - `mobile/.env.test` & `mobile/.env.production` built via `./mobile/build-apk.sh test|release`.
- **Oracle Schema**:
  - Schema `ROTA` (no login); app runs as `DESKTOP_USR` with `ALTER SESSION SET CURRENT_SCHEMA = ROTA`.
  - Direct `GRANT SELECT` to `ROTA` on all 7 corporate tables (`GISMASTER.USER_DEFINITIONS`, `GISMASTER.CITY_ATTRIBUTES`, `WEB_REPORT.TTROLE`, `WEB_REPORT.TTUSERROLE`, `WEB_REPORT.TTRESOURCE`, `WEB_REPORT.TTRESOURCEACTION`, `WEB_REPORT.MUDURLUK_LISTE`) is mandatory for `ROTA.PKG_FIELD_TRACK` Definer's Rights compilation.
  - Latest migration: `database/30_migration_fiber_status_and_saved_loc_perm.sql` (synced to `database/00_deploy_final_schema.sql`).
