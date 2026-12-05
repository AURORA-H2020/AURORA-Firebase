# User data export (`exportUserData`)

Scheduled Cloud Function in `functions/src/pub-sub/export-user-data.pub-sub.ts`. The aggregation logic is in `functions/src/shared-functions/export-user-data/summarise-user-data.ts` and covered by unit tests (`npm test` in `functions/`).

## Schedule
Weekly, every Monday at 00:30 Europe/Berlin (`schedule: "every monday 00:30"`, `timeZone: "Europe/Berlin"`). Before this change the export ran daily at 00:30, so older snapshots are daily.

## Output
Each run writes two files with the same timestamp `<ms>` (milliseconds since epoch, the export time) to the `aurora-dashboard` bucket:
- `dashboard-data/summarised-export-<ms>.json`: public aggregate used by the Dashboard (see below). Users listed in `_export-user-data-blacklisted-users` are excluded. Contains no user IDs. This is a public aggregate, not an anonymised dataset: in cities with few accounts the values can reveal a single account's activity (e.g. `activeUsersLast28Days: 1` in a city with one account). Small counts are deliberately not masked.
- `user-data-backup/users-backup-<ms>.json`: admin-only backup per user (without names, descriptions and marketing/legal fields), including all consumptions, origin markers and recurring consumptions.

## Summarised export (`GlobalSummary`)
Structure: `countries[]` > `cities[]` > `users` and `categories[]`. Model types: `functions/src/models/global-summary/`.

### Country, city and gender labels
`country`, `city` and `gender` are profile fields the user can write, so they are checked before they are used as `countryID`, `cityID` and `demographicCategory`:
- `countryID`: the user's `country` if it is the ID of a document in `countries`, otherwise `otherCountry`.
- `cityID`: the user's `city` if it is the ID of a document in `countries/{countryID}/cities` of that same country, otherwise `otherCity` (also always `otherCity` when the country is unknown).
- `demographicCategory`: the user's `gender` if it is one of `male`, `female`, `nonBinary`, `other`, otherwise `unknown`.

Missing, `null` and empty values use the same fallbacks. The country and city IDs are read once per run (IDs only). The function logs how many users had an unknown non-empty value (counts only, no values). If no countries can be read, the export stops without writing files.

### Export time and activity windows
The export time `t` is the `date` field of the summary (same value as `<ms>` in the file name). Windows are half-open and exactly 28 × 24 hours long, relative to `t`:
- last 28 days: `[t − 28 days, t)`
- previous 28 days: `[t − 56 days, t − 28 days)`

### Consumption origin
Derived from the markers on each consumption document:
- `pvInvestment`: has `generatedByPvInvestmentId` (weekly PV upsert). Takes precedence if both markers are set.
- `recurring`: has `generatedByRecurringConsumptionId` (recurring consumption generator).
- `manual`: no marker, i.e. self-entered, or a generated entry the user has edited (clients remove the marker on edit).

Empty or `null` marker values count as no marker.

### City fields (`cities[].users`)
- `userCount` (Number): users in the city.
- `consumptionsCount` (Number): consumptions of these users.
- `activeUsersLast28Days` (Number): users with at least one `manual` consumption whose `createdAt` is in the last 28 days window.
- `activeUsersPrevious28Days` (Number): same for the previous 28 days window. A user can be counted in both windows.
- `usersWithActiveRecurringRule` (Number): users with at least one document in `users/{uid}/recurring-consumptions` where `isEnabled == true`.
- `genders[]`: users per gender.

Consumptions with a missing or invalid `createdAt`, or a `createdAt` at or after the export time (e.g. wrong device clock), never count as activity. The function logs how many manual consumptions were affected (counts only, no user data). Besides Firestore timestamps, plain `{ seconds, nanoseconds }` maps are accepted only with integer `seconds` and integer `nanoseconds` in 0 to 999,999,999; anything else is invalid.

Limits: `createdAt` comes from the device clock on Android and Web. On iOS, editing an entry resets `createdAt`, so edits count as activity.

### Category fields (`cities[].categories[]`)
- `consumptionsCount` (Number): consumptions in this category.
- `consumptionsByOrigin` (Map): `consumptionsCount` split by origin. `manual + recurring + pvInvestment == consumptionsCount`.
  - `manual` (Number)
  - `recurring` (Number)
  - `pvInvestment` (Number)
- `carbonEmissions`, `energyExpended`, `categorySource[]`, `temporal[]`: unchanged. Note that `temporal[].data[].activeUsers` is the number of users with a consumption summary for that month and is not related to the activity fields above.

### Availability
`activeUsersLast28Days`, `activeUsersPrevious28Days`, `usersWithActiveRecurringRule` and `consumptionsByOrigin` exist only in snapshots written after this change was deployed. Older snapshots lack them; consumers must treat them as optional. The field `users.recurringConsumptionsCount` was never written and has been removed from the model.
