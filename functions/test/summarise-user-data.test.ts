import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Timestamp } from "firebase-admin/firestore";
import type { Consumption } from "../src/models/consumption/consumption";
import type { ConsumptionSummary } from "../src/models/consumption-summary/consumption-summary";
import type { GlobalSummary } from "../src/models/global-summary/global-summary";
import type { GlobalSummaryCity } from "../src/models/global-summary/city/global-summary-city";
import type { RecurringConsumption } from "../src/models/recurring-consumption/recurring-consumption";
import {
	getActivityWindow,
	getConsumptionOrigin,
	summariseUserData,
	timestampToMillis,
	type ConsolidatedUsers,
	type UserWithSubCollections,
} from "../src/shared-functions/export-user-data/summarise-user-data";

const DAY = 24 * 60 * 60 * 1000;
// Monday 7 December 2026, 00:30 Europe/Berlin
const EXPORT_TIME = Date.UTC(2026, 11, 6, 23, 30);

function consumption(
	overrides: Partial<Consumption> & { createdAtMillis?: number } = {},
): Consumption {
	const { createdAtMillis, ...rest } = overrides;
	return {
		category: "transportation",
		value: 10,
		carbonEmissions: 1,
		energyExpended: 2,
		transportation: {
			transportationType: "fuelCar",
			dateOfTravel: Timestamp.fromMillis(EXPORT_TIME - 400 * DAY),
		},
		createdAt: Timestamp.fromMillis(createdAtMillis ?? EXPORT_TIME - 400 * DAY),
		...rest,
	};
}

function recurringRule(isEnabled: unknown): RecurringConsumption {
	return {
		createdAt: Timestamp.fromMillis(EXPORT_TIME - 500 * DAY),
		isEnabled,
		category: "transportation",
		frequency: { unit: "daily" },
	} as RecurringConsumption;
}

function user(
	overrides: Partial<UserWithSubCollections> = {},
): UserWithSubCollections {
	return {
		firstName: "First",
		lastName: "Last",
		country: "country-a",
		city: "city-a",
		consumptions: [],
		consumptionSummaries: [],
		recurringConsumptions: [],
		...overrides,
	};
}

function findCity(
	summary: GlobalSummary,
	countryID: string,
	cityID: string,
): GlobalSummaryCity {
	const city = summary.countries
		.find((country) => country.countryID === countryID)
		?.cities.find((c) => c.cityID === cityID);
	assert.ok(city, `city ${countryID}/${cityID} not found`);
	return city;
}

function summarise(users: ConsolidatedUsers, blacklist: string[] = []) {
	return summariseUserData(users, blacklist, EXPORT_TIME);
}

describe("getActivityWindow", () => {
	const cases: [string, number, ReturnType<typeof getActivityWindow>][] = [
		["export time itself", EXPORT_TIME, undefined],
		["after export time", EXPORT_TIME + 1, undefined],
		["1 ms before export time", EXPORT_TIME - 1, "last"],
		["exactly 28 days before", EXPORT_TIME - 28 * DAY, "last"],
		["28 days + 1 ms before", EXPORT_TIME - 28 * DAY - 1, "previous"],
		["exactly 56 days before", EXPORT_TIME - 56 * DAY, "previous"],
		["56 days + 1 ms before", EXPORT_TIME - 56 * DAY - 1, undefined],
	];
	for (const [name, millis, expected] of cases) {
		it(name, () => {
			assert.equal(getActivityWindow(millis, EXPORT_TIME), expected);
		});
	}
});

describe("getConsumptionOrigin", () => {
	it("no marker is manual", () => {
		assert.equal(getConsumptionOrigin({}), "manual");
	});
	it("empty or null markers are manual", () => {
		assert.equal(
			getConsumptionOrigin({
				generatedByRecurringConsumptionId: "",
				generatedByPvInvestmentId: null as unknown as string,
			}),
			"manual",
		);
	});
	it("recurring marker is recurring", () => {
		assert.equal(
			getConsumptionOrigin({ generatedByRecurringConsumptionId: "r1" }),
			"recurring",
		);
	});
	it("PV marker is pvInvestment", () => {
		assert.equal(
			getConsumptionOrigin({ generatedByPvInvestmentId: "pv1" }),
			"pvInvestment",
		);
	});
	it("PV marker wins over recurring marker", () => {
		assert.equal(
			getConsumptionOrigin({
				generatedByRecurringConsumptionId: "r1",
				generatedByPvInvestmentId: "pv1",
			}),
			"pvInvestment",
		);
	});
});

