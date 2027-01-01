const timeFormatter = new Intl.DateTimeFormat('en-US', {
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const dateFormatter = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const yearDateFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric',
});
const fullDateFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'long', day: 'numeric', year: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  timeZoneName: 'short',
});

function parseMessageDate(value) {
  if (value instanceof Date) return value;
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(raw)) return null;
  if (/^\d{10,15}$/.test(raw)) {
    const timestamp = Number(raw);
    return new Date(timestamp < 1e11 ? timestamp * 1000 : timestamp);
  }
  const embedded = raw.match(
    /^(\d{4})-(\d{1,2})-(\d{1,2})\s*@\s*(\d{1,2})h\s*(\d{1,2})m\s*(\d{1,2})s(?:\s*(\d{1,3})ms)?$/,
  );
  if (embedded) {
    const date = new Date(Number(embedded[1]), Number(embedded[2]) - 1, Number(embedded[3]),
      Number(embedded[4]), Number(embedded[5]), Number(embedded[6]), Number(embedded[7] || 0));
    return date.getFullYear() === Number(embedded[1]) && date.getMonth() === Number(embedded[2]) - 1
      && date.getDate() === Number(embedded[3]) && date.getHours() === Number(embedded[4])
      && date.getMinutes() === Number(embedded[5]) && date.getSeconds() === Number(embedded[6]) ? date : null;
  }
  // SillyTavern send_date strings attach am/pm directly to the minutes.
  return new Date(raw.replace(/(\d)(am|pm)\b/i, '$1 $2'));
}

function isSameLocalDay(left, right) {
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate();
}

/** Format display metadata only; never replace a message's stored send_date. */
export function formatMessageTimestamp(value) {
  const date = parseMessageDate(value);
  if (!date || !Number.isFinite(date.getTime())) {
    const raw = String(value ?? '').trim();
    const timeOnly = raw.match(/^(\d{1,2}):(\d{2})$/);
    const label = timeOnly && Number(timeOnly[1]) < 24 && Number(timeOnly[2]) < 60
      ? `${timeOnly[1].padStart(2, '0')}:${timeOnly[2]}` : '';
    return { label, fullLabel: '', dateTime: '' };
  }
  return { label: timeFormatter.format(date), fullLabel: fullDateFormatter.format(date), dateTime: date.toISOString() };
}

/** Calendar labels use the viewer's local day, including DST and year boundaries. */
export function formatMessageDay(value, now = new Date()) {
  const date = parseMessageDate(value);
  if (!date || !Number.isFinite(date.getTime())) return null;
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const label = isSameLocalDay(date, now) ? 'Today'
    : isSameLocalDay(date, yesterday) ? 'Yesterday'
      : (date.getFullYear() === now.getFullYear() ? dateFormatter : yearDateFormatter).format(date);
  const dateTime = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-');
  return { label, dateTime };
}

/** Only an undated live reply may use the current day as a temporary fallback. */
export function getMessageDay(message, now = new Date()) {
  return formatMessageDay(message?.time, now)
    || (message?.isStreaming ? formatMessageDay(now, now) : null);
}

/** Align separators with message slots; never reorder messages or guess historical dates. */
export function buildMessageDaySeparators(messages, now = new Date()) {
  let previousDay = null;
  return messages.map((message) => {
    const day = getMessageDay(message, now);
    if (!day) return null;
    const changed = day.dateTime !== previousDay;
    previousDay = day.dateTime;
    return changed ? day : null;
  });
}