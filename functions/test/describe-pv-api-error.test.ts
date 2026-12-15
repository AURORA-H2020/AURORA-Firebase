import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { describePvApiError } from "../src/utils/describe-pv-api-error";

const config = {
	headers: { Authorization: "Bearer secret-token" },
} as unknown as InternalAxiosRequestConfig;

const axiosError = (status: number, data: unknown) =>
	new AxiosError("Request failed", "ERR_BAD_REQUEST", config, undefined, {
		status,
		statusText: "",
		data,
		headers: {},
		config,
	});

describe("describePvApiError", () => {
	it("uses the API detail and status for axios errors", () => {
		const result = describePvApiError(
			axiosError(403, { detail: "Not allowed" }),
			"get-kpi-1d",
		);
		assert.equal(result, "PV API get-kpi-1d failed with HTTP 403: Not allowed");
	});

	it("falls back to stringified response data and truncates it", () => {
		const result = describePvApiError(
			axiosError(500, { message: "x".repeat(2000) }),
			"get-kpi-1d",
		);
		assert.ok(result.startsWith("PV API get-kpi-1d failed with HTTP 500: "));
		assert.ok(result.length <= 503);
	});

	it("handles axios errors without a response", () => {
		const result = describePvApiError(
			new AxiosError("timeout of 1000ms exceeded", "ECONNABORTED", config),
			"get-kpi-1d",
		);
		assert.equal(
			result,
			"PV API get-kpi-1d request failed: timeout of 1000ms exceeded",
		);
	});

	it("never leaks the token and returns JSON-safe output", () => {
		const result = describePvApiError(
			axiosError(401, { detail: "bad" }),
			"get-kpi-1d",
		);
		assert.ok(!result.includes("secret-token"));
		assert.equal(JSON.parse(JSON.stringify(result)), result);
	});

	it("uses the message for non-axios errors", () => {
		assert.equal(
			describePvApiError(new Error("boom"), "get-kpi-1d"),
			"get-kpi-1d: boom",
		);
		assert.equal(describePvApiError("odd", "get-kpi-1d"), "get-kpi-1d: odd");
	});
});
