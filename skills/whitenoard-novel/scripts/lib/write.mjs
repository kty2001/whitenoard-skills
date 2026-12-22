// 쓰기: patch · 원고 넣기 · 새 소설 뼈대. 모두 data를 직접 고치고 바뀐 내용 목록을 돌려줌
import { LIST_KEYS, FORMAT, SCHEMA_VERSION } from "./format.mjs";
import { byPlace, indexNovel } from "./state.mjs";
import { docToMd, mdToDoc, mdToManuscript } from "./tiptap.mjs";

const EDITABLE = LIST_KEYS.filter((k) => k !== "images");
const EVENT_Y = [-140, -200, -260];

// 제목 · 별칭으로 문서 id 찾기 (prefer 계열 우선, 여러 개면 오류)
export function makeResolver(data, prefer) {
  const ix = indexNovel(data);
  return (label) => {
    const match = (d) => d.title === label || d.aliases?.includes(label);
    let found = data.wikiDocs.filter(match);
    if (prefer && found.length > 1) {
      const pref = found.filter((d) => ix.docFamily(d.id) === prefer);
      if (pref.length) found = pref;
    }
    if (found.length > 1)
      throw new Error(
        `mention "${label}" 후보 ${found.length}개 — @[${label}](id)로 지정: ${found.map((d) => d.id).join(", ")}`,
      );
    return found[0]?.id;
  };
}

