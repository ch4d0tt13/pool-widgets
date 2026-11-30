// iCalendar(.ics) 읽기: 구글 캘린더의 비공개 주소가 주는 글에서 한 달 치 일정을 날짜별로 뽑는다.
// 날짜는 모두 한국 시간 기준이고, 「날 번호」(1970-01-01 부터 센 날 수)로 계산한다.
// 되풀이 일정은 흔한 규칙만 푼다: 매일·매주(요일)·매달(날짜 또는 몇째 요일)·매년, 간격·횟수·끝 날짜·빠진 날
const DAY_MS = 24 * 60 * 60 * 1000;
const KST_MS = 9 * 60 * 60 * 1000;
const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const MAX_REPEATS = 20000; // 되풀이 일정 하나에서 세어 볼 최대 횟수 (끝없는 규칙에 묶이지 않게)

const dayOf = (y, m, d) => Date.UTC(y, m - 1, d) / DAY_MS;
const partsOf = (day) => {
  const date = new Date(day * DAY_MS);
  return { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() };
};
const weekdayOf = (day) => (day + 4) % 7; // 1970-01-01 은 목요일. 0 = 일요일
const pad = (n) => String(n).padStart(2, "0");
const dateText = (day) => {
  const { y, m, d } = partsOf(day);
  return `${y}-${pad(m)}-${pad(d)}`;
};
// 없는 날짜(2월 30일 등)면 null
const validDay = (y, m, d) => {
  const day = dayOf(y, m, d);
  return partsOf(day).d === d ? day : null;
};

// 그 시간대가 UTC 보다 얼마나 앞서는지(ms). 모르는 시간대는 한국 시간으로 본다
function zoneOffset(zone, ms) {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    }).formatToParts(new Date(ms));
    const get = (type) => Number(parts.find((part) => part.type === type).value);
    return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - ms;
  } catch {
    return KST_MS;
  }
}

// "20261201" · "20261201T090000" · "20261201T000000Z" → { day: 한국 시간의 날 번호, allDay }
function readDate(value, zone) {
  const match = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!match) return null;
  const [, y, m, d, h, min, s, utc] = match.map((part, i) => (i > 0 && i < 7 && part !== undefined ? Number(part) : part));
  if (h === undefined) return { day: dayOf(y, m, d), allDay: true };
  const wall = Date.UTC(y, m - 1, d, h, min, s); // 적힌 시각을 그대로 UTC 로 읽은 값
  if (utc) return { day: Math.floor((wall + KST_MS) / DAY_MS), allDay: false };
  if (!zone || zone === "Asia/Seoul") return { day: Math.floor(wall / DAY_MS), allDay: false };
  return { day: Math.floor((wall - zoneOffset(zone, wall) + KST_MS) / DAY_MS), allDay: false };
}

// 한 줄 "이름;칸=값;칸="값":내용" → { name, params, value } (따옴표 안의 : 은 가르지 않는다)
function readLine(line) {
  let quoted = false;
  let colon = -1;
  for (let i = 0; i < line.length && colon < 0; i++) {
    if (line[i] === '"') quoted = !quoted;
    else if (line[i] === ":" && !quoted) colon = i;
  }
  if (colon < 0) return null;
  const [name, ...rest] = line.slice(0, colon).split(";");
  const params = {};
  for (const param of rest) {
    const equals = param.indexOf("=");
    if (equals > 0) params[param.slice(0, equals).toUpperCase()] = param.slice(equals + 1).replace(/^"|"$/g, "");
  }
  return { name: name.toUpperCase(), params, value: line.slice(colon + 1) };
}

const unescape = (text) => text.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim();

// "FREQ=WEEKLY;BYDAY=MO,WE;COUNT=10" → 규칙
function readRule(value) {
  const fields = Object.fromEntries(value.split(";").map((part) => part.split("=")));
  return {
    freq: fields.FREQ,
    interval: Math.max(1, Number(fields.INTERVAL) || 1),
    count: Number(fields.COUNT) || Infinity,
    until: fields.UNTIL ? (readDate(fields.UNTIL)?.day ?? Infinity) : Infinity,
    // "MO" · "2TU"(둘째 화요일) · "-1FR"(마지막 금요일)
    byDay: (fields.BYDAY ?? "")
      .split(",")
      .map((item) => item.match(/^([+-]?\d+)?([A-Z]{2})$/))
      .filter(Boolean)
      .map(([, nth, name]) => ({ nth: Number(nth) || 0, weekday: WEEKDAYS.indexOf(name) }))
      .filter((item) => item.weekday >= 0),
    byMonthDay: (fields.BYMONTHDAY ?? "").split(",").map(Number).filter((n) => n > 0),
  };
}

