# JORDAN Roadmap

**The public roadmap lives on the website:**

### → [ProjectJordanThomas.com/roadmap.html](https://projectjordanthomas.com/roadmap.html)

This file is the GitHub entry point to that page. It also points to the detailed, item-by-item status of everything JORDAN is meant to do.

- **Public roadmap:** [projectjordanthomas.com/roadmap.html](https://projectjordanthomas.com/roadmap.html)
- **Every requirement and its status:** [docs/jordan-requirements-tracker.md](docs/jordan-requirements-tracker.md)
- **How the app is built and released:** [mobile/README.md](mobile/README.md)
- **For company admins:** [docs/admin-guide.md](docs/admin-guide.md) and [docs/onboarding.md](docs/onboarding.md)
- **For developers connecting other systems:** [docs/api.md](docs/api.md)
- **Running the service:** [docs/operations.md](docs/operations.md)

---

## Where JORDAN is now

*Updated December 9, 2026.*

| Phase | Status |
|---|---|
| 01 · Foundation | ✅ Complete |
| 02 · JORDAN MVP | 🚧 Current. The app is built in code. It is not in the App Store or Google Play yet, and no real crew has used it yet. |
| 03 · Risk Intelligence | ✅ Built in code (patterns, trends, region filters, saved views, linked corrective actions, incident rates, exports) |
| 04 · Ohio Pilot | ⏳ Planned |
| 05 · Connected Work Zones | 🔭 Future. First step built: a public work-zone feed in the national WZDx format, plus read-only API keys and webhooks for partners |

Every one of the 632 requirements is now either built in code, waiting on setup, or waiting on field validation. None is left only in development.

### What "built" means here

**Built** means the code exists and passes automated and browser tests.

It does **not** mean a road crew has used it.

That happens in the Ohio pilot, and the product will change because of what crews say.

### What still has to happen before the app is in the stores

These are waiting on accounts, service providers, funding or legal review:

- hosting the app and its database
- Apple and Google developer accounts and store listings
- push notifications (built; switches on once the Apple push key and Firebase project are added)
- email and text message delivery (built for password resets, invitations, weekly summaries and texts when nobody answers an emergency alert; switches on once an email or text provider is added)
- photo and file storage (before-and-after photos, checklist photos and incident files are built; they switch on once the storage bucket is created, and virus scanning once a scanning service is added)
- the staging and production Cloudflare databases, and the deploy token for the release workflow
- final privacy policy and terms, reviewed by a lawyer
- review of the starter checklists and toolbox talks by a safety professional

The full list is in the [requirements tracker](docs/jordan-requirements-tracker.md) under **Needs setup**.

---

## The rules JORDAN is built around

- JORDAN complements physical barriers, traffic control, emergency procedures and other workplace safety controls. It does not replace them.
- JORDAN never shows a green "You are safe" status. No alert does not mean no danger.
- Workers never pay for JORDAN.
- No ads, no leaderboards, no off-duty tracking.
