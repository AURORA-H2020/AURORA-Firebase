import type { Consumption } from "../../models/consumption/consumption";
import type { ConsumptionCategory } from "../../models/consumption/consumption-category";
import type { ConsumptionSummary } from "../../models/consumption-summary/consumption-summary";
import type { GlobalSummaryCategorySource } from "../../models/global-summary/city/category/category-source/global-summary-category-source";
import type { GlobalSummaryCategory } from "../../models/global-summary/city/category/global-summary-category";
import type { GlobalSummaryConsumptionsByOrigin } from "../../models/global-summary/city/category/global-summary-consumptions-by-origin";
import type { GlobalSummaryCategoryTemporalMonth } from "../../models/global-summary/city/category/temporal/global-summary-category-temporal-month";
import type { GlobalSummaryCategoryTemporalYear } from "../../models/global-summary/city/category/temporal/global-summary-category-temporal-year";
import type { GlobalSummaryDemographicCategory } from "../../models/global-summary/city/demographic-category/global-summary-demographic-category";
import type { GlobalSummaryCity } from "../../models/global-summary/city/global-summary-city";
import type { GlobalSummaryCountry } from "../../models/global-summary/country/global-summary-country";
import type { GlobalSummary } from "../../models/global-summary/global-summary";
import type {
	CategoryLabel,
	Label,
} from "../../models/global-summary/label/consumption-type-labels";
import type { RecurringConsumption } from "../../models/recurring-consumption/recurring-consumption";
import type { User } from "../../models/user/user";
import type { UserGender } from "../../models/user/user-gender";

/*
 * Pure aggregation logic of the `exportUserData` function.
 * No Firebase initialisation or I/O here, so it can be unit tested with fixture data.
 */

export interface UserWithSubCollections extends User {
	consumptions?: Consumption[];
	consumptionSummaries?: ConsumptionSummary[];
	recurringConsumptions?: RecurringConsumption[];
}

export interface ConsolidatedUsers {
	[userId: string]: UserWithSubCollections;
}

/**
 * Known country IDs (`countries/{id}`) mapped to their known city IDs (`countries/{id}/cities/{id}`).
 */
export type KnownLocations = ReadonlyMap<string, ReadonlySet<string>>;

export const OTHER_COUNTRY_ID = "otherCountry";
export const OTHER_CITY_ID = "otherCity";
export const UNKNOWN_GENDER = "unknown";

/**
 * All values of {@link UserGender}. Keep in sync with the type.
 */
export const USER_GENDERS: readonly UserGender[] = [
	"male",
	"female",
	"nonBinary",
	"other",
];

/**
 * Length of one activity window in days.
 */
export const ACTIVITY_WINDOW_DAYS = 28;

const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;
const ACTIVITY_WINDOW_MILLISECONDS = ACTIVITY_WINDOW_DAYS * DAY_IN_MILLISECONDS;

/**
 * How a consumption was created, derived from its origin markers.
 */
export type ConsumptionOrigin = keyof GlobalSummaryConsumptionsByOrigin;

/**
 * Activity window a timestamp falls into, relative to the export time.
 * - `last`: [exportTime - 28 days, exportTime)
 * - `previous`: [exportTime - 56 days, exportTime - 28 days)
 */
export type ActivityWindow = "last" | "previous";

/**
 * Counts about data quality, for logging only. Contains no user data.
 */
export interface SummaryDiagnostics {
	/**
	 * Manual consumptions (no origin marker) of non-blacklisted users with a missing or invalid `createdAt`.
	 * They are not counted as activity.
	 */
	manualConsumptionsWithInvalidCreatedAt: number;
	/**
	 * Manual consumptions of non-blacklisted users with `createdAt` at or after the export time
	 * (e.g. wrong device clock). They are not counted as activity.
	 */
	manualConsumptionsWithFutureCreatedAt: number;
	/**
	 * Non-blacklisted users whose non-empty `country` is not a known country ID (mapped to `otherCountry`).
	 */
	unknownCountries: number;
	/**
	 * Non-blacklisted users whose non-empty `city` is not a known city of their (valid) country,
	 * or whose country is unknown (mapped to `otherCity`).
	 */
	unknownCities: number;
	/**
	 * Non-blacklisted users whose non-empty `gender` is not a known gender (mapped to `unknown`).
	 */
	unknownGenders: number;
}

