# Run Worksite Link locally

From this directory, apply the local D1 migration and start Wrangler.

```sh
npx --yes wrangler@4.169.0 d1 migrations apply jordan-worksite-link-local --local
npx --yes wrangler@4.169.0 dev
```

Open http://127.0.0.1:8787 to use the phone preview. Choose Crew or Foreman
and use the demo credentials shown on the sign-in screen. Demo sign-in
selects a role locally. The incident prototype keeps demo reports in the
browser, while Worksite Link stores arrival details in local D1.

To test a shared arrival link, sign in as Foreman, open Worksite Link,
and create a sample worksite. Open the crew link in a second browser
profile. Use the private edit link to update the arrival point or time,
then reload the original crew link. The private edit link opens inside
the phone preview. Saved worksites are available from Foreman → Worksite
Link in the browser that opened or created them.

To test hazard reporting, open a saved crew link and select **Report a
hazard**. Submit a report, then return to the private worksite editor and
open **Hazard reports**. Use **Refresh reports** if the panel is already open.

Anyone with a crew link can read its arrival details and submit reports.
The private edit link is required to read reports or update arrival
details. Reports do not send live notifications. The database ID in this
config is for local use.
