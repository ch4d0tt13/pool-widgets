// node --test worker/test/  (구글 캘린더 글 읽기. 바깥 연결 없이 돈다)
import { test } from "node:test";
import assert from "node:assert/strict";
import { eventsInMonth } from "../src/ical.js";

const calendar = (...events) => ["BEGIN:VCALENDAR", ...events.flat(), "END:VCALENDAR"].join("\r\n");
const event = (...lines) => ["BEGIN:VEVENT", ...lines, "END:VEVENT"];
const dates = (text, month) => eventsInMonth(text, month).map((item) => `${item.date} ${item.name}`);

test("종일 일정: 그 날에, 여러 날이면 날마다 (끝 날짜는 포함하지 않는다)", () => {
  const text = calendar(
    event("UID:a", "SUMMARY:하루", "DTSTART;VALUE=DATE:20261203", "DTEND;VALUE=DATE:20261204"),
    event("UID:b", "SUMMARY:여행", "DTSTART;VALUE=DATE:20261230", "DTEND;VALUE=DATE:20270102"),
  );
  assert.deepEqual(dates(text, "2026-12"), ["2026-12-03 하루", "2026-12-30 여행", "2026-12-31 여행"]);
  assert.deepEqual(dates(text, "2027-01"), ["2027-01-01 여행"]);
});

test("시각이 있는 일정: 한국 시간의 날짜로 옮긴다", () => {
  const text = calendar(
    event("UID:a", "SUMMARY:밤 회의", "DTSTART:20261210T160000Z"), // UTC 16시 = 한국 다음 날 01시
    event("UID:b", "SUMMARY:서울 점심", "DTSTART;TZID=Asia/Seoul:20261211T120000"),
    event("UID:c", "SUMMARY:뉴욕 저녁", "DTSTART;TZID=America/New_York:20261212T200000"), // 한국 13일 10시
  );
  assert.deepEqual(dates(text, "2026-12"), ["2026-12-11 밤 회의", "2026-12-11 서울 점심", "2026-12-13 뉴욕 저녁"]);
});

test("되풀이: 매주 요일, 간격, 횟수, 끝 날짜, 빠진 날", () => {
  const text = calendar(
    event("UID:a", "SUMMARY:운동", "DTSTART;VALUE=DATE:20261201", "RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20261210", "EXDATE;VALUE=DATE:20261203"),
    event("UID:b", "SUMMARY:격주", "DTSTART;VALUE=DATE:20261102", "RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=3"),
  );
  assert.deepEqual(dates(text, "2026-12"), ["2026-12-01 운동", "2026-12-08 운동", "2026-12-10 운동"]);
  assert.deepEqual(dates(text, "2026-11"), ["2026-11-02 격주", "2026-11-16 격주", "2026-11-30 격주"]);
});

test("되풀이: 매달 날짜 · 몇째 요일 · 매년, 없는 날짜는 건너뛴다", () => {
  const text = calendar(
    event("UID:a", "SUMMARY:월세", "DTSTART;VALUE=DATE:20260131", "RRULE:FREQ=MONTHLY"),
    event("UID:b", "SUMMARY:둘째 화요일", "DTSTART;VALUE=DATE:20260113", "RRULE:FREQ=MONTHLY;BYDAY=2TU"),
    event("UID:c", "SUMMARY:마지막 금요일", "DTSTART;VALUE=DATE:20260130", "RRULE:FREQ=MONTHLY;BYDAY=-1FR"),
    event("UID:d", "SUMMARY:생일", "DTSTART;VALUE=DATE:20200215", "RRULE:FREQ=YEARLY"),
  );
  assert.deepEqual(dates(text, "2026-02"), ["2026-02-10 둘째 화요일", "2026-02-15 생일", "2026-02-27 마지막 금요일"]);
  assert.deepEqual(dates(text, "2026-03"), ["2026-03-10 둘째 화요일", "2026-03-27 마지막 금요일", "2026-03-31 월세"]);
});

test("되풀이 중 하루만 옮긴 일정: 원래 날은 빠지고 옮긴 날에 나온다. 취소한 일정은 안 나온다", () => {
  const text = calendar(
    event("UID:a", "SUMMARY:회의", "DTSTART;TZID=Asia/Seoul:20261207T100000", "RRULE:FREQ=WEEKLY"),
    event("UID:a", "SUMMARY:회의(옮김)", "RECURRENCE-ID;TZID=Asia/Seoul:20261214T100000", "DTSTART;TZID=Asia/Seoul:20261215T100000"),
    event("UID:b", "SUMMARY:취소된 것", "DTSTART;VALUE=DATE:20261220", "STATUS:CANCELLED"),
  );
  assert.deepEqual(dates(text, "2026-12"), ["2026-12-07 회의", "2026-12-15 회의(옮김)", "2026-12-21 회의", "2026-12-28 회의"]);
});

test("접힌 줄과 글 속 쉼표, 제목 없는 일정", () => {
  const text = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:긴 제목\\, 쉼표\r\n  이어짐\r\nDTSTART;VALUE=DATE:20261205\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20261206\r\nEND:VEVENT\r\nEND:VCALENDAR";
  assert.deepEqual(dates(text, "2026-12"), ["2026-12-05 긴 제목, 쉼표 이어짐", "2026-12-06 제목 없음"]);
});
