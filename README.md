<div align="center">

<img src="assets/images/brand/jordan-logo.png" alt="JORDAN - Jobsite Oncoming Risk Detection & Alert Network" width="720">

<br>

# Project Jordan Thomas

### Building technology so more road workers make it home.

**In memory of Jordan Thomas • February 28, 2026 • Forever 25**

[Project Website](https://ProjectJordanThomas.com) · [Why JORDAN Exists](https://ProjectJordanThomas.com/why.html) · [Development Roadmap](https://ProjectJordanThomas.com/roadmap.html) · [Roadmap on GitHub](ROADMAP.md) · [Press](https://ProjectJordanThomas.com/press.html)

</div>

---

## Why This Exists

On February 28, 2026, **Jordan Thomas was killed by a reckless driver while working inside a closed construction zone on Interstate 70 in Columbus, Ohio.**

He was 25 years old.

Jordan was a son, a brother, a friend, a coworker, and a road worker.

He should have come home.

**Project Jordan Thomas** was created in his memory by his sister, **Kaylah (Kay) Freeman-Thomas**.

The project exists to turn grief into action through worker advocacy, public awareness, research, and the development of technology focused on protecting people working alongside America's roads.

> **Jordan deserved to come home. Every worker does.**

---

# JORDAN

<div align="center">

### **J**obsite **O**ncoming **R**isk **D**etection & **A**lert **N**etwork

</div>

**JORDAN** is the technology product being developed under Project Jordan Thomas.

It is being designed as a work-zone safety platform that helps crews communicate danger while there is still time to act.

The core idea is simple:

**A worker sees danger → reports it quickly → the right people know → patterns become visible → action gets documented.**

JORDAN is being designed to help road crews:

- **Report** hazards, dangerous drivers, vehicle intrusions, near misses, crashes, injuries, and unsafe conditions in seconds.
- **Alert** workers when an immediate threat affects their active work zone.
- **Give foremen context** about what their crews are seeing in the field.
- **Detect recurring risk** across time, location, project, and event type.
- **Track corrective action** so reports do not simply disappear into an app.
- **Create usable evidence** for safety leaders, management, agencies, and other people with the authority to act.

---

## The Principle Behind the Product

JORDAN is being built around one rule:

> **Every report should create an immediate safety function, a management action, an escalation path, or usable evidence.**

The person standing beside traffic should not become the data-entry clerk.

The product should do as much of the administrative work as possible so the worker can focus on staying safe.

That means JORDAN should eventually understand context such as:

- time
- GPS location
- project
- active crew
- work zone
- report history
- recurring hazards

The worker should only have to add what actually matters.

---

# Development Roadmap

The public roadmap is intentionally visible.

This project will not be developed behind a curtain and revealed when someone decides it is "finished."

The goal is to build in public, document decisions, listen to the people who actually work in road construction, and let real-world feedback change the product.

**Public roadmap:** [ProjectJordanThomas.com/roadmap.html](https://projectjordanthomas.com/roadmap.html) · **On GitHub:** [ROADMAP.md](ROADMAP.md) · **Every requirement and its status:** [docs/jordan-requirements-tracker.md](docs/jordan-requirements-tracker.md)

*Updated December 8, 2026.*

```mermaid
flowchart LR

    A["✅ PHASE 1<br/><b>FOUNDATION</b><br/>Project identity<br/>Public website<br/>Research<br/>Initial workflows"]:::complete

    B["🚧 PHASE 2<br/><b>MVP</b><br/>Built in code<br/>Worker, foreman and<br/>Safety Ops app<br/>Not yet in app stores"]:::current

    C["PHASE 3<br/><b>RISK INTELLIGENCE</b><br/>Built in code<br/>Patterns & trends<br/>Company platform"]:::future

    D["PHASE 4<br/><b>OHIO PILOT</b><br/>Real road crews<br/>Field testing<br/>Worker feedback"]:::future

    E["PHASE 5<br/><b>CONNECTED WORK ZONES</b><br/>Roadway data<br/>Agency partnerships<br/>Navigation integrations"]:::future

    A --> B --> C --> D --> E

    classDef complete fill:#0A4D9B,color:#ffffff,stroke:#0876F9,stroke-width:2px;
    classDef current fill:#FF6A00,color:#ffffff,stroke:#FF8B38,stroke-width:3px;
    classDef future fill:#F5F8FC,color:#10294B,stroke:#B8C7D8,stroke-width:1px;
```

### Phase 1 · Foundation

**STATUS: COMPLETE**

The foundation establishes what Project Jordan Thomas is, what JORDAN is intended to become, and why the work matters.

Completed work includes:

- Project Jordan Thomas identity
- JORDAN product identity
- approved visual brand system
- public project website
- Jordan's story and project mission
- initial national and Ohio work-zone safety research
- press and advocacy archive
- initial product concept
- initial worker-to-action workflow
- development philosophy
- public roadmap
- public GitHub repository

---

### Phase 2 · MVP

**STATUS: CURRENT**

This is where JORDAN becomes software.

**JORDAN is now an app.** It runs on iPhone, Android and the web, with three experiences:

- **Workers** check in, report hazards in seconds, answer alerts, do their daily checks, sign briefings and stop work when something looks unsafe.
- **Foremen** run the crew: shifts, roll call, checklists, jobsite readiness, briefings, hazards and corrective actions.
- **Safety Ops** sees across every jobsite from a desktop: open hazards, incidents, training, trends and exports.

What is built in code:

- sign-in, companies, join codes and roles (admin, foreman, worker), with every company's data kept separate
- jobsites with maps, drawn work zones, restricted areas and emergency assembly points
- crews, shifts, schedules, call-outs, availability and shift handoffs
- check-in and check-out, with a live crew roster
- hazard and near-miss reporting, with a pin on the map, before-and-after photos, anonymous reporting when a company allows it, linking of reports of the same hazard, and corrective actions
- crew alerts that need a tap to confirm, and escalation when nobody answers
- emergencies with roll call, a person in command, a timeline and a clear decision on whether work may resume
- stop-work that anyone can raise and only a supervisor can lift
- daily checklists and inspections, where a failed item opens a corrective action
- jobsite readiness that lists what is still open, and never says the site is safe
- toolbox talks, briefings with sign-off, training and certifications
- incident records with investigation, root cause and restricted access to injury details
- weather from the National Weather Service: heat, cold, wind, visibility and severe weather warnings
- announcements, safety documents and acknowledgments
- reports and photos that still send when the signal comes back, and emergency information that opens with no signal
- an activity log, data exports and insights that count what happened without scoring anyone

**Built means the code exists and passes testing. It does not mean a crew has used it yet.**

Before JORDAN is in the App Store and Google Play, it still needs hosting, store accounts, and a final privacy policy and terms reviewed by a lawyer. Push notifications, email and text messages, and photo storage are built in code and switch on once their accounts and keys are added. All of these are listed as **Needs setup** in the [requirements tracker](docs/jordan-requirements-tracker.md).

The MVP does **not** need to solve the entire work-zone safety problem.

It needs to be useful enough for one real crew to say:

> **Yes. This would help us.**

---

### Phase 3 · Risk Intelligence

Once individual reports exist, JORDAN should begin answering larger questions.

**Where is danger happening?**

**When is it happening?**

**Is the same problem happening again and again?**

Planned capabilities include:

- recurring-risk detection
- time-based patterns
- location-based patterns
- repeated dangerous-driver reports
- vehicle-intrusion trends
- near-miss clustering
- unresolved hazard tracking
- corrective-action history
- safety trend dashboards
- evidence generation

Individual field observations should become **situational awareness**.

**Built in code:** hazard, near-miss, incident and vehicle-intrusion trends, time-of-day patterns, a map of where reports were made, open hazard tracking, corrective-action history with linked fixes, region filters and saved views, incident rates per 200,000 hours once enough hours are recorded, and exports. They count what happened and show reasons to look closer. They do not give anyone a safety score.

The company platform around it is built in code too: two-step sign-in and app lock, company setup, regions and contractors, custom roles, temporary access, QR check-in, emergency contacts by shift, opt-in location sharing on shift with restricted-area warnings, knowledge checks on toolbox talks, search, moderation, a tamper-evident activity log, read-only API keys, signed webhooks, a public work-zone feed in the national WZDx format, support tickets and a service status page.

---

### Phase 4 · Ohio Pilot

JORDAN begins in Ohio.

The goal of the first pilot is not scale.

The goal is truth.

Real road workers should be able to tell us:

- what is useful
- what is annoying
- what is too slow
- what is missing
- what they would actually use beside traffic
- what looks good in a demo but fails during a workday

The product should change based on those answers.

Planned pilot work includes:

- real road-crew testing
- foreman feedback
- worker usability testing
- field workflow observation
- report-quality analysis
- alert usefulness testing
- corrective-action validation
- MVP iteration

---

### Phase 5 · Connected Work Zones

If JORDAN proves useful at the crew level, the long-term vision becomes larger.

Potential future integrations include:

- public roadway data
- transportation-agency partnerships
- jurisdiction-aware routing
- work-zone data standards
- roadway incident feeds
- navigation ecosystems
- connected work-zone infrastructure
- expansion beyond Ohio

The vision is a connected safety network where useful information can move beyond a single worker, crew, or project when doing so can prevent harm.

---

## What We're Building First

The first JORDAN workflow is intentionally small:

```text
Worker sees danger
        ↓
Reports what happened
        ↓
JORDAN captures available context
        ↓
Crew / foreman gets the information
        ↓
Reports accumulate
        ↓
Recurring patterns become visible
        ↓
Someone takes action
        ↓
The action is documented
```

No data abyss.

A report should go somewhere.

---

## Current Project Status

| Area | Status |
|---|---|
| Project identity | ✅ Complete |
| JORDAN branding | ✅ Complete |
| Public website | ✅ Complete |
| Why / memorial story | ✅ Complete |
| Press archive | ✅ Complete |
| Initial safety research | ✅ Complete |
| Product concept | ✅ Complete |
| Public roadmap | ✅ Complete |
| MVP architecture | ✅ Built in code |
| Worker reporting workflow | ✅ Built in code |
| Crew alert workflow | ✅ Built in code (push notifications ready, switched on once Apple and Firebase keys are added) |
| Foreman experience | ✅ Built in code |
| Safety Ops desktop | ✅ Built in code |
| Core data model | ✅ Built in code |
| Checklists, briefings, training, incidents | ✅ Built in code |
| iPhone and Android app projects | ✅ Built in code, not yet submitted to the stores |
| Hosting, store accounts, legal review | ⏳ Needs setup |
| Testing with a real crew | ⏳ Ohio pilot |
| Risk intelligence | ✅ Built in code |
| Company platform, integrations and work-zone feed | ✅ Built in code |
| Spanish for every app screen and notification | ✅ Built in code, needs review by a native speaker |
| Photos, push, email and texts | ✅ Built in code, switched on once accounts and keys are added |
| Automated browser walk-through on every change | ✅ Running |
| Ohio pilot | ⏳ Planned |
| Connected work-zone integrations | 🔭 Future |

Out of 632 requirements, 505 are built in code, 74 need setup (accounts, storage, legal review and similar), and 53 need field validation with real hardware or crews. None are left only in development. See the [requirements tracker](docs/jordan-requirements-tracker.md).

---

## Build in Public

This repository is intentionally public.

The goal is for workers, safety professionals, transportation agencies, technologists, potential partners, journalists, and anyone following Project Jordan Thomas to be able to see how JORDAN evolves.

That includes:

- source code
- roadmap progress
- architecture decisions
- feature development
- documentation
- research
- product assumptions
- changes made because of worker feedback

Development will not always be clean.

There will be experiments.

There will be ideas that do not work.

There will be features that change.

That is part of building the right thing.

---

## Repository Structure

```text
project-jordan-thomas/
│
├── apps/
│   ├── jordan/              ← the JORDAN app (worker, foreman, Safety Ops)
│   └── worksite-link/
│       └── backend/         ← API, database migrations and tests
│
├── mobile/                  ← iPhone and Android app projects
│
├── e2e/                     ← browser walk-through run on every change
│
├── prototype/               ← the original reporting prototype
│
├── assets/
│   ├── images/
│   │   ├── brand/
│   │   └── jordan/
│   └── video/
│
├── docs/
│   ├── api.md                       ← API keys, webhooks, work-zone feed
│   ├── admin-guide.md               ← for company admins
│   ├── onboarding.md                ← first week with a crew
│   ├── operations.md                ← deploys, monitoring, recovery
│   └── jordan-requirements-tracker.md
│
├── index.html
├── why.html
├── jordan.html
├── how-it-works.html
├── roadmap.html
├── press.html
├── about.html
│
├── styles.css
├── why.css
├── script.js
│
├── ROADMAP.md
└── README.md
```

To run the app yourself, see [mobile/README.md](mobile/README.md).


---

## Brand

<div align="center">

<img src="assets/images/brand/jordan-mark.png" alt="JORDAN J mark" width="180">

</div>

The JORDAN visual identity incorporates:

- **Jordan blue**
- a roadway forming the J
- a restrained safety-orange accent
- work-zone and roadway geometry

The branding was created specifically for Project Jordan Thomas and JORDAN.

Approved brand assets are stored in:

```text
assets/images/brand/
```

Please do not recreate, distort, recolor, or modify the JORDAN marks.

---

## Press + Public Record

Jordan's family has continued speaking publicly about who he was, what happened to him, work-zone safety, accountability, and the need to protect roadway workers.

The Project Jordan Thomas website maintains a public archive of:

- television interviews
- news coverage
- legislative testimony
- community coverage
- public advocacy

**Press archive:**  
[ProjectJordanThomas.com/press.html](https://ProjectJordanThomas.com/press.html)

---

## Contributing / Project Feedback

JORDAN is still early in development.

The perspectives that matter most are from people who understand work zones firsthand.

That includes:

- road workers
- foremen
- superintendents
- safety professionals
- contractors
- transportation agencies
- roadway engineers
- work-zone researchers
- technologists

Formal contribution and pilot-interest workflows are still being developed.

Until then, development activity and product progress will remain visible through this repository and the public roadmap.

---

## Project Website

### [ProjectJordanThomas.com](https://ProjectJordanThomas.com)

The website includes:

- **Why** — Jordan's story and why this project exists
- **JORDAN** — the product vision
- **How It Works** — the proposed worker-to-action workflow
- **Roadmap** — the public development plan
- **Press** — interviews, reporting, testimony, and media resources
- **About** — the relationship between Project Jordan Thomas and JORDAN

---

## Created & Developed By

**Kaylah (Kay) Freeman-Thomas**

Project Jordan Thomas and JORDAN are being independently developed in memory of Jordan Thomas.

---

<div align="center">

### Jordan should be here.

### **Every road worker deserves to make it home.**

<img src="assets/images/brand/jordan-mark.png" alt="JORDAN mark" width="100">

</div>