// 글 전체 → 일정들 { uid, name, start, span: 걸친 날 수, rule, skipped: 빠진 날들, replaces: 되풀이 중 바꿔치운 날 }
function readEvents(text) {
  const lines = text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  const events = [];
  let event = null;
  for (const raw of lines) {
    const line = readLine(raw);
    if (!line) continue;
    const { name, params, value } = line;
    if (name === "BEGIN" && value === "VEVENT") event = { skipped: new Set(), span: 1 };
    else if (!event) continue;
    else if (name === "END" && value === "VEVENT") {
      if (event.start && !event.cancelled) {
        if (event.start.allDay && event.endDay > event.start.day) event.span = event.endDay - event.start.day;
        events.push(event);
      }
      event = null;
    } else if (name === "UID") event.uid = value;
    else if (name === "SUMMARY") event.name = unescape(value);
    else if (name === "STATUS") event.cancelled = value === "CANCELLED";
    else if (name === "DTSTART") event.start = readDate(value, params.TZID);
    else if (name === "DTEND") event.endDay = readDate(value, params.TZID)?.day;
    else if (name === "RRULE") event.rule = readRule(value);
    else if (name === "RECURRENCE-ID") event.replaces = readDate(value, params.TZID)?.day;
    else if (name === "EXDATE") for (const one of value.split(",")) event.skipped.add(readDate(one, params.TZID)?.day);
  }
  return events;
}

// 그 달의 몇째(뒤에서 세면 음수) 요일
function nthWeekday(y, m, nth, weekday) {
  if (nth > 0) {
    const first = dayOf(y, m, 1);
    return validDay(y, m, 1 + ((weekday - weekdayOf(first) + 7) % 7) + (nth - 1) * 7);
  }
  const last = dayOf(y, m + 1, 0);
  const day = last - ((weekdayOf(last) - weekday + 7) % 7) + (nth + 1) * 7;
  return partsOf(day).m === ((m - 1) % 12) + 1 ? day : null;
}

// 되풀이 규칙의 k 번째 주기에 드는 날들 (오름차순)
function daysInCycle(rule, start, k) {
  const from = partsOf(start);
  const step = k * rule.interval;
  if (rule.freq === "DAILY") return [start + step];
  if (rule.freq === "WEEKLY") {
    const weekStart = start - weekdayOf(start) + step * 7;
    const weekdays = rule.byDay.length ? rule.byDay.map((item) => item.weekday) : [weekdayOf(start)];
    return weekdays.map((weekday) => weekStart + weekday).sort((a, b) => a - b);
  }
  if (rule.freq === "MONTHLY") {
    const month = from.m - 1 + step;
    const y = from.y + Math.floor(month / 12);
    const m = (month % 12) + 1;
    const nths = rule.byDay.filter((item) => item.nth);
    const days = nths.length
      ? nths.map((item) => nthWeekday(y, m, item.nth, item.weekday))
      : (rule.byMonthDay.length ? rule.byMonthDay : [from.d]).map((d) => validDay(y, m, d));
    return days.filter((day) => day !== null).sort((a, b) => a - b);
  }
  if (rule.freq === "YEARLY") return [validDay(from.y + step, from.m, from.d)].filter((day) => day !== null);
  return k === 0 ? [start] : null; // 모르는 규칙: 첫 날만
}

// 일정이 시작하는 날들 (lastDay 까지)
function startsUntil(event, lastDay) {
  const { rule, start } = event;
  if (!rule) return [start.day];
  const starts = [];
  let made = 0;
  for (let k = 0; made < Math.min(rule.count, MAX_REPEATS) && k < MAX_REPEATS; k++) {
    const days = daysInCycle(rule, start.day, k);
    if (!days) break;
    let past = false;
    for (const day of days) {
      if (day < start.day) continue;
      if (day > rule.until || day > lastDay || made >= rule.count) {
        past = true;
        break;
      }
      made += 1;
      starts.push(day);
    }
    if (past || (days.length && days[0] > lastDay)) break;
  }
  return starts;
}

/**
 * @param {string} text .ics 글
 * @param {string} month "YYYY-MM"
 * @returns {{name: string, date: string}[]} 그 달의 일정 (날짜순). 여러 날에 걸친 종일 일정은 날마다 한 줄씩
 */
export function eventsInMonth(text, month) {
  const [y, m] = month.split("-").map(Number);
  const firstDay = dayOf(y, m, 1);
  const lastDay = dayOf(y, m + 1, 0);
  const events = readEvents(text);

  // 되풀이 중 하루만 바꾼 일정: 원래 그 날은 건너뛰고, 바꾼 일정을 따로 넣는다
  const replaced = new Map();
  for (const event of events) {
    if (event.replaces === undefined) continue;
    if (!replaced.has(event.uid)) replaced.set(event.uid, new Set());
    replaced.get(event.uid).add(event.replaces);
  }

  const found = [];
  for (const event of events) {
    const isOverride = event.replaces !== undefined;
    const starts = isOverride ? [event.start.day] : startsUntil(event, lastDay);
    for (const start of starts) {
      if (!isOverride && (event.skipped.has(start) || replaced.get(event.uid)?.has(start))) continue;
      for (let day = Math.max(start, firstDay); day < start + event.span && day <= lastDay; day++) {
        found.push({ name: event.name || "제목 없음", date: dateText(day) });
      }
    }
  }
  return found.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}
