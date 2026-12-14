# Calendar to Google Sheets sync

This Apps Script mirrors consultation appointments and cancellations from the
default Google Calendar into a separate `Calendar Bookings` tab. It does not
write to the Form-managed response tab and does not verify UPI payments.

## Install

1. In the Form's **Responses** tab, click **View in Sheets** to open the linked
   response spreadsheet. Keep the Form-managed response tab as-is.
2. In that spreadsheet, open **Extensions → Apps Script**.
3. Replace the starter code with `CalendarSheetSync.gs` from this folder and
   save the project.
4. In **Project Settings**, enable **Show `appsscript.json` manifest file in
   editor**. Open the manifest and replace it with `appsscript.json` from this
   folder, then save.
5. In the Apps Script editor, open **Services (+)** and add **Calendar API**
   version **v3**, identifier **Calendar**.
6. Select `installCalendarBookingSync` and click **Run**. Run it while signed
   in to the account that owns the booking calendar. Review the requested
   read-only Calendar, bound-spreadsheet, and trigger permissions.
7. Reload the spreadsheet. Use **Booking sync → Sync Calendar now** to request
   a manual refresh; Calendar changes also trigger a sync automatically.

The script creates a separate `Calendar Bookings` tab and an installable
Calendar change trigger. It never scans all calendar history. The first manual
sync checks consultation events changed in the last 7 days; later runs request
only changes since the previous run, including cancellations. It imports only
events with a non-organizer client attendee, so open availability blocks are
skipped. It requests read-only access to Calendar and
spreadsheet access limited to the Sheet it is bound to; it does not need
permission to delete or share calendars. It records events whose title includes “consultation”
and that have a client attendee. Existing rows are updated when events change
or are canceled. Payment status starts as `Pending` and is preserved during
syncs so it can be updated manually.

The Calendar event description is copied into `Booking details`; custom booking
form answers such as a phone number may appear there. Form responses and
uploaded receipt links remain in the separate Form response tab. Match them by
the client's email and appointment time. A Form upload/UTR is not verified by
this script.
