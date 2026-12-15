import axios, { type AxiosResponse } from "axios";
import type { PvPlant } from "../models/pv-plants/pv-plant";
import { describePvApiError } from "../utils/describe-pv-api-error";
import { FirebaseConstants } from "../utils/firebase-constants";
import { initializeAppIfNeeded } from "../utils/initialize-app-if-needed";

// Initialize Firebase Admin SDK
initializeAppIfNeeded();

interface QpvApiResponse {
	data: {
		date: string;
		Ep: number | null;
	}[];
}

const ENDPOINT_NAME = "get-kpi-1d";

export const savePvApiData = async ({
	plantDoc,
	startDate,
	endDate,
	secrets,
}: {
	plantDoc: FirebaseFirestore.QueryDocumentSnapshot<PvPlant>;
	startDate: Date;
	endDate: Date;
	secrets: { pvApiToken: string; pvApiBaseUrl: string };
}) => {
	const apiToken = secrets.pvApiToken;
	const apiUrl = `${secrets.pvApiBaseUrl}/v1/plants/${plantDoc.data().plantId}/${ENDPOINT_NAME}`;

	try {
		const response = (await axios({
			method: "get",
			url: apiUrl,
			params: {
				device: "GL",
				ini_date: dateToKebabCase(startDate),
				end_date: dateToKebabCase(endDate),
				vars: "Ep",
				page: 1,
			},
			headers: {
				Authorization: `Bearer ${apiToken}`,
			},
		})) as AxiosResponse<QpvApiResponse>;

		await Promise.all(
			response.data.data.map((entry) =>
				plantDoc.ref
					.collection(FirebaseConstants.collections.pvPlants.data.name)
					.doc(entry.date)
					.set({
						...entry,
						Ep: entry.Ep === null ? 0 : entry.Ep,
						date: new Date(entry.date),
					}),
			),
		);
	} catch (error) {
		// Return a plain string: raw AxiosErrors are not JSON-encodable and carry the token
		const message = describePvApiError(error, ENDPOINT_NAME);
		console.error(
			`savePvApiData failed for plant ${plantDoc.data().plantId}: ${message}`,
		);
		return { success: false, error: message };
	}

	return { success: true };
};

const dateToKebabCase = (date: Date): string => {
	const year = date.getFullYear();
	const month = String(date.getMonth() + 1).padStart(2, "0"); // Months are 0-indexed
	const day = String(date.getDate()).padStart(2, "0");

	return `${year}-${month}-${day}`;
};