export interface SummariseUserDataOptions {
	/**
	 * IDs of users to exclude.
	 */
	userIdBlacklist: string[];
	/**
	 * The export time in milliseconds. Activity windows are relative to it.
	 */
	exportTime: number;
	/**
	 * Known countries and cities. User profile values not listed here are not copied into the summary.
	 */
	knownLocations: KnownLocations;
}

export interface NormalisedUserLabels {
	countryID: string;
	cityID: string;
	gender: string;
	isUnknownCountry: boolean;
	isUnknownCity: boolean;
	isUnknownGender: boolean;
}

export interface SummariseUserDataResult {
	summary: GlobalSummary;
	diagnostics: SummaryDiagnostics;
}

/**
 * Determines the origin of a consumption from its markers.
 * A PV investment marker takes precedence over a recurring consumption marker.
 *
 * @param {Consumption} consumption - The consumption.
 * @return {ConsumptionOrigin} The origin of the consumption.
 */
export function getConsumptionOrigin(
	consumption: Pick<
		Consumption,
		"generatedByRecurringConsumptionId" | "generatedByPvInvestmentId"
	>,
): ConsumptionOrigin {
	if (consumption.generatedByPvInvestmentId) return "pvInvestment";
	if (consumption.generatedByRecurringConsumptionId) return "recurring";
	return "manual";
}

/**
 * Converts a Firestore timestamp (or a Date, or a plain `{ seconds, nanoseconds }` object) to milliseconds.
 * Plain objects need integer `seconds` and integer `nanoseconds` in 0..999,999,999.
 *
 * @param {unknown} value - The value to convert.
 * @return {number | undefined} The milliseconds since epoch, or undefined if the value is missing or invalid.
 */
export function timestampToMillis(value: unknown): number | undefined {
	if (value === null || typeof value !== "object") return undefined;

	let millis: number | undefined;
	if (value instanceof Date) {
		millis = value.getTime();
	} else {
		const timestamp = value as {
			toMillis?: unknown;
			seconds?: unknown;
			nanoseconds?: unknown;
		};
		if (typeof timestamp.toMillis === "function") {
			millis = (timestamp.toMillis as () => unknown).call(value) as number;
		} else if (
			Number.isInteger(timestamp.seconds) &&
			Number.isInteger(timestamp.nanoseconds) &&
			(timestamp.nanoseconds as number) >= 0 &&
			(timestamp.nanoseconds as number) <= 999_999_999
		) {
			millis =
				(timestamp.seconds as number) * 1000 +
				Math.floor((timestamp.nanoseconds as number) / 1e6);
		}
	}

	return typeof millis === "number" && Number.isFinite(millis)
		? millis
		: undefined;
}

/**
 * Returns the activity window a timestamp falls into.
 *
 * @param {number} millis - The timestamp in milliseconds.
 * @param {number} exportTime - The export time in milliseconds.
 * @return {ActivityWindow | undefined} The window, or undefined if outside both windows.
 */
export function getActivityWindow(
	millis: number,
	exportTime: number,
): ActivityWindow | undefined {
	if (millis >= exportTime) return undefined;
	if (millis >= exportTime - ACTIVITY_WINDOW_MILLISECONDS) return "last";
	if (millis >= exportTime - 2 * ACTIVITY_WINDOW_MILLISECONDS) {
		return "previous";
	}
	return undefined;
}

/**
 * Checks if the user has at least one enabled recurring consumption rule.
 *
 * @param {UserWithSubCollections} user - The user.
 * @return {boolean} True if at least one rule has `isEnabled === true`.
 */
export function hasActiveRecurringRule(user: UserWithSubCollections): boolean {
	return (user.recurringConsumptions ?? []).some(
		(recurringConsumption) => recurringConsumption?.isEnabled === true,
	);
}

/**
 * Checks if a profile value is missing or empty (these use the fallback without being reported).
 *
 * @param {unknown} value - The profile value.
 * @return {boolean} True if the value is undefined, null or an empty string.
 */
function isMissing(value: unknown): boolean {
	return value === undefined || value === null || value === "";
}

/**
 * Maps the owner-writable profile fields country, city and gender to known values,
 * so that free text (e.g. a user ID) never ends up in the public summary.
 * Missing, empty or unknown values use the fallbacks `otherCountry`, `otherCity` and `unknown`.
 * A city is only kept if it belongs to the user's (known) country.
 *
 * @param {Pick<User, "country" | "city" | "gender">} user - The user profile.
 * @param {KnownLocations} knownLocations - Known countries and their cities.
 * @return {NormalisedUserLabels} The labels to use for lookup and creation.
 */
