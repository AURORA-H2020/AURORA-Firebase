/*
 * Fixture for the legacy regression test (test/legacy-summary.test.ts).
 * Also compiled against the pre-refactor export function by generate-legacy-summary.sh
 * to produce legacy-summary.expected.json. Only uses valid country/city/gender labels,
 * because label validation intentionally changes the output for invalid labels.
 * If you change this file, regenerate the expected JSON with that script.
 */
import { Timestamp } from "firebase-admin/firestore";
import type { Consumption } from "../../src/models/consumption/consumption";
import type { ConsumptionSummary } from "../../src/models/consumption-summary/consumption-summary";
import type { RecurringConsumption } from "../../src/models/recurring-consumption/recurring-consumption";
import type { User } from "../../src/models/user/user";

interface FixtureUser extends User {
	consumptions?: Consumption[];
	consumptionSummaries?: ConsumptionSummary[];
	recurringConsumptions?: RecurringConsumption[];
}

const DAY = 24 * 60 * 60 * 1000;

// Monday 7 December 2026, 00:30 Europe/Berlin
export const LEGACY_EXPORT_TIME = Date.UTC(2026, 11, 6, 23, 30);

export const LEGACY_BLACKLIST = ["user-blacklisted"];

export const LEGACY_KNOWN_LOCATIONS = new Map([
	["country-dk", new Set(["city-aarhus", "city-odense"])],
	["country-pt", new Set(["city-evora"])],
	["country-eu", new Set<string>()],
]);

const at = (daysAgo: number) =>
	Timestamp.fromMillis(LEGACY_EXPORT_TIME - daysAgo * DAY);

function transport(
	type: string | undefined,
	value: number,
	extra: Partial<Consumption> = {},
): Consumption {
	return {
		category: "transportation",
		value,
		carbonEmissions: value * 0.2,
		energyExpended: value * 0.5,
		transportation: type
			? ({ transportationType: type, dateOfTravel: at(3) } as never)
			: undefined,
		createdAt: at(3),
		...extra,
	};
}

function electricity(
	source: string | undefined,
	value: number,
	extra: Partial<Consumption> = {},
): Consumption {
	return {
		category: "electricity",
		value,
		carbonEmissions: value * 0.3,
		energyExpended: value,
		electricity: {
			householdSize: 2,
			startDate: at(60),
			endDate: at(30),
			...(source ? { electricitySource: source } : {}),
		} as never,
		createdAt: at(10),
		...extra,
	};
}

function heating(
	fuel: string | undefined,
	value: number,
	extra: Partial<Consumption> = {},
): Consumption {
	return {
		category: "heating",
		value,
		carbonEmissions: value * 0.25,
		energyExpended: value * 1.1,
		heating: {
			householdSize: 3,
			startDate: at(90),
			endDate: at(60),
			...(fuel ? { heatingFuel: fuel } : {}),
		} as never,
		createdAt: at(40),
		...extra,
	};
}

type SummaryCategory = ConsumptionSummary["categories"][number];

function summaryCategory(
	category: SummaryCategory["category"],
	carbonLabel: string | undefined,
	energyLabel: string | undefined,
): SummaryCategory {
	return {
		category,
		carbonEmission: { total: 10, label: carbonLabel },
		energyExpended: { total: 20, label: energyLabel },
		consumptionDays: {},
	};
}

function summaryMonth(
	number: number,
	categories: [SummaryCategory["category"], number, number][],
): ConsumptionSummary["months"][number] {
	return {
		number,
		carbonEmission: { total: 0 },
		energyExpended: { total: 0 },
		categories: categories.map(([category, carbon, energy]) => ({
			category,
			carbonEmission: { total: carbon },
			energyExpended: { total: energy },
		})),
	};
}

function summary(
	year: number,
	categories: SummaryCategory[],
	months: ConsumptionSummary["months"],
): ConsumptionSummary {
	return {
		year,
		version: "1.0.0",
		carbonEmission: { total: 0 },
		energyExpended: { total: 0 },
		categories,
		months,
	};
}

