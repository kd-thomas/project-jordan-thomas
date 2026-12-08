# JORDAN requirements tracker

Status of every item in Kay's "JORDAN — Master Product Requirements" list, as of the Phase 1 patch (December 2026).

- **Built**: works in this patch and has been tested here. Notes say where it stops.
- **In development**: buildable in software and not done yet.
- **Needs Kay**: blocked on an account, a provider, money, a legal document or a decision only Kay can make.
- **Needs field validation**: needs hardware, sensors, physical testing or independent review before it can be called done.

Nothing safety-critical is marked Built unless it works in this patch. Two standing rules apply everywhere: JORDAN never shows a "you are safe" status because no alert arrived, and JORDAN supports barriers, traffic control and emergency procedures rather than replacing them.

**Totals (632 items):** Built 261 · In development 258 · Needs Kay 60 · Needs field validation 53

### Automations

| Trigger | Status |
| --- | --- |
| New employee added → onboarding invitation | Built as share-sheet invite and join code. Automatic email/SMS needs Kay's provider. |
| Shift assigned → notify worker | Built (notified when added to a crew). |
| Shift changed → request acknowledgment | In development (needs shift scheduling). |
| Worker hasn't checked in → notify foreman | Built as roster counts and a one-tap reminder. Automatic timing needs shift start times. |
| Required inspection fails → corrective action | In development (needs checklists). |
| Critical hazard reported → notify safety personnel | Built. |
| Emergency alert unacknowledged → escalate | Built (3 minutes, all supervisors). Configurable chains in development. |
| Corrective action overdue → notify owner and supervisor | Built. |
| Hazard repeatedly reported → flag recurring risk | Built. |
| Severe weather warning → notify jobsites | Needs Kay (weather provider). |
| Sensor goes offline → degraded detection status | Needs field validation (no sensors yet). |
| Wearable battery low → notify | Needs field validation (no wearables yet). |
| Certification expiring → notify | In development. |
| Shift ends → crew accountability summary | Built as the daily summary a foreman can share. Automatic sending in development. |
| Jobsite closes → archive records | In development. |
| Weekly period ends → management report | In development. |

### After the first commercial release

JORDAN Intelligence, Drive, Government, Hardware, Enterprise and Public are post-launch lines and are not tracked item by item here.

## 01. Authentication & account management [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Animated, branded splash screen | **Built** | Road-signs launch animation, skippable, off with reduced motion; native splash on iOS/Android. |
| Professional sign-in and registration screens | **Built** | Email + password. |
| Company registration | **Built** | Any signed-in person can create a company and becomes its admin. |
| Employee invitation by email or SMS | **Needs Kay** | Share-sheet invite works now (text, email, any app). Automatic email/SMS needs an email and SMS provider account. |
| Company join codes | **Built** | 8-character code without look-alike letters; admins can rotate it. |
| QR-code employee onboarding | **Built** | Team screen shows a QR code; the phone camera opens JORDAN with the code filled in. |
| Passwordless authentication option | **Needs Kay** | Needs an email provider for sign-in links. |
| Email and phone verification | **Needs Kay** | Needs email and SMS providers. |
| Forgot/reset password | **Needs Kay** | Needs an email provider. Today: support resets access. |
| Biometric sign-in | **In development** |  |
| Multi-factor authentication | **In development** |  |
| Secure session management | **Built** | Random 256-bit tokens stored hashed, 30-day sliding expiry. |
| Role-based access control | **Built** | Admin, foreman, worker. Enforced on the server; tested. |
| Multiple company memberships | **Built** |  |
| Company and role switching | **Built** | Switch company from Me → Company. |
| User profile management | **Built** |  |
| Language preferences | **Built** | English and Spanish. |
| Emergency contact management | **Built** |  |
| Terms and privacy consent | **Built** | Required at sign-up. Policy text has blanks for Kay and needs legal review. |
| Account deletion and data requests | **Built** | In-app deletion. Data copy requests by email (Kay supplies the address). |
| Secure logout and device revocation | **Built** | Sign out; list and sign out other devices. |

