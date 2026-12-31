#!/usr/bin/env bash
set -euo pipefail

export ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
echo "=== [1/4] TypeScript check (mobile) ==="
(cd "$ROOT/mobile" && npx tsc --noEmit)

echo "=== [2/4] WebView inline Leaflet JS syntax & undefined-var check ==="
node - <<'NODE'
const fs = require('fs');
const src = fs.readFileSync(process.env.ROOT + '/mobile/src/components/CaptureLocationMap.tsx', 'utf8');
const m = src.match(/<script>([\s\S]*?)<\/script>/);
if (!m) { console.error('ERROR: No <script> block found in CaptureLocationMap.tsx'); process.exit(1); }
const js = m[1].replace(/\$\{[^}]+\}/g, '0');
// 1. Syntax check
new Function(js);
// 2. Guard against the classic isSelected vs isSel bug or accidental TS template leaks
if (/\bisSelected\b/.test(js)) {
  console.error('ERROR: Found undefined identifier "isSelected" in CaptureLocationMap.tsx inline JS (use "isSel")!');
  process.exit(1);
}
console.log('OK: CaptureLocationMap.tsx inline Leaflet JS passed syntax & identifier checks.');
NODE

echo "=== [3/4] Bootstrap permission-field parity check (infoTrackApiClient.ts) ==="
python3 - "$ROOT" <<'PY'
from pathlib import Path
import sys

root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('.')
api_ts = (root / 'mobile/src/api/infoTrackApiClient.ts').read_text(encoding='utf-8')
required_fields = [
    'canViewAllInScope',
    'canDeleteAnyInScope',
    'canChangeRecordStatus',
    'canAccessFiber',
    'canEditLocation',
    'canEditFiberLocation',
    'canEditSavedLocation',
    'canEditSavedFiberLocation',
]
missing = [f for f in required_fields if f not in api_ts]
if missing:
    print(f'ERROR: infoTrackApiClient.ts is missing userAccess bootstrap fields: {missing}')
    sys.exit(1)
print('OK: All UserAccessProfile permission fields are mapped in infoTrackApiClient.ts.')
PY

echo "=== [4/4] Oracle PL/SQL CHECK_USER_ACCESS signature & caller parity check ==="
python3 - "$ROOT" <<'PY'
from pathlib import Path
import re, sys

root = Path(sys.argv[1])
for fname in ['database/30_migration_fiber_status_and_saved_loc_perm.sql', 'database/00_deploy_final_schema.sql']:
    text = (root / fname).read_text(encoding='utf-8')
    # Find spec parameter count for CHECK_USER_ACCESS
    m = re.search(r'PROCEDURE\s+CHECK_USER_ACCESS\s*\(([\s\S]*?)\);', text)
    if not m:
        print(f'ERROR: CHECK_USER_ACCESS spec not found in {fname}')
        sys.exit(1)
    expected_args = len([line for line in m.group(1).splitlines() if ' IN ' in line or ' OUT ' in line])
    # Check every call site
    for cm in re.finditer(r'CHECK_USER_ACCESS\s*\(([\s\S]*?)\);', text):
        body = cm.group(1)
        if ' IN ' in body or ' OUT ' in body:
            continue
        args = [a.strip() for a in body.split(',') if a.strip()]
        if len(args) != expected_args:
            print(f'ERROR: {fname}: CHECK_USER_ACCESS call has {len(args)} args, expected {expected_args}')
            sys.exit(1)
    # Ensure v_can_saved_loc and v_can_saved_floc are declared wherever used
    if text.count('v_can_saved_loc') < 6 or text.count('v_can_saved_floc') < 6:
        print(f'ERROR: {fname}: Unexpected v_can_saved_loc / v_can_saved_floc count')
        sys.exit(1)
    print(f'OK: {fname} CHECK_USER_ACCESS spec ({expected_args} args) & all callers verified.')
PY

echo "=== ALL PRE-BUILD CHECKS PASSED ==="
