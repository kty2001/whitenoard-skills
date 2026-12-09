// 사전 초안 md → patch. 형식: novel-planning 스킬 reference/wiki-format.md
// # 분류명 / ### 문서 제목 / 제목 아래 첫 `키: 값` 줄들 = 메타 (별칭 · 태그 · 라인 · 시점, 그 외 = 속성) / 나머지 = 본문
import { indexNovel } from "./state.mjs";

// 키 = 공백 없는 단어 (본문 문장이 메타로 읽히지 않게)
const META = /^([^\s#>\-*:][^\s:]{0,14}):\s*(.*)$/;
const list = (v) =>
  v
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean);

export function wikiMdToPatch(data, md) {
  const ix = indexNovel(data);
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const docs = [];
  let catName;
  let cur;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const cat = /^#\s+(.*)$/.exec(line);
    const doc = /^###\s+(.*)$/.exec(line);
    if (cat) {
      catName = cat[1]
        .replace(/\s+—.*$/, "")
        .replace(/\s*\(\d+\)\s*$/, "")
        .trim();
      cur = undefined;
    } else if (doc) {
      if (catName === undefined) throw new Error(`${i + 1}행 "${doc[1]}": 위에 # 분류명이 없음`);
      cur = { title: doc[1].trim(), catName, line: i + 1, meta: [], body: [] };
      docs.push(cur);
      // 제목 뒤 빈 줄은 건너뛰고(prettier가 넣음), 이어지는 `키: 값` 줄을 메타로
      let j = i + 1;
      while (j < lines.length && !lines[j].trim()) j++;
      let m;
      while (j < lines.length && (m = META.exec(lines[j]))) {
        cur.meta.push([m[1], m[2].trim()]);
        i = j++;
      }
    } else if (cur) cur.body.push(line);
  }

  const ids = new Set([...data.wikiDocs, ...data.boardItems].map((r) => r.id));
  let seq = 0;
  const newId = (prefix) => {
    let id;
    do id = `${prefix}-w${++seq}`;
    while (ids.has(id));
    ids.add(id);
    return id;
  };
  const wikiDocs = [];
  const boardItems = [];
  const titles = new Set();
  for (const d of docs) {
    const where = `${d.line}행 "${d.title}"`;
    const category = data.wikiCategories.find((c) => c.name === d.catName);
    if (!category) throw new Error(`${where}: 없는 분류 "${d.catName}"`);
    const key = `${category.id}\n${d.title}`;
    if (titles.has(key)) throw new Error(`${where}: 같은 분류에 같은 제목이 또 있음`);
    titles.add(key);
    const isEvent = ix.family(category.id) === "event";
    const existing = data.wikiDocs.find((x) => x.categoryId === category.id && x.title === d.title);
    const rec = { id: existing?.id ?? newId("d"), categoryId: category.id, title: d.title };
    const setProps = {};
    let time;
    for (const [k, v] of d.meta) {
      if (k === "별칭") rec.aliases = list(v);
      else if (k === "태그") rec.tags = list(v);
      else if (k === "라인") {
        const line = data.storyLines.find((l) => l.name === v);
        if (!line) throw new Error(`${where}: 없는 스토리라인 "${v}" — storyLines 먼저 추가`);
        rec.lineId = line.id;
      } else if (k === "시점") {
        const t = /^(-?\d+)(?:\s*[-~]\s*(-?\d+))?$/.exec(v);
        if (!t) throw new Error(`${where}: 시점은 눈금 숫자(12 또는 12-14)`);
        time = { t: Number(t[1]), ...(t[2] !== undefined && { tEnd: Number(t[2]) }) };
      } else setProps[k] = v;
    }
    if (Object.keys(setProps).length) rec.setProps = setProps;
    rec.bodyMd = d.body
      .join("\n")
      .trim()
      .replace(/\[\[([^\]]+)\]\]/g, "@[$1]");
    wikiDocs.push(rec);

    if (isEvent) {
      const hasBlock = data.boardItems.some((b) => b.kind === "event" && b.docId === rec.id);
      if (!hasBlock) {
        if (!time) throw new Error(`${where}: 사건 문서에 시점이 없음 (예: 시점: 12)`);
        boardItems.push({
          id: newId("b"),
          kind: "event",
          docId: rec.id,
          place: { mode: "timed", ...time },
        });
      }
    }
  }
  if (!wikiDocs.length) throw new Error("### 문서가 없음");

  // 없는 링크를 한 번에 모아 알림 (applyPatch는 첫 번째에서 멈춤)
  const known = new Set(
    [...data.wikiDocs, ...wikiDocs].flatMap((r) => [r.title, ...(r.aliases ?? [])]),
  );
  const missing = new Set();
  for (const d of docs)
    for (const [, t] of d.body.join("\n").matchAll(/\[\[([^\]]+)\]\]/g))
      if (!known.has(t)) missing.add(`${d.line}행 "${d.title}" → [[${t}]]`);
  if (missing.size)
    throw new Error(
      `없는 문서 링크 ${missing.size}개 — 문서를 추가하거나 별칭으로 넣거나 링크를 글자로 바꿈\n  ${[...missing].join("\n  ")}`,
    );
  const patch = { upsert: { wikiDocs } };
  if (boardItems.length) {
    patch.upsert.boardItems = boardItems;
    patch.commands = ["arrangeEvents"];
  }
  return patch;
}
