# JORDAN guide for company admins

For the person who sets up and looks after JORDAN at a road construction or
maintenance company.

JORDAN helps crews share jobsite details, report hazards, get alerts and
account for each other in an emergency. It **complements** your traffic
control plans, barriers, flaggers and emergency procedures. It never
replaces them, and it never tells anyone they are safe.

## First day

Open **Work, Company setup**. It walks through six steps and ticks each one
off as you finish it:

1. **Company details**: legal name, phone, address, website, brand color
   and logo for printouts.
2. **First jobsite**: name, address, pin on the map, hours, assembly point.
3. **Invite your crew**: share the join code or import a spreadsheet
   (Name, Email, and optionally Phone, Role and Crew).
4. **Set up a crew** and its foreman.
5. **Emergency contacts**: who to call, by shift (see below).
6. **Safety settings**: escalation timing, missing check-in reminders,
   weather limits, location retention, time zone and state.

Then turn on **two-step sign-in** for yourself: **Me, Security**. Once it is
on, you can require it for every admin in **Company settings**.

## People and access

- **Roles**: worker, foreman, admin. **Custom roles** (Work, Roles and
  permissions) add named permissions on top of a base role, for example a
  "Flagger lead" worker who can send alerts. Reporting hazards, stopping
  work and answering roll call can never be taken away.
- **People** (Work, People): put each person in a region or department,
  link contractors' workers to their company, and set an **access end
  date** for temporary and seasonal workers. Access stops on that date;
  their records stay.
- **Contractors** (Work, Contractors): contacts and insurance expiry. Admins
  get a notice 30 days before insurance runs out.
- **Regions and departments** (Work, Regions and departments): group
  jobsites and people so Insights can be filtered by region.

## Jobsites

From a jobsite's screen:

- **Roadway details**: route, direction, mile markers, total and closed
  lanes, work-zone speed limit, region, and whether to publish the zone in
  your public work-zone data feed (WZDx) for navigation apps and DOTs.
- **Work zone map**: draw the zone, restricted areas, buffer, staging,
  access routes and devices.
- **Check-in code**: print the QR code for the entrance. Crew scan it to
  check in. Replace it if a printout goes missing.
- **Emergency contacts**: contacts for this jobsite and company-wide, with
  days and hours. Whoever is on duty now is listed first.
- **Zone activity**: who has turned on location sharing, and restricted-area
  entries.

### Location sharing

Workers can choose to share their location while they are checked in. It
updates about once a minute while the app is open, warns them and their
foreman when they walk into a drawn restricted area, and stops when they
check out. It is off by default and never runs off shift. Locations are
deleted after the number of days set in Company settings.

## Training and briefings

- Add a **knowledge check** to any toolbox talk (up to 10 questions, pass
  mark 50 to 100%). Training that uses that talk can only be marked
  complete after the worker passes.
- Starter talks come in English and Spanish. Have your safety lead review
  them against your own procedures.

## Hazards and moderation

- **Linked fixes**: on a hazard, link it to another fix that must be done
  first. JORDAN will not let it be closed until the other one is fixed.
- **Report this note**: anyone can report a hazard note or announcement.
  Reports go to **Work, Moderation**. Hiding a hazard note hides only the
  words; the hazard, its location and its fix stay visible, because the
  danger may be real.

## Insights

Filter by period, jobsite and region, and save the filters as a view.
Shared views appear for every supervisor. When enough checked-in hours
exist, Insights also shows incidents per 200,000 hours. These are reasons
to look, not a safety rating.

## Activity log

**Work, Activity log** lists who changed what. Each entry is chained to
the one before it; **Check the log has not been changed** confirms nothing
was edited or removed.

## Integrations

**Work, Integrations**: read-only API keys with scopes, webhooks for
events, delivery history with retries, and your public work-zone feed. See
[the API guide](api.md).

## Getting help

- **Me, Help tickets**: write to JORDAN support and follow replies.
- **Work, Support access**: let JORDAN support look at your company's
  summary for 4 hours to 3 days. They see counts and errors, not reports or
  personal details, and every look is in your activity log. End it any
  time.
- **Me, Service status**: whether JORDAN itself is running.

For an emergency at a jobsite, call 911. JORDAN support cannot send help.