export function normaliseUserLabels(
	user: Pick<User, "country" | "city" | "gender">,
	knownLocations: KnownLocations,
): NormalisedUserLabels {
	const country: unknown = user.country;
	const city: unknown = user.city;
	const gender: unknown = user.gender;

	const knownCities =
		typeof country === "string" ? knownLocations.get(country) : undefined;
	const countryID = knownCities ? (country as string) : OTHER_COUNTRY_ID;
	const cityID =
		knownCities && typeof city === "string" && knownCities.has(city)
			? city
			: OTHER_CITY_ID;
	const isKnownGender = (USER_GENDERS as readonly unknown[]).includes(gender);

	return {
		countryID,
		cityID,
		gender: isKnownGender ? (gender as string) : UNKNOWN_GENDER,
		isUnknownCountry: !knownCities && !isMissing(country),
		isUnknownCity: cityID === OTHER_CITY_ID && !isMissing(city),
		isUnknownGender: !isKnownGender && !isMissing(gender),
	};
}

/**
 * Transforms the provided export data into a summary object.
 * @param {ConsolidatedUsers} userDataMap - The source data to transform.
 * @param {SummariseUserDataOptions} options - Blacklist, export time and known locations.
 * @returns {SummariseUserDataResult} The summary object and diagnostics for logging.
 */
