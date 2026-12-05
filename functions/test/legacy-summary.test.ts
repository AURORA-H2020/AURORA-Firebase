import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import { summariseUserData } from "../src/shared-functions/export-user-data/summarise-user-data";
import {
	LEGACY_BLACKLIST,
	LEGACY_EXPORT_TIME,
	LEGACY_KNOWN_LOCATIONS,
	legacyUsers,
} from "./fixtures/legacy-users";

/*
 * Regression test: the summary without the new fields must equal the output of the original
 * (pre-refactor) transformUserData for the same fixture. The expected JSON was generated from the
 * original code with test/fixtures/generate-legacy-summary.sh.
 */

const EXPECTED_PATH = resolve(
	__dirname,
	"../../test/fixtures/legacy-summary.expected.json",
);

/**
 * Removes the fields added for activity and origin reporting.
 * @param {unknown} summary - The summary.
 * @return {unknown} A deep copy without the new fields.
 */
function stripNewFields(summary: unknown): unknown {
	return JSON.parse(JSON.stringify(summary), (key, value) =>
		[
			"activeUsersLast28Days",
			"activeUsersPrevious28Days",
			"usersWithActiveRecurringRule",
			"consumptionsByOrigin",
		].includes(key)
			? undefined
			: value,
	);
}

describe("legacy summary fields", () => {
	it("match the output of the original transformUserData", () => {
		const expected = JSON.parse(readFileSync(EXPECTED_PATH, "utf8"));
		const { summary, diagnostics } = summariseUserData(legacyUsers(), {
			userIdBlacklist: LEGACY_BLACKLIST,
			exportTime: LEGACY_EXPORT_TIME,
			knownLocations: LEGACY_KNOWN_LOCATIONS,
		});

		assert.deepEqual(stripNewFields(summary), expected);
		// the fixture only uses valid labels
		assert.equal(diagnostics.unknownCountries, 0);
		assert.equal(diagnostics.unknownCities, 0);
		assert.equal(diagnostics.unknownGenders, 0);
	});

	it("strips exactly the four new fields", () => {
		const { summary } = summariseUserData(legacyUsers(), {
			userIdBlacklist: LEGACY_BLACKLIST,
			exportTime: LEGACY_EXPORT_TIME,
			knownLocations: LEGACY_KNOWN_LOCATIONS,
		});
		const city = summary.countries[0].cities[0];
		assert.deepEqual(Object.keys(city.users).sort(), [
			"activeUsersLast28Days",
			"activeUsersPrevious28Days",
			"consumptionsCount",
			"genders",
			"userCount",
			"usersWithActiveRecurringRule",
		]);
		assert.ok(city.categories.every((c) => c.consumptionsByOrigin));
	});
});
