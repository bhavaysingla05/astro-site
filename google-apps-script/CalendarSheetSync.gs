/**
 * Copies consultation bookings from the default Google Calendar into a
 * separate "Calendar Bookings" tab in the active spreadsheet.
 *
 * Enable the Advanced Google service "Calendar API" before running setup.
 */
const BOOKING_SYNC = {
  sheetName: 'Calendar Bookings',
  lastSyncKey: 'CONSULTATION_CALENDAR_LAST_SYNC',
  calendarIdKey: 'CONSULTATION_CALENDAR_ID',
  firstLookbackDays: 7,
  titlePattern: /consultation/i,
  headers: [
    'Calendar event ID',
    'Calendar status',
    'Consultation',
    'Start (IST)',
    'End (IST)',
    'Client name',
    'Client email',
    'Booking details',
    'Payment status',
    'Calendar event link',
    'Last synced'
  ]
};

/** Adds a menu for manual sync and setup when the spreadsheet opens. */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Booking sync')
    .addItem('Sync Calendar now', 'syncCalendarBookings')
    .addItem('Install / refresh Calendar sync', 'installCalendarBookingSync')
    .addToUi();
}

/**
 * Run once from the spreadsheet-bound Apps Script project.
 * Stores the default calendar ID, creates the target tab and installs a
 * Calendar event-change trigger. It starts with a small recent-change window;
 * it does not scan the entire calendar history during installation.
 */
function installCalendarBookingSync() {
  if (typeof Calendar === 'undefined') {
    throw new Error('Enable the Advanced Google service named "Calendar API", then run setup again.');
  }

  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) throw new Error('Open this script from the target Google Sheet.');

  const properties = PropertiesService.getScriptProperties();
  const calendarId = Session.getEffectiveUser().getEmail();
  if (!calendarId) throw new Error('Could not determine the account running this script.');
  properties.setProperty(BOOKING_SYNC.calendarIdKey, calendarId);
  getBookingSheet_(spreadsheet);
  if (!properties.getProperty(BOOKING_SYNC.lastSyncKey)) {
    properties.setProperty(
      BOOKING_SYNC.lastSyncKey,
      String(Date.now() - BOOKING_SYNC.firstLookbackDays * 86400000)
    );
  }

  const triggerExists = ScriptApp.getProjectTriggers().some((trigger) =>
    trigger.getHandlerFunction() === 'handleCalendarBookingChange'
  );
  if (!triggerExists) {
    ScriptApp.newTrigger('handleCalendarBookingChange')
      .forUserCalendar(calendarId)
      .onEventUpdated()
      .create();
  }

  console.log(
    'Calendar sync is installed. Use Booking sync → Sync Calendar now once to copy consultation bookings changed in the last 7 days. New and changed bookings will sync automatically after that.'
  );
}

/** Calendar trigger entry point. Calendar triggers only signal that a sync is needed. */
function handleCalendarBookingChange(event) {
  const configuredCalendarId = PropertiesService.getScriptProperties()
    .getProperty(BOOKING_SYNC.calendarIdKey);
  if (event && event.calendarId && configuredCalendarId && event.calendarId !== configuredCalendarId) return;
  syncCalendarBookings();
}