## 02. Company onboarding & administration [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Company setup wizard | **In development** |  |
| Company profile and branding | **In development** |  |
| Organization hierarchy | **In development** |  |
| Departments and divisions | **In development** |  |
| Multiple offices and regions | **In development** |  |
| Bulk employee import via CSV | **In development** |  |
| Employee directory | **Built** | Team screen. |
| Employee invitation tracking | **In development** |  |
| Employee activation and deactivation | **Built** | Deactivated people lose access immediately. |
| Contractor and subcontractor management | **In development** |  |
| Temporary and seasonal worker access | **In development** |  |
| Custom roles and permissions | **In development** |  |
| Supervisor assignments | **Built** | Foreman per crew. |
| Company safety policies | **In development** |  |
| Company-wide notification settings | **In development** |  |
| Safety escalation policies | **In development** |  |
| Configurable retention policies | **In development** |  |
| Organization audit logs | **In development** | Actions are recorded in an audit table; no screen to browse them yet. |
| Subscription and license management | **Needs Kay** | Needs Kay's pricing and a payment provider. |
| Company data export | **In development** |  |

## 03. Jobsite management [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Create and edit jobsites | **Built** |  |
| Address and GPS-based site setup | **Built** | Tap-to-pin map, typed coordinates, or the phone's location. |
| Interactive jobsite map | **Built** | OpenStreetMap tiles. A paid tile provider is needed for production traffic (Needs Kay). |
| Custom jobsite boundaries | **In development** |  |
| Geofenced work zones | **In development** |  |
| Linear roadway and highway work zones | **In development** |  |
| Multiple active work areas | **In development** |  |
| Lane closure documentation | **Built** | Text field per jobsite. |
| Traffic direction and roadway information | **Built** | Text field per jobsite. |
| Buffer zone mapping | **In development** |  |
| Restricted and high-risk areas | **In development** | Can be described in safety notes today; map drawing is in development. |
| Equipment staging areas | **In development** |  |
| Emergency access routes | **In development** |  |
| Emergency assembly points | **Built** | Name and optional pin; shown in emergencies. |
| Jobsite operating hours | **Built** | Free text. |
| Jobsite status and lifecycle | **Built** | Planned, active, paused, closed. |
| Assigned supervisors | **Built** | Through crew foremen. |
| Site-specific emergency contacts | **Built** |  |
| Site safety plans and documents | **In development** |  |
| Site duplication and reusable templates | **In development** |  |
| Jobsite history and archival | **In development** |  |
| Map data freshness and accuracy indicators | **Built** | 'Updated' time on each jobsite; accuracy shown for each attached location. |

## 04. Crew management & scheduling [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Create and manage crews | **Built** |  |
| Assign workers to crews | **Built** |  |
| Assign foremen to crews | **Built** |  |
| Daily and weekly schedule views | **In development** |  |
| Recurring shift schedules | **In development** |  |
| Copy previous day's roster | **In development** |  |
| Bulk shift assignments | **In development** |  |
| Drag-and-drop scheduling in web portal | **In development** |  |
| On-duty and off-duty status | **Built** | Checked in / checked out. |
| Absence and call-out management | **In development** |  |
| Replacement worker assignment | **In development** |  |
| Last-minute schedule changes | **In development** |  |
| Schedule change notifications | **Built** | People are notified when added to a crew. Full shift scheduling is in development. |
| Worker availability | **In development** |  |
| Multi-jobsite assignments | **Built** | A person can be on several crews; check-in decides today's site. |
| Shift handoffs | **In development** |  |
| Worker check-in and check-out | **Built** | Works offline; sends when signal returns. |
| QR-code jobsite check-in | **In development** |  |
| Optional location-assisted check-in | **Built** | Location attached once, only if the worker ticks the box. |
| Manual attendance correction | **Built** | Foreman can mark someone here or checked out; marked as corrected. |
| Real-time crew accountability roster | **Built** | Refreshes every 20 seconds while open. |
| Missing check-in reminders | **Built** | Foreman taps 'Remind people not checked in'. Automatic reminders need shift start times (In development). |
| End-of-shift accountability | **In development** |  |
| Attendance history and export | **In development** |  |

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
| Daily safety briefing | **In development** |  |
| Required checklist access | **In development** |  |
| One-tap hazard reporting entry | **Built** | Orange button on home. |
| Near-miss reporting | **Built** |  |
| Emergency assistance access | **Built** | Hold-to-activate emergency button on home. |
| Stop-work request | **In development** | Workers can declare an emergency today; a dedicated stop-work request is in development. |
| Personal safety status | **Built** | Only as the worker's own roll-call answer. By design JORDAN never shows a 'you are safe' status. |
| Device and notification readiness indicator | **Built** | Connection, items waiting to send, and whether push alerts are on. |
| Upcoming work schedule | **In development** |  |
| Schedule change acknowledgment | **In development** |  |
| Assigned corrective actions | **Built** |  |
| Safety document access | **In development** |  |
| Training and certification history | **In development** |  |
| Personal reporting history | **Built** | 'Mine' tab. |
| Notification inbox | **Built** | Updates tab under Alerts. |
| Offline status indicator | **Built** |  |
| End-of-shift summary | **In development** |  |

