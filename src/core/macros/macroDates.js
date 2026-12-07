function asDate(value) {
  if (value instanceof Date) return value;
  const stamp = String(value ?? '').trim();
  const match = stamp.match(/^(\d{4})-(\d{1,2})-(\d{1,2})\s*@\s*(\d{1,2})h\s*(\d{1,2})m\s*(\d{1,2})s/);
  return match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]), Number(match[6]))
    : new Date(value);
}

function humanizeDuration(milliseconds) {
  const seconds = Math.abs(milliseconds) / 1000;
  if (seconds < 45) return 'a few seconds';
  if (seconds < 90) return 'a minute';
  if (seconds < 2700) return `${Math.round(seconds / 60)} minutes`;
  if (seconds < 5400) return 'an hour';
  if (seconds < 79200) return `${Math.round(seconds / 3600)} hours`;
  if (seconds < 129600) return 'a day';
  if (seconds < 2246400) return `${Math.round(seconds / 86400)} days`;
  if (seconds < 3888000) return 'a month';
  if (seconds < 27648000) return `${Math.round(seconds / 2592000)} months`;
  if (seconds < 47088000) return 'a year';
  return `${Math.round(seconds / 31536000)} years`;
}

export function formatMacroDate(date, format) {
  const pad = (value, length = 2) => String(value).padStart(length, '0');
  const hour = date.getHours();
  const values = {
    YYYY: pad(date.getFullYear(), 4), YY: pad(date.getFullYear() % 100),
    MMMM: date.toLocaleDateString('en-US', { month: 'long' }),
    MMM: date.toLocaleDateString('en-US', { month: 'short' }),
    MM: pad(date.getMonth() + 1), M: String(date.getMonth() + 1), DD: pad(date.getDate()), D: String(date.getDate()),
    dddd: date.toLocaleDateString('en-US', { weekday: 'long' }),
    ddd: date.toLocaleDateString('en-US', { weekday: 'short' }), d: String(date.getDay()),
    HH: pad(hour), H: String(hour), hh: pad(hour % 12 || 12), h: String(hour % 12 || 12),
    mm: pad(date.getMinutes()), m: String(date.getMinutes()), ss: pad(date.getSeconds()), s: String(date.getSeconds()),
    SSS: pad(date.getMilliseconds(), 3), A: hour < 12 ? 'AM' : 'PM', a: hour < 12 ? 'am' : 'pm',
    X: String(Math.floor(date.getTime() / 1000)), x: String(date.getTime()),
  };
  return String(format).replace(/\[[^\]]*\]|YYYY|MMMM|dddd|MMM|ddd|SSS|YY|MM|DD|HH|hh|mm|ss|[MDdHhmsAaXx]/g,
    (token) => token.startsWith('[') ? token.slice(1, -1) : values[token]);
}

export function resolveDateMacro(name, args, ctx) {
  const now = ctx.now instanceof Date ? ctx.now : new Date();
  if (name === 'timediff' || name === 'idleduration') {
    const left = name === 'timediff' ? asDate(args[0]) : now;
    const right = asDate(name === 'timediff' ? args[1] : ctx.lastUserMessageDate);
    if (!Number.isFinite(left.getTime()) || !Number.isFinite(right.getTime())) return '';
    return humanizeDuration(left.getTime() - right.getTime());
  }
  if (name === 'datetimeformat') return formatMacroDate(now, args.join('::'));
  if (name === 'time' && args.length) {
    const offset = String(args[0]).trim().match(/^UTC([+-]\d{1,2})(?::(\d{2}))?$/i);
    if (!offset || Math.abs(Number(offset[1])) > 23 || Number(offset[2] || 0) > 59) return undefined;
    const minutes = Number(offset[1]) * 60 + (offset[1].startsWith('-') ? -1 : 1) * Number(offset[2] || 0);
    const shifted = new Date(now.getTime() + minutes * 60000);
    return shifted.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
  }
  if (name === 'time') return now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (name === 'date') return now.toLocaleDateString('en-US');
  if (name === 'weekday') return now.toLocaleDateString('en-US', { weekday: 'long' });
  if (name === 'isodate') return formatMacroDate(now, 'YYYY-MM-DD');
  if (name === 'isotime') return formatMacroDate(now, 'HH:mm');
  return undefined;
}