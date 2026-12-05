/* eslint-disable @typescript-eslint/no-non-null-assertion */
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { onSchedule } from "firebase-functions/v2/scheduler";
import type { Consumption } from "../models/consumption/consumption";
import type { ConsumptionSummary } from "../models/consumption-summary/consumption-summary";
import type { RecurringConsumption } from "../models/recurring-consumption/recurring-consumption";
import {
	summariseUserData,
	type ConsolidatedUsers,
	type KnownLocations,
	type UserWithSubCollections,
} from "../shared-functions/export-user-data/summarise-user-data";
import { FirebaseConstants } from "../utils/firebase-constants";
import { initializeAppIfNeeded } from "../utils/initialize-app-if-needed";

// Initialize Firebase Admin SDK
initializeAppIfNeeded();

// Initialize Firestore
const firestore = getFirestore();

type AnonymisedUser = Omit<UserWithSubCollections, "firstName" | "lastName">;

/**
 * Reads the IDs of all countries and their cities (no document fields).
 * Used to map owner-writable profile values to known locations before they go into the public summary.
 *
 * @return {Promise<KnownLocations>} Known country IDs mapped to their city IDs.
 */
async function getKnownLocations(): Promise<KnownLocations> {
	const knownLocations = new Map<string, Set<string>>();
	const countriesSnapshot = await firestore
		.collection(FirebaseConstants.collections.countries.name)
		.select()
		.get();

	for (const countryDoc of countriesSnapshot.docs) {
		const citiesSnapshot = await countryDoc.ref
			.collection(FirebaseConstants.collections.countries.cities.name)
			.select()
			.get();
		knownLocations.set(
			countryDoc.id,
			new Set(citiesSnapshot.docs.map((cityDoc) => cityDoc.id)),
		);
	}

	if (knownLocations.size === 0) {
		// Without known countries every user would be mapped to otherCountry; better write no snapshot
		throw new Error("No countries found, aborting export");
	}

	return knownLocations;
}

/**
 * Anonymises the user data by removing the first and last names from the user objects.
 *
 * @param {ConsolidatedUsers} userData - The data of all users to be anonymised.
 * @return {Record<string, AnonymisedUser>} - The anonymised user data.
 */
function anonymiseUserData(
	userData: ConsolidatedUsers,
): Record<string, AnonymisedUser> {
	const anonymisedData: Record<string, AnonymisedUser> = {};

	for (const userID of Object.keys(userData)) {
		const {
			firstName,
			lastName,
			consumptions,
			recurringConsumptions,
			isMarketingConsentAllowed,
			acceptedLegalDocumentVersion,
			...userWithoutNames
		} = userData[userID];

		let anonymisedConsumptions: Consumption[] = [];

		if (consumptions && consumptions.length > 0) {
			anonymisedConsumptions = consumptions.map((consumptionData) => {
				const { description, ...consumptionWithoutDescription } =
					consumptionData;
				return consumptionWithoutDescription;
			});
		}

		let anonymisedRecurringConsumptions: RecurringConsumption[] = [];

		if (recurringConsumptions && recurringConsumptions.length > 0) {
			anonymisedRecurringConsumptions = recurringConsumptions.map(
				(recurringConsumptionData) => {
					const { description, ...consumptionWithoutDescription } =
						recurringConsumptionData;
					return consumptionWithoutDescription;
				},
			);
		}

		anonymisedData[userID] = {
			...userWithoutNames,
			consumptions: anonymisedConsumptions,
			recurringConsumptions: anonymisedRecurringConsumptions,
		};
	}

	return anonymisedData;
}

/**
 * [exportUserData]
 * A Cloud Function which is triggered every Monday at 00:30 (Europe/Berlin).
 * It creates an extract of all Firestore documents within the user collection,
 * summarises the data, and uploads a JSON object to a cloud bucket.
 * Activity windows in the summary (last 28 days, previous 28 days) are relative to the export time.
 */