## 06. Foreman mobile experience [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Foreman command dashboard | **Built** |  |
| Today's crew roster | **Built** |  |
| On-duty worker count | **Built** |  |
| Missing worker indicators | **Built** |  |
| Jobsite readiness overview | **In development** |  |
| Open hazard overview | **Built** |  |
| Active emergency overview | **Built** |  |
| Worker safety status overview | **Built** | Roll call: needs help / no answer / reported OK. |
| Create and modify shifts | **In development** |  |
| Reassign workers | **Built** | Edit crew members and jobsite. |
| Conduct daily safety briefings | **In development** | A briefing alert template exists; briefing records with sign-off are in development. |
| Distribute toolbox talks | **In development** |  |
| Review checklist completion | **In development** |  |
| Approve jobsite readiness | **In development** |  |
| Broadcast safety messages | **Built** | Info-level alerts. |
| Issue targeted emergency alerts | **Built** | Whole jobsite or one crew. |
| Manage stop-work events | **In development** | A stop-work alert template and all clear exist; a stop-work record is in development. |
| Initiate emergency roll calls | **Built** | Declaring an emergency or drill starts a roll call. |
| Track worker acknowledgments | **Built** | Sent / received / acknowledged per person. |
| Assign corrective actions | **Built** | Owner and deadline. |
| Verify hazard resolution | **Built** | Must be someone other than the resolver (admins excepted). |
| Conduct site inspections | **In development** |  |
| Escalate issues to safety management | **In development** |  |
| Complete shift handoff reports | **In development** |  |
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
| Manual map pin placement | **In development** |  |
| Photo and video attachments | **Needs Kay** | Needs a Cloudflare R2 bucket on Kay's account; code is in development. |
| Optional voice-to-text descriptions | **In development** |  |
| Anonymous or confidential reporting option | **Built** | Confidential: hidden from other workers, visible to supervisors. Fully anonymous reporting is in development. |
| Offline report creation | **Built** |  |
| Duplicate report identification | **Built** | The same report sent twice is stored once. Spotting two people reporting the same hazard is in development. |
| Immediate supervisor routing | **Built** | High, critical or happening-now reports notify supervisors at once. |
| Report status tracking | **Built** | Open → acknowledged → in progress → resolved → verified. |
| Worker follow-up notifications | **Built** | Reporter is told when their report is acknowledged, resolved, verified or reopened. |
| Hazard assignment and ownership | **Built** |  |
| Corrective action deadlines | **Built** |  |
| Before-and-after evidence | **In development** | Depends on photo attachments. |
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
| Location-targeted alerts | **In development** | Needs geofences. |
| Individual worker alerts | **In development** |  |
| Native push notifications | **Needs Kay** | Code is built and off. Needs Apple push key, Firebase project, and a push sender on the server. Until then alerts arrive only while the app is open. |
| In-app emergency alert interface | **Built** | Full-screen alert with sound and vibration while the app is open. |
| Lock-screen notifications where permitted | **Needs Kay** | Comes with push notifications. |
| Distinct emergency sound patterns | **Built** | In app only. Lock-screen sounds come with push. |
| Distinct haptic patterns where supported | **Built** | In app only. |
| SMS fallback where configured | **Needs Kay** | Needs an SMS provider account (for example Twilio) and budget. |
| Alert acknowledgment | **Built** | Works offline: queued and clearly marked as not yet sent. |
| Alert receipt and delivery-state tracking | **Built** | 'Received' means the app loaded it. Push delivery receipts come with push. |
| Escalation for unacknowledged alerts | **Built** | Emergency alerts unacknowledged after 3 minutes notify all supervisors with names. |
| Configurable escalation chains | **In development** |  |
| Alert deduplication | **Built** | One active emergency per jobsite; repeated declarations join it. |
| Alert expiration | **Built** |  |
| Alert cancellation | **Built** |  |
| Authorized all-clear messages | **Built** | Supervisors only. |
| Alert history | **Built** |  |
| Test and drill alert mode | **Built** | Drills are labeled everywhere. |
| Notification preference management | **In development** |  |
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
| Emergency incident timeline | **In development** |  |
| Emergency command ownership | **In development** |  |
| Shift-aware emergency contact routing | **In development** |  |
| Controlled emergency closure | **Built** | Supervisor note required; must confirm anyone needing help is cared for. |
| Authorized return-to-work approval | **In development** | Closing note records whether work may resume; a formal approval step is in development. |
| Post-incident review | **In development** |  |
| Emergency drills and drill records | **Built** |  |