// bodyEdits { under, add }: 제목 절 끝(다음 같은 수준 이하 제목 앞)에 add를 붙임. under 없으면 본문 끝
// 앞 줄과 add가 둘 다 목록 줄이면 같은 목록으로 이어 붙이고, 아니면 빈 줄을 둠
function appendMd(md, e, rec) {
  const lines = md.replace(/\s+$/, "").split("\n");
  let end = lines.length;
  if (e.under !== undefined) {
    const heads = lines.map((l, i) => [i, l.match(/^(#{1,6})\s+(.*?)\s*$/)]).filter(([, m]) => m);
    const hit = heads.filter(([, m]) => m[2] === e.under.trim());
    if (hit.length !== 1)
      throw new Error(
        `bodyEdits(${rec.title}): 제목 "${e.under}" ${hit.length ? `${hit.length}번 나옴 — { old, new }로` : `없음 — 있는 제목: ${heads.map(([, m]) => m[2]).join(" · ")}`}`,
      );
    const [at, m] = hit[0];
    const next = heads.find(([i, h]) => i > at && h[1].length <= m[1].length);
    if (next) end = next[0];
  }
  let last = end;
  while (last > 0 && !lines[last - 1].trim()) last--;
  const add = e.add.replace(/^\n+|\s+$/g, "");
  const before = lines.slice(0, last).join("\n");
  const after = lines.slice(end).join("\n");
  const sep = !before ? "" : /^\s*- /.test(lines[last - 1]) && /^- /.test(add) ? "\n" : "\n\n";
  return before + sep + add + (after ? `\n\n${after}` : "");
}

// bodyEdits: { old, new }는 old가 정확히 1번 있어야 바꿈, { under?, add }는 appendMd (오류면 파일 기록 안 함)
function editMd(md, edits, rec) {
  for (const e of edits) {
    if (typeof e?.add === "string" && e.add.trim() && e.old === undefined && (e.under === undefined || typeof e.under === "string")) {
      md = appendMd(md, e, rec);
      continue;
    }
    if (typeof e?.old !== "string" || !e.old || typeof e.new !== "string")
      throw new Error(`bodyEdits(${rec.title}): { old, new } 또는 { under, add } 문자열이어야 함`);
    const n = md.split(e.old).length - 1;
    if (n !== 1)
      throw new Error(
        `bodyEdits(${rec.title}): old ${n ? `${n}번 나옴 — 앞뒤 문장을 더 넣어 하나로` : "없음 — doc 출력 그대로 복사"}: "${e.old.slice(0, 40)}"`,
      );
    const i = md.indexOf(e.old);
    md = md.slice(0, i) + e.new + md.slice(i + e.old.length);
  }
  return md;
}

// 객체 원형을 바꾸는 키 (JSON.parse는 "__proto__"를 일반 키로 만듦 → 병합 · Object.assign에서 원형 오염)
const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
function assertSafeKeys(v, path = "patch") {
  if (!v || typeof v !== "object") return;
  for (const [k, x] of Object.entries(v)) {
    if (UNSAFE_KEYS.has(k)) throw new Error(`${path}: 쓸 수 없는 키 "${k}"`);
    assertSafeKeys(x, `${path}.${k}`);
  }
}

function deepMerge(target, src) {
  for (const [k, v] of Object.entries(src)) {
    if (
      v &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      target[k] &&
      typeof target[k] === "object"
    )
      deepMerge(target[k], v);
    else target[k] = v;
  }
  return target;
}

// 새 레코드 기본값
function defaults(key, r, data, now) {
  const base = { novelId: data.novel.id, updatedAt: now };
  const maxOf = (list, f) => list.reduce((m, x) => Math.max(m, x[f] ?? -1), -1);
  switch (key) {
    case "wikiDocs": {
      const cat = data.wikiCategories.find((c) => c.id === r.categoryId);
      return {
        ...base,
        aliases: [],
        tags: [],
        props: (cat?.templateProps ?? []).map((k) => ({ key: k, value: "" })),
        body: null,
        createdAt: now,
      };
    }
    case "boardItems":
      return {
        ...base,
        z: 0,
        ...(r.kind === "event" && { color: "brand-peach" }),
        ...(r.kind === "state" && { changes: [], note: "" }),
      };
    case "boardEdges":
      return { ...base, dashed: false };
    case "wikiCategories":
      return {
        ...base,
        templateProps: [],
        color: "muted",
        order: maxOf(data.wikiCategories, "order") + 1,
      };
    case "storyLines":
      return { ...base, color: "muted", order: maxOf(data.storyLines, "order") + 1 };
    case "episodes":
      return { ...base, number: Math.max(0, maxOf(data.episodes, "number")) + 1 };
    case "narrativeSections":
      return { ...base, order: maxOf(data.narrativeSections, "order") + 1 };
    case "narrativeSlots": {
      const same = data.narrativeSlots.filter((s) => s.sectionId === r.sectionId);
      return { ...base, mode: "linear", order: maxOf(same, "order") + 1 };
    }
    case "memos":
      return { ...base, body: "", pinned: false, createdAt: now };
    case "manuscripts":
      return { ...base, body: null };
    default:
      return base;
  }
}

// patch: { upsert: { 목록: [레코드] }, delete: { 목록: [id] }, novel: {…}, board: {…}, commands: [] }
// - upsert: id가 있으면 필드 덮어쓰기(배열은 통째로), 없으면 기본값을 채워 추가 (id 없으면 UUID)
// - wikiDocs · manuscripts: bodyMd → body 변환. wikiDocs: setProps { 키: 값 } (속성 값만 바꾸거나 추가)
// - wikiDocs: bodyEdits [{ old, new }] — 현재 본문 md(doc 출력과 같음)에서 old(정확히 1번)를 new로 바꿈,
//   [{ under, add }] — under 제목 절 끝에 add를 붙임 (under 없으면 본문 끝)
// - 상태 블록 changes[].from을 비우면 직전 누적값으로 채움. 사건 · 상태 블록 place.y를 비우면 규칙대로 채움
export function applyPatch(data, patch, now = new Date().toISOString()) {
  assertSafeKeys(patch);
  const log = [];
  const touched = new Set(); // 번호를 다시 매길 목록 ("episodes" · "narrativeSections" · "slots:<구간 id>")
  const created = new Set();
  const changedStates = [];
  const pending = []; // [레코드, 목록 키, bodyMd, bodyEdits] — 새 문서 제목까지 반영한 뒤 변환
  const upserted = []; // [목록 키, 레코드] — 참조 확인용
  const dupBefore = duplicateNumbers(data);

  for (const [key, list] of Object.entries(patch.upsert ?? {})) {
    if (!EDITABLE.includes(key)) throw new Error(`upsert: 알 수 없는 목록 ${key}`);
    if (!Array.isArray(list)) throw new Error(`upsert.${key}: 배열이어야 함`);
    for (const input of list) {
      const { bodyMd, bodyEdits, setProps, ...fields } = input;
      const existing = fields.id && data[key].find((r) => r.id === fields.id);
      let rec;
      if (existing) {
        if (key === "narrativeSlots" && fields.sectionId && fields.sectionId !== existing.sectionId)
          touched.add(`slots:${existing.sectionId}`);
        Object.assign(existing, fields, { updatedAt: now });
        rec = existing;
        log.push(`수정 ${key} ${label(rec)}`);
      } else {
        rec = { id: fields.id ?? crypto.randomUUID(), ...defaults(key, fields, data, now), ...fields };
        data[key].push(rec);
        created.add(rec);
        log.push(`추가 ${key} ${label(rec)}`);
      }
      if (setProps) {
        if (key !== "wikiDocs") throw new Error("setProps는 wikiDocs에만");
        for (const [k, v] of Object.entries(setProps)) {
          const p = rec.props.find((x) => x.key === k);
          if (p) {
            p.value = v;
            delete p.docId;
          } else rec.props.push({ key: k, value: v });
        }
      }
      if (bodyMd !== undefined && bodyEdits !== undefined)
        throw new Error("bodyMd와 bodyEdits는 함께 쓰지 않음");
      if (bodyMd !== undefined) {
        if (key !== "wikiDocs" && key !== "manuscripts")
          throw new Error("bodyMd는 wikiDocs · manuscripts에만");
        pending.push([rec, key, bodyMd]);
      }
      if (bodyEdits !== undefined) {
        if (key !== "wikiDocs") throw new Error("bodyEdits는 wikiDocs에만");
        if (!Array.isArray(bodyEdits)) throw new Error("bodyEdits: [{ old, new }] 배열이어야 함");
        pending.push([rec, key, undefined, bodyEdits]);
      }
      if (key === "episodes" || key === "narrativeSections") touched.add(key);
      if (key === "narrativeSlots") touched.add(`slots:${rec.sectionId}`);
      if (key === "boardItems" && rec.kind === "state") changedStates.push(rec);
      upserted.push([key, rec]);
    }
  }

  for (const [key, ids] of Object.entries(patch.delete ?? {})) {
    if (!EDITABLE.includes(key)) throw new Error(`delete: 알 수 없는 목록 ${key}`);
    for (const id of ids) {
      const i = data[key].findIndex((r) => r.id === id);
      if (i < 0) throw new Error(`delete.${key}: 없는 id ${id}`);
      const [rec] = data[key].splice(i, 1);
      if (key === "episodes" || key === "narrativeSections") touched.add(key);
      if (key === "narrativeSlots") touched.add(`slots:${rec.sectionId}`);
      log.push(`삭제 ${key} ${label(rec)}`);
    }
  }

  if (pending.length) {
    const resolveDoc = makeResolver(data);
    const resolveEvent = makeResolver(data, "event");
    const titleOf = pending.some((p) => p[3]) && indexNovel(data).titleOf;
    for (const [rec, key, bodyMd, edits] of pending) {
      const md = edits ? editMd(docToMd(rec.body, { ids: true, titleOf }), edits, rec) : bodyMd;
      rec.body =
        key === "manuscripts"
          ? mdToManuscript(md, resolveEvent, rec.body)
          : mdToDoc(md, resolveDoc, rec.body);
    }
  }

  if (patch.novel) {
    const { synopsisMd, ...rest } = patch.novel;
    Object.assign(data.novel, rest, { updatedAt: now });
    if (synopsisMd !== undefined)
      data.novel.synopsisBody = mdToDoc(synopsisMd, makeResolver(data), data.novel.synopsisBody);
    log.push("수정 novel");
  }
  if (patch.board) {
    deepMerge(data.board, patch.board);
    data.board.updatedAt = now;
    log.push("수정 board");
  }
  if (patch.commands?.length) {
    data.commands = [...new Set([...(data.commands ?? []), ...patch.commands])];
    log.push(`명령 ${patch.commands.join(", ")}`);
  }

  checkRefs(data, upserted);
  autoPlace(data, created, log);
  autoFrom(data, changedStates, log);
  renumber(data, touched, dupBefore, created, log);
  prune(data, log);
  return log;
}

const label = (r) => {
  const name = r.title ?? r.name ?? (r.number !== undefined ? `${r.number}화` : (r.kind ?? ""));
  return name ? `${name} (${r.id})` : r.id;
};

// 이번에 넣거나 고친 레코드의 참조가 모두 있는지 (정리 단계가 조용히 지우지 않게 먼저 거부)
function checkRefs(data, upserted) {
  const has = (key, id) => data[key].some((r) => r.id === id);
  const bad = [];
  const need = (ok, key, rec, field, id) => {
    if (!ok) bad.push(`${key} ${label(rec)}: ${field} ${id} 없음`);
  };
  for (const [key, r] of upserted) {
    if (!data[key].includes(r)) continue; // 같은 patch에서 지움
    if (key === "wikiDocs") {
      need(has("wikiCategories", r.categoryId), key, r, "categoryId", r.categoryId);
      if (r.lineId) need(has("storyLines", r.lineId), key, r, "lineId", r.lineId);
    }
    if (key === "wikiCategories" && r.parentId)
      need(has("wikiCategories", r.parentId), key, r, "parentId", r.parentId);
    if (key === "boardItems") {
      if (r.kind === "event" || r.kind === "state")
        need(has("wikiDocs", r.docId), key, r, "docId", r.docId);
      if (r.linkedEventItemId)
        need(
          has("boardItems", r.linkedEventItemId),
          key,
          r,
          "linkedEventItemId",
          r.linkedEventItemId,
        );
      if (r.parentFrameId)
        need(has("boardItems", r.parentFrameId), key, r, "parentFrameId", r.parentFrameId);
    }
    if (key === "boardEdges") {
      need(has("boardItems", r.source), key, r, "source", r.source);
      need(has("boardItems", r.target), key, r, "target", r.target);
    }
    if (key === "narrativeSlots") {
      need(has("narrativeSections", r.sectionId), key, r, "sectionId", r.sectionId);
      need(has("wikiDocs", r.eventDocId), key, r, "eventDocId", r.eventDocId);
    }
    if (key === "manuscripts") need(has("episodes", r.episodeId), key, r, "episodeId", r.episodeId);
  }
  if (bad.length) throw new Error(`없는 대상을 가리킴 — 파일은 그대로\n  ${bad.join("\n  ")}`);
}

const duplicateNumbers = (data) => {
  const nums = data.episodes.map((e) => e.number);
  return new Set(nums.filter((n, i) => nums.indexOf(n) !== i));
};

// 새 사건 · 상태 블록의 y: 사건 -140 · -200 · -260 번갈아, 상태 60 + 80 × 캐릭터 순번
function autoPlace(data, created, log) {
  const ix = indexNovel(data);
  const characters = data.board.stateLanes?.order?.length
    ? [
        ...data.board.stateLanes.order,
        ...data.wikiDocs.filter((d) => ix.docFamily(d.id) === "character").map((d) => d.id),
      ]
    : data.wikiDocs.filter((d) => ix.docFamily(d.id) === "character").map((d) => d.id);
  const lane = [...new Set(characters)];
  let n = data.boardItems.filter((i) => i.kind === "event" && !created.has(i)).length;
  for (const r of created) {
    if (r.kind !== "event" && r.kind !== "state") continue;
    if (!r.place || r.place.y !== undefined) continue;
    r.place.y =
      r.kind === "event" ? EVENT_Y[n++ % 3] : 60 + 80 * Math.max(0, lane.indexOf(r.docId));
    log.push(`  y 자동: ${r.id} → ${r.place.y}`);
  }
}

// 상태 블록 changes[].from 비었으면 직전 누적값
function autoFrom(data, states, log) {
  if (!states.length) return;
  const ix = indexNovel(data);
  for (const s of states) {
    if (s.place?.mode !== "timed") continue;
    const before = {};
    for (const p of ix.docs.get(s.docId)?.props ?? []) if (p.value) before[p.key] = ix.propText(p);
    for (const x of ix.stateHistory(s.docId)) {
      if (x === s || x.place?.mode !== "timed" || byPlace(x, s) >= 0) break;
      for (const c of x.changes ?? []) before[c.key] = c.to;
    }
    for (const c of s.changes ?? [])
      if (c.from === undefined && before[c.key] !== undefined) {
        c.from = before[c.key];
        log.push(`  from 자동: ${ix.titleOf(s.docId)} ${c.key} = ${c.from}`);
      }
  }
}

// 고친 목록만 번호를 다시 매김: 같은 번호면 새로 넣은 쪽이 앞(그 자리에 끼워 넣기)
function renumber(data, touched, dupBefore, created, log) {
  const isNew = (r) => (created.has(r) ? 1 : 0);
  const apply = (list, field, start) => {
    const sorted = list
      .map((r, i) => ({ r, i }))
      .sort((a, b) => a.r[field] - b.r[field] || isNew(b.r) - isNew(a.r) || a.i - b.i);
    const moved = [];
    sorted.forEach(({ r }, i) => {
      if (r[field] !== start + i) {
        moved.push(`${label(r)} ${r[field]} → ${start + i}`);
        r[field] = start + i;
      }
    });
    // 끼워 넣기로 뒤가 모두 밀리면 길어지므로 앞 3개만
    if (moved.length)
      log.push(
        `  번호 다시 매김(${field}) ${moved.length}개: ${moved.slice(0, 3).join(", ")}${moved.length > 3 ? " …" : ""}`,
      );
  };
  for (const t of touched) {
    if (t === "episodes") {
      const still = [...dupBefore].filter(
        (n) => data.episodes.filter((e) => e.number === n).length > 1,
      );
      if (still.length)
        throw new Error(
          `회차 번호 중복(${still.join(", ")}화)부터 정리해야 회차를 고칠 수 있음 — check 참고`,
        );
      apply(data.episodes, "number", 1);
    } else if (t === "narrativeSections") apply(data.narrativeSections, "order", 0);
    else if (t.startsWith("slots:")) {
      const id = t.slice(6);
      apply(
        data.narrativeSlots.filter((s) => s.sectionId === id),
        "order",
        0,
      );
    }
  }
}

// 지운 레코드를 가리키던 참조 정리 (앱 pruneDangling과 같은 규칙)
function prune(data, log) {
  const docs = new Set(data.wikiDocs.map((d) => d.id));
  const drop = (key, ok, why) => {
    const before = data[key].length;
    data[key] = data[key].filter(ok);
    if (data[key].length < before)
      log.push(`  정리: ${key} ${before - data[key].length}개 (${why})`);
  };
  drop(
    "boardItems",
    (i) => (i.kind !== "event" && i.kind !== "state") || docs.has(i.docId),
    "문서 없음",
  );
  const items = new Set(data.boardItems.map((i) => i.id));
  for (const i of data.boardItems) {
    if (i.parentFrameId && !items.has(i.parentFrameId)) delete i.parentFrameId;
    if (i.linkedEventItemId && !items.has(i.linkedEventItemId)) delete i.linkedEventItemId;
  }
  drop("boardEdges", (e) => items.has(e.source) && items.has(e.target), "블록 없음");
  const sections = new Set(data.narrativeSections.map((s) => s.id));
  drop(
    "narrativeSlots",
    (s) => docs.has(s.eventDocId) && sections.has(s.sectionId),
    "문서 · 구간 없음",
  );
  const episodes = new Set(data.episodes.map((e) => e.id));
  drop("manuscripts", (m) => episodes.has(m.episodeId), "회차 없음");
  const lines = new Set(data.storyLines.map((l) => l.id));
  for (const d of data.wikiDocs) if (d.lineId && !lines.has(d.lineId)) delete d.lineId;
  if (data.board.stateLanes?.order)
    data.board.stateLanes.order = data.board.stateLanes.order.filter((id) => docs.has(id));
}

// N화 원고 넣기. 회차가 없으면 마지막 다음 번호일 때만 만듦
export function putManuscript(data, number, md, { title } = {}, now = new Date().toISOString()) {
  const log = [];
  let eps = data.episodes.filter((e) => e.number === number);
  if (eps.length > 1) {
    const withMs = eps.filter((e) => data.manuscripts.some((m) => m.episodeId === e.id));
    if (withMs.length !== 1)
      throw new Error(`${number}화가 ${eps.length}개 — 회차 번호 중복부터 정리`);
    eps = withMs;
  }
  let ep = eps[0];
  if (!ep) {
    const max = data.episodes.reduce((m, e) => Math.max(m, e.number), 0);
    if (number !== max + 1)
      throw new Error(`${number}화 없음 (마지막 ${max}화) — 새 회차는 ${max + 1}화만 만들 수 있음`);
    ep = {
      id: crypto.randomUUID(),
      novelId: data.novel.id,
      updatedAt: now,
      number,
      ...(title && { title }),
    };
    data.episodes.push(ep);
    log.push(`추가 회차 ${number}화 ${title ?? ""}`);
  } else if (title !== undefined && title !== ep.title) {
    log.push(`회차 제목 "${ep.title ?? ""}" → "${title}" (같은 이름의 서술 구간도 확인)`);
    ep.title = title;
    ep.updatedAt = now;
  }
  const ms = data.manuscripts.find((m) => m.episodeId === ep.id);
  const body = mdToManuscript(md, makeResolver(data, "event"), ms?.body);
  if (ms) {
    ms.body = body;
    ms.updatedAt = now;
    log.push(`수정 원고 ${number}화`);
  } else {
    data.manuscripts.push({
      id: crypto.randomUUID(),
      novelId: data.novel.id,
      updatedAt: now,
      episodeId: ep.id,
      body,
    });
    log.push(`추가 원고 ${number}화`);
  }
  return { log, body };
}

// 새 소설 뼈대 (앱 src/db/defaults.ts 기본값)
export function skeleton({ title, genre, synopsis }, now = new Date().toISOString()) {
  const novelId = "novel";
  const base = { novelId, updatedAt: now };
  const cats = [
    [
      "c-character",
      "캐릭터",
      "brand-mint",
      ["나이", "성별", "소속", "능력", "성격", "말투"],
      "character",
    ],
    ["c-event", "사건", "brand-peach", [], "event"],
    ["c-place", "장소", "brand-teal", ["지역", "특징"]],
    ["c-faction", "세력·조직", "brand-pink", ["대표", "거점"]],
    ["c-item", "아이템", "brand-ochre", ["소유자", "능력"]],
    ["c-world", "세계관 설정", "brand-lavender", []],
  ];
  return {
    format: FORMAT,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: now,
    novel: {
      id: novelId,
      updatedAt: now,
      title,
      ...(genre && { genre }),
      ...(synopsis && { synopsis }),
      createdAt: now,
    },
    board: {
      id: novelId,
      ...base,
      timeScale: { pxPerTick: 180, collapsedPx: 40, tickLabels: {}, collapsed: [], snap: true },
      stateLanes: { enabled: false, order: [] },
    },
    boardItems: [],
    boardEdges: [],
    wikiCategories: cats.map(([id, name, color, templateProps, system], order) => ({
      id,
      ...base,
      name,
      order,
      color,
      templateProps,
      ...(system && { system }),
    })),
    wikiDocs: [],
    storyLines: ["메인", "서브", "사이드"].map((name, order) => ({
      id: `l-${order + 1}`,
      ...base,
      name,
      order,
      color: "muted",
    })),
    episodes: [],
    narrativeSections: [],
    narrativeSlots: [],
    memos: [],
    manuscripts: [],
    images: [],
  };
}