export function summariseUserData(
	userDataMap: ConsolidatedUsers,
	{ userIdBlacklist, exportTime, knownLocations }: SummariseUserDataOptions,
): SummariseUserDataResult {
	const globalSummary: GlobalSummary = {
		date: exportTime,
		daysPeriod: 1,
		countries: [],
	};
	const diagnostics: SummaryDiagnostics = {
		manualConsumptionsWithInvalidCreatedAt: 0,
		manualConsumptionsWithFutureCreatedAt: 0,
		unknownCountries: 0,
		unknownCities: 0,
		unknownGenders: 0,
	};
	const blacklistedUserIds = new Set(userIdBlacklist);

	for (const userID of Object.keys(userDataMap)) {
		if (blacklistedUserIds.has(userID)) {
			continue; // Skip blacklisted users
		}

		const userData = userDataMap[userID] as UserWithSubCollections;

		const labels = normaliseUserLabels(userData, knownLocations);
		if (labels.isUnknownCountry) diagnostics.unknownCountries++;
		if (labels.isUnknownCity) diagnostics.unknownCities++;
		if (labels.isUnknownGender) diagnostics.unknownGenders++;
		const { countryID, cityID, gender: genderName } = labels;

		let currentCountry = globalSummary.countries.find(
			(e) => e.countryID === countryID,
		);
		if (!currentCountry) {
			globalSummary.countries.push(newCountry(countryID));
			currentCountry = globalSummary.countries.find(
				(e) => e.countryID === countryID,
			);
		}

		let currentCity = currentCountry?.cities.find((e) => e.cityID === cityID);
		if (!currentCity) {
			currentCountry?.cities.push(newCity(cityID));
			currentCity = currentCountry?.cities.find((e) => e.cityID === cityID);
		}

		let currentGender = currentCity?.users.genders.find(
			(e) => e.demographicCategory === genderName,
		);
		if (!currentGender) {
			currentCity?.users.genders.push(newGender(genderName));
			currentGender = currentCity?.users.genders.find(
				(e) => e.demographicCategory === genderName,
			);
		}

		// Type guard to ensure currentGender and currentCity are defined
		if (!currentGender || !currentCity) continue;

		currentGender.count ??= 0;
		currentGender.count++;
		currentCity.users.userCount ??= 0;
		currentCity.users.userCount++;

		if (hasActiveRecurringRule(userData)) {
			currentCity.users.usersWithActiveRecurringRule++;
		}

		let isActiveLast28Days = false;
		let isActivePrevious28Days = false;

		if (hasConsumptions(userData)) {
			if (userData.consumptions) {
				for (const consumption of userData.consumptions) {
					const origin = getConsumptionOrigin(consumption);

					if (origin === "manual") {
						const createdAtMillis = timestampToMillis(consumption.createdAt);
						if (createdAtMillis === undefined) {
							diagnostics.manualConsumptionsWithInvalidCreatedAt++;
						} else if (createdAtMillis >= exportTime) {
							diagnostics.manualConsumptionsWithFutureCreatedAt++;
						} else {
							const activityWindow = getActivityWindow(
								createdAtMillis,
								exportTime,
							);
							if (activityWindow === "last") isActiveLast28Days = true;
							if (activityWindow === "previous") isActivePrevious28Days = true;
						}
					}

					currentCity.users.consumptionsCount =
						(currentCity?.users.consumptionsCount || 0) + 1;

					let category = currentCity?.categories.find(
						(e) => e.category === consumption.category,
					);
					if (!category) {
						currentCity?.categories.push(
							newConsumptionSummary(consumption.category),
						);
						category = currentCity?.categories.find(
							(e) => e.category === consumption.category,
						);
					}

					// Type guard to ensure category is defined
					if (!category) continue;

					category.carbonEmissions =
						(category?.carbonEmissions || 0) +
						(consumption.carbonEmissions || 0);
					category.energyExpended =
						(category?.energyExpended || 0) + (consumption.energyExpended || 0);
					category.consumptionsCount = (category?.consumptionsCount || 0) + 1;
					category.consumptionsByOrigin[origin]++;

					if (consumption.category === "electricity") {
						const inputSource =
							consumption.electricity?.electricitySource || "default";
						let source = category?.categorySource.find(
							(e) => e.source === inputSource,
						);
						if (!source) {
							category?.categorySource.push(newConsumptionSource(inputSource));
							source = category?.categorySource.find(
								(e) => e.source === inputSource,
							);
						}

						// Type guard to ensure source is defined
						if (!source) continue;

						source.carbonEmissions =
							(source?.carbonEmissions || 0) +
							(consumption.carbonEmissions || 0);
						source.energyExpended =
							(source?.energyExpended || 0) + (consumption.energyExpended || 0);
						source.value = (source?.value || 0) + (consumption.value || 0);
						source.count = (source?.count || 0) + 1;
					} else if (consumption.category === "heating") {
						const inputSource = consumption.heating?.heatingFuel;
						if (inputSource) {
							let source = category?.categorySource.find(
								(e) => e.source === inputSource,
							);
							if (!source) {
								category?.categorySource.push(
									newConsumptionSource(inputSource),
								);
								source = category?.categorySource.find(
									(e) => e.source === inputSource,
								);
							}

							// Type guard to ensure source is defined
							if (!source) continue;

							source.carbonEmissions =
								(source?.carbonEmissions || 0) +
								(consumption.carbonEmissions || 0);
							source.energyExpended =
								(source?.energyExpended || 0) +
								(consumption.energyExpended || 0);
							source.value = (source?.value || 0) + (consumption.value || 0);
							source.count = (source?.count || 0) + 1;
						}
					} else if (consumption.category === "transportation") {
						const inputSource = consumption.transportation?.transportationType;
						if (inputSource) {
							let source = category?.categorySource.find(
								(e) => e.source === inputSource,
							);
							if (!source) {
								category?.categorySource.push(
									newConsumptionSource(inputSource),
								);
								source = category?.categorySource.find(
									(e) => e.source === inputSource,
								);
							}

							// Type guard to ensure source is defined
							if (!source) continue;

							source.carbonEmissions =
								(source?.carbonEmissions || 0) +
								(consumption.carbonEmissions || 0);
							source.energyExpended =
								(source?.energyExpended || 0) +
								(consumption.energyExpended || 0);
							source.value = (source?.value || 0) + (consumption.value || 0);
							source.count = (source?.count || 0) + 1;
						}
					}
				}
			}
		}

		if (isActiveLast28Days) currentCity.users.activeUsersLast28Days++;
		if (isActivePrevious28Days) currentCity.users.activeUsersPrevious28Days++;

		if (hasConsumptionSummary(userData)) {
			if (userData.consumptionSummaries) {
				for (const consumptionSummary of userData.consumptionSummaries) {
					const consumptionSummaryYear = consumptionSummary.year.toString();

					for (const category of consumptionSummary.categories) {
						if (currentCity) {
							currentCity = ensureConsumptionSummary(
								currentCity,
								category.category,
							);
						}

						const currentCategory = currentCity?.categories.find(
							(e) => e.category === category.category,
						);
						let currentYear = currentCategory?.temporal.find(
							(e) => e.year === consumptionSummaryYear,
						);
						if (!currentYear) {
							currentCategory?.temporal.push(
								newSummaryYear(consumptionSummaryYear),
							);
							currentCategory?.temporal.sort(
								(a, b) =>
									Number.parseInt(a.year, 10) - Number.parseInt(b.year, 10),
							);
							currentYear = currentCategory?.temporal.find(
								(e) => e.year === consumptionSummaryYear,
							);
						}

						// Type guard to ensure currentYear is defined
						if (!currentYear) continue;

						const currentCarbonEmissionsLabel = currentYear.categoryLabels.find(
							(e) => e.label === validateLabel(category.carbonEmission.label),
						);

						if (!currentCarbonEmissionsLabel) {
							currentYear.categoryLabels.push(
								newLabel(validateLabel(category.carbonEmission.label)),
							);
						} else {
							currentCarbonEmissionsLabel.carbonEmissions =
								(currentCarbonEmissionsLabel.carbonEmissions || 0) + 1;
						}

						const currentEnergyExpendedLabel = currentYear.categoryLabels.find(
							(e) => e.label === validateLabel(category.energyExpended.label),
						);

						if (!currentEnergyExpendedLabel) {
							currentYear.categoryLabels.push(
								newLabel(validateLabel(category.energyExpended.label)),
							);
						} else {
							currentEnergyExpendedLabel.energyExpended =
								(currentEnergyExpendedLabel.energyExpended || 0) + 1;
						}
					}

					for (const month of consumptionSummary.months) {
						for (const category of month.categories) {
							if (currentCity) {
								currentCity = ensureConsumptionSummary(
									currentCity,
									category.category,
								);
							}

							const currentCategory = currentCity?.categories.find(
								(e) => e.category === category.category,
							);
							let currentYear = currentCategory?.temporal.find(
								(e) => e.year === consumptionSummaryYear,
							);
							if (!currentYear) {
								currentCategory?.temporal.push(
									newSummaryYear(consumptionSummaryYear),
								);
								currentCategory?.temporal.sort(
									(a, b) =>
										Number.parseInt(a.year, 10) - Number.parseInt(b.year, 10),
								);
								currentYear = currentCategory?.temporal.find(
									(e) => e.year === consumptionSummaryYear,
								);
							}
							let currentMonth = currentYear?.data.find(
								(e) => e.month === month.number,
							);
							if (!currentMonth) {
								currentYear?.data.push(newSummaryMonth(month.number));
								currentYear?.data.sort((a, b) => a.month - b.month);
								currentMonth = currentYear?.data.find(
									(e) => e.month === month.number,
								);
							}
							const monthCategory = month.categories.find(
								(e) => e.category === currentCategory?.category,
							);
							if (monthCategory && currentMonth) {
								currentMonth.carbonEmissions =
									(currentMonth?.carbonEmissions || 0) +
									(monthCategory.carbonEmission.total || 0);
								currentMonth.energyExpended =
									(currentMonth?.energyExpended || 0) +
									(monthCategory.energyExpended.total || 0);
								currentMonth.activeUsers = (currentMonth?.activeUsers || 0) + 1;
							}
						}
					}
				}
			}
		}
	}

	return { summary: globalSummary, diagnostics };
}