## 10. Digital safety checklists & inspections [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Daily pre-shift checklist | **In development** |  |
| Jobsite opening checklist | **In development** |  |
| Traffic-control inspection checklist | **In development** |  |
| Barrier inspection checklist | **In development** |  |
| PPE inspection checklist | **In development** |  |
| Equipment inspection checklist | **In development** |  |
| End-of-shift checklist | **In development** |  |
| Custom checklist builder | **In development** |  |
| Reusable checklist templates | **In development** |  |
| Required and optional questions | **In development** |  |
| Conditional checklist logic | **In development** |  |
| Pass/fail/not-applicable responses | **In development** |  |
| Photo evidence requirements | **In development** |  |
| Electronic signatures | **In development** |  |
| Automatic completion timestamps | **In development** |  |
| Recurring inspection schedules | **In development** |  |
| Incomplete checklist reminders | **In development** |  |
| Failed inspection escalation | **In development** |  |
| Corrective action generation | **In development** |  |
| Supervisor approval | **In development** |  |
| Jobsite readiness restrictions | **In development** |  |
| Checklist version history | **In development** |  |
| Offline checklist completion | **In development** |  |
| Checklist exports | **In development** |  |

## 11. Toolbox talks & safety training [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Digital toolbox talk library | **In development** |  |
| Company-created safety briefings | **In development** |  |
| Daily briefing distribution | **In development** |  |
| Site-specific hazard briefings | **In development** |  |
| Worker acknowledgment | **In development** |  |
| Attendance recording | **In development** |  |
| Electronic signatures | **In development** |  |
| Training assignments | **In development** |  |
| Training completion tracking | **In development** |  |
| Short knowledge assessments | **In development** |  |
| Certification and qualification records | **In development** |  |
| Certification expiration reminders | **In development** |  |
| Training document uploads | **In development** |  |
| Role-based training requirements | **In development** |  |
| Training history export | **In development** |  |
| Multilingual safety content | **In development** |  |

## 12. Work-zone mapping & location intelligence [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Interactive active-jobsite map | **Built** |  |
| Roadway-aligned work zones | **In development** |  |
| Work-zone polygons and boundaries | **In development** |  |
| Hazard markers | **In development** |  |
| Emergency assembly point markers | **Built** |  |
| Restricted area visualization | **In development** |  |
| Traffic-control device locations | **In development** |  |
| Worker location sharing during authorized shifts | **In development** | Deliberately not built in phase 1. Needs Kay's decision and Google Play background-location review. |
| Location permission management | **Built** | Location is asked for only when the person chooses to attach it; app works without it. |
| Automatic end-of-shift tracking termination | **In development** | Applies once shift location sharing exists. |
| Location accuracy indicators | **Built** |  |
| Last-updated timestamps | **Built** |  |
| Geofence entry and exit events | **In development** |  |
| Geofence breach notifications | **In development** |  |
| Offline site map access where supported | **In development** | Site details work offline; map tiles do not. |
| Location data retention controls | **In development** |  |
| Map filters and layers | **In development** |  |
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
| Jobsite-specific weather conditions | **In development** |  |
| Severe weather warnings | **In development** |  |
| Lightning proximity data from a qualified provider | **In development** |  |
| Heat risk indicators | **In development** |  |
| Cold exposure indicators | **In development** |  |
| High-wind warnings | **In development** |  |
| Reduced visibility alerts | **In development** |  |
| Weather-based safety reminders | **In development** |  |
| Weather data timestamps | **In development** |  |
| Weather provider outage indicators | **In development** |  |
| Configurable environmental thresholds | **In development** |  |
| Supervisor weather-related stop-work decisions | **In development** |  |
| Weather event history | **In development** |  |

