/**
 * Optional email reminders for DKDiary.
 * Runs in your own Google account, so reminders arrive even when the app is closed
 * on every device. Setup: README.md, step 5.
 */
const DATA_FILE = 'dkdiary-data.json';
const EVERY_MINUTES = 10;      // 1, 5, 10, 15 or 30
const LOOK_BACK_HOURS = 24;    // older missed reminders are not sent

/** Run this once by hand. It asks for permission and starts the timer. */
function setup() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sendDueReminders').timeBased().everyMinutes(EVERY_MINUTES).create();
  sendDueReminders();
}

function sendDueReminders() {
  const files = DriveApp.searchFiles(`title = "${DATA_FILE}" and trashed = false`);
  if (!files.hasNext()) { console.log('Data file not found. Sync the app to Google Drive first.'); return; }
  let file = files.next();
  while (files.hasNext()) { const f = files.next(); if (f.getLastUpdated() > file.getLastUpdated()) file = f; }
  const data = JSON.parse(file.getBlob().getDataAsString('UTF-8'));

  const props = PropertiesService.getScriptProperties();
  const now = Date.now(), oldest = now - LOOK_BACK_HOURS * 3600e3;
  const sent = JSON.parse(props.getProperty('sent') || '{}');
  Object.keys(sent).forEach(k => { if (sent[k] < oldest) delete sent[k]; });

  const tasks = new Map(data.tasks.map(t => [t.id, t]));
  const due = data.reminders.filter(r => {
    const t = tasks.get(r.task_id), at = Date.parse(r.remind_at);
    return !r.deleted_at && t && !t.deleted_at && t.status !== 'done' && at <= now && at > oldest && !sent[key(r)];
  });
  if (!due.length) return;

  const lines = due.map(r => { const t = tasks.get(r.task_id); return `• ${t.text}\n  Due ${t.due_date}${t.due_time ? ' at ' + t.due_time : ''}, ${t.priority} priority`; });
  const subject = due.length === 1 ? 'Reminder: ' + tasks.get(due[0].task_id).text.split('\n')[0].slice(0, 100) : `${due.length} task reminders`;
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), subject, lines.join('\n\n'));

  due.forEach(r => { sent[key(r)] = Date.parse(r.remind_at); });
  props.setProperty('sent', JSON.stringify(sent));
}
function key(r) { return r.id + '@' + Date.parse(r.remind_at); }
