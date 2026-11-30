// 구글 캘린더 일정 읽기: 캘린더의 「비공개 주소(iCal 형식)」를 받아 한 달 치를 날짜별로 돌려준다.
// 주소는 Worker 비밀 값 GCAL_ICS_URL 에만 둔다 (주소를 아는 사람은 일정을 다 볼 수 있다). 없으면 빈 목록
import { httpError } from "./notion.js";
import { eventsInMonth } from "./ical.js";

const CACHE_SECONDS = 300; // 구글에 다시 묻지 않고 간직해 두는 시간
const MONTH_MAX = 200; // 한 달 치 최대 줄 수

// 한 달 치 일정 (month = "YYYY-MM"): [{ name, date: "YYYY-MM-DD" }] 날짜순
export async function monthEvents(env, month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month ?? "")) throw httpError(400, "month must be YYYY-MM");
  if (!env.GCAL_ICS_URL) return [];

  const res = await fetch(env.GCAL_ICS_URL, { cf: { cacheTtl: CACHE_SECONDS, cacheEverything: true } });
  if (!res.ok) throw httpError(502, "calendar error");
  return eventsInMonth(await res.text(), month).slice(0, MONTH_MAX);
}