describe("timestampToMillis", () => {
	it("accepts Firestore timestamps, Dates and plain seconds objects", () => {
		assert.equal(timestampToMillis(Timestamp.fromMillis(1234567)), 1234567);
		assert.equal(timestampToMillis(new Date(1234567)), 1234567);
		assert.equal(
			timestampToMillis({ seconds: 1234, nanoseconds: 567000000 }),
			1234567,
		);
	});
	it("rejects missing and invalid values", () => {
		for (const value of [
			undefined,
			null,
			"2026-12-01T00:00:00Z",
			1234567,
			{},
			new Date(Number.NaN),
			{ seconds: "1234" },
		]) {
			assert.equal(timestampToMillis(value), undefined, String(value));
		}
	});
});

describe("summariseUserData", () => {
	it("uses the export time as summary date", () => {
		const { summary } = summarise({});
		assert.equal(summary.date, EXPORT_TIME);
		assert.deepEqual(summary.countries, []);
	});

	it("counts active users per window from manual consumptions only", () => {
		const { summary } = summarise({
			// manual in last window (boundary) and previous window: counted in both, once each
			bothWindows: user({
				consumptions: [
					consumption({ createdAtMillis: EXPORT_TIME - 28 * DAY }),
					consumption({ createdAtMillis: EXPORT_TIME - 1 }),
					consumption({ createdAtMillis: EXPORT_TIME - 56 * DAY }),
				],
			}),
			// only in previous window
			previousOnly: user({
				consumptions: [
					consumption({ createdAtMillis: EXPORT_TIME - 28 * DAY - 1 }),
				],
			}),
			// generated entries in the last window do not make a user active
			generatedOnly: user({
				consumptions: [
					consumption({
						createdAtMillis: EXPORT_TIME - DAY,
						generatedByRecurringConsumptionId: "r1",
					}),
					consumption({
						category: "electricity",
						createdAtMillis: EXPORT_TIME - DAY,
						generatedByPvInvestmentId: "pv1",
					}),
				],
			}),
			// manual, but too old or at/after export time
			outsideWindows: user({
				consumptions: [
					consumption({ createdAtMillis: EXPORT_TIME - 56 * DAY - 1 }),
					consumption({ createdAtMillis: EXPORT_TIME }),
				],
			}),
			noConsumptions: user({ consumptions: undefined }),
		});
		const city = findCity(summary, "country-a", "city-a");
		assert.equal(city.users.userCount, 5);
		assert.equal(city.users.activeUsersLast28Days, 1);
		assert.equal(city.users.activeUsersPrevious28Days, 2);
	});

	it("does not count missing or invalid createdAt as activity and reports them", () => {
		const invalid = [
			consumption({ createdAt: undefined as unknown as Timestamp }),
			consumption({ createdAt: "yesterday" as unknown as Timestamp }),
			consumption({ createdAt: null as unknown as Timestamp }),
		];
		const { summary, diagnostics } = summarise({
			u1: user({
				consumptions: [
					...invalid,
					consumption({ createdAtMillis: EXPORT_TIME + DAY }),
					// generated entries with invalid createdAt are irrelevant for activity
					consumption({
						createdAt: undefined as unknown as Timestamp,
						generatedByRecurringConsumptionId: "r1",
					}),
				],
			}),
		});
		const city = findCity(summary, "country-a", "city-a");
		assert.equal(city.users.activeUsersLast28Days, 0);
		assert.equal(city.users.activeUsersPrevious28Days, 0);
		assert.equal(city.users.consumptionsCount, 5);
		assert.deepEqual(diagnostics, {
			manualConsumptionsWithInvalidCreatedAt: 3,
			manualConsumptionsWithFutureCreatedAt: 1,
		});
	});

	it("counts users with at least one enabled recurring rule once", () => {
		const { summary } = summarise({
			twoEnabled: user({
				recurringConsumptions: [recurringRule(true), recurringRule(true)],
			}),
			mixed: user({
				recurringConsumptions: [recurringRule(false), recurringRule(true)],
			}),
			disabledOnly: user({
				recurringConsumptions: [recurringRule(false), recurringRule("true")],
			}),
			noRules: user({ recurringConsumptions: undefined }),
		});
		const city = findCity(summary, "country-a", "city-a");
		assert.equal(city.users.usersWithActiveRecurringRule, 2);
	});

	it("splits consumptions by origin per category, summing to consumptionsCount", () => {
		const { summary } = summarise({
			u1: user({
				consumptions: [
					consumption(),
					consumption({ generatedByRecurringConsumptionId: "r1" }),
					consumption({ generatedByRecurringConsumptionId: "r1" }),
					// no transportation type: skipped for sources, still counted
					consumption({ transportation: undefined }),
					consumption({
						category: "electricity",
						transportation: undefined,
						generatedByPvInvestmentId: "pv1",
						generatedByRecurringConsumptionId: "r2",
					}),
					consumption({ category: "electricity", transportation: undefined }),
					// no heating fuel: skipped for sources, still counted
					consumption({ category: "heating", transportation: undefined }),
				],
			}),
			u2: user({
				consumptions: [
					consumption({ generatedByRecurringConsumptionId: "r3" }),
				],
			}),
		});
		const city = findCity(summary, "country-a", "city-a");
		const byCategory = Object.fromEntries(
			city.categories.map((c) => [c.category, c]),
		);
		assert.deepEqual(byCategory.transportation.consumptionsByOrigin, {
			manual: 2,
			recurring: 3,
			pvInvestment: 0,
		});
		assert.deepEqual(byCategory.electricity.consumptionsByOrigin, {
			manual: 1,
			recurring: 0,
			pvInvestment: 1,
		});
		assert.deepEqual(byCategory.heating.consumptionsByOrigin, {
			manual: 1,
			recurring: 0,
			pvInvestment: 0,
		});
		let total = 0;
		for (const category of city.categories) {
			const { manual, recurring, pvInvestment } = category.consumptionsByOrigin;
			assert.equal(manual + recurring + pvInvestment, category.consumptionsCount);
			total += category.consumptionsCount;
		}
		assert.equal(total, city.users.consumptionsCount);
	});

	it("initialises consumptionsByOrigin for categories that only come from consumption summaries", () => {
		const summaryDoc: ConsumptionSummary = {
			year: 2026,
			version: "1",
			carbonEmission: { total: 1 },
			energyExpended: { total: 1 },
			categories: [
				{
					category: "heating",
					carbonEmission: { total: 1, label: "B" },
					energyExpended: { total: 1, label: "C" },
					consumptionDays: {},
				},
			],
			months: [],
		};
		const { summary } = summarise({
			u1: user({ consumptionSummaries: [summaryDoc] }),
		});
		const heating = findCity(summary, "country-a", "city-a").categories.find(
			(c) => c.category === "heating",
		);
		assert.ok(heating);
		assert.equal(heating.consumptionsCount, 0);
		assert.deepEqual(heating.consumptionsByOrigin, {
			manual: 0,
			recurring: 0,
			pvInvestment: 0,
		});
	});

	it("excludes blacklisted users from all counts", () => {
		const activeWithRule = () =>
			user({
				consumptions: [
					consumption({ createdAtMillis: EXPORT_TIME - DAY }),
					consumption({ createdAtMillis: EXPORT_TIME - 30 * DAY }),
					consumption({ createdAt: undefined as unknown as Timestamp }),
				],
				recurringConsumptions: [recurringRule(true)],
			});
		const { summary, diagnostics } = summarise(
			{ kept: activeWithRule(), blocked: activeWithRule() },
			["blocked"],
		);
		const city = findCity(summary, "country-a", "city-a");
		assert.equal(city.users.userCount, 1);
		assert.equal(city.users.consumptionsCount, 3);
		assert.equal(city.users.activeUsersLast28Days, 1);
		assert.equal(city.users.activeUsersPrevious28Days, 1);
		assert.equal(city.users.usersWithActiveRecurringRule, 1);
		assert.equal(city.categories[0].consumptionsByOrigin.manual, 3);
		assert.equal(diagnostics.manualConsumptionsWithInvalidCreatedAt, 1);
	});

	it("assigns users without country or city to otherCountry / otherCity", () => {
		const active = (overrides: Partial<UserWithSubCollections>) =>
			user({
				consumptions: [consumption({ createdAtMillis: EXPORT_TIME - DAY })],
				recurringConsumptions: [recurringRule(true)],
				...overrides,
			});
		const { summary } = summarise({
			noCity: active({ city: undefined }),
			noCityNull: active({ city: null as unknown as string }),
			noCountry: active({
				country: undefined as unknown as string,
				city: undefined,
			}),
			regular: active({}),
		});
		const otherCity = findCity(summary, "country-a", "otherCity");
		assert.equal(otherCity.users.userCount, 2);
		assert.equal(otherCity.users.activeUsersLast28Days, 2);
		assert.equal(otherCity.users.usersWithActiveRecurringRule, 2);
		assert.equal(otherCity.categories[0].consumptionsByOrigin.manual, 2);

		const otherCountry = findCity(summary, "otherCountry", "otherCity");
		assert.equal(otherCountry.users.userCount, 1);
		assert.equal(otherCountry.users.activeUsersLast28Days, 1);
		assert.equal(otherCountry.users.usersWithActiveRecurringRule, 1);

		const regular = findCity(summary, "country-a", "city-a");
		assert.equal(regular.users.activeUsersLast28Days, 1);
	});

	it("does not include user ids in the summary", () => {
		const users: ConsolidatedUsers = {
			"uid-secret-1": user({
				consumptions: [
					consumption({
						createdAtMillis: EXPORT_TIME - DAY,
						generatedByRecurringConsumptionId: "rule-secret-1",
					}),
				],
				recurringConsumptions: [recurringRule(true)],
			}),
			"uid-secret-2": user({ country: undefined as unknown as string }),
		};
		const json = JSON.stringify(summarise(users).summary);
		assert.ok(!json.includes("secret"));
		assert.ok(!json.includes("First"));
	});
});
