/**
 * Number of consumptions split by how they were created.
 * The three values add up to the `consumptionsCount` of the category.
 */
export interface GlobalSummaryConsumptionsByOrigin {
	/**
	 * No origin marker: self-entered, or a generated entry the user has edited
	 * (clients remove the marker on edit).
	 */
	manual: number;
	/**
	 * Has `generatedByRecurringConsumptionId` (and no `generatedByPvInvestmentId`).
	 */
	recurring: number;
	/**
	 * Has `generatedByPvInvestmentId`. Takes precedence if both markers are set.
	 */
	pvInvestment: number;
}
