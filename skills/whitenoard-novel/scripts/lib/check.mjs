// 형식 · 규칙 · 원고 검증 (앱 validateExport · stories 규칙 기준). 오류 = 앱이 거부하거나 규칙 위반, 경고 = 확인 권장
import { LIST_KEYS } from "./format.mjs";
import { byPlace, episodeTicks, indexNovel } from "./state.mjs";
import { charCount, mentionIds, mentionNodes, paragraphs } from "./tiptap.mjs";
import { nameTable, namesIn } from "./voice.mjs";

export function checkNovel(data) {
  const errors = [];
  const warnings = [];
  const err = (m) => errors.push(m);
  const warn = (m) => warnings.push(m);

  // ── 형식 (없으면 앱이 파일을 거부) ──
  if (!data.novel || !data.board) err("novel · board 누락");
  for (const k of LIST_KEYS) if (!Array.isArray(data[k])) err(`${k} 배열 누락`);
  if (errors.length) return { errors, warnings };

  // 같은 목록 안 중복 = 오류. 목록끼리 겹침은 경고 (단, 구간 ID = 회차 ID는 앱의 v5 변환 규칙이라 허용)
  const seen = new Map();
  const record = (where, r) => {
    if (typeof r?.id !== "string" || !r.id) return err(`${where}: id 누락`);
    const prev = seen.get(r.id);
    if (!prev) return seen.set(r.id, where);
    if (prev === where) err(`id 중복: ${r.id} (${where})`);
    else if (!(prev === "episodes" && where === "narrativeSections"))
      warn(
        `id가 다른 목록과 겹침: ${r.id} (${prev} · ${where}) — 새 레코드는 파일 전체에서 겹치지 않게`,
      );
  };
  record("novel", data.novel);
  for (const k of LIST_KEYS) for (const r of data[k]) record(k, r);
  if (!Array.isArray(data.board.stateLanes?.order)) err("board.stateLanes.order 누락");
  if (data.board.id !== data.novel.id) warn("board.id ≠ novel.id");
  if (!data.wikiDocs.every((d) => [d.aliases, d.tags, d.props].every(Array.isArray)))
    err("wikiDocs: aliases · tags · props는 배열이어야 함");
  const systems = new Set(data.wikiCategories.map((c) => c.system));
  if (!systems.has("event") || !systems.has("character")) err("사건 · 캐릭터 분류(system) 누락");
  if (!data.images.every((i) => typeof i.dataUrl === "string" && i.dataUrl.startsWith("data:")))
    err("images: dataUrl 형식 오류");
  for (const k of LIST_KEYS)
    for (const r of data[k])
      for (const f of ["mentions", "plainText", "deletedAt"])
        if (r && f in r) warn(`${k} ${r.id}: ${f} 필드는 넣지 않음`);

  // ── 참조 ──
  const ix = indexNovel(data);
  const ids = (list) => new Set(list.map((r) => r.id));
  const sectionIds = ids(data.narrativeSections);
  const episodeIds = ids(data.episodes);
  const lineIds = ids(data.storyLines);
  const title = (id) => ix.docs.get(id)?.title ?? id;

  for (const c of data.wikiCategories)
    if (c.parentId && !ix.cats.has(c.parentId)) err(`분류 ${c.name}: 없는 상위 분류 ${c.parentId}`);
  for (const d of data.wikiDocs) {
    if (!ix.cats.has(d.categoryId)) err(`문서 ${d.title}: 없는 분류 ${d.categoryId}`);
    if (d.lineId && !lineIds.has(d.lineId)) err(`문서 ${d.title}: 없는 라인 ${d.lineId}`);
    for (const p of d.props)
      if (p.docId && !ix.docs.has(p.docId)) warn(`문서 ${d.title} 속성 ${p.key}: 깨진 링크`);
    for (const m of mentionNodes(d.body))
      if (!ix.docs.has(m.id)) warn(`문서 ${d.title}: 깨진 mention @${m.label}`);
  }
  for (const i of data.boardItems) {
    if (i.parentFrameId && !ix.items.get(i.parentFrameId))
      err(`블록 ${i.id}: 없는 프레임 ${i.parentFrameId}`);
    if (i.kind !== "event" && i.kind !== "state") continue;
    if (!ix.docs.has(i.docId)) {
      err(`블록 ${i.id}: 없는 문서 ${i.docId}`);
      continue;
    }
    const fam = ix.docFamily(i.docId);
    if (i.kind === "event" && fam !== "event")
      err(`사건 블록 ${i.id}: 사건 계열이 아닌 문서 ${title(i.docId)}`);
    if (i.kind === "state" && fam !== "character")
      err(`상태 블록 ${i.id}: 캐릭터 계열이 아닌 문서 ${title(i.docId)}`);
    if (
      i.kind === "state" &&
      i.linkedEventItemId &&
      ix.items.get(i.linkedEventItemId)?.kind !== "event"
    )
      err(`상태 블록 ${i.id}: linkedEventItemId가 사건 블록이 아님`);
  }
  for (const e of data.boardEdges)
    if (!ix.items.has(e.source) || !ix.items.has(e.target)) err(`연결선 ${e.id}: 없는 블록`);
  for (const id of data.board.stateLanes.order)
    if (!ix.docs.has(id)) warn(`board.stateLanes.order: 없는 문서 ${id}`);
  for (const s of data.narrativeSlots) {
    if (!sectionIds.has(s.sectionId)) err(`서술 배치 ${s.id}: 없는 구간`);
    if (!ix.docs.has(s.eventDocId)) err(`서술 배치 ${s.id}: 없는 문서 ${s.eventDocId}`);
    else if (ix.docFamily(s.eventDocId) !== "event")
      warn(`서술 배치 ${s.id}: 사건 계열이 아닌 문서 ${title(s.eventDocId)}`);
  }
  const msByEp = new Map();
  for (const m of data.manuscripts) {
    if (!episodeIds.has(m.episodeId)) err(`원고 ${m.id}: 없는 회차`);
    if (msByEp.has(m.episodeId)) err(`회차 ${m.episodeId}: 원고 레코드 2개 이상`);
    msByEp.set(m.episodeId, m);
    for (const n of mentionNodes(m.body))
      if (!ix.docs.has(n.id)) warn(`원고 ${m.id}: 깨진 mention @${n.label}`);
  }

  // ── 번호 · 순서 ──
  const nums = data.episodes.map((e) => e.number).sort((a, b) => a - b);
  const dup = [...new Set(nums.filter((n, i) => nums[i - 1] === n))];
  if (dup.length) err(`회차 번호 중복: ${dup.join(", ")}화`);
  else if (nums.some((n, i) => n !== i + 1)) err("회차 번호가 1부터 연속이 아님");
  const orders = data.narrativeSections.map((s) => s.order).sort((a, b) => a - b);
  if (orders.some((o, i) => o !== i)) err("서술 구간 order가 0부터 연속이 아님");
  for (const sec of data.narrativeSections) {
    const o = ix.sectionSlots(sec.id).map((s) => s.order);
    if (o.some((x, i) => x !== i))
      err(`구간 ${ix.sectionName(sec)}: 배치 order가 0부터 연속이 아님`);
  }

  // ── 보드 규칙 ──
  const blocksPerDoc = new Map();
  for (const ev of ix.events) blocksPerDoc.set(ev.docId, (blocksPerDoc.get(ev.docId) ?? 0) + 1);
  for (const [id, n] of blocksPerDoc)
    if (n > 1) err(`사건 ${title(id)}: 사건 블록 ${n}개 (문서 1개 = 블록 1개)`);
  for (const d of data.wikiDocs)
    if (ix.docFamily(d.id) === "event" && !blocksPerDoc.has(d.id))
      warn(`사건 ${d.title}: 사건 블록 없음`);

  for (const doc of data.wikiDocs) {
    if (ix.docFamily(doc.id) !== "character") continue;
    const timed = ix.stateHistory(doc.id).filter((s) => s.place?.mode === "timed");
    if (!timed.length) continue;
    if (timed[0].stateType !== "appear") err(`캐릭터 ${doc.title}: 첫 상태 블록이 appear가 아님`);
    const exitAt = timed.findIndex((s) => s.stateType === "exit");
    if (exitAt >= 0 && exitAt < timed.length - 1)
      err(`캐릭터 ${doc.title}: 퇴장 뒤 상태 블록 있음`);
    for (const s of timed) {
      const before = accumulated(ix, doc.id, s);
      if (s.stateType === "change")
        for (const c of s.changes ?? [])
          if ((c.from ?? "") !== (before[c.key] ?? ""))
            warn(
              `캐릭터 ${doc.title} ${ix.placeText(s.place)}: ${c.key} from "${c.from ?? ""}" ≠ 직전 누적 "${before[c.key] ?? ""}"`,
            );
      if (s.stateType === "change" && !s.changes?.length && !s.note)
        warn(`캐릭터 ${doc.title} ${ix.placeText(s.place)}: 바뀐 속성 · note 모두 없음`);
    }
  }
  return { errors, warnings };
}