function rule(isEnabled: boolean): RecurringConsumption {
	return {
		createdAt: at(400),
		isEnabled,
		category: "transportation",
		frequency: { unit: "daily" },
	};
}

const base = { firstName: "First", lastName: "Last" };

/**
 * Creates the fixture users. Insertion order matters (it determines array order in the summary).
 * @return {Record<string, FixtureUser>} The users keyed by user ID.
 */
export function legacyUsers(): Record<string, FixtureUser> {
	return {
		"user-1": {
			...base,
			country: "country-dk",
			city: "city-aarhus",
			gender: "male",
			consumptions: [
				transport("fuelCar", 10),
				transport("bike", 5, { generatedByRecurringConsumptionId: "rule-1" }),
				transport("fuelCar", 7, { generatedByRecurringConsumptionId: "rule-1" }),
				transport(undefined, 3),
				electricity("default", 100),
				electricity(undefined, 50),
				electricity("homePhotovoltaics", 20),
				electricity("pvInvestment", -30, { generatedByPvInvestmentId: "pv-1" }),
				heating("oil", 200),
				heating(undefined, 40),
			],
			consumptionSummaries: [
				summary(
					2026,
					[
						summaryCategory("transportation", "B", "C"),
						summaryCategory("electricity", "A+", "Z"),
					],
					[
						summaryMonth(11, [["transportation", 4, 8]]),
						summaryMonth(2, [
							["transportation", 1, 2],
							["electricity", 3, 4],
						]),
					],
				),
				summary(
					2024,
					[summaryCategory("heating", undefined, "G")],
					[summaryMonth(1, [["heating", 5, 6]])],
				),
			],
			recurringConsumptions: [rule(true), rule(false)],
		},
		"user-2": {
			...base,
			country: "country-dk",
			city: "city-aarhus",
			gender: "female",
			consumptions: [
				transport("bike", 2),
				heating("district", 80),
				electricity("default", 10),
			],
			consumptionSummaries: [
				summary(
					2026,
					[
						summaryCategory("transportation", "B", "C"),
						summaryCategory("heating", "D", "D"),
					],
					[
						summaryMonth(2, [["transportation", 2, 3]]),
						summaryMonth(5, [["heating", 7, 9]]),
					],
				),
				summary(
					2025,
					[summaryCategory("transportation", "A", "A")],
					[summaryMonth(12, [["transportation", 1, 1]])],
				),
			],
		},
		"user-blacklisted": {
			...base,
			country: "country-dk",
			city: "city-aarhus",
			gender: "male",
			consumptions: [transport("plane", 1000), heating("oil", 500)],
			consumptionSummaries: [
				summary(
					2026,
					[summaryCategory("transportation", "G", "G")],
					[summaryMonth(1, [["transportation", 100, 100]])],
				),
			],
			recurringConsumptions: [rule(true)],
		},
		"user-3-no-city": {
			...base,
			country: "country-dk",
			gender: "nonBinary",
			consumptions: [transport("electricCar", 15)],
		},
		"user-4-no-country": {
			...base,
			country: undefined as unknown as string,
			consumptions: [heating("naturalGas", 60)],
			consumptionSummaries: [
				summary(
					2025,
					[summaryCategory("heating", "E", "F")],
					[summaryMonth(3, [["heating", 2, 2]])],
				),
			],
		},
		"user-5": {
			...base,
			country: "country-pt",
			city: "city-evora",
			gender: "other",
			consumptions: [],
			recurringConsumptions: [rule(true)],
		},
		"user-6-no-subcollections": {
			...base,
			country: "country-pt",
			city: "city-evora",
			gender: "female",
		},
		"user-7": {
			...base,
			country: "country-dk",
			city: "city-odense",
			gender: "male",
			consumptions: [
				transport("metroTramOrUrbanLightTrain", 12, {
					generatedByRecurringConsumptionId: "rule-7",
				}),
			],
		},
		"user-8-eu": {
			...base,
			country: "country-eu",
			gender: "female",
			consumptions: [electricity("defaultGreenProvider", 70)],
		},
		"user-9-no-city-no-gender": {
			...base,
			country: "country-dk",
			consumptions: [transport("walking", 1)],
		},
	};
}