## 16. Incident management & investigation [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Formal incident reporting | **In development** |  |
| Injury and property damage categories | **In development** |  |
| Vehicle intrusion incident records | **In development** |  |
| Incident severity classification | **In development** |  |
| Involved personnel records | **In development** |  |
| Witness statements | **In development** |  |
| Evidence attachments | **In development** |  |
| Incident timeline | **In development** |  |
| Investigator assignment | **In development** |  |
| Root-cause analysis workflow | **In development** |  |
| Contributing factor classification | **In development** |  |
| Corrective and preventive actions | **In development** |  |
| Restricted access to sensitive incident records | **In development** |  |
| Management review and approval | **In development** |  |
| Incident status tracking | **In development** |  |
| Evidence preservation and retention | **In development** |  |
| Regulatory reporting support | **In development** |  |
| Incident report export | **In development** |  |
| Post-incident lessons learned | **In development** |  |

## 17. Corrective action management [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Create corrective actions | **Built** | From any hazard report. |
| Assign responsible owners | **Built** |  |
| Set deadlines | **Built** |  |
| Priority and severity levels | **Built** |  |
| Task dependencies | **In development** |  |
| Overdue action reminders | **Built** | Owner and supervisors notified once when overdue. |
| Escalation of unresolved hazards | **Built** | Overdue items go to supervisors. |
| Resolution evidence | **Built** | Written resolution note required. Photo evidence needs storage (Needs Kay). |
| Supervisor verification | **Built** |  |
| Reopen failed corrective actions | **Built** |  |
| Recurring issue identification | **Built** | Third report of the same kind at a jobsite within 14 days flags a recurring risk. |
| Corrective action history | **Built** |  |
| Company-wide open action dashboard | **Built** | Overdue list on Safety operations. |

## 18. Communication & collaboration [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Company announcements | **In development** |  |
| Jobsite announcements | **Built** | Info alerts to a jobsite. |
| Crew announcements | **Built** | Info alerts to a crew. |
| Safety message broadcasts | **Built** |  |
| Report-specific comments | **Built** |  |
| Corrective action discussions | **Built** | Comments on the report. |
| Mention and assignment notifications | **Built** | Assignment notifications. Mentions are in development. |
| Required announcement acknowledgments | **In development** |  |
| Shift handoff notes | **In development** |  |
| Safety bulletin distribution | **In development** |  |
| Communication history | **Built** | Alert history and report timelines. |
| Abuse reporting and moderation controls | **In development** |  |
| Restricted communication permissions | **Built** | Only supervisors can send alerts. |

## 19. Safety Operations web dashboard [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Executive safety overview | **In development** |  |
| Live active-jobsite directory | **Built** | Safety operations screen, works on desktop. |
| Company-wide jobsite map | **In development** |  |
| Active crew counts | **Built** |  |
| Emergency monitoring dashboard | **Built** |  |
| Open hazard dashboard | **Built** |  |
| Unacknowledged alert dashboard | **Built** |  |
| Overdue corrective actions | **Built** |  |
| Inspection completion monitoring | **In development** |  |
| Training compliance monitoring | **In development** |  |
| Incident management workspace | **In development** |  |
| Company and regional filtering | **In development** |  |
| Historical trend views | **In development** |  |
| Global search | **In development** |  |
| Custom saved views | **In development** |  |
| Role-based dashboard access | **Built** | Supervisors only. |
| Drill-down from metrics to source records | **Built** | Links to roster, hazards, roll call, alerts. |
| System and integration health overview | **In development** |  |

## 20. Analytics & safety intelligence [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Hazard frequency analytics | **In development** |  |
| Near-miss trends | **In development** |  |
| Incident trends | **In development** |  |
| Vehicle intrusion trends | **In development** |  |
| Recurring hazard identification | **Built** |  |
| Jobsite risk heatmaps | **In development** |  |
| Time-of-day risk patterns | **In development** |  |
| Hazard resolution time | **In development** |  |
| Corrective action completion rate | **In development** |  |
| Alert acknowledgment time | **In development** |  |
| Alert delivery performance | **In development** |  |
| Inspection completion rates | **In development** |  |
| Training completion rates | **In development** |  |
| Exposure-adjusted incident metrics where data permits | **In development** |  |
| Data completeness indicators | **In development** |  |
| Configurable date filters | **In development** |  |
| Jobsite and region comparisons | **In development** |  |
| Weekly and monthly safety summaries | **In development** |  |
| CSV and PDF reporting | **In development** |  |
| Scheduled report distribution | **In development** |  |
| Explainable risk indicators without unsupported safety guarantees | **In development** |  |