// 블록 s 직전까지의 누적값 (시점순으로 s보다 앞선 블록만)
function accumulated(ix, docId, s) {
  const out = {};
  for (const p of ix.docs.get(docId)?.props ?? []) if (p.value) out[p.key] = ix.propText(p);
  const list = ix.stateHistory(docId).filter((x) => x.place?.mode === "timed");
  for (const x of list) {
    if (x === s || byPlace(x, s) >= 0) break;
    for (const c of x.changes ?? []) out[c.key] = c.to;
  }
  return out;
}

// 메모의 회차 형식에서 공백 포함 분량 범위 (예: "공백 포함 5,000~6,000자")
export function rangeFromMemos(data) {
  for (const m of data.memos) {
    const r = /공백\s*포함\s*([\d,]+)\s*[~∼-]\s*([\d,]+)\s*자/.exec(m.body ?? "");
    if (r) return [Number(r[1].replace(/,/g, "")), Number(r[2].replace(/,/g, ""))];
  }
  return null;
}

// 문장 끝 종결: 마지막 음절 + 앞 음절 받침(받침 없으면 앞 음절).
// 예) 열었다 · 봤다 · 했다 → "ㅆ다"(-었다류), 한다 → "ㄴ다", 습니다 → "니다", 했어요 → "어요"
const JONG = " ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ";
export const ending = (s) => {
  const t = s.replace(/[\s"'“”‘’」』)…!?.~,]+$/u, "");
  const m = /([가-힣]?)([가-힣])$/u.exec(t);
  if (!m) return null;
  if (!m[1]) return m[2];
  const jong = (m[1].charCodeAt(0) - 0xac00) % 28;
  return (jong ? JONG[jong] : m[1]) + m[2];
};

export function checkEpisode(data, number, range) {
  const errors = [];
  const warnings = [];
  const ix = indexNovel(data);
  const eps = ix.episodeByNumber(number);
  if (!eps.length) return { errors: [`${number}화 없음`], warnings, info: [] };
  if (eps.length > 1) warnings.push(`${number}화가 ${eps.length}개 — 원고가 있는 회차로 검사`);
  const ep = eps.find((e) => ix.manuscriptOf(e.id)) ?? eps[0];
  const ms = ix.manuscriptOf(ep.id);
  if (!ms?.body) return { errors: [`${number}화 원고 없음`], warnings, info: [] };

  const info = [];
  const count = charCount(ms.body);
  info.push(
    `글자 수: 공백 포함 ${count.withSpaces.toLocaleString()} · 공백 제외 ${count.noSpaces.toLocaleString()}`,
  );
  const r = range ?? rangeFromMemos(data);
  if (r) {
    if (count.withSpaces < r[0] || count.withSpaces > r[1])
      errors.push(
        `분량 ${count.withSpaces.toLocaleString()}자 — 범위 ${r[0].toLocaleString()}~${r[1].toLocaleString()} 밖`,
      );
  } else warnings.push("분량 범위를 모름 — --range 5000-6000 처럼 지정");

  if (!ix.sectionOfEpisode(ep))
    warnings.push(`회차 제목 "${ep.title ?? ""}"과 같은 이름의 서술 구간 없음`);

  // mention: 사건 계열 1~2개, label = 문서 제목, 사건마다 연결 상태 블록
  const mentions = mentionNodes(ms.body);
  const eventIds = [
    ...new Set(mentions.filter((m) => ix.docFamily(m.id) === "event").map((m) => m.id)),
  ];
  for (const m of mentions) {
    const doc = ix.docs.get(m.id);
    if (!doc) continue;
    if (ix.docFamily(m.id) !== "event")
      warnings.push(`mention @${m.label}: 사건 계열이 아님 (캐릭터 · 장소는 text)`);
    else if (m.label !== doc.title)
      warnings.push(`mention @${m.label}: label ≠ 문서 제목 "${doc.title}"`);
  }
  if (eventIds.length < 1 || eventIds.length > 2)
    warnings.push(`사건 mention ${eventIds.length}개 (권장 1~2개)`);
  for (const id of eventIds) {
    if (!ix.eventBlock(id)) errors.push(`사건 ${ix.titleOf(id)}: 사건 블록 없음`);
    else if (!ix.linkedStates(id).length)
      errors.push(`사건 ${ix.titleOf(id)}: 연결된 상태 블록 없음 (참조 패널에 캐릭터가 안 나옴)`);
  }
  info.push(`사건 mention: ${eventIds.map((id) => ix.titleOf(id)).join(", ") || "없음"}`);

  // 문단 사이 빈 문단
  const paras = paragraphs(ms.body, ix.titleOf);

  // 장면별 글자 수 (`* * *` 기준, 공백 포함 · 줄바꿈 제외) — 막간 등 장면 단위 분량 확인용
  const scenes = [0];
  for (const p of paras)
    if (p.trim() === "* * *") scenes.push(0);
    else scenes[scenes.length - 1] += [...p.replace(/[\r\n]/g, "")].length;
  if (scenes.length > 1)
    info.push(`장면별 글자 수: ${scenes.map((n, i) => `${i + 1}) ${n.toLocaleString()}`).join(" · ")}`);
  let tight = 0;
  for (let i = 1; i < paras.length; i++) if (paras[i].trim() && paras[i - 1].trim()) tight++;
  if (tight) warnings.push(`빈 문단 없이 붙은 문단 ${tight}곳`);

  // 같은 종결로 끝나는 짧은 문장 3개 이상 연속
  const sentences = paras
    .filter((p) => p.trim() && p.trim() !== "* * *")
    .flatMap((p) => p.split(/(?<=[.?!…])\s+/u))
    .map((s) => s.trim())
    .filter(Boolean);
  let run = [];
  const flush = () => {
    if (run.length >= 3)
      warnings.push(
        `종결 "-${ending(run[0])}" 짧은 문장 ${run.length}연속: ${run.map((s) => `「${s}」`).join(" ")}`,
      );
    run = [];
  };
  for (const s of sentences) {
    const short = [...s].length <= 20; // 짧은 문장 = 20자 이하
    const e = short ? ending(s) : null;
    if (e && run.length && ending(run[0]) === e) run.push(s);
    else {
      flush();
      if (e) run.push(s);
    }
  }
  flush();

  const style = styleCheck(data, ix, number, ms.body);
  warnings.push(...style.warnings);
  info.push(...style.info);
  return { errors, warnings, info };
}

// ── 문체 · 표현 (writing-rules.md 교정 패스 보조) ──

// 자주 틀리는 맞춤법 — 오탐이 적은 것만
const SPELLING = [
  ["몇일", "며칠"],
  ["금새", "금세"],
  ["됬", "됐"],
  ["되요", "돼요"],
  ["할께", "할게"],
  ["웬지", "왠지"],
  ["왠만", "웬만"],
  ["어떻해", "어떡해"],
  ["희안", "희한"],
  ["어의없", "어이없"],
  ["일일히", "일일이"],
  ["깨끗히", "깨끗이"],
  ["오랫만", "오랜만"],
  ["역활", "역할"],
  ["설겆이", "설거지"],
];
// 비유 표지 ('어제와 같았다' · '것 같았다' 같은 비교 · 추측, '그럴듯'은 제외)
const SIMILE = /처럼|마냥|(?<!그럴)듯(?:이|한|했)|(?<!(?:것|건|[과와는도]) ?)같았다|에 가까웠|에 가깝/u;
const QUOTE_SPAN = /["“][^"”]*["”]?/gu;
const REPEAT_N = 3; // 회차 안 반복: 3어절 구
const REPEAT_MIN = 3; // 3번 이상
const PREV_N = 4; // 직전 회차와 겹침: 4어절 구
const PREV_EPISODES = 3;

// 서술 문장 (대사 따옴표 구간을 뺀 나머지)
const narrationSentences = (body, titleOf) =>
  paragraphs(body, titleOf)
    .filter((p) => p.trim() && p.trim() !== "* * *")
    .map((p) => p.replace(QUOTE_SPAN, " "))
    .flatMap((p) => p.split(/(?<=[.?!…])\s+/u))
    .map((s) => s.trim())
    .filter((s) => /[가-힣]/u.test(s));

const words = (s) =>
  s
    .split(/\s+/u)
    .map((w) => w.replace(/^[^가-힣A-Za-z0-9]+|[^가-힣A-Za-z0-9]+$/gu, ""))
    .filter(Boolean);

// 문장 안 n어절 구 (문장 경계를 넘지 않음)
const ngrams = (sentences, n) =>
  sentences.flatMap((s) => {
    const w = words(s);
    const out = [];
    for (let i = 0; i + n <= w.length; i++) out.push(w.slice(i, i + n).join(" "));
    return out;
  });

// 메모의 "금지 표현: a · b, c" 줄 ("서술 금지 표현"은 label을 바꿔 읽음)
export function bannedFromMemos(data, label = "금지 표현") {
  const out = [];
  for (const m of data.memos)
    for (const r of (m.body ?? "").matchAll(new RegExp(`^\\s*-?\\s*${label}\\s*:\\s*(.+)$`, "gmu")))
      out.push(...r[1].split(/\s*[·,]\s*/u).map((s) => s.trim()).filter(Boolean));
  return [...new Set(out)];
}

function styleCheck(data, ix, number, body) {
  const warnings = [];
  const info = [];
  const text = paragraphs(body, ix.titleOf).join("\n");
  const count = (k) => text.split(k).length - 1;

  for (const [wrong, right] of SPELLING) {
    const n = count(wrong);
    if (n) warnings.push(`맞춤법 의심 "${wrong}" → "${right}" (${n}곳)`);
  }
  for (const b of bannedFromMemos(data)) {
    const n = count(b);
    if (n) warnings.push(`금지 표현 "${b}" (${n}곳) — 메모 '문체'`);
  }

  const narr = narrationSentences(body, ix.titleOf);
  // 대사 · 작은따옴표로 인용한 이름은 제외
  const plain = narr.join("\n").replace(/['‘][^'’\n]*['’]/gu, " ");
  for (const b of bannedFromMemos(data, "서술 금지 표현")) {
    const n = plain.split(b).length - 1;
    if (n) warnings.push(`서술 금지 표현 "${b}" (${n}곳) — 대사 밖에서 쓰지 않음`);
  }

  const tally = new Map();
  for (const g of ngrams(narr, REPEAT_N)) tally.set(g, (tally.get(g) ?? 0) + 1);
  const repeated = [...tally].filter(([, n]) => n >= REPEAT_MIN).sort((a, b) => b[1] - a[1]);
  if (repeated.length)
    warnings.push(
      `서술 표현 반복: ${repeated
        .slice(0, 5)
        .map(([g, n]) => `「${g}」 ${n}번`)
        .join(" · ")}`,
    );

  const prev = new Map(); // 구 → 회차 번호
  for (let k = number - 1; k >= Math.max(1, number - PREV_EPISODES); k--) {
    const ep = ix.episodeByNumber(k).find((e) => ix.manuscriptOf(e.id)?.body);
    if (!ep) continue;
    for (const g of ngrams(narrationSentences(ix.manuscriptOf(ep.id).body, ix.titleOf), PREV_N))
      if (!prev.has(g)) prev.set(g, k);
  }
  const shared = [...new Set(ngrams(narr, PREV_N))].filter((g) => prev.has(g));
  if (shared.length)
    warnings.push(
      `직전 회차와 겹치는 서술 표현 ${shared.length}개: ${shared
        .slice(0, 5)
        .map((g) => `「${g}」(${prev.get(g)}화)`)
        .join(" · ")}`,
    );

  const similes = narr.filter((s) => SIMILE.test(s));
  if (similes.length)
    info.push(
      `비유 ${similes.length}개 (교정 패스에서 하나씩 확인): ${similes
        .map((s) => {
          const c = [...s];
          const at = [...s.slice(0, s.search(SIMILE))].length;
          const from = Math.max(0, at - 30);
          const to = Math.min(c.length, at + 12);
          return `「${from ? "…" : ""}${c.slice(from, to).join("")}${to < c.length ? "…" : ""}」`;
        })
        .join(" ")}`,
    );
  return { warnings, info };
}

// 여러 회차 점검: 회차별 검사 요약 · 배치 ↔ 원고 · 시점 순서 · 인물 등장 · 복선 회수. 경고 · 정보만
export function auditRange(data, from, to) {
  const ix = indexNovel(data);
  const warnings = [];
  const info = [];
  const written = ix.episodes.filter((e) => ix.manuscriptOf(e.id)?.body);
  if (!written.length) return { errors: [], warnings: ["원고가 있는 회차 없음"], info };
  const last = Math.max(...written.map((e) => e.number));
  const lo = from ?? 1;
  const hi = to ?? last;
  info.push(`범위: ${lo}~${hi}화 (원고는 ${last}화까지)`);
  const table = nameTable(ix);
  let prev; // 앞 회차 { n, start }

  for (let n = lo; n <= hi; n++) {
    const eps = ix.episodeByNumber(n);
    const ep = eps.find((e) => ix.manuscriptOf(e.id)) ?? eps[0];
    const ms = ep && ix.manuscriptOf(ep.id);
    if (!ms?.body) {
      if (n < last) warnings.push(`${n}화: 원고 없음 (${last}화까지 원고 있음)`);
      continue;
    }
    const r = checkEpisode(data, n);
    info.push(
      `${n}화 ${ep.title ?? ""}: 공백 포함 ${charCount(ms.body).withSpaces.toLocaleString()}자 · 오류 ${r.errors.length} · 경고 ${r.warnings.length}`,
    );
    const sec = ix.sectionOfEpisode(ep);
    const slots = sec ? ix.sectionSlots(sec.id) : [];
    const text = paragraphs(ms.body, ix.titleOf).join("\n");

    // 배치 ↔ 원고
    const placed = new Set(slots.map((s) => s.eventDocId));
    for (const id of mentionIds(ms.body))
      if (ix.docFamily(id) === "event" && !placed.has(id))
        warnings.push(`${n}화: mention한 사건 "${ix.titleOf(id)}"이 이 회차 구간에 배치되지 않음`);
    const unnamed = slots
      .map((s) => ix.docs.get(s.eventDocId))
      .filter((d) => d && ![d.title, ...d.aliases].some((k) => k && text.includes(k)))
      .map((d) => d.title);
    if (unnamed.length)
      info.push(`  제목 언급 없는 배치 사건 (원고에서 다뤘는지 확인): ${unnamed.join(", ")}`);

    // 시점 순서: 정상 진행 배치의 시작 눈금이 앞 회차보다 이르면
    const { start } = episodeTicks(
      ix,
      slots.filter((s) => s.mode === "linear"),
    );
    if (start !== undefined) {
      if (prev && start < prev.start)
        warnings.push(
          `${n}화: 작중 시점 ${ix.tickText(start)}이 ${prev.n}화(${ix.tickText(prev.start)})보다 이름 — 회상이면 배치 mode를 flashback으로`,
        );
      prev = { n, start };
    }

    // 인물 등장: 이름이 나온 캐릭터가 회차 시점에 등장 전 · 퇴장 뒤
    const tk = episodeTicks(ix, slots);
    if (tk.start === undefined) continue;
    for (const id of new Set(namesIn(text, table).map((f) => f.id))) {
      const timed = ix.stateHistory(id).filter((s) => s.place?.mode === "timed");
      const first = timed[0];
      const exit = timed.find((s) => s.stateType === "exit");
      if (first?.stateType === "appear" && Math.round(first.place.t) > tk.end)
        warnings.push(
          `${n}화: ${ix.titleOf(id)} 등장(${ix.tickText(Math.round(first.place.t))}) 전인데 원고에 이름이 나옴 — 언급 · 회상이 아니면 상태 블록 시점 확인`,
        );
      if (exit && Math.round(exit.place.t) < tk.start)
        warnings.push(
          `${n}화: ${ix.titleOf(id)} 퇴장(${ix.tickText(Math.round(exit.place.t))}) 뒤인데 원고에 이름이 나옴 — 언급 · 회상인지 확인`,
        );
    }
  }

  // 복선: 범위 안 회차의 복선 배치가 뒤 구간에 다시 배치되는지
  const epOf = (sec) => ix.episodes.find((e) => e.title && e.title === sec.name)?.number;
  for (const sec of ix.sections) {
    const at = epOf(sec);
    if (at === undefined || at < lo || at > hi) continue;
    for (const s of ix.sectionSlots(sec.id)) {
      if (s.mode !== "foreshadow") continue;
      const title = ix.titleOf(s.eventDocId);
      const later = ix
        .placements(s.eventDocId)
        .filter((p) => p.section.order > sec.order && p.slot.mode !== "foreshadow");
      if (!later.length) {
        warnings.push(
          `복선 "${title}" (${at}화): 뒤 구간에 다시 배치되지 않음 — 다른 사건으로 회수하면 무시`,
        );
        continue;
      }
      const pn = epOf(later[0].section);
      if (pn === undefined || pn > hi)
        info.push(
          `복선 "${title}": ${at}화 → ${pn ? `${pn}화` : `구간 "${ix.sectionName(later[0].section)}"`} 회수 예정`,
        );
    }
  }
  return { errors: [], warnings, info };
}

export function formatReport({ errors, warnings, info = [] }) {
  const lines = [...info];
  lines.push(`오류 ${errors.length} · 경고 ${warnings.length}`);
  for (const e of errors) lines.push(`  [오류] ${e}`);
  for (const w of warnings) lines.push(`  [경고] ${w}`);
  return lines.join("\n");
}