/**
 * Creates a new country object with the given country ID.
 *
 * @param {string} countryID - The ID of the country.
 * @return {GlobalSummaryCountry} - The newly created country object.
 */
function newCountry(countryID: string): GlobalSummaryCountry {
	return {
		countryID: countryID,
		cities: [],
	};
}

/**
 * Creates a new city object with the given city ID.
 *
 * @param {string} cityID - The ID of the city.
 * @return {GlobalSummaryCity} - The newly created city object.
 */
function newCity(cityID: string): GlobalSummaryCity {
	return {
		cityID: cityID,
		categories: [],
		users: {
			userCount: 0,
			consumptionsCount: 0,
			activeUsersLast28Days: 0,
			activeUsersPrevious28Days: 0,
			usersWithActiveRecurringRule: 0,
			genders: [],
		},
	};
}

/**
 * Creates a new gender object with the given gender name.
 *
 * @param {string} genderName - The name of the gender.
 * @return {GlobalSummaryDemographicCategory} - The new gender object.
 */
function newGender(genderName: string): GlobalSummaryDemographicCategory {
	return {
		demographicCategory: genderName,
		count: 0,
	};
}

/**
 * Validates the label and returns either the validated label or "unknown".
 *
 * @param {string | undefined} label - The label to be validated
 * @return {Label | "unknown"} The validated label or "unknown"
 */