## 21. Compliance & documentation [Core]

| Item | Status | Notes |
| --- | --- | --- |
| Central safety document library | **In development** |  |
| Site-specific safety plans | **In development** |  |
| Emergency action plans | **In development** |  |
| Traffic-control plan storage | **In development** |  |
| Document version control | **In development** |  |
| Required document acknowledgment | **In development** |  |
| Inspection evidence records | **In development** |  |
| Training evidence records | **In development** |  |
| Electronic signature history | **In development** |  |
| Record retention configuration | **In development** |  |
| Audit-ready activity history | **In development** | Recorded; no export screen yet. |
| OSHA recordkeeping support where applicable | **In development** |  |
| Regulatory report exports | **In development** |  |
| Jurisdiction-specific configuration | **In development** |  |
| Legal hold and evidence preservation | **In development** |  |
| Restricted access to medical and injury records | **In development** |  |

## 22. External integrations & developer platform [Core / phased]

| Item | Status | Notes |
| --- | --- | --- |
| Authenticated JORDAN API | **Built** | Used by the app. Not yet offered to outside integrators. |
| API documentation | **In development** |  |
| Scoped integration credentials | **In development** |  |
| Webhook subscriptions | **In development** |  |
| Webhook delivery history | **In development** |  |
| Webhook retries and failure handling | **In development** |  |
| Weather provider integration | **Needs Kay** | Needs a weather data provider and budget. |
| Mapping provider integration | **Built** | OpenStreetMap. Production tile provider needs Kay's account. |
| Push notification services | **Needs Kay** |  |
| SMS delivery provider | **Needs Kay** |  |
| External sensor ingestion API | **Needs field validation** | Needs validated sensor hardware first. |
| Integration configuration dashboard | **In development** |  |
| Integration health monitoring | **In development** |  |
| Rate limiting | **Built** | Sign-in, registration and join attempts: 10 a minute per IP in production. |
| Credential rotation | **In development** |  |
| Sandbox environment | **In development** |  |
| Integration audit logs | **In development** |  |
| Future DOT and navigation partner interfaces | **In development** |  |

## 23. Offline operation & resilience [Safety-critical]

| Item | Status | Notes |
| --- | --- | --- |
| Offline access to current shift details | **Built** | Last loaded home screen and site details. |
| Offline access to emergency procedures | **Built** | 'What JORDAN can and cannot do' and Call 911 work offline; site emergency procedure documents are in development. |
| Offline access to cached site information | **Built** |  |
| Offline hazard reporting | **Built** |  |
| Offline checklist completion | **In development** |  |
| Local draft preservation | **Built** | Unsent reports, check-ins and roll-call answers stay on the phone. |
| Encrypted local data storage | **In development** |  |
| Automatic synchronization | **Built** | Every 20 seconds and on reconnect. |
| Manual synchronization option | **Built** | 'Try sending now'. |
| Conflict resolution | **In development** | Hazard workflow rejects stale actions; general conflict handling is in development. |
| Duplicate submission prevention | **Built** | Report ids made on the phone. |
| Attachment upload retries | **In development** |  |
| Visible pending synchronization status | **Built** |  |
| Network loss warnings | **Built** |  |
| Clear distinction between queued and transmitted alerts | **Built** | Queued items say 'not sent yet'; declaring an emergency without signal says plainly the crew was NOT alerted. |
| Recovery after application restart | **Built** | Outbox survives restarts. |
| Recovery after device restart where supported | **In development** |  |
| Battery-efficient background operation | **In development** |  |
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
| Responsive desktop web portal | **Built** | Same app, wider layout; a dedicated portal is in development. |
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
| English and Spanish localization | **Built** | Spanish is machine-drafted; needs review by a native speaker who knows road work. Server-written alert text is English only. |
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
| Administrative MFA | **In development** |  |
| Secure invitation tokens | **Built** | Random join codes, rotatable. |
| Session expiration and revocation | **Built** |  |
| Protection against common web and API attacks | **Built** | Parameterized SQL, no HTML injection, CORS limited to the app, security headers. Needs an independent review. |
| API abuse protection | **Built** | Rate limits on sign-in and join. |
| Secure attachment handling | **In development** |  |
| Malware scanning for uploads | **In development** |  |
| Sensitive information redaction in logs | **Built** | Server logs record only the path and error message. |
| Location consent and disclosure | **Built** |  |
| On-duty location collection limits | **Built** | Location only when the person attaches it. |
| Employee data visibility controls | **Built** | By role. |
| Data export and deletion workflows | **Built** | Deletion built; export in development. |
| Data retention and deletion policies | **In development** |  |
| Tamper-evident audit records | **In development** |  |
| Dependency vulnerability scanning | **In development** |  |
| Security incident response plan | **Needs Kay** |  |
| Independent security assessment | **Needs Kay** | Hire an outside tester. |
| Backup restoration verification | **Needs Kay** | D1 Time Travel restores; Kay should run a restore drill. |

