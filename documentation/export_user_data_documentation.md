# Dashboard export (`exportUserData`)

Runs every Monday at 00:30 Europe/Berlin (daily before this change) and writes the public aggregate `aurora-dashboard/dashboard-data/summarised-export-<ms>.json`. `<ms>` and the field `date` are the export time `t`. Blacklisted users are excluded. The file contains no user IDs, but it is not anonymised: in small cities the values can reveal a single account's activity. Small counts are deliberately not masked.

Structure: `countries[]` > `cities[]` > `users` and `categories[]` (types in `functions/src/models/global-summary/`).

## Labels
- `countryID`: the user's `country` if it is a document ID in `countries`, otherwise `otherCountry`.
- `cityID`: the user's `city` if it is a document ID in `countries/{countryID}/cities`, otherwise `otherCity`.
- `genders[].demographicCategory`: `male`, `female`, `nonBinary` or `other`, otherwise `unknown`.

Missing, empty and unknown values use these fallbacks.

## City fields (`cities[].users`)
Windows are half-open, 28 × 24 hours, relative to `t`: last = `[t − 28 d, t)`, previous = `[t − 56 d, t − 28 d)`.
- `activeUsersLast28Days`: users with at least one `manual` consumption whose `createdAt` is in the last window.
- `activeUsersPrevious28Days`: same for the previous window. A user can count in both.
- `usersWithActiveRecurringRule`: users with at least one recurring consumption where `isEnabled == true`.

A missing or invalid `createdAt`, or one at or after `t`, never counts as activity. `createdAt` comes from the device clock on Android and Web; on iOS, editing an entry resets it.

## Category fields (`cities[].categories[]`)
`consumptionsByOrigin` splits `consumptionsCount` by origin marker (`manual + recurring + pvInvestment == consumptionsCount`):
- `pvInvestment`: has `generatedByPvInvestmentId` (wins if both markers are set).
- `recurring`: has `generatedByRecurringConsumptionId`.
- `manual`: no marker, i.e. self-entered, or a generated entry the user has edited.

`temporal[].data[].activeUsers` is unrelated: it counts users with a consumption summary in that month.

## Availability
The four new fields exist only in snapshots written after this change; treat them as optional. `users.recurringConsumptionsCount` was never written and has been removed.