function validateLabel(label: string | undefined): Label | "unknown" {
	const validLabels = ["A+", "A", "B", "C", "D", "E", "F", "G"];
	if (!label || !validLabels.includes(label)) {
		return "unknown";
	}
	return label as Label;
}

/**
 * Creates a new category label.
 *
 * @param {Label | "unknown"} label - the label for the category
 * @return {CategoryLabel} the newly created category label
 */
function newLabel(label: Label | "unknown"): CategoryLabel {
	return {
		label: label,
		carbonEmissions: 1,
		energyExpended: 1,
	};
}

/**
 * Checks if the user has any consumptions.
 *
 * @param {UserWithSubCollections} user - The user object to check.
 * @return {boolean} Returns true if the user has consumptions, false otherwise.
 */
export function hasConsumptions(user: UserWithSubCollections): boolean {
	const hasConsumptions = user.consumptions && user.consumptions.length > 0;
	return hasConsumptions || false;
}

/**
 * Creates a new consumption source object.
 *
 * @param {string} inputSource - The input source for the consumption.
 * @return {GlobalSummaryCategorySource} - The newly created consumption source object.
 */
function newConsumptionSource(
	inputSource: string,
): GlobalSummaryCategorySource {
	return {
		source: inputSource,
		carbonEmissions: 0,
		energyExpended: 0,
		value: 0,
		count: 0,
	};
}

/**
 * Creates a new consumption summary object.
 *
 * @param {ConsumptionCategory} inputCategory - The category of the consumption.
 * @return {GlobalSummaryCategory} - The new consumption summary object.
 */
function newConsumptionSummary(
	inputCategory: ConsumptionCategory,
): GlobalSummaryCategory {
	return {
		category: inputCategory,
		carbonEmissions: 0,
		energyExpended: 0,
		consumptionsCount: 0,
		consumptionsByOrigin: { manual: 0, recurring: 0, pvInvestment: 0 },
		// activeUsers: undefined,
		categorySource: [],
		temporal: [],
	};
}

/**
 * Checks if the user has a consumption summary.
 *
 * @param {UserWithSubCollections} user - The user object.
 * @return {boolean} - Returns true if the user has a consumption summary, otherwise false.
 */
function hasConsumptionSummary(user: UserWithSubCollections): boolean {
	const hasSummaries =
		user.consumptionSummaries && user.consumptionSummaries.length > 0;
	return hasSummaries || false;
}

/**
 * Ensures that a consumption summary exists for the given category in the current city.
 *
 * @param {GlobalSummaryCity} currentCity - The current city object.
 * @param {ConsumptionCategory} category - The consumption category to ensure a summary for.
 * @return {GlobalSummaryCity} - The updated city object with the consumption summary.
 */
function ensureConsumptionSummary(
	currentCity: GlobalSummaryCity,
	category: ConsumptionCategory,
): GlobalSummaryCity {
	const thisConsumptionSummary = currentCity.categories.find(
		(consumptionSummary) => consumptionSummary.category === category,
	);

	if (!thisConsumptionSummary) {
		currentCity.categories.push(newConsumptionSummary(category));
	}

	return currentCity;
}

/**
 * Creates a new summary year object with the given current year.
 *
 * @param {string} currentYear - The current year.
 * @return {GlobalSummaryCategoryTemporalYear} - The new summary year object.
 */
function newSummaryYear(
	currentYear: string,
): GlobalSummaryCategoryTemporalYear {
	return {
		year: currentYear,
		categoryLabels: [],
		data: [],
	};
}

/**
 * Creates a new summary month object with default values for carbon emissions and energy expended.
 *
 * @param {number} currentMonth - The current month.
 * @return {GlobalSummaryCategoryTemporalMonth} - The new summary month object.
 */
function newSummaryMonth(
	currentMonth: number,
): GlobalSummaryCategoryTemporalMonth {
	return {
		month: currentMonth,
		carbonEmissions: 0,
		energyExpended: 0,
		activeUsers: 0,
	};
}