## 26. Backend & production infrastructure [Launch blocker]

| Item | Status | Notes |
| --- | --- | --- |
| Production API service | **Needs Kay** | Built and deployable; needs Kay's Cloudflare account and domain. |
| Production relational database | **Needs Kay** | Cloudflare D1; Kay creates it. |
| Database migrations | **Built** | Five ordered migrations. |
| Geospatial data support | **In development** |  |
| Secure object storage | **In development** |  |
| Background job processing | **Built** | Cron every 5 minutes for escalations and overdue actions. |
| Real-time event delivery | **Built** | Polling every 15 seconds while the app is open. Push comes with Kay's accounts. |
| Push notification infrastructure | **Needs Kay** |  |
| Durable alert event processing | **Built** | Alerts and receipts are stored before anything is sent. |
| Idempotent event handling | **Built** | Reports, check-ins, acknowledgments and roll calls are safe to resend. |
| Retry queues | **In development** |  |
| Dead-letter queues | **In development** |  |
| Automated database backups | **Built** | D1 Time Travel keeps 30 days of point-in-time history (verify on Kay's plan). |
| Disaster recovery procedures | **In development** |  |
| Development environment | **Built** | wrangler dev with a local database. |
| Staging environment | **In development** |  |
| Production environment | **Needs Kay** | Config written; Kay deploys. |
| CI/CD deployment pipelines | **In development** |  |
| Infrastructure monitoring | **In development** |  |
| Application error tracking | **Built** | Cloudflare Workers observability logs. A dedicated error tracker is in development. |
| Centralized logging | **In development** |  |
| Alert delivery monitoring | **In development** |  |
| Database performance monitoring | **In development** |  |
| Service health endpoints | **Built** | /api/v1/health. |
| Capacity and load testing | **In development** |  |
| Feature flags | **Built** | PUSH_ENABLED switch only. |
| Deployment rollback | **Built** | Cloudflare keeps prior Worker versions for rollback. |
| Service status page | **In development** |  |
| Operational incident response procedures | **In development** |  |

## 27. Billing & commercial operations [Core / phased]

| Item | Status | Notes |
| --- | --- | --- |
| Company subscription plans | **Needs Kay** |  |
| Company trial onboarding | **Needs Kay** |  |
| Seat and license management | **Needs Kay** |  |
| Billing administrator role | **Needs Kay** |  |
| Subscription status | **Needs Kay** |  |
| Invoice history | **Needs Kay** |  |
| Payment processing or contracted invoicing | **Needs Kay** |  |
| Subscription upgrades and downgrades | **Needs Kay** |  |
| Renewal notifications | **Needs Kay** |  |
| Grace periods | **Needs Kay** |  |
| Cancellation workflow | **Needs Kay** |  |
| Company offboarding | **Needs Kay** |  |
| Billing-related data export | **Needs Kay** |  |
| Safe handling of active incidents during subscription changes | **Needs Kay** |  |
| Enterprise contract support | **Needs Kay** |  |

## 28. Customer support & platform administration [Core]

| Item | Status | Notes |
| --- | --- | --- |
| In-app help center | **Built** | Help page. |
| Getting started guides | **Built** |  |
| Worker onboarding tutorials | **Built** | Text steps. |
| Foreman onboarding tutorials | **Built** | Text steps. |
| Company administrator documentation | **In development** |  |
| Emergency feature limitations documentation | **Built** | 'What JORDAN can and cannot do'. |
| Contact support workflow | **Needs Kay** | Support page built; Kay supplies the support email. |
| Bug reporting | **In development** |  |
| Feature request submission | **In development** |  |
| Support ticket tracking | **In development** |  |
| Diagnostic information sharing with consent | **In development** |  |
| Internal JORDAN administration portal | **In development** |  |
| Company provisioning tools | **In development** |  |
| Restricted and audited support access | **In development** |  |
| Platform incident announcements | **In development** |  |
| Release notes | **In development** |  |
| Customer onboarding materials | **In development** |  |
| Pilot feedback collection | **In development** |  |

## 29. Testing & safety assurance [Launch blocker]

| Item | Status | Notes |
| --- | --- | --- |
| Unit tests | **Built** | 14 API test groups, run with node --test. |
| API integration tests | **Built** |  |
| End-to-end user journey tests | **Built** | Browser walk-through of worker and foreman journeys at phone size. Not yet in CI. |
| Role and permission tests | **Built** |  |
| Cross-company isolation tests | **Built** |  |
| iOS physical device testing | **Needs Kay** |  |
| Android physical device testing | **Needs Kay** |  |
| Low-end device testing | **Needs Kay** |  |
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
| Simultaneous emergency load testing | **In development** |  |
| Security penetration testing | **Needs Kay** |  |
| Disaster recovery drills | **Needs Kay** |  |
| Controlled jobsite pilot | **Needs field validation** |  |
| Independent safety professional review | **Needs field validation** |  |
| Documented acceptance criteria and release sign-off | **Needs Kay** |  |

## 30. Apple App Store & Google Play release [Launch blocker]

| Item | Status | Notes |
| --- | --- | --- |
| Production iOS application build | **Needs Kay** | Xcode project is ready; needs a Mac, Apple account and signing. |
| Production Android application build | **Needs Kay** | Android Studio project is ready; needs the upload key. |
| Apple developer organization account | **Needs Kay** | Requires a D-U-N-S number for an organization account. |
| Google Play developer organization account | **Needs Kay** |  |
| App signing and certificate management | **Needs Kay** |  |
| Unique bundle and package identifiers | **Built** | com.projectjordanthomas.jordan (Kay can change before first upload). |
| Production app icon | **Built** | From the approved J mark. |
| Launch screen assets | **Built** |  |
| App store screenshots | **Needs Kay** | Take them from the finished build; mobile/STORE.md lists the screens. |
| App preview video | **Needs Kay** |  |
| Store listing descriptions | **Built** | Drafted in mobile/STORE.md for Kay's edit. |
| App category and age rating | **Built** | Recommended in mobile/STORE.md; Kay answers the questionnaires. |
| Support website URL | **Needs Kay** | Page built; Kay adds contact details and the domain. |
| Public privacy policy URL | **Needs Kay** | Page built; Kay fills blanks and gets legal review. |
| Terms of service | **Needs Kay** | Drafted; needs legal review. |
| In-app account deletion | **Built** |  |
| External account deletion request pathway where required | **Needs Kay** | Privacy policy names an email; Kay supplies it. |
| Apple privacy disclosures | **Built** | Answers drafted in mobile/STORE.md; privacy manifest included. |
| Google Play Data Safety disclosures | **Built** | Answers drafted in mobile/STORE.md. |
| Required privacy manifests and SDK declarations | **Built** | PrivacyInfo.xcprivacy added to the iOS target. |
| Location permission purpose strings | **Built** |  |
| Background location justification if used | **Built** | Not used, so not needed. |
| Android permission declarations and demonstration video if required | **Built** | Foreground location and notifications only; no video needed without background location. |
| Critical alert entitlement application if applicable | **Needs Kay** | Optional Apple application for sounds that break through silent mode; JORDAN may not qualify. |
| Reviewer demo accounts | **Needs Kay** | Create on production; steps in mobile/STORE.md. |
| Reviewer instructions | **Built** | Drafted in mobile/STORE.md. |
| Current SDK and target API compliance | **Built** | Capacitor 8, Android target API 36. |
| TestFlight beta distribution | **Needs Kay** |  |
| Google Play testing track | **Needs Kay** | New personal Play accounts must run a closed test with testers first. |
| Crash-free release validation | **Needs Kay** |  |
| Store review submission | **Needs Kay** |  |
| Staged release and rollback plan | **Needs Kay** |  |
| Post-launch monitoring | **Needs Kay** |  |
