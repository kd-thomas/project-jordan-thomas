# JORDAN requirements tracker

This is the working checklist behind the [public roadmap](https://projectjordanthomas.com/roadmap.html). It lists every requirement in the JORDAN master product requirements and where each one stands. Updated December 9, 2026.

- **Built**: the code exists and passes automated and browser tests. It has not been used by a real crew yet; that happens in the Ohio pilot. Notes say where it stops.
- **In development**: buildable in software and not done yet.
- **Needs setup**: waiting on an account, a service provider, funding, legal review or a product decision before it can go live.
- **Needs field validation**: needs hardware, sensors, physical testing or independent review before it can be called done.

Nothing safety-critical is marked Built unless it actually works. Two standing rules apply everywhere: JORDAN never shows a "you are safe" status because no alert arrived, and JORDAN supports barriers, traffic control and emergency procedures rather than replacing them.

**Totals (632 items):** Built 505 · In development 0 · Needs setup 74 · Needs field validation 53

### Automations

| Trigger | Status |
| --- | --- |
| New employee added → onboarding invitation | Built as invitations, CSV import, share-sheet invite and join code. Email and text sending is built and needs a provider account. |
| Shift assigned → notify worker | Built. |
| Shift changed → request acknowledgment | Built. |
| Worker hasn't checked in → notify foreman | Built (default 15 minutes after shift start, set per company). |
| Required inspection fails → corrective action | Built. Each failed item opens a hazard and notifies supervisors. |
| Critical hazard reported → notify safety personnel | Built. |
| Emergency alert unacknowledged → escalate | Built. Minutes and target are set per company. |
| Corrective action overdue → notify owner and supervisor | Built. |
| Hazard repeatedly reported → flag recurring risk | Built. |
| Severe weather warning → notify jobsites | Built with US National Weather Service data (US only). Lightning data needs setup. |
| Sensor goes offline → degraded detection status | Needs field validation (no sensors yet). |
| Wearable battery low → notify | Needs field validation (no wearables yet). |
| Certification expiring → notify | Built (30 days before and on expiry). |
| Shift ends → crew accountability summary | Built (foreman told who is still checked in). |
| Jobsite closes → archive records | Built. |
| Weekly period ends → management report | Built as an in-app weekly summary to admins, and by email once an email provider is set up. |

### After the first commercial release

JORDAN Intelligence, Drive, Government, Hardware, Enterprise and Public are post-launch lines and are not tracked item by item here.

## 01. Authentication & account management [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Animated, branded splash screen | **Built** | Road-signs launch animation, skippable, off with reduced motion; native splash on iOS/Android. |
| Professional sign-in and registration screens | **Built** | Email + password. |
| Company registration | **Built** | Any signed-in person can create a company and becomes its admin. |
| Employee invitation by email or SMS | **Needs setup** | Built: invitations go out by email or text once a provider is set up. Share-sheet invite works now. |
| Company join codes | **Built** | 8-character code without look-alike letters; admins can rotate it. |
| QR-code employee onboarding | **Built** | Team screen shows a QR code; the phone camera opens JORDAN with the code filled in. |
| Passwordless authentication option | **Needs setup** | Needs an email provider for sign-in links. |
| Email and phone verification | **Needs setup** | Needs email and SMS providers. |
| Forgot/reset password | **Needs setup** | Built: one-time email link, 30 minutes, signs out other devices. Needs an email provider account (Resend or Postmark). Until then, the company admin or support resets access. |
| Biometric sign-in | **Built** | App lock with Face ID, Touch ID, fingerprint or the phone passcode, turned on in Me, Security. Safety alerts still show over the lock, and the lock screen keeps a 911 button. Needs testing on real phones. |
| Multi-factor authentication | **Built** | Authenticator-app codes (TOTP) with 10 one-time recovery codes. Secrets are encrypted with the service's MFA_KEY. |
| Secure session management | **Built** | Random 256-bit tokens stored hashed, 30-day sliding expiry. |
| Role-based access control | **Built** | Admin, foreman, worker. Enforced on the server; tested. |
| Multiple company memberships | **Built** |  |
| Company and role switching | **Built** | Switch company from Me → Company. |
| User profile management | **Built** |  |
| Language preferences | **Built** | English and Spanish. |
| Emergency contact management | **Built** |  |
| Terms and privacy consent | **Built** | Required at sign-up. Policy text has a few blanks to fill and needs legal review. |
| Account deletion and data requests | **Built** | In-app deletion. Data copy requests by email (contact address to be added). |
| Secure logout and device revocation | **Built** | Sign out; list and sign out other devices. |

## 02. Company onboarding & administration [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Company setup wizard | **Built** | Six steps with progress: details, first jobsite, invite, crew, emergency contacts, safety settings. |
| Company profile and branding | **Built** | Legal name, phone, address, website, brand color and logo for printouts. Safety colors in the app never change. |
| Organization hierarchy | **Built** | Regions, offices, divisions and departments, nested. |
| Departments and divisions | **Built** |  |
| Multiple offices and regions | **Built** | Jobsites and people can be placed in a region; Insights filters by region. |
| Bulk employee import via CSV | **Built** | Paste or upload a CSV of names, emails and roles; creates invitations. |
| Employee directory | **Built** | Team screen. |
| Employee invitation tracking | **Built** | Invitations list shows pending, used and expired; admins can cancel. |
| Employee activation and deactivation | **Built** | Deactivated people lose access immediately. |
| Contractor and subcontractor management | **Built** | Contractor companies with contacts and insurance expiry; admins are told 30 days before it lapses. People can be linked to a contractor. |
| Temporary and seasonal worker access | **Built** | Access end date per person; access stops on that date and records stay. Admins are told 3 days before. |
| Custom roles and permissions | **Built** | Custom roles add 12 named permissions to a base role. Reporting hazards, stopping work and roll call can never be removed. |
| Supervisor assignments | **Built** | Foreman per crew. |
| Company safety policies | **Built** | Stored as documents in the safety document library with versions and acknowledgments. |
| Company-wide notification settings | **Built** | Weekly summary on/off and escalation settings. Safety alerts can never be turned off. |
| Safety escalation policies | **Built** | Minutes before an unanswered emergency escalates, and who it goes to (supervisors or admins). |
| Configurable retention policies | **Built** | Location retention 7-730 days (default 90). Incident records keep a retain-until date. Retention periods need legal review. |
| Organization audit logs | **Built** | Admin activity log screen with filters. |
| Subscription and license management | **Needs setup** | Needs pricing and a payment provider. |
| Company data export | **Built** | Admin downloads a JSON copy of the company's records. |

## 03. Jobsite management [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Create and edit jobsites | **Built** |  |
| Address and GPS-based site setup | **Built** | Tap-to-pin map, typed coordinates, or the phone's location. |
| Interactive jobsite map | **Built** | OpenStreetMap tiles. A paid tile provider is needed for production traffic (needs setup). |
| Custom jobsite boundaries | **Built** | Draw the work zone outline on the map. |
| Geofenced work zones | **Built** | Check-ins with a location are marked inside or outside the drawn zone. No background tracking. |
| Linear roadway and highway work zones | **Built** | Route, direction, start and end mile markers, total and closed lanes and work-zone speed limit per jobsite, plus drawn lines and zones. |
| Multiple active work areas | **Built** | A jobsite can have several zone shapes. |
| Lane closure documentation | **Built** | Text field per jobsite. |
| Traffic direction and roadway information | **Built** | Text field per jobsite. |
| Buffer zone mapping | **Built** | Drawn as its own map layer. |
| Restricted and high-risk areas | **Built** | Drawn as restricted areas on the jobsite map. |
| Equipment staging areas | **Built** | Drawn as staging areas. |
| Emergency access routes | **Built** | Drawn as access-route lines. |
| Emergency assembly points | **Built** | Name and optional pin; shown in emergencies. |
| Jobsite operating hours | **Built** | Free text. |
| Jobsite status and lifecycle | **Built** | Planned, active, paused, closed. |
| Assigned supervisors | **Built** | Through crew foremen. |
| Site-specific emergency contacts | **Built** |  |
| Site safety plans and documents | **Built** | Document library can attach a document to a jobsite. File uploads wait on storage (needs setup); text documents work now. |
| Site duplication and reusable templates | **Built** | Duplicate a jobsite with its notes, contacts and map shapes. |
| Jobsite history and archival | **Built** | Closing a jobsite archives it and checks everyone out. History screen lists its hazards, checks, alerts and incidents. |
| Map data freshness and accuracy indicators | **Built** | 'Updated' time on each jobsite; accuracy shown for each attached location. |

## 04. Crew management & scheduling [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Create and manage crews | **Built** |  |
| Assign workers to crews | **Built** |  |
| Assign foremen to crews | **Built** |  |
| Daily and weekly schedule views | **Built** |  |
| Recurring shift schedules | **Built** | Repeat a shift daily for up to 4 weeks. |
| Copy previous day's roster | **Built** | Copies shifts and the people on them. |
| Bulk shift assignments | **Built** | Add a whole crew to a shift. |
| Drag-and-drop scheduling in web portal | **Built** | Drag a shift to another day on the desktop week view. |
| On-duty and off-duty status | **Built** | Checked in / checked out. |
| Absence and call-out management | **Built** | Workers call out from their shift; foreman is notified. |
| Replacement worker assignment | **Built** | Foreman picks a replacement from available people. |
| Last-minute schedule changes | **Built** | Changing a shift notifies the people on it and asks them to confirm. |
| Schedule change notifications | **Built** | Workers are notified when added to a shift or when it changes. |
| Worker availability | **Built** |  |
| Multi-jobsite assignments | **Built** | A person can be on several crews; check-in decides today's site. |
| Shift handoffs | **Built** | Handoff note and open items per jobsite. |
| Worker check-in and check-out | **Built** | Works offline; sends when signal returns. |
| QR-code jobsite check-in | **Built** | Printable QR code per jobsite, replaceable at any time. Scan in the app where the phone supports it, with the camera app, or type the code. |
| Optional location-assisted check-in | **Built** | Location attached once, only if the worker ticks the box. |
| Manual attendance correction | **Built** | Foreman can mark someone here or checked out; marked as corrected. |
| Real-time crew accountability roster | **Built** | Refreshes every 20 seconds while open. |
| Missing check-in reminders | **Built** | Automatic: the foreman is told who on a shift has not checked in (default 15 minutes after start, set per company). |
| End-of-shift accountability | **Built** | 30 minutes after a shift ends, the foreman is told who is still checked in. |
| Attendance history and export | **Built** | Worker attendance screen and CSV export. |

## 05. Worker mobile experience [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Personalized worker dashboard | **Built** |  |
| Today's jobsite and assignment | **Built** |  |
| Shift start and end controls | **Built** | Check in / check out. |
| Current foreman and crew information | **Built** | Crew, foreman name, call foreman. |
| Active jobsite hazards | **Built** | Open hazard count and list. |
| Current safety alerts | **Built** |  |
| Jobsite map and safe areas | **Built** | Site pin and assembly point on the map. |
| Daily safety briefing | **Built** | Workers read and sign the day's briefing. |
| Required checklist access | **Built** |  |
| One-tap hazard reporting entry | **Built** | Orange button on home. |
| Near-miss reporting | **Built** |  |
| Emergency assistance access | **Built** | Hold-to-activate emergency button on home. |
| Stop-work request | **Built** | Any worker can stop work at a jobsite. Supervisors are alerted and only a supervisor can lift it, with a note. |
| Personal safety status | **Built** | Only as the worker's own roll-call answer. By design JORDAN never shows a 'you are safe' status. |
| Device and notification readiness indicator | **Built** | Connection, items waiting to send, and whether push alerts are on. |
| Upcoming work schedule | **Built** |  |
| Schedule change acknowledgment | **Built** |  |
| Assigned corrective actions | **Built** |  |
| Safety document access | **Built** |  |
| Training and certification history | **Built** |  |
| Personal reporting history | **Built** | 'Mine' tab. |
| Notification inbox | **Built** | Updates tab under Alerts. |
| Offline status indicator | **Built** |  |
| End-of-shift summary | **Built** | Shown on Home after the shift. |

## 06. Foreman mobile experience [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Foreman command dashboard | **Built** |  |
| Today's crew roster | **Built** |  |
| On-duty worker count | **Built** |  |
| Missing worker indicators | **Built** |  |
| Jobsite readiness overview | **Built** | Shows which required checks are done and what is still open. It never says the site is safe. |
| Open hazard overview | **Built** |  |
| Active emergency overview | **Built** |  |
| Worker safety status overview | **Built** | Roll call: needs help / no answer / reported OK. |
| Create and modify shifts | **Built** |  |
| Reassign workers | **Built** | Edit crew members and jobsite. |
| Conduct daily safety briefings | **Built** | Briefing with talk text, attendance and sign-off. |
| Distribute toolbox talks | **Built** |  |
| Review checklist completion | **Built** |  |
| Approve jobsite readiness | **Built** | Approving with open items requires a written reason, and the record says so. |
| Broadcast safety messages | **Built** | Info-level alerts. |
| Issue targeted emergency alerts | **Built** | Whole jobsite or one crew. |
| Manage stop-work events | **Built** |  |
| Initiate emergency roll calls | **Built** | Declaring an emergency or drill starts a roll call. |
| Track worker acknowledgments | **Built** | Sent / received / acknowledged per person. |
| Assign corrective actions | **Built** | Owner and deadline. |
| Verify hazard resolution | **Built** | Must be someone other than the resolver (admins excepted). |
| Conduct site inspections | **Built** | Traffic-control, barrier, PPE and equipment inspections. |
| Escalate issues to safety management | **Built** | Escalate button on a hazard notifies admins. |
| Complete shift handoff reports | **Built** |  |
| Generate daily site summaries | **Built** | On-site count, reports today, open hazards carried forward, not checked in; shareable. |

## 07. Hazard & near-miss reporting [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Rapid hazard reporting workflow | **Built** |  |
| Structured hazard categories | **Built** |  |
| Vehicle intrusion and speeding categories | **Built** |  |
| Barrier and traffic-control failures | **Built** |  |
| Equipment and machinery hazards | **Built** |  |
| Environmental hazards | **Built** |  |
| PPE-related hazards | **Built** |  |
| Unsafe work practices | **Built** |  |
| Near-miss reporting | **Built** |  |
| Severity and urgency classification | **Built** | Low/medium/high/critical plus 'happening now'. |
| Automatic timestamp | **Built** | Time the report was made on the phone, even if sent later. |
| GPS-assisted report location | **Built** | Optional, once. |
| Manual map pin placement | **Built** | Place on map when reporting. |
| Photo and video attachments | **Needs setup** | Photos (JPEG, PNG, WebP) and PDFs on hazard reports, incident records and checklist items are built and tested. They turn on when the Cloudflare R2 storage bucket is created; until then photos wait on the phone. Video is not supported yet. |
| Optional voice-to-text descriptions | **Built** | Microphone button on hazard reports where the phone offers speech recognition; otherwise the keyboard's own microphone. JORDAN receives only text. |
| Anonymous or confidential reporting option | **Built** | Confidential (hidden from other workers) always; fully anonymous (no one, admins included, can see who sent it, and the name is not stored) when a company admin turns it on. |
| Offline report creation | **Built** |  |
| Duplicate report identification | **Built** | The same report sent twice is stored once. A report of the same kind at the same jobsite within a day and 100 m is linked to the earlier one, the report screen offers I see it too, and supervisors can close a report as the same as an earlier one. |
| Immediate supervisor routing | **Built** | High, critical or happening-now reports notify supervisors at once. |
| Report status tracking | **Built** | Open → acknowledged → in progress → resolved → verified. |
| Worker follow-up notifications | **Built** | Reporter is told when their report is acknowledged, resolved, verified or reopened. |
| Hazard assignment and ownership | **Built** |  |
| Corrective action deadlines | **Built** |  |
| Before-and-after evidence | **Needs setup** | Before and after photo sections on every hazard are built. They turn on with the storage bucket. |
| Resolution verification | **Built** |  |
| Hazard reopening | **Built** |  |
| Complete report audit trail | **Built** | Every action with who and when. |
| Searchable hazard history | **Built** | Text search and filters. |

## 08. Safety alerts & notifications [Safety-critical]

| Item | Status | Notes |
| --- | --- | --- |
| Central alert management engine | **Built** | Alerts, audiences, receipts, expiry, escalation. |
| Standardized alert severity levels | **Built** | Info, warning, emergency; color + word + shape. |
| Emergency alert templates | **Built** | Vehicle in work zone, speeding traffic, barrier damaged, severe weather, stop work, briefing. |
| Jobsite-wide alerts | **Built** | Everyone on the jobsite's crews or checked in there. |
| Crew-specific alerts | **Built** |  |
| Location-targeted alerts | **Built** | Send to people whose check-in was inside the drawn work zone. Depends on check-in location, not live tracking. |
| Individual worker alerts | **Built** |  |
| Native push notifications | **Needs setup** | Phone and server code are built and tested. Turns on once the Apple push key and Firebase project are set up. Until then alerts arrive only while the app is open. |
| In-app emergency alert interface | **Built** | Full-screen alert with sound and vibration while the app is open. |
| Lock-screen notifications where permitted | **Needs setup** | Comes with push notifications. |
| Distinct emergency sound patterns | **Built** | In app only. Lock-screen sounds come with push. |
| Distinct haptic patterns where supported | **Built** | In app only. |
| SMS fallback where configured | **Needs setup** | Built: texts to people who have not answered an emergency alert, when a company admin turns it on. Needs a text-message provider account (Twilio) and budget. |
| Alert acknowledgment | **Built** | Works offline: queued and clearly marked as not yet sent. |
| Alert receipt and delivery-state tracking | **Built** | 'Received' means the app loaded it. Push delivery receipts come with push. |
| Escalation for unacknowledged alerts | **Built** | Emergency alerts unacknowledged after 3 minutes notify all supervisors with names. |
| Configurable escalation chains | **Built** | Per-company escalation minutes and target. Multi-step chains with phone calls need an SMS/voice provider (needs setup). |
| Alert deduplication | **Built** | One active emergency per jobsite; repeated declarations join it. |
| Alert expiration | **Built** |  |
| Alert cancellation | **Built** |  |
| Authorized all-clear messages | **Built** | Supervisors only. |
| Alert history | **Built** |  |
| Test and drill alert mode | **Built** | Drills are labeled everywhere. |
| Notification preference management | **Built** | People can mute schedule, reminder, training, announcement and digest notices. Safety alerts cannot be muted. |
| Permission and connectivity diagnostics | **Built** | Status strip shows connection, queued items and push state. |
| Stale alert handling | **Built** | Expired or ended alerts are shown as inactive and never pop up. |
| Clear warning when alert delivery cannot be confirmed | **Built** | Supervisors see who has not received or acknowledged, with a prompt to use radio or go in person. |

## 09. Emergency response & accountability [Safety-critical]

| Item | Status | Notes |
| --- | --- | --- |
| Prominent emergency assistance button | **Built** |  |
| Accidental activation safeguards | **Built** | Press and hold; screen readers confirm instead. |
| Manual emergency declaration | **Built** |  |
| Vehicle intrusion emergency workflow | **Built** | Declared by a person. JORDAN does not detect vehicles. |
| Medical emergency workflow | **Built** |  |
| Fire and evacuation workflow | **Built** |  |
| Severe weather emergency workflow | **Built** |  |
| Emergency services call shortcut | **Built** | Call 911 button. |
| Jobsite address and coordinates for responders | **Built** |  |
| Emergency assembly point information | **Built** |  |
| Automatic supervisor notification | **Built** | Everyone on the jobsite including supervisors is alerted. |
| Emergency crew roll call | **Built** |  |
| Worker safe/needs-help/unknown status | **Built** | Shown as 'reported OK', 'needs help', 'no answer'. |
| Last known worker location with timestamp | **Built** | Location attached to the roll-call answer, with accuracy; supervisors only. |
| Missing worker escalation | **Built** | Unanswered emergency alerts escalate to supervisors after 3 minutes. |
| Emergency incident timeline | **Built** | Built from the record of alerts, receipts, roll call and actions. |
| Emergency command ownership | **Built** | A supervisor takes charge; everyone sees who is in command. |
| Shift-aware emergency contact routing | **Built** | Contacts by jobsite with days and hours (overnight shifts included) in the company time zone; whoever is on duty is listed first. |
| Controlled emergency closure | **Built** | Supervisor note required; must confirm anyone needing help is cared for. |
| Authorized return-to-work approval | **Built** | Closing an emergency requires a supervisor to state whether work may resume. |
| Post-incident review | **Built** | Opens an incident record from the emergency. |
| Emergency drills and drill records | **Built** |  |

## 10. Digital safety checklists & inspections [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Daily pre-shift checklist | **Built** | Starter templates are a starting point; each company should check them against its own procedures. |
| Jobsite opening checklist | **Built** |  |
| Traffic-control inspection checklist | **Built** |  |
| Barrier inspection checklist | **Built** |  |
| PPE inspection checklist | **Built** |  |
| Equipment inspection checklist | **Built** |  |
| End-of-shift checklist | **Built** |  |
| Custom checklist builder | **Built** |  |
| Reusable checklist templates | **Built** |  |
| Required and optional questions | **Built** |  |
| Conditional checklist logic | **Built** | Show a question only after a given answer. |
| Pass/fail/not-applicable responses | **Built** |  |
| Photo evidence requirements | **Needs setup** | Photo-required checklist questions block finishing until a photo is added. Photos send once the storage bucket exists. |
| Electronic signatures | **Built** | Typed-name signature with time. |
| Automatic completion timestamps | **Built** |  |
| Recurring inspection schedules | **Built** | Required-daily checklists recur every shift. |
| Incomplete checklist reminders | **Built** | Reminder within the hour before a shift if required checks are not done. |
| Failed inspection escalation | **Built** | Each failed item notifies supervisors. |
| Corrective action generation | **Built** | Each failed item opens a hazard with a corrective action. |
| Supervisor approval | **Built** |  |
| Jobsite readiness restrictions | **Built** | Readiness lists blockers; approving anyway needs a reason. JORDAN does not physically stop work. |
| Checklist version history | **Built** | Editing a template saves a new version; past runs keep the version they used. |
| Offline checklist completion | **Built** |  |
| Checklist exports | **Built** | CSV. |

## 11. Toolbox talks & safety training [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Digital toolbox talk library | **Built** | Six starter talks. They are general and should be reviewed by a safety professional. |
| Company-created safety briefings | **Built** |  |
| Daily briefing distribution | **Built** |  |
| Site-specific hazard briefings | **Built** |  |
| Worker acknowledgment | **Built** |  |
| Attendance recording | **Built** |  |
| Electronic signatures | **Built** | Typed-name signature with time. |
| Training assignments | **Built** |  |
| Training completion tracking | **Built** |  |
| Short knowledge assessments | **Built** | Up to 10 questions per toolbox talk with a pass mark. Training cannot be marked complete until the check is passed. Answers stay hidden from workers. |
| Certification and qualification records | **Built** |  |
| Certification expiration reminders | **Built** | 30 days before and on expiry, to the holder and admins. |
| Training document uploads | **Needs setup** | Needs file storage. |
| Role-based training requirements | **Built** | Rules assign a talk to everyone with a role. |
| Training history export | **Built** | CSV. |
| Multilingual safety content | **Built** | All app screens, notifications, starter toolbox talks and starter checklists are in English and Spanish. Spanish was machine-drafted and needs review by a native speaker who knows road work. |

## 12. Work-zone mapping & location intelligence [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Interactive active-jobsite map | **Built** |  |
| Roadway-aligned work zones | **Needs setup** | Zones can follow the road when drawn by hand. Automatic snapping to the road needs a road-network data service. |
| Work-zone polygons and boundaries | **Built** |  |
| Hazard markers | **Built** |  |
| Emergency assembly point markers | **Built** |  |
| Restricted area visualization | **Built** |  |
| Traffic-control device locations | **Built** | Device points on the zone map. |
| Worker location sharing during authorized shifts | **Built** | Opt-in by the worker, only while checked in and while the app is open, about once a minute. Never off shift. Background sharing with the screen off is not built and would need Google Play and App Store review. |
| Location permission management | **Built** | Location is asked for only when the person chooses to attach it; app works without it. |
| Automatic end-of-shift tracking termination | **Built** | Sharing stops at check-out, on the server and on the phone. |
| Location accuracy indicators | **Built** |  |
| Last-updated timestamps | **Built** |  |
| Geofence entry and exit events | **Built** | Entering and leaving the drawn work zone and restricted areas are recorded while sharing is on. Accuracy depends on the phone's GPS (field validation). |
| Geofence breach notifications | **Built** | Entering a restricted area alerts the worker and their foreman. |
| Offline site map access where supported | **Built** | Map tiles already viewed are kept on the phone (up to 1,500) where the phone supports service workers. |
| Location data retention controls | **Built** | Coordinates are cleared after the company's retention period. |
| Map filters and layers | **Built** | Zone, restricted, buffer, staging, route and device layers. |
| Explicit degraded-location status | **Built** | 'Location unavailable' messages; reports still work without location. |

## 13. Vehicle intrusion & threat detection [Validation required]

| Item | Status | Notes |
| --- | --- | --- |
| External sensor ingestion interface | **Needs field validation** |  |
| Registered radar or camera event sources | **Needs field validation** |  |
| Vehicle speed event ingestion | **Needs field validation** |  |
| Vehicle direction and trajectory data | **Needs field validation** |  |
| Work-zone intrusion event ingestion | **Needs field validation** |  |
| Threat classification rules | **Needs field validation** |  |
| Configurable detection thresholds | **Needs field validation** |  |
| Sensor health monitoring | **Needs field validation** |  |
| Sensor heartbeat monitoring | **Needs field validation** |  |
| Sensor calibration records | **Needs field validation** |  |
| False-positive handling | **Needs field validation** |  |
| Duplicate threat suppression | **Needs field validation** |  |
| Threat event correlation | **Needs field validation** |  |
| Affected work-zone identification | **Needs field validation** |  |
| Automated alert routing from validated sources | **Needs field validation** |  |
| Detection-to-alert latency measurement | **Needs field validation** |  |
| Detection coverage indicators | **Needs field validation** |  |
| Sensor outage escalation | **Needs field validation** |  |
| Threat event history and replay | **Needs field validation** |  |
| Controlled field validation and performance testing | **Needs field validation** |  |

## 14. Wearables & physical warning systems [Validation required]

| Item | Status | Notes |
| --- | --- | --- |
| Hardware device registration | **Needs field validation** |  |
| Worker-to-device assignment | **Needs field validation** |  |
| Compatible wearable pairing | **Needs field validation** |  |
| Wearable battery monitoring | **Needs field validation** |  |
| Connection health monitoring | **Needs field validation** |  |
| Wearable test alerts | **Needs field validation** |  |
| Distinct emergency haptic signals | **Needs field validation** |  |
| Compatible visual warning devices | **Needs field validation** |  |
| Compatible site siren and beacon integration | **Needs field validation** |  |
| Local hardware alert activation | **Needs field validation** |  |
| Device disconnection warnings | **Needs field validation** |  |
| Hardware inventory management | **Needs field validation** |  |
| Device maintenance records | **Needs field validation** |  |
| Device firmware compatibility tracking | **Needs field validation** |  |
| Device reassignment and removal | **Needs field validation** |  |
| Hardware alert delivery diagnostics | **Needs field validation** |  |
| Field testing with hearing protection and vibrating equipment | **Needs field validation** |  |

## 15. Weather & environmental intelligence [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Jobsite-specific weather conditions | **Built** | US National Weather Service hourly forecast at the jobsite pin. US only. |
| Severe weather warnings | **Built** | NWS warnings for the pin, checked every 5 minutes for jobsites with people on shift, passed to the crew. |
| Lightning proximity data from a qualified provider | **Needs setup** | Needs a paid lightning data provider. JORDAN does not detect lightning. |
| Heat risk indicators | **Built** | Heat index from NWS temperature and humidity; thresholds set per company. |
| Cold exposure indicators | **Built** | Wind chill; threshold set per company. |
| High-wind warnings | **Built** |  |
| Reduced visibility alerts | **Built** | From fog, smoke and haze in the NWS forecast. |
| Weather-based safety reminders | **Built** |  |
| Weather data timestamps | **Built** |  |
| Weather provider outage indicators | **Built** | Says plainly when the weather service cannot be reached or data is old. |
| Configurable environmental thresholds | **Built** |  |
| Supervisor weather-related stop-work decisions | **Built** | Stop-work can be raised for weather. |
| Weather event history | **Built** |  |

## 16. Incident management & investigation [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Formal incident reporting | **Built** |  |
| Injury and property damage categories | **Built** |  |
| Vehicle intrusion incident records | **Built** |  |
| Incident severity classification | **Built** |  |
| Involved personnel records | **Built** |  |
| Witness statements | **Built** |  |
| Evidence attachments | **Needs setup** | Files on incident records are built (restricted incidents stay restricted; legal hold blocks removal). Needs the storage bucket. |
| Incident timeline | **Built** |  |
| Investigator assignment | **Built** |  |
| Root-cause analysis workflow | **Built** | Five-whys and root cause. |
| Contributing factor classification | **Built** |  |
| Corrective and preventive actions | **Built** | Linked through hazards and corrective actions. |
| Restricted access to sensitive incident records | **Built** | Injury records are visible only to admins, the investigator and the reporter. |
| Management review and approval | **Built** |  |
| Incident status tracking | **Built** |  |
| Evidence preservation and retention | **Built** | Retain-until date and legal hold. Retention periods need legal review (needs setup). |
| Regulatory reporting support | **Built** | Recordable flag and CSV export. It is not an OSHA 300 log and has not been reviewed by a lawyer. |
| Incident report export | **Built** | CSV and print. |
| Post-incident lessons learned | **Built** |  |

## 17. Corrective action management [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Create corrective actions | **Built** | From any hazard report. |
| Assign responsible owners | **Built** |  |
| Set deadlines | **Built** |  |
| Priority and severity levels | **Built** |  |
| Task dependencies | **Built** | A corrective action can wait on other fixes; it cannot be closed until they are fixed. Loops are refused. |
| Overdue action reminders | **Built** | Owner and supervisors notified once when overdue. |
| Escalation of unresolved hazards | **Built** | Overdue items go to supervisors. |
| Resolution evidence | **Built** | Written resolution note required, plus an After photo section on each hazard (photos need the storage bucket). |
| Supervisor verification | **Built** |  |
| Reopen failed corrective actions | **Built** |  |
| Recurring issue identification | **Built** | Third report of the same kind at a jobsite within 14 days flags a recurring risk. |
| Corrective action history | **Built** |  |
| Company-wide open action dashboard | **Built** | Overdue list on Safety operations. |

## 18. Communication & collaboration [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Company announcements | **Built** |  |
| Jobsite announcements | **Built** | Info alerts to a jobsite. |
| Crew announcements | **Built** | Info alerts to a crew. |
| Safety message broadcasts | **Built** |  |
| Report-specific comments | **Built** |  |
| Corrective action discussions | **Built** | Comments on the report. |
| Mention and assignment notifications | **Built** | Assignment notifications, and mentions: pick people in a hazard comment and they are notified. |
| Required announcement acknowledgments | **Built** |  |
| Shift handoff notes | **Built** |  |
| Safety bulletin distribution | **Built** | Announcements marked as safety bulletins. |
| Communication history | **Built** | Alert history and report timelines. |
| Abuse reporting and moderation controls | **Built** | Anyone can report a hazard note or announcement; admins hide, dismiss or restore. Hiding a hazard note never hides the hazard. |
| Restricted communication permissions | **Built** | Only supervisors can send alerts. |

## 19. Safety Operations web dashboard [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Executive safety overview | **Built** | Insights screen. |
| Live active-jobsite directory | **Built** | Safety operations screen, works on desktop. |
| Company-wide jobsite map | **Built** |  |
| Active crew counts | **Built** |  |
| Emergency monitoring dashboard | **Built** |  |
| Open hazard dashboard | **Built** |  |
| Unacknowledged alert dashboard | **Built** |  |
| Overdue corrective actions | **Built** |  |
| Inspection completion monitoring | **Built** |  |
| Training compliance monitoring | **Built** |  |
| Incident management workspace | **Built** |  |
| Company and regional filtering | **Built** | Insights filters by jobsite and region. |
| Historical trend views | **Built** | By week. |
| Global search | **Built** | Jobsites, hazards, documents, toolbox talks; people, crews and incidents for supervisors. Workers only find their own reports; restricted incidents only for admins. |
| Custom saved views | **Built** | Save Insights filters by name; supervisors can share them. |
| Role-based dashboard access | **Built** | Supervisors only. |
| Drill-down from metrics to source records | **Built** | Links to roster, hazards, roll call, alerts. |
| System and integration health overview | **Built** | Admin System health screen: scheduled jobs, push, weather, alert delivery, webhooks, errors and slow requests. |

## 20. Analytics & safety intelligence [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Hazard frequency analytics | **Built** |  |
| Near-miss trends | **Built** |  |
| Incident trends | **Built** |  |
| Vehicle intrusion trends | **Built** |  |
| Recurring hazard identification | **Built** |  |
| Jobsite risk heatmaps | **Built** | Map of where reports were made. Counts only. |
| Time-of-day risk patterns | **Built** |  |
| Hazard resolution time | **Built** |  |
| Corrective action completion rate | **Built** |  |
| Alert acknowledgment time | **Built** |  |
| Alert delivery performance | **Built** | In-app receipts. Push delivery counts are recorded once push is set up. |
| Inspection completion rates | **Built** |  |
| Training completion rates | **Built** |  |
| Exposure-adjusted incident metrics where data permits | **Built** | Incidents per 200,000 checked-in hours once 2,000 hours exist; reports per 1,000 hours once 200 exist. |
| Data completeness indicators | **Built** |  |
| Configurable date filters | **Built** |  |
| Jobsite and region comparisons | **Built** | By jobsite and by region. |
| Weekly and monthly safety summaries | **Built** | Weekly in-app summary to admins; also by email once an email provider is set up. |
| CSV and PDF reporting | **Built** | CSV downloads; PDF through print. |
| Scheduled report distribution | **Needs setup** | Needs an email provider. |
| Explainable risk indicators without unsupported safety guarantees | **Built** | 'Worth a look' lists reasons, never a score or a safe rating. |

## 21. Compliance & documentation [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Central safety document library | **Built** | Text documents now; file uploads need storage (needs setup). |
| Site-specific safety plans | **Built** |  |
| Emergency action plans | **Built** |  |
| Traffic-control plan storage | **Built** | As text or a link; drawings need file storage. |
| Document version control | **Built** |  |
| Required document acknowledgment | **Built** |  |
| Inspection evidence records | **Built** |  |
| Training evidence records | **Built** |  |
| Electronic signature history | **Built** |  |
| Record retention configuration | **Built** |  |
| Audit-ready activity history | **Built** | Activity log screen and exports. |
| OSHA recordkeeping support where applicable | **Needs setup** | A recordable flag exists. Real OSHA support needs legal and safety review. |
| Regulatory report exports | **Built** | CSV exports. Format needs review by a safety professional. |
| Jurisdiction-specific configuration | **Built** | Company time zone and state. The state sets which OSHA program applies (federal or an OSHA-approved State Plan, per osha.gov) and incident reporters see it. State DOT rules are not encoded; legal review applies. |
| Legal hold and evidence preservation | **Built** |  |
| Restricted access to medical and injury records | **Built** |  |

## 22. External integrations & developer platform [Core / phased]

| Item | Status | Notes |
| --- | --- | --- |
| Authenticated JORDAN API | **Built** | Used by the app. Outside systems use read-only API keys (docs/api.md). |
| API documentation | **Built** | docs/api.md: keys, scopes, endpoints, webhooks, signature checking, retries, the work-zone feed. |
| Scoped integration credentials | **Built** | Read-only API keys with five scopes, stored hashed, optional expiry. |
| Webhook subscriptions | **Built** | Six events, https only, private-network addresses refused, signed with HMAC-SHA256. Injury and restricted incidents are never sent. |
| Webhook delivery history | **Built** | Every delivery with status, error and attempts, kept 30 days. |
| Webhook retries and failure handling | **Built** | Retries after 1, 5, 30, 120 and 720 minutes, then marked gave up and admins are told. Manual retry. |
| Weather provider integration | **Built** | US National Weather Service (free, no key). A commercial provider for lightning and non-US sites needs setup. |
| Mapping provider integration | **Built** | OpenStreetMap. Production use needs a tile provider account. |
| Push notification services | **Needs setup** | Sender built for Apple and Firebase; needs the accounts and keys. |
| SMS delivery provider | **Needs setup** | Code works with Twilio; needs an account and a registered number. |
| External sensor ingestion API | **Needs field validation** | Needs validated sensor hardware first. |
| Integration configuration dashboard | **Built** | Work, Integrations. |
| Integration health monitoring | **Built** | Each webhook shows healthy or failing; failures appear in System health. |
| Rate limiting | **Built** | Sign-in, registration and join attempts: 10 a minute per IP in production. |
| Credential rotation | **Built** | Replace an API key or a webhook secret; the old one stops at once. |
| Sandbox environment | **Built** | Test keys return fixed sample data; a separate staging service is configured for trying releases. |
| Integration audit logs | **Built** | Every API key read and every key or webhook change is in the activity log. |
| Future DOT and navigation partner interfaces | **Built** | Public work-zone feed in the national WZDx 4.2 format, per company, for jobsites a supervisor chooses to publish. Partner sign-up is a business step. |

## 23. Offline operation & resilience [Safety-critical]

| Item | Status | Notes |
| --- | --- | --- |
| Offline access to current shift details | **Built** | Last loaded home screen and site details. |
| Offline access to emergency procedures | **Built** | Emergency info screen with Call 911, assembly point, who to call and the site's emergency action plan text opens with no signal; it is saved on the phone whenever JORDAN is online. |
| Offline access to cached site information | **Built** |  |
| Offline hazard reporting | **Built** |  |
| Offline checklist completion | **Built** |  |
| Local draft preservation | **Built** | Unsent reports, check-ins and roll-call answers stay on the phone. |
| Encrypted local data storage | **Built** | Cached screens and the outbox are encrypted with AES-GCM using a key that cannot be exported from the phone's browser storage. The phone's own encryption also applies. |
| Automatic synchronization | **Built** | Every 20 seconds and on reconnect. |
| Manual synchronization option | **Built** | 'Try sending now'. |
| Conflict resolution | **Built** | Hazard actions refuse stale changes; queued items someone already changed are shown as conflicts with the reason, never silently retried. |
| Duplicate submission prevention | **Built** | Report ids made on the phone. |
| Attachment upload retries | **Needs setup** | Built: photos wait in an encrypted queue on the phone and send once the report they belong to arrives; retries never make copies. Needs the storage bucket. |
| Visible pending synchronization status | **Built** |  |
| Network loss warnings | **Built** |  |
| Clear distinction between queued and transmitted alerts | **Built** | Queued items say 'not sent yet'; declaring an emergency without signal says plainly the crew was NOT alerted. |
| Recovery after application restart | **Built** | Outbox survives restarts. |
| Recovery after device restart where supported | **Built** | The encrypted outbox survives a restart and sends on the next launch. |
| Battery-efficient background operation | **Built** | No background polling or location: refresh and location updates pause when the app is hidden; location updates at most once a minute. |
| Explicit degraded safety capability indicators | **Built** | 'Alerts only while open' indicator and the limits page. |

## 24. UI, UX & accessibility [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Consistent JORDAN design system | **Built** | Road signs. |
| Jordan's signature blue and safety-orange accents | **Built** |  |
| Custom typography and iconography | **Built** | Overpass and DotGothic16, bundled. |
| Polished onboarding animations | **Built** |  |
| Role-specific navigation | **Built** |  |
| Professional interactive dashboards | **Built** | Foreman home and Safety operations. |
| Responsive mobile layouts | **Built** |  |
| Tablet-compatible layouts | **Built** |  |
| Responsive desktop web portal | **Built** | Same app, wider layout; a separate desktop portal is not planned before launch. |
| Light and dark appearance | **Built** | Road (dark) and Sunlight (light, high contrast). |
| Outdoor high-contrast interface | **Built** |  |
| Large glove-friendly touch targets | **Built** | 56–64 px. |
| One-handed interaction support | **Built** | Bottom tab bar and bottom-weighted actions. |
| Minimal-step hazard reporting | **Built** |  |
| Accessible emergency controls | **Built** |  |
| Screen reader support | **Built** | Labels, live regions and focus handling; automated checks pass. Needs testing with VoiceOver and TalkBack on devices. |
| Dynamic text sizing | **Built** | Text uses rem units and follows browser and app text size. |
| Color-independent severity indicators | **Built** | Word + shape + color. |
| Reduced-motion support | **Built** |  |
| English and Spanish localization | **Built** | Screens, notifications and push text follow each person's language. Spanish is machine-drafted; needs review by a native speaker who knows road work. |
| Loading skeletons | **Built** |  |
| Meaningful empty states | **Built** |  |
| Action confirmation states | **Built** |  |
| Clear error and recovery states | **Built** |  |
| Accessible forms and validation | **Built** |  |
| Consistent microinteractions | **Built** |  |

## 25. Privacy, security & data governance [Launch blocker]

| Item | Status | Notes |
| --- | --- | --- |
| Encryption in transit | **Built** | HTTPS only via Cloudflare. |
| Encryption at rest | **Built** | Cloudflare D1 encrypts stored data. |
| Secure credential storage | **Built** | PBKDF2-SHA256 with per-user salt; session tokens stored hashed. |
| Server-side authorization | **Built** |  |
| Strict company data isolation | **Built** | Every query scoped by the session's company; tested. |
| Least-privilege access | **Built** | Workers cannot see join codes, emails or roll-call locations. |
| Administrative MFA | **Built** | Companies can require two-step sign-in for every admin; admins without it are limited to non-admin actions until they turn it on. |
| Secure invitation tokens | **Built** | Random join codes, rotatable. |
| Session expiration and revocation | **Built** |  |
| Protection against common web and API attacks | **Built** | Parameterized SQL, no HTML injection, CORS limited to the app, security headers. Needs an independent review. |
| API abuse protection | **Built** | Rate limits on sign-in and join. |
| Secure attachment handling | **Needs setup** | Built: file type checked from the file itself, 10 MB limit, location data removed from photos, files served so they cannot run in the browser, company and incident access rules applied. Needs the storage bucket. |
| Malware scanning for uploads | **Needs setup** | Built to call a scanning service before a file is kept. Needs the storage bucket and a scanning service account. |
| Sensitive information redaction in logs | **Built** | Server logs record only the path and error message. |
| Location consent and disclosure | **Built** |  |
| On-duty location collection limits | **Built** | Location only when the person attaches it. |
| Employee data visibility controls | **Built** | By role. |
| Data export and deletion workflows | **Built** | In-app account deletion, and admins export all company data as JSON. |
| Data retention and deletion policies | **Built** | Location retention and account deletion are built. The written policy needs legal review. |
| Tamper-evident audit records | **Built** | Each activity log entry is chained to the one before with SHA-256; admins can check the chain in the app. |
| Dependency vulnerability scanning | **Built** | Dependabot weekly, and npm audit on every push and every Monday. |
| Security incident response plan | **Needs setup** |  |
| Independent security assessment | **Needs setup** | Hire an outside tester. |
| Backup restoration verification | **Needs setup** | D1 Time Travel restores; a restore drill is still to be run. |

## 26. Backend & production infrastructure [Launch blocker]

| Item | Status | Notes |
| --- | --- | --- |
| Production API service | **Needs setup** | Built and deployable; needs the production Cloudflare setup and domain. |
| Production relational database | **Needs setup** | Cloudflare D1; to be created at deploy. |
| Database migrations | **Built** | Five ordered migrations. |
| Geospatial data support | **Built** | Points, lines and polygons for zones, restricted areas and routes; GeoJSON (WZDx) output. |
| Secure object storage | **Needs setup** | Code is built for Cloudflare R2. Needs the bucket created on the production account. |
| Background job processing | **Built** | Cron every 5 minutes for escalations and overdue actions. |
| Real-time event delivery | **Built** | Polling every 15 seconds while the app is open. Push comes once push accounts are set up. |
| Push notification infrastructure | **Needs setup** | Sender built, with retries and clean-up of phones that are gone; needs the accounts and keys. |
| Durable alert event processing | **Built** | Alerts and receipts are stored before anything is sent. |
| Idempotent event handling | **Built** | Reports, check-ins, acknowledgments and roll calls are safe to resend. |
| Retry queues | **Built** | Push and webhook deliveries retry on a schedule. |
| Dead-letter queues | **Built** | Jobs and deliveries that keep failing are kept as gave up, shown to admins and staff, and can be retried. |
| Automated database backups | **Built** | D1 Time Travel keeps 30 days of point-in-time history (verify on the Cloudflare plan). |
| Disaster recovery procedures | **Built** | docs/operations.md: point-in-time restore, weekly exports, recovery targets, rebuild steps. A restore drill is still to be run. |
| Development environment | **Built** | wrangler dev with a local database. |
| Staging environment | **Needs setup** | Configured in wrangler.toml; needs its Cloudflare database created. |
| Production environment | **Needs setup** | Config written; ready to deploy. |
| CI/CD deployment pipelines | **Needs setup** | Tests run on every push; a deploy workflow (staging, then production) is written and needs the Cloudflare token added as a GitHub secret. |
| Infrastructure monitoring | **Built** | Cloudflare Workers observability on; System health and the staff portal. Outside uptime alerts need setup. |
| Application error tracking | **Built** | Cloudflare Workers observability logs. API errors and slow requests are recorded as service events; a dedicated error tracker is not set up. |
| Centralized logging | **Built** | Cloudflare Workers Logs plus recorded service events (errors, slow requests, scheduled runs) kept 30 days. |
| Alert delivery monitoring | **Built** | Seen and confirmed rates for the last 7 days in System health. |
| Database performance monitoring | **Built** | Requests slower than 1.5 s are recorded; Cloudflare D1 metrics show slow queries. |
| Service health endpoints | **Built** | /api/v1/health. |
| Capacity and load testing | **Built** | Automated test with 300 workers answering one roll call at once. A test at real scale on staging is still to be run. |
| Feature flags | **Built** | PUSH_ENABLED switch only. |
| Deployment rollback | **Built** | Cloudflare keeps prior Worker versions for rollback. |
| Service status page | **Built** | Public status page and API: running, slow or outage, scheduled jobs on time, notices. It never describes jobsite conditions. |
| Operational incident response procedures | **Built** | docs/operations.md: severity levels, steps, notices, roll back, review. |

## 27. Billing & commercial operations [Core / phased]

| Item | Status | Notes |
| --- | --- | --- |
| Company subscription plans | **Needs setup** |  |
| Company trial onboarding | **Needs setup** |  |
| Seat and license management | **Needs setup** |  |
| Billing administrator role | **Needs setup** |  |
| Subscription status | **Needs setup** |  |
| Invoice history | **Needs setup** |  |
| Payment processing or contracted invoicing | **Needs setup** |  |
| Subscription upgrades and downgrades | **Needs setup** |  |
| Renewal notifications | **Needs setup** |  |
| Grace periods | **Needs setup** |  |
| Cancellation workflow | **Needs setup** |  |
| Company offboarding | **Needs setup** |  |
| Billing-related data export | **Needs setup** |  |
| Safe handling of active incidents during subscription changes | **Needs setup** |  |
| Enterprise contract support | **Needs setup** |  |

## 28. Customer support & platform administration [Core]

| Item | Status | Notes |
| --- | --- | --- |
| In-app help center | **Built** | Help page. |
| Getting started guides | **Built** |  |
| Worker onboarding tutorials | **Built** | Text steps. |
| Foreman onboarding tutorials | **Built** | Text steps. |
| Company administrator documentation | **Built** | docs/admin-guide.md. |
| Emergency feature limitations documentation | **Built** | 'What JORDAN can and cannot do'. |
| Contact support workflow | **Needs setup** | Support page built; support email to be added. |
| Bug reporting | **Built** | In-app feedback. |
| Feature request submission | **Built** |  |
| Support ticket tracking | **Built** | In-app help tickets with replies and optional diagnostics; staff answer from the staff portal. |
| Diagnostic information sharing with consent | **Built** | Only sent if the person ticks the box. |
| Internal JORDAN administration portal | **Built** | Staff-only portal: companies, tickets, notices, service events, jobs that gave up. |
| Company provisioning tools | **Built** | Staff create a company and a one-time admin invitation. |
| Restricted and audited support access | **Built** | Staff see a company only while its admin allows it (up to 3 days); every look is in the company's activity log. |
| Platform incident announcements | **Built** | Service notices show as a banner in every company's app and on the status page. |
| Release notes | **Built** |  |
| Customer onboarding materials | **Built** | docs/onboarding.md: first-week plan and day-one toolbox talk. |
| Pilot feedback collection | **Built** |  |

## 29. Testing & safety assurance [Launch blocker]

| Item | Status | Notes |
| --- | --- | --- |
| Unit tests | **Built** | 14 API test groups, run with node --test. |
| API integration tests | **Built** |  |
| End-to-end user journey tests | **Built** | Browser walk-through of worker and foreman journeys at phone size runs on every push, with accessibility checks. |
| Role and permission tests | **Built** |  |
| Cross-company isolation tests | **Built** |  |
| iOS physical device testing | **Needs setup** |  |
| Android physical device testing | **Needs setup** |  |
| Low-end device testing | **Needs setup** |  |
| Accessibility testing | **Built** | Automated axe checks on main screens pass. Manual screen reader testing still needed. |
| Outdoor usability testing | **Needs field validation** |  |
| Gloved-hand usability testing | **Needs field validation** |  |
| Hearing-protection environment testing | **Needs field validation** |  |
| High-vibration environment testing | **Needs field validation** |  |
| Poor cellular coverage testing | **Needs field validation** |  |
| Offline synchronization testing | **Built** | Automated offline report test. Field testing still needed. |
| Low battery testing | **Needs field validation** |  |
| Background notification testing | **Needs field validation** | After push is on. |
| Locked-screen testing | **Needs field validation** |  |
| Do Not Disturb behavior testing | **Needs field validation** |  |
| Permission-denied testing | **Needs field validation** |  |
| Force-closed app testing | **Needs field validation** |  |
| Alert latency and delivery testing | **Needs field validation** |  |
| False-positive and missed-detection evaluation | **Needs field validation** |  |
| Simultaneous emergency load testing | **Built** | 300 simultaneous roll-call answers, each recorded exactly once. Real-network testing is field validation. |
| Security penetration testing | **Needs setup** |  |
| Disaster recovery drills | **Needs setup** |  |
| Controlled jobsite pilot | **Needs field validation** |  |
| Independent safety professional review | **Needs field validation** |  |
| Documented acceptance criteria and release sign-off | **Needs setup** |  |

## 30. Apple App Store & Google Play release [Launch blocker]

| Item | Status | Notes |
| --- | --- | --- |
| Production iOS application build | **Needs setup** | Xcode project is ready; needs a Mac, Apple account and signing. |
| Production Android application build | **Needs setup** | Android Studio project is ready; needs the upload key. |
| Apple developer organization account | **Needs setup** | Requires a D-U-N-S number for an organization account. |
| Google Play developer organization account | **Needs setup** |  |
| App signing and certificate management | **Needs setup** |  |
| Unique bundle and package identifiers | **Built** | com.projectjordanthomas.jordan (can change before first upload). |
| Production app icon | **Built** | From the approved J mark. |
| Launch screen assets | **Built** |  |
| App store screenshots | **Needs setup** | Take them from the finished build; mobile/STORE.md lists the screens. |
| App preview video | **Needs setup** |  |
| Store listing descriptions | **Built** | Drafted in mobile/STORE.md, ready to edit. |
| App category and age rating | **Built** | Recommended in mobile/STORE.md; store questionnaires still to answer. |
| Support website URL | **Needs setup** | Page built; contact details and domain to be added. |
| Public privacy policy URL | **Needs setup** | Page built; a few blanks to fill, then legal review. |
| Terms of service | **Needs setup** | Drafted; needs legal review. |
| In-app account deletion | **Built** |  |
| External account deletion request pathway where required | **Needs setup** | Privacy policy names a contact email, still to be added. |
| Apple privacy disclosures | **Built** | Answers drafted in mobile/STORE.md; privacy manifest included. |
| Google Play Data Safety disclosures | **Built** | Answers drafted in mobile/STORE.md. |
| Required privacy manifests and SDK declarations | **Built** | PrivacyInfo.xcprivacy added to the iOS target. |
| Location permission purpose strings | **Built** |  |
| Background location justification if used | **Built** | Not used, so not needed. |
| Android permission declarations and demonstration video if required | **Built** | Foreground location and notifications only; no video needed without background location. |
| Critical alert entitlement application if applicable | **Needs setup** | Optional Apple application for sounds that break through silent mode; JORDAN may not qualify. |
| Reviewer demo accounts | **Needs setup** | Create on production; steps in mobile/STORE.md. |
| Reviewer instructions | **Built** | Drafted in mobile/STORE.md. |
| Current SDK and target API compliance | **Built** | Capacitor 8, Android target API 36. |
| TestFlight beta distribution | **Needs setup** |  |
| Google Play testing track | **Needs setup** | New personal Play accounts must run a closed test with testers first. |
| Crash-free release validation | **Needs setup** |  |
| Store review submission | **Needs setup** |  |
| Staged release and rollback plan | **Needs setup** |  |
| Post-launch monitoring | **Needs setup** |  |
