#!/usr/bin/env bash
# Regenerates legacy-summary.expected.json with the ORIGINAL (pre-refactor) transformUserData.
# Usage (from functions/, after npm ci): test/fixtures/generate-legacy-summary.sh [git-ref]
# Default ref 5f67e86 is the last commit before the export aggregation was refactored.
set -euo pipefail

REF="${1:-5f67e86}"
FUNCTIONS_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
REPO_DIR="$(git -C "$FUNCTIONS_DIR" rev-parse --show-toplevel)"
WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

# Original sources at REF, plus the current fixture
git -C "$REPO_DIR" archive "$REF" functions/src functions/tsconfig.json | tar -x -C "$WORK_DIR"
mkdir -p "$WORK_DIR/functions/test/fixtures"
cp "$FUNCTIONS_DIR/test/fixtures/legacy-users.ts" "$WORK_DIR/functions/test/fixtures/"
ln -s "$FUNCTIONS_DIR/node_modules" "$WORK_DIR/functions/node_modules"

# transformUserData is module-private in the original file; export it without changing it
LEGACY_FILE="$WORK_DIR/functions/src/pub-sub/export-user-data.pub-sub.ts"
grep -q "^function transformUserData(" "$LEGACY_FILE"
printf '\nexport { transformUserData };\n' >>"$LEGACY_FILE"

cat >"$WORK_DIR/functions/test/fixtures/generate.ts" <<'TS'
import { writeFileSync } from "node:fs";
import { LEGACY_BLACKLIST, LEGACY_EXPORT_TIME, legacyUsers } from "./legacy-users";

// The original sets `date` from `new Date()`; pin the clock so the output is deterministic
const RealDate = Date;
class FixedDate extends RealDate {
	constructor(...args: unknown[]) {
		if (args.length === 0) super(LEGACY_EXPORT_TIME);
		else super(...(args as [number]));
	}
}
(globalThis as { Date: DateConstructor }).Date = FixedDate as DateConstructor;

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { transformUserData } = require("../../src/pub-sub/export-user-data.pub-sub");
const summary = transformUserData(legacyUsers(), LEGACY_BLACKLIST);
writeFileSync(process.argv[2], JSON.stringify(summary, null, 2) + "\n");
TS

cd "$WORK_DIR/functions"
npx tsc --outDir out --rootDir . --module commonjs --target es2017 --esModuleInterop --strict \
	--skipLibCheck test/fixtures/generate.ts src/pub-sub/export-user-data.pub-sub.ts
# Loading the original module initialises firebase-admin; no credentials or network calls are needed
GCLOUD_PROJECT=demo-legacy-summary FIREBASE_CONFIG='{"projectId":"demo-legacy-summary"}' \
	node out/test/fixtures/generate.js "$FUNCTIONS_DIR/test/fixtures/legacy-summary.expected.json"
echo "Wrote test/fixtures/legacy-summary.expected.json from $REF"
