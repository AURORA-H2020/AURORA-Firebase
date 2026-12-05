import type { GlobalSummaryCategory } from "./category/global-summary-category";
import type { GlobalSummaryDemographicCategory } from "./demographic-category/global-summary-demographic-category";

export interface GlobalSummaryCity {
	cityID: string | undefined;
	categories: GlobalSummaryCategory[];
	users: {
		userCount: number; // Total users for the city at that time.
		consumptionsCount: number; // Total consumptions for the city at that time.
		/**
		 * Users with at least one consumption without origin marker (self-entered or edited)
		 * whose `createdAt` is in [date - 28 days, date).
		 */
		activeUsersLast28Days: number;
		/**
		 * Users with at least one consumption without origin marker (self-entered or edited)
		 * whose `createdAt` is in [date - 56 days, date - 28 days).
		 */
		activeUsersPrevious28Days: number;
		/**
		 * Users with at least one recurring consumption rule where `isEnabled == true`.
		 */
		usersWithActiveRecurringRule: number;
		genders: GlobalSummaryDemographicCategory[]; // Array of genders for the city at that time.
	};
}