/** Manually syncs only consultation events changed since the previous run. */
function syncCalendarBookings() {
  if (typeof Calendar === 'undefined') {
    throw new Error('Enable the Advanced Google service named "Calendar API" first.');
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;

  try {
    const properties = PropertiesService.getScriptProperties();
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    if (!spreadsheet) throw new Error('Open this script from the target Google Sheet.');

    const calendarId = properties.getProperty(BOOKING_SYNC.calendarIdKey) ||
      Session.getEffectiveUser().getEmail();
    if (!calendarId) throw new Error('Could not determine the account running this script.');
    properties.setProperty(BOOKING_SYNC.calendarIdKey, calendarId);

    const sheet = getBookingSheet_(spreadsheet);
    removeOwnerOnlyRows_(sheet, calendarId);
    const eventRows = getEventRowMap_(sheet);
    const syncStartedAt = new Date();
    const lastSync = Number(properties.getProperty(BOOKING_SYNC.lastSyncKey)) || 0;
    // Use an incremental query from the start: never page through all calendar
    // history or all recurring availability blocks. updatedMin also returns
    // cancellations when showDeleted is true.
    const pageOptions = {
      maxResults: 2500,
      showDeleted: true,
      q: 'consultation',
      updatedMin: new Date(Math.max(0, lastSync - 60000)).toISOString()
    };

    let pageToken = '';
    do {
      if (pageToken) pageOptions.pageToken = pageToken;
      const response = Calendar.Events.list(calendarId, pageOptions);
      (response.items || []).forEach((event) => upsertBookingEvent_(sheet, eventRows, event));
      pageToken = response.nextPageToken || '';
    } while (pageToken);

    properties.setProperty(BOOKING_SYNC.lastSyncKey, String(syncStartedAt.getTime()));
  } finally {
    lock.releaseLock();
  }
}

function getBookingSheet_(spreadsheet) {
  let sheet = spreadsheet.getSheetByName(BOOKING_SYNC.sheetName);
  if (!sheet) sheet = spreadsheet.insertSheet(BOOKING_SYNC.sheetName);

  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, BOOKING_SYNC.headers.length).setValues([BOOKING_SYNC.headers]);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, BOOKING_SYNC.headers.length).setFontWeight('bold');
    sheet.getRange('D:E').setNumberFormat('dd mmm yyyy, hh:mm AM/PM');
    sheet.getRange('K:K').setNumberFormat('dd mmm yyyy, hh:mm:ss AM/PM');
  } else {
    const existingHeaders = sheet.getRange(1, 1, 1, BOOKING_SYNC.headers.length).getValues()[0];
    if (existingHeaders[0] !== BOOKING_SYNC.headers[0]) {
      throw new Error('The Calendar Bookings tab already has different columns. Rename it or review its headers before syncing.');
    }
  }
  return sheet;
}

function getEventRowMap_(sheet) {
  const map = {};
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return map;
  sheet.getRange(2, 1, lastRow - 1, 1).getValues().forEach((row, index) => {
    if (row[0]) map[String(row[0])] = index + 2;
  });
  return map;
}

/** Removes availability-block rows accidentally imported by older script versions. */
function removeOwnerOnlyRows_(sheet, calendarId) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;
  const rows = sheet.getRange(2, 1, lastRow - 1, BOOKING_SYNC.headers.length).getValues();
  const ownerEmail = String(calendarId).toLowerCase();
  const validRows = rows.filter((row) => String(row[6] || '').toLowerCase() !== ownerEmail);
  if (validRows.length === rows.length) return;
  sheet.getRange(2, 1, rows.length, BOOKING_SYNC.headers.length).clearContent();
  if (validRows.length) {
    sheet.getRange(2, 1, validRows.length, BOOKING_SYNC.headers.length).setValues(validRows);
  }
}

function upsertBookingEvent_(sheet, eventRows, event) {
  if (!event || !event.id) return;
  const existingRow = eventRows[event.id];
  const isCancelled = event.status === 'cancelled';
  const title = event.summary || '';
  const attendees = event.attendees || [];
  // Only a non-organizer guest proves this is a real booking. Availability
  // blocks can list the calendar owner as an attendee but have no client.
  const client = attendees.find((attendee) => attendee.email && !attendee.organizer) || {};

  // Appointment-schedule availability blocks have no client attendee. Keep
  // actual consultation bookings and any previously recorded cancellation.
  const current = existingRow
    ? sheet.getRange(existingRow, 1, 1, BOOKING_SYNC.headers.length).getValues()[0]
    : Array(BOOKING_SYNC.headers.length).fill('');
  const resolvedTitle = title || current[2] || '(Untitled appointment)';
  if (!existingRow && (!BOOKING_SYNC.titlePattern.test(resolvedTitle) || !client.email || isCancelled)) return;

  const start = event.start && (event.start.dateTime || event.start.date);
  const end = event.end && (event.end.dateTime || event.end.date);
  const status = isCancelled ? 'Cancelled' : event.status === 'tentative' ? 'Tentative' : 'Confirmed';
  const values = [
    safeText_(event.id),
    status,
    safeText_(resolvedTitle),
    start ? new Date(start) : current[3] || '',
    end ? new Date(end) : current[4] || '',
    safeText_(client.displayName || current[5] || ''),
    safeText_(client.email || current[6] || ''),
    safeText_(event.description || current[7] || ''),
    current[8] || 'Pending',
    safeText_(event.htmlLink || ''),
    new Date()
  ];

  if (existingRow) {
    sheet.getRange(existingRow, 1, 1, values.length).setValues([values]);
  } else {
    sheet.appendRow(values);
    eventRows[event.id] = sheet.getLastRow();
  }
}

// Prevent Calendar event text from being interpreted as a Sheets formula.
function safeText_(value) {
  const text = String(value == null ? '' : value);
  return /^[=+@\-]/.test(text) ? "'" + text : text;
}
