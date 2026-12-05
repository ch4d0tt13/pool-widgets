// 프로젝트 카드: 보관 안 한 프로젝트를 마감일 순서로 보여 주고, 마감일을 정하거나 지우고, 보관한다.
// 「다음 할 일」 칸의 글도 같이 보내고(엣지 화면의 할 일 위젯이 쓴다), 마쳤으면 그 칸을 비운다.
// 연결된 영역·자원 이름도 함께 보내서 위젯이 영역마다 카드 색을 나눈다
import { notion, httpError, plainText, notArchived, pageInSource } from "./notion.js";
import { listAreas, outsideArea } from "./inbox.js";

const PROJECT_MAX = 100;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const NEXT_MAX = 2000; // 노션 글자 칸에 한 덩이로 적을 수 있는 길이

// skip: 빼고 볼 영역의 이름 (없으면 전부)
export async function listProjects(env, skip) {
  const allAreas = listAreas(env);
  const outside = skip ? outsideArea(await allAreas, skip) : [];
  const [{ results }, areas] = await Promise.all([
    notion(env, `/data_sources/${env.PROJECT_SOURCE_ID}/query`, {
      filter: { and: [notArchived, ...outside] },
      sorts: [{ property: "마감일", direction: "ascending" }],
      page_size: PROJECT_MAX,
    }),
    allAreas,
  ]);
  const areaName = new Map(areas.map((a) => [a.id, a.name]));
  return results.map((page) => ({
    id: page.id,
    name: plainText(page.properties["이름"].title) || "제목 없음",
    date: page.properties["마감일"].date?.start?.slice(0, 10) ?? null,
    next: plainText(page.properties["다음 할 일"]?.rich_text ?? []).trim(),
    areas: (page.properties["영역·자원 연결"]?.relation ?? []).map((r) => areaName.get(r.id)).filter(Boolean),
    url: page.url,
  }));
}

// body.date: "YYYY-MM-DD" 로 정하기, null 로 지우기
export async function setDeadline(env, pageId, body) {
  const date = body?.date ?? null;
  if (date !== null && !DATE.test(date)) throw httpError(400, "date must be YYYY-MM-DD or null");
  await pageInSource(env, pageId, env.PROJECT_SOURCE_ID);
  await notion(env, `/pages/${pageId}`, { properties: { 마감일: { date: date && { start: date } } } }, "PATCH");
  return { ok: true, date };
}

// 다음 할 일을 마쳤다: 「다음 할 일」 칸을 비운다 (프로젝트는 그대로. 지운 글은 노션에서 다시 적어야 한다)
export async function finishNext(env, pageId) {
  await pageInSource(env, pageId, env.PROJECT_SOURCE_ID);
  await notion(env, `/pages/${pageId}`, { properties: { "다음 할 일": { rich_text: [] } } }, "PATCH");
  return { ok: true };
}

// 다음 할 일을 다시 적는다 (엣지 화면의 할 일 위젯이 방금 비운 것을 되돌릴 때). 글자만 적는다: 원래 글의 굵기·링크는 돌아오지 않는다
export async function setNext(env, pageId, body) {
  const text = String(body?.text ?? "").trim();
  if (!text) throw httpError(400, "empty");
  if (text.length > NEXT_MAX) throw httpError(413, "too long");
  await pageInSource(env, pageId, env.PROJECT_SOURCE_ID);
  await notion(env, `/pages/${pageId}`, { properties: { "다음 할 일": { rich_text: [{ type: "text", text: { content: text } }] } } }, "PATCH");
  return { ok: true, next: text };
}

// 보관: 「보관」 칸을 켠다 (노션에서 끄면 되돌릴 수 있다)
export async function archiveProject(env, pageId) {
  await pageInSource(env, pageId, env.PROJECT_SOURCE_ID);
  await notion(env, `/pages/${pageId}`, { properties: { 보관: { checkbox: true } } }, "PATCH");
  return { ok: true };
}