export const exportUserData = onSchedule(
	{
		schedule: "every monday 00:30",
		timeZone: "Europe/Berlin",
		timeoutSeconds: 500,
		memory: "2GiB",
	},
	async () => {
		try {
			const usersSnapshot = await firestore
				.collection(FirebaseConstants.collections.users.name)
				.get();
			const consolidatedUsers: ConsolidatedUsers = {};

			const firebaseConfig = await firestore
				.collection(
					FirebaseConstants.collections.exportUserDataBlacklistedUsers.name,
				)
				.get();

			const userIdBlacklist = firebaseConfig.docs.map((doc) => doc.id);

			const knownLocations = await getKnownLocations();

			for (const doc of usersSnapshot.docs) {
				const userId = doc.id;
				consolidatedUsers[userId] = doc.data() as UserWithSubCollections;

				// Fetch specific sub-collections
				const consumptionsSnapshot = await firestore
					.collection(FirebaseConstants.collections.users.name)
					.doc(userId)
					.collection(FirebaseConstants.collections.users.consumptions.name)
					.get();
				consolidatedUsers[userId].consumptions = consumptionsSnapshot.docs.map(
					(doc) => doc.data() as Consumption,
				);

				const consumptionSummariesSnapshot = await firestore
					.collection(FirebaseConstants.collections.users.name)
					.doc(userId)
					.collection(
						FirebaseConstants.collections.users.consumptionSummaries.name,
					)
					.get();
				consolidatedUsers[userId].consumptionSummaries =
					consumptionSummariesSnapshot.docs.map(
						(doc) => doc.data() as ConsumptionSummary,
					);

				// Recurring consumptions are used for `usersWithActiveRecurringRule` in the summary and included in the backup
				const recurringConsumptionsSnapshot = await firestore
					.collection(FirebaseConstants.collections.users.name)
					.doc(userId)
					.collection(
						FirebaseConstants.collections.users.recurringConsumptions.name,
					)
					.get();
				consolidatedUsers[userId].recurringConsumptions =
					recurringConsumptionsSnapshot.docs.map(
						(doc) => doc.data() as RecurringConsumption,
					);
			}

			const { summary: transformedUserData, diagnostics } = summariseUserData(
				consolidatedUsers,
				{ userIdBlacklist, exportTime: Date.now(), knownLocations },
			);

			// Counts only, no user data or profile values
			console.log(
				`Activity data quality: ${diagnostics.manualConsumptionsWithInvalidCreatedAt} manual consumptions with missing or invalid createdAt, ` +
					`${diagnostics.manualConsumptionsWithFutureCreatedAt} with createdAt after export time; not counted as activity`,
			);
			console.log(
				`Profile labels mapped to fallback: ${diagnostics.unknownCountries} unknown countries (otherCountry), ` +
					`${diagnostics.unknownCities} unknown cities (otherCity), ${diagnostics.unknownGenders} unknown genders (unknown)`,
			);

			// Get time from transformedUserData to ensure same timestamp on export
			const currentUnixTime = transformedUserData.date;

			// Create a file in the bucket and write the transformed users data to it
			const summaryFolderName =
				FirebaseConstants.buckets.auroraDashboard.folders.dashboardData.name;
			const summaryFileName = `summarised-export-${currentUnixTime}.json`;
			const summaryFilePath = `${summaryFolderName}/${summaryFileName}`;

			const transformedUserDataFile = getStorage()
				.bucket(FirebaseConstants.buckets.auroraDashboard.name)
				.file(summaryFilePath);

			await transformedUserDataFile
				.save(JSON.stringify(transformedUserData))
				.then(() => {
					console.log(
						`Successfully exported summarised user data to ${summaryFilePath}`,
					);
				});

			// Anonymise user data
			const anonymisedUserData = anonymiseUserData(consolidatedUsers);

			// Create a file in the bucket and write the full users data to it
			const backupFolderName =
				FirebaseConstants.buckets.auroraDashboard.folders.userDataBackup.name;
			const backupFileName = `users-backup-${currentUnixTime}.json`;
			const backupFilePath = `${backupFolderName}/${backupFileName}`;

			const fullUserDataFile = getStorage()
				.bucket(FirebaseConstants.buckets.auroraDashboard.name)
				.file(backupFilePath);
			await fullUserDataFile
				.save(JSON.stringify(anonymisedUserData))
				.then(() => {
					console.log(`Successfully exported user data to ${backupFilePath}`);
				});
		} catch (error) {
			throw new Error(`Error exporting users data: ${error}`);
		}
	},
);
