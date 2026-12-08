# JORDAN API and webhooks

For developers connecting a company's own systems (dashboards, data
warehouses, DOT and navigation partners) to JORDAN.

JORDAN's integration API **only reads**. Nothing outside the app can send
alerts, change reports or act for a person. JORDAN supports traffic control,
barriers and emergency procedures; it never replaces them, and no data here
says a work zone is safe.

Base address: `https://app.projectjordanthomas.com/api/v1`

## API keys

A company admin creates keys in the app: **Work, Integrations, New API key**.

- Keys look like `jk_live_` or `jk_test_` followed by 48 hex characters.
- JORDAN shows a key once. It stores only a hash of it.
- Each key has **scopes**. A key can read only what its scopes allow.
- A key can expire after 30 days, 90 days or a year, or never.
- **Replace** gives a new key and turns the old one off at once. **Revoke**
  turns a key off.
- Every read with a key is written to the company's activity log
  (`integration.read`).

Send the key as a bearer token:

```
curl -H "Authorization: Bearer jk_live_..." \
  https://app.projectjordanthomas.com/api/v1/ext/hazards?since=2026-12-01T00:00:00Z
```

### Scopes and endpoints

| Scope | Endpoint | Returns |
|---|---|---|
| `jobsites:read` | `GET /ext/jobsites` | Jobsites with roadway details (route, direction, mile markers, lanes) |
| `hazards:read` | `GET /ext/hazards` | Hazard and near-miss reports: category, severity, status, location, times. Never the written note or who reported it |
| `alerts:read` | `GET /ext/alerts` | Safety alerts sent (drills are left out) |
| `emergencies:read` | `GET /ext/emergencies` | Emergencies declared and closed (drills left out) |
| `incidents:read` | `GET /ext/incidents` | Incident type, severity, status and time. Never injury details or restricted records |

`since` (ISO 8601) limits results to records changed or created after that
time. Without it you get the last 7 days. Lists stop at 500 records (200
for emergencies and incidents); page with a later `since`.

Answers look like:

```json
{ "data": [ { "id": "…", "jobsiteId": "…", "category": "Vehicle intrusion", "severity": "high", "nearMiss": true, "status": "open", "latitude": 40.0, "longitude": -83.0, "reportedAt": "…", "updatedAt": "…" } ], "since": "2026-12-01T00:00:00.000Z" }
```

Errors: `401` (missing, wrong, revoked or expired key), `403` (the key does
not have that scope), `400` (bad `since`).

### Test keys (sandbox)

Tick **Test key** when creating a key. Test keys (`jk_test_`) return fixed
sample data with `"sandbox": true`, never your company's records. Use them
to build and test a connection before you switch to a live key.

## Webhooks

A webhook sends a POST to your address when something happens. Admins add
them in **Integrations, New webhook**. Addresses must use `https://` and
cannot point at private networks.

### Events

| Event | When |
|---|---|
| `hazard.reported` | A hazard or near miss is reported |
| `alert.sent` | A safety alert is sent (not drills) |
| `emergency.declared` | An emergency is declared (not drills) |
| `emergency.closed` | An emergency is closed |
| `stopwork.raised` | Someone stops work |
| `incident.reported` | An incident record is opened (never for injuries or other restricted records) |

Body:

```json
{ "id": "delivery event id", "event": "hazard.reported", "createdAt": "2026-12-08T14:00:00.000Z", "data": { "id": "…", "jobsiteId": "…", "category": "…", "severity": "high", "nearMiss": false } }
```

Headers: `X-JORDAN-Event`, `X-JORDAN-Delivery` (unique per delivery, use it
to ignore repeats) and `X-JORDAN-Signature`.

Webhooks are sent by JORDAN's scheduled runner, which runs every five
minutes, so allow up to about five minutes after the event. Do not use a
webhook as the way to warn people in danger; JORDAN's own alerts do that.

### Checking the signature

`X-JORDAN-Signature: t=1733666400,v1=<hex>`

`v1` is HMAC-SHA256 of `t + "." + raw body`, keyed with the webhook's
signing secret (shown once when you create the webhook, or when you press
**New secret**). Reject deliveries whose time is more than five minutes old.

```js
import crypto from "node:crypto";
function verify(secret, header, rawBody) {
  const { t, v1 } = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const expected = crypto.createHmac("sha256", secret).update(t + "." + rawBody).digest("hex");
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(v1));
}
```

### Retries and failures

Answer with any 2xx status within 10 seconds. Anything else, or no answer,
is a failure. JORDAN tries again after 1, 5, 30, 120 and 720 minutes. After
that the delivery is marked **gave up**, and the company's admins get a
notice. Admins can see every delivery, its status and error, and press
**Retry**, on the webhook's screen. Delivery history is kept for 30 days.

**Send a test** sends a `test` event right away.

## Public work-zone feed (WZDx)

Each company has a public feed in the national Work Zone Data Exchange
format, version 4.2:

```
GET /api/v1/feed/wzdx/<company id>.geojson
```

It lists only jobsites a supervisor chose to publish (**Roadway details,
Publish this work zone**). Each feature has the route, direction, mile
markers, lanes closed, the work-zone speed limit, and a line from the drawn
access route or zone. It never contains people, names, reports or notes.
Coordinates are longitude first, as GeoJSON requires. The feed updates
within a minute of a change. No key is needed.

## Service status

`GET /api/v1/status` (no key) answers whether the JORDAN service is
running, whether its scheduled jobs are on time, and any service notices.
It says nothing about conditions at any jobsite.
