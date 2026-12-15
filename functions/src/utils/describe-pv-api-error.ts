import { isAxiosError } from "axios";

const MAX_BODY_LENGTH = 500;

const truncate = (text: string): string =>
	text.length > MAX_BODY_LENGTH ? `${text.slice(0, MAX_BODY_LENGTH)}...` : text;

const stringifyBody = (data: unknown): string => {
	if (typeof data === "string") {
		return data;
	}
	try {
		return JSON.stringify(data) ?? "";
	} catch {
		return String(data);
	}
};

/**
 * Turns an error thrown while calling the PV API into a short, JSON-safe string.
 * Never includes the request config, headers or token.
 */
export const describePvApiError = (error: unknown, endpoint: string): string => {
	if (isAxiosError(error)) {
		const status = error.response?.status;
		if (status === undefined) {
			return `PV API ${endpoint} request failed: ${error.message}`;
		}

		const data: unknown = error.response?.data;
		const detail =
			typeof data === "object" && data !== null && "detail" in data
				? (data as { detail: unknown }).detail
				: data;
		const body = detail === undefined || detail === "" ? "" : stringifyBody(detail);

		return truncate(
			`PV API ${endpoint} failed with HTTP ${status}${body ? `: ${body}` : ""}`,
		);
	}

	return truncate(
		`${endpoint}: ${error instanceof Error ? error.message : String(error)}`,
	);
};
