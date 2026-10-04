# Photo proof and activity SLA: brainstorm

Status: brainstorming only. Nothing here is decided and nothing here is built.
As of 2026-10-04.

Purpose: collect every question the business logic team must answer before we build the photo-proof and activity-timing feature. Answers are needed in one pass because the team needs days to respond.

---

## 1. What the frontend already does (starting points)

These facts come from the frontend code in `Capstone-Frontend/frontend/src`. The business team should confirm each one, or say what should change.

| Area | What exists today | Where |
| --- | --- | --- |
| Daily routine per pet | A routine is generated from the booking time and the service type. Each step has a start time, a duration, and a category (feeding, potty, play, rest, health, grooming, arrival, update). | `grommer_attendant_view/ScheduleView.jsx` (the `build*Routine` functions) |
| Meal times | Some meals are at fixed clock times (lunch at 12:00, dinner at 18:00). Others are offsets from the booking start (hourly breakfast at start + 30 minutes). | `ScheduleView.jsx` (lines 106, 110, 127, 144) |
| Medication step | If a pet has a medication, a 10-minute "Give medication" step is added. If the text says "as needed", it becomes "Medication check, only if symptoms appear". | `ScheduleView.jsx:53–64` |
| Medication data | Medications are one free-text field, for example "Antihistamine as needed". There is no dose, frequency, or times. | `data/defaultPets.js:37`, `App.jsx:335` |
| Other pet care fields | Allergies, dietary restrictions, and triggers (for example "Watch out: ..." on walks) are stored and shown in the schedule. | `ScheduleView.jsx:53–58`, `109` |
| Staff tasks | The attendant and groomer task lists are static sample data. Ticking a task changes local screen state only; nothing is saved. | `data/dashboardData.js:191–196`, `GrommerAttendantView.jsx:1053` and `:1294` |
| Late status | A "late" badge style exists. Nothing sets it from a real deadline. | `dashboard/StatusBadge.jsx:19` |
| Reminders | A "Booking reminders" switch exists in settings. It only changes local state; nothing sends a reminder. | `dashboard/InlineSettings.jsx:28–29`, `dashboard/RoleSettingsPage.jsx:40–41` |
| Alerts | The owner dashboard has sample alerts such as "Overdue checkout". They are static data. | `data/dashboardData.js:178–180` |
| Kennel and pet link | The backend assumes one pet per kennel at a time. | `Capstone-Backend/apps/qr-tracking/src/qr-tracking.service.ts` (`current_pet_id`) |

Conclusion: the schedule and the medication step exist as a display. There is no timing rule, no deadline, no reminder, and no escalation anywhere in the system yet.

---

## 2. Core timing model (to decide)

Example: breakfast at 07:00.

- **Due time (`due_at`):** 07:00. The time the activity should be done.
- **Reminder:** 06:50, which is 10 minutes before. Sent to the assigned staff member.
- **On time:** from the reminder time up to the due time, plus whatever on-time window the business sets.
- **Late window:** from the due time for 60 minutes. Proof can still be uploaded, but the activity is marked **late**.
- **Closed:** after 08:00. No upload is accepted. The activity is marked **missed**, and the manager and front desk are alerted.

Questions:
- Is 07:00 a fixed clock time for every pet, or relative to each pet's check-in time?
- Is the 10-minute reminder the same for every activity, or set per activity type (a medication might need 30 minutes)?
- Is the 60-minute grace the same for every activity type, or does a medication have a shorter grace?
- Can a "missed" activity be completed later with a note, or is it final?

---

## 3. Who gets alerted, and when

Proposed escalation (to confirm):

| When | Who | How |
| --- | --- | --- |
| 10 minutes before due | Assigned staff member | In-app task board, push notification |
| At due time, not done | Assigned staff member | Reminder again |
| At due time plus 30 minutes, not done | Front desk and manager | In-app alert |
| After the grace window (missed) | Manager, plus a record in the audit trail | In-app alert, email |

Questions:
- Which channels are used: in-app board only, push notification, SMS, email, or an AI chat message?
- Does the reminder go to the assigned person only, or to everyone on shift?
- What counts as "done": a proof photo, a tick on the task board, or both?
- What happens when no one is assigned to the task (shift gap)?
- Should the owner see an alert when an activity is missed?

---

## 4. Which scan starts an activity

The current code has two different scans:
- The **pet QR** shows the pet profile (`handleScanSuccess`).
- The **kennel QR** starts an activity (`handleKennelScanSuccess`).

Questions:
- Should the **kennel QR** start the timed activity, and the pet QR only show the profile? (Recommended, since a kennel is where the activity happens.)
- Can one pet have two kennels in a day (for example, a move from suite to suite)? If so, which kennel is used for the activity?
- Does the arrival check-in need a scan at all? The front desk checks pets in without scanning, while the daycare schedule says "Scan QR tag".

---

## 5. Medication flow (not yet designed)

Medication is the highest-risk case. It needs its own rules before any photo rule is set.

Questions:
- Who may give medication: any attendant, only certified staff, or only the manager?
- Where does the medication schedule come from: the owner, the vet, or the front desk?
- Does the schedule need structured fields: drug name, dose, route (oral, topical, injection), frequency, times, and "with food" or "empty stomach"?
- What does "as needed" mean in practice? Who decides, and what symptom is recorded?
- Does giving medication need a photo? A photo of a pill being given can show privacy and animal welfare concerns. A two-person check or a note may be a better proof.
- If a dose is missed, is it an escalation to the manager, the vet, or the owner?
- Can the owner change a medication mid-stay, and who approves that change?
- Does a medication change need a written owner consent?

---

## 6. Customizable tasks and extra care

Some pets need care beyond the standard routine: a senior dog with joint pain, a post-surgery cat, a nervous pet who needs a quiet walk, a puppy on a feeding schedule, or a pet with a seizure history.

Questions:
- Who creates tasks: the business owner, the manager, the front desk, or the owner of the pet?
- Are tasks **global templates** (for example, "Morning walk" for every dog), **per service** (hourly versus hotel versus daycare), **per pet**, or **per kennel**?
- Can a pet's care plan add or replace standard tasks? Example: a senior dog gets a 15-minute rest every two hours instead of the standard rest.
- Who approves a custom task before it appears on the staff board?
- How long does a custom task last: one day, the whole stay, or until removed?
- Can a task repeat with a frequency (every 2 hours, three times a day)?
- Can staff add an ad hoc task on shift (for example, "Pet vomited, check again in 1 hour")?
- Which pet fields become tasks automatically: allergies, dietary restrictions, triggers, medications?

---

## 7. Stay types

The schedule builders differ by service: hourly, hotel, daycare, and grooming.

Questions:
- Do all stay types get the same SLA and reminder rules, or does each type have its own?
- Does a grooming visit have an SLA at all, or only meal and medication timing?
- For an hourly stay, what happens if the pet is picked up earlier than the schedule ends?

---

## 8. Health emergencies and incidents

Questions:
- Is there an "incident" activity type that does not count against the SLA?
- If a pet gets sick during a stay, who is alerted first: the manager, the vet, or the owner?
- Is an incident photo required, and is it shown to the owner?
- Who writes the incident report, and does it have a separate approval?

---

## 9. Shifts, handovers, and offline use

Questions:
- When a shift ends, who owns any unfinished timed activity?
- Can the handover be recorded on the task board?
- If there is no signal at a kennel, can the photo be captured and uploaded later? If so, the time must be the original capture time, marked as "queued" in the record. Is this allowed?
- Who is responsible if a queued upload arrives after the grace window?

---

## 10. Owner-side questions

Questions:
- Does the owner see each activity with its status: on time, late, or missed?
- Does the owner see staff notes, or only the activity name and the photo?
- Can the owner add a request during a stay (for example "give extra walk at 4 pm")? Who approves it?
- Does the owner get a notification each time a proof photo is posted?

---

## 11. Records, corrections, and disputes

Questions:
- Can a staff member correct a wrong activity type or note? Is the original kept in the audit trail?
- Can an activity be deleted? If so, who may delete it, and is the deletion recorded?
- How long are photos, notes, and audit entries kept? (See decision G in the artifact.)
- What is the process when an owner disputes a photo?

---

## 12. Time zone and clock

Questions:
- Which time zone is the reference for all schedules?
- If the pet is checked in across midnight, does the schedule roll over?
- Daylight saving changes (if the business is in a location that uses it): is the schedule shifted or kept in clock time?

---

## 13. Multi-pet and shared kennels

Questions:
- Is it ever allowed to have two pets in one kennel (for example, a bonded pair)? The current code assumes one.
- If yes, does each pet have its own activity and photo, or is one photo shared?

---

## 14. Things we need to know about the business

Questions:
- How many activity types are there, and what are they?
- How many staff are on shift at once, and how many pets is each person responsible for?
- Is there a standard set of tasks per shift that is the same across locations?
- Which tasks are legally or contractually required (for example, medication logs, feeding logs)?
