// node --test scripts/test/wn.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { auditRange, checkEpisode, checkNovel } from "../lib/check.mjs";
import { parse, SCHEMA_VERSION, update } from "../lib/file.mjs";
import { context, docs, overview, search } from "../lib/read.mjs";
import {
  charCount,
  docToMd,
  manuscriptToMd,
  mdToDoc,
  mdToManuscript,
  mentionIds,
} from "../lib/tiptap.mjs";
import { classify, dialogues, voiceReport, vocatives } from "../lib/voice.mjs";
import { indexNovel } from "../lib/state.mjs";
import { wikiMdToPatch } from "../lib/wiki-md.mjs";
import { applyPatch, putManuscript, skeleton } from "../lib/write.mjs";

const NOW = "2026-01-01T00:00:00.000Z";

// 캐릭터 1 · 사건 1 · 1화 구간이 있는 소설
function novel() {
  const data = skeleton({ title: "테스트" }, NOW);
  applyPatch(
    data,
    {
      upsert: {
        wikiDocs: [
          { id: "d-lea", categoryId: "c-character", title: "레아", setProps: { 소속: "마을" } },
          { id: "d-e1", categoryId: "c-event", title: "첫 만남" },
          { id: "d-e2", categoryId: "c-event", title: "이별" },
        ],
        boardItems: [
          { id: "b-e1", kind: "event", docId: "d-e1", place: { mode: "timed", t: 0 } },
          { id: "b-e2", kind: "event", docId: "d-e2", place: { mode: "timed", t: 2 } },
          {
            id: "s-1",
            kind: "state",
            docId: "d-lea",
            stateType: "appear",
            place: { mode: "timed", t: 0 },
            linkedEventItemId: "b-e1",
          },
        ],
        episodes: [{ id: "ep-1", title: "첫 만남" }],
        narrativeSections: [{ id: "sec-1", name: "첫 만남" }],
        narrativeSlots: [{ id: "sl-1", sectionId: "sec-1", eventDocId: "d-e1" }],
        memos: [{ id: "m-1", body: "회차 형식\n공백 포함 10~200자" }],
      },
    },
    NOW,
  );
  return data;
}

test("원고 md ↔ Tiptap: 문단 사이 빈 문단, hardBreak, mention, 장면 전환", () => {
  const body = mdToManuscript('첫 문단.\n둘째 줄\n\n"대사"\n\n@[첫 만남](d-e1)이 시작됨.\n\n* * *');
  assert.deepEqual(
    body.content.map((n) => n.type + (n.content ? "" : ":empty")),
    [
      "paragraph",
      "paragraph:empty",
      "paragraph",
      "paragraph:empty",
      "paragraph",
      "paragraph:empty",
      "paragraph",
    ],
  );
  assert.equal(body.content[0].content[1].type, "hardBreak");
  assert.deepEqual(mentionIds(body), ["d-e1"]);
  const md = manuscriptToMd(body, { ids: true });
  assert.deepEqual(mdToManuscript(md), body);
  // 글자 수: 줄바꿈 제외, mention = label
  assert.equal(charCount(mdToManuscript("가 나\n다")).withSpaces, 4);
  assert.equal(charCount(mdToManuscript("@[첫 만남](x)")).withSpaces, 4);
});

test("기존 mention 속성 유지 · 새 mention은 앱 형식", () => {
  const prev = {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "mention", attrs: { id: "a", label: "A" } }] },
    ],
  };
  const body = mdToManuscript("@[A](a) @[B](b)", undefined, prev);
  const [a, , b] = body.content[0].content;
  assert.deepEqual(a.attrs, { id: "a", label: "A" });
  assert.deepEqual(b.attrs, { id: "b", label: "B", mentionSuggestionChar: "@" });
});

test("문서 md ↔ Tiptap: 제목 · 중첩 목록 · 인용 · 굵게", () => {
  const md = "## 제목\n\n문단 **굵게**\n\n- 하나\n  - 하위\n- 둘\n\n> 인용";
  const body = mdToDoc(md);
  assert.deepEqual(
    body.content.map((n) => n.type),
    ["heading", "paragraph", "bulletList", "blockquote"],
  );
  assert.equal(body.content[2].content[0].content[1].type, "bulletList");
  assert.deepEqual(body.content[1].content[1].marks, [{ type: "bold" }]);
  assert.equal(docToMd(body), md);
});

test("mention 제목만 쓰면 사건 문서로 해석, 없으면 오류", () => {
  const data = novel();
  putManuscript(data, 1, "@[첫 만남]이 시작됨.", {}, NOW);
  assert.deepEqual(mentionIds(data.manuscripts[0].body), ["d-e1"]);
  assert.throws(() => putManuscript(data, 1, "@[없음]", {}, NOW), /mention 대상 없음/);
});

test("wiki-patch: 사전 md → 문서 · 속성 · mention · 사건 블록, 다시 적용해도 중복 없음", () => {
  const data = skeleton({ title: "테스트" }, NOW);
  const md = [
    "# 사전 초안 — 테스트",
    "",
    "# 캐릭터 (1)",
    "",
    "### 레아",
    "별칭: 마을 소녀, 레아 언니",
    "나이: 17",
    "",
    "## 한 줄 소개",
    "[[첫 만남]]의 주인공.",
    "",
    "# 사건 (1)",
    "",
    "### 첫 만남",
    "",
    "라인: 메인",
    "시점: 3-4",
    "",
    "## 배경",
    "- [[레아]]가 마을을 떠남",
  ].join("\n");
  applyPatch(data, wikiMdToPatch(data, md), NOW);
  const lea = data.wikiDocs.find((d) => d.title === "레아");
  const ev = data.wikiDocs.find((d) => d.title === "첫 만남");
  assert.deepEqual(lea.aliases, ["마을 소녀", "레아 언니"]);
  assert.equal(lea.props.find((p) => p.key === "나이").value, "17");
  assert.deepEqual(mentionIds(lea.body), [ev.id]);
  assert.equal(ev.lineId, data.storyLines.find((l) => l.name === "메인").id);
  const block = data.boardItems.find((b) => b.docId === ev.id);
  assert.deepEqual([block.kind, block.place.t, block.place.tEnd], ["event", 3, 4]);
  assert.deepEqual(checkNovel(data).errors, []);

  const again = wikiMdToPatch(data, md.replace("나이: 17", "나이: 18"));
  assert.equal(again.upsert.boardItems, undefined);
  applyPatch(data, again, NOW);
  assert.equal(data.wikiDocs.length, 2);
  assert.equal(lea.props.find((p) => p.key === "나이").value, "18");

  assert.throws(() => wikiMdToPatch(data, "# 없는 분류\n### 가"), /없는 분류/);
  assert.throws(() => wikiMdToPatch(data, "# 사건\n### 가\n라인: 외전"), /없는 스토리라인/);
  assert.throws(() => wikiMdToPatch(data, "# 사건\n### 새 사건"), /시점이 없음/);
});

test("put-manuscript: 마지막 다음 회차만 새로 만듦, 회차당 원고 1개", () => {
  const data = novel();
  putManuscript(data, 1, "하나", {}, NOW);
  putManuscript(data, 1, "다시", {}, NOW);
  assert.equal(data.manuscripts.length, 1);
  assert.throws(() => putManuscript(data, 3, "x", {}, NOW), /2화만/);
  putManuscript(data, 2, "둘", { title: "이별" }, NOW);
  assert.deepEqual(
    data.episodes.map((e) => [e.number, e.title]),
    [
      [1, "첫 만남"],
      [2, "이별"],
    ],
  );
});

test("patch: from · y 자동, 끼워 넣기 번호, 깨진 참조 거부, 삭제 정리", () => {
  const data = novel();
  applyPatch(
    data,
    {
      upsert: {
        boardItems: [
          {
            id: "s-2",
            kind: "state",
            docId: "d-lea",
            stateType: "change",
            changes: [{ key: "소속", to: "도시" }],
            place: { mode: "timed", t: 2 },
            linkedEventItemId: "b-e2",
          },
        ],
        narrativeSections: [{ id: "sec-0", name: "프롤로그", order: 0 }],
      },
    },
    NOW,
  );
  const s2 = data.boardItems.find((i) => i.id === "s-2");
  assert.equal(s2.changes[0].from, "마을");
  assert.equal(s2.place.y, 60);
  assert.deepEqual(
    data.narrativeSections.sort((a, b) => a.order - b.order).map((s) => s.id),
    ["sec-0", "sec-1"],
  );
  assert.throws(
    () => applyPatch(data, { upsert: { boardItems: [{ id: "x", kind: "event", docId: "nope" }] } }),
    /없는 대상/,
  );
  applyPatch(data, { delete: { wikiDocs: ["d-e1"] } }, NOW);
  assert.ok(!data.boardItems.some((i) => i.id === "b-e1"));
  assert.ok(!data.narrativeSlots.some((s) => s.id === "sl-1"));
  assert.equal(data.boardItems.find((i) => i.id === "s-1").linkedEventItemId, undefined);
  assert.deepEqual(checkNovel(data).errors, []);
});

test("check: 회차 번호 중복 · 첫 상태 appear · from 불일치", () => {
  const data = novel();
  data.episodes.push({ id: "ep-dup", novelId: "novel", updatedAt: NOW, number: 1 });
  data.boardItems.find((i) => i.id === "s-1").stateType = "change";
  data.boardItems.push({
    id: "s-3",
    novelId: "novel",
    updatedAt: NOW,
    z: 0,
    kind: "state",
    docId: "d-lea",
    stateType: "change",
    changes: [{ key: "소속", from: "엉뚱", to: "도시" }],
    note: "",
    place: { mode: "timed", t: 5, y: 60 },
  });
  const { errors, warnings } = checkNovel(data);
  assert.ok(errors.some((e) => e.includes("회차 번호 중복")));
  assert.ok(errors.some((e) => e.includes("appear")));
  assert.ok(warnings.some((w) => w.includes('from "엉뚱"')));
  // 회차 추가는 중복을 정리하기 전까지 거부
  assert.throws(() => applyPatch(data, { upsert: { episodes: [{ title: "x" }] } }), /중복/);
});

test("check --episode: 분량 범위 · 연결 상태 블록 · 같은 종결 연속", () => {
  const data = novel();
  putManuscript(data, 1, "@[첫 만남]이 왔다.\n\n문을 열었다. 밖을 봤다. 비가 왔다.", {}, NOW);
  const r = checkEpisode(data, 1);
  assert.deepEqual(r.errors, []);
  assert.ok(r.warnings.some((w) => w.includes("짧은 문장 4연속")));
  putManuscript(data, 1, "@[이별]", {}, NOW);
  const r2 = checkEpisode(data, 1);
  assert.ok(r2.errors.some((e) => e.includes("분량")));
  assert.ok(r2.errors.some((e) => e.includes("연결된 상태 블록 없음")));
});

test("check --episode: 맞춤법 · 금지 표현 · 서술 반복 · 직전 회차 겹침 · 비유 목록", () => {
  const data = novel();
  applyPatch(
    data,
    { upsert: { memos: [{ id: "m-style", body: "문체\n- 금지 표현: 할 말이 없었다 · 무겁게 들렸다" }] } },
    NOW,
  );
  applyPatch(data, { upsert: { episodes: [{ id: "ep-2", number: 2, title: "둘째" }] } }, NOW);
  putManuscript(data, 1, "그는 낡은 등잔을 들고 창고로 갔다.", {}, NOW);
  putManuscript(
    data,
    2,
    [
      "몇일이 지났다. 할 말이 없었다.",
      "그는 낡은 등잔을 들고 창고로 갔다.",
      "빛이 반딧불처럼 희미했다.",
      "아이가 문을 열었다. 아이가 문을 열었다. 아이가 문을 열었다.",
      '"우리 집 개가 짖네." "우리 집 개가 짖네." "우리 집 개가 짖네."',
    ].join("\n\n"),
    {},
    NOW,
  );
  const r = checkEpisode(data, 2);
  const has = (list, s) => list.some((w) => w.includes(s));
  assert.ok(has(r.warnings, '맞춤법 의심 "몇일" → "며칠"'));
  assert.ok(has(r.warnings, '금지 표현 "할 말이 없었다" (1곳)'));
  assert.ok(has(r.warnings, "「아이가 문을 열었다」 3번"));
  assert.ok(!has(r.warnings, "우리 집 개가")); // 대사는 반복 검사에서 제외
  assert.ok(has(r.warnings, "「낡은 등잔을 들고 창고로」(1화)"));
  assert.ok(has(r.info, "비유 1개"));
});

test("check --episode: 서술 금지 표현은 대사 · 작은따옴표 밖에서만", () => {
  const data = novel();
  applyPatch(data, { upsert: { memos: [{ id: "m-n", body: "형식\n- 서술 금지 표현: 갈래 · 고리" }] } }, NOW);
  putManuscript(data, 1, ['"갈래가 둘이야."', "이름은 '갈래'였다.", "갈래를 하나 지웠다."].join("\n\n"), {}, NOW);
  const w = checkEpisode(data, 1).warnings;
  assert.ok(w.some((x) => x.includes('서술 금지 표현 "갈래" (1곳)')));
  assert.ok(!w.some((x) => x.includes('"고리"')));
  assert.ok(!w.some((x) => x.startsWith("금지 표현"))); // 일반 금지 표현으로 읽지 않음
});

test("search: 원고만 · 회차 범위 · 개수 제한 없음", () => {
  const data = novel();
  applyPatch(data, { upsert: { episodes: [{ id: "ep-2", number: 2, title: "둘째" }] } }, NOW);
  putManuscript(data, 1, Array(40).fill("돌탑이 있었다.").join("\n\n"), {}, NOW);
  putManuscript(data, 2, "돌탑이 무너졌다.", {}, NOW);
  const lines = (o) => search(data, "돌탑", o).split("\n").length;
  assert.equal(lines(), 4); // 기본: 회차당 3건
  assert.equal(lines({ manuscripts: true }), 41);
  assert.equal(lines({ from: 2 }), 1);
  assert.equal(lines({ to: 1 }), 40);
  assert.equal(search(data, "없는말", { manuscripts: true }), "결과 없음");
});

test("audit: 원고 없는 회차 · 배치 밖 mention · 시점 역행 · 등장 전 인물 · 복선 회수", () => {
  const data = novel();
  applyPatch(
    data,
    {
      upsert: {
        wikiDocs: [
          { id: "d-ken", categoryId: "c-character", title: "켄" },
          { id: "d-e3", categoryId: "c-event", title: "재회" },
        ],
        boardItems: [
          { id: "b-e3", kind: "event", docId: "d-e3", place: { mode: "timed", t: 1 } },
          {
            id: "s-ken",
            kind: "state",
            docId: "d-ken",
            stateType: "appear",
            place: { mode: "timed", t: 1 },
            linkedEventItemId: "b-e3",
          },
        ],
        episodes: [
          { id: "ep-2", title: "이별" },
          { id: "ep-3", title: "재회" },
        ],
        narrativeSections: [
          { id: "sec-2", name: "이별" },
          { id: "sec-3", name: "재회" },
        ],
        narrativeSlots: [
          { id: "sl-f", sectionId: "sec-1", eventDocId: "d-e2", mode: "foreshadow" },
          { id: "sl-2", sectionId: "sec-2", eventDocId: "d-e2" },
          { id: "sl-3", sectionId: "sec-3", eventDocId: "d-e3" },
          { id: "sl-f2", sectionId: "sec-3", eventDocId: "d-e1", mode: "foreshadow" },
        ],
      },
    },
    NOW,
  );
  putManuscript(data, 1, "@[첫 만남]. 레아와 켄이 섰다.", {}, NOW);
  putManuscript(data, 2, "@[이별]이 왔다.", {}, NOW);
  putManuscript(data, 3, "@[이별]을 떠올렸다.", {}, NOW);

  const all = auditRange(data);
  assert.deepEqual(all.errors, []);
  const has = (re) => all.warnings.some((w) => re.test(w));
  assert.ok(has(/^3화: mention한 사건 "이별"/));
  assert.ok(has(/^3화: 작중 시점 1이 2화\(2\)보다 이름/));
  assert.ok(has(/^1화: 켄 등장\(1\) 전/));
  assert.ok(has(/^복선 "첫 만남" \(3화\): 뒤 구간에 다시 배치되지 않음/));
  assert.ok(all.info.some((i) => /제목 언급 없는 배치 사건.*재회/.test(i)));

  assert.ok(auditRange(data, 1, 1).info.some((i) => i === '복선 "이별": 1화 → 2화 회수 예정'));

  data.manuscripts = data.manuscripts.filter((m) => m.episodeId !== "ep-2");
  assert.ok(auditRange(data).warnings.includes("2화: 원고 없음 (3화까지 원고 있음)"));
});

test("context: 서술 배치 · 회차 시작 상태 · 직전 회차 끝", () => {
  const data = novel();
  putManuscript(data, 1, "앞 회차 마지막 문단.", {}, NOW);
  const text = context(data, 1);
  assert.match(text, /\[정상 진행\] 첫 만남/);
  assert.match(text, /회차 시작 상태\*\*: 소속: 마을/);
  putManuscript(data, 2, "둘", { title: "이별" }, NOW);
  assert.match(context(data, 2), /앞 회차 마지막 문단/);
});

test("context: 인물 문서의 미래 회차 서술 · 상태 이력 제외, --full은 전부", () => {
  const data = novel();
  applyPatch(
    data,
    {
      upsert: {
        wikiDocs: [
          {
            id: "d-lea",
            bodyMd: [
              "## 관계",
              "- 카이: 소꿉친구(1화). 30화에 배신하고, 결말에서 화해함",
              "## 부별 변화",
              "- 2부: 50화 각성",
              "## 작가 메모",
              "- 정체는 40화 전까지 숨김. 50화 각성은 복선으로만",
            ].join("\n\n"),
          },
        ],
        boardItems: [
          {
            id: "s-2",
            kind: "state",
            docId: "d-lea",
            place: { mode: "timed", t: 2 },
            linkedEventItemId: "b-e2",
            note: "떠남",
          },
        ],
      },
    },
    NOW,
  );
  const text = context(data, 1);
  assert.match(text, /- 카이: 소꿉친구\(1화\)\.\n/);
  assert.doesNotMatch(text, /30화|결말|50화 각성\n|부별 변화|떠남|\(s-1\)/);
  assert.match(text, /정체는 40화 전까지 숨김\. 50화 각성은 복선으로만/);
  assert.match(text, /이후 서술 2문장 생략/);
  const full = context(data, 1, { full: true });
  assert.match(full, /결말에서 화해함/);
  assert.match(full, /떠남/);
});

test("context: 기록용 ID (회차 · 구간 · 배치 · 문서 · 상태 블록 · 다음 구간)", () => {
  const data = novel();
  applyPatch(data, { upsert: { narrativeSections: [{ id: "sec-2", name: "이별" }] } }, NOW);
  const text = context(data, 1);
  const ids = text.slice(text.indexOf("## 기록용 ID"));
  assert.match(ids, /- 1화 회차: ep-1 "첫 만남"/);
  assert.match(ids, /- 구간 "첫 만남": sec-1/);
  assert.match(ids, /- 배치 1: sl-1 → 사건 첫 만남 d-e1 · 사건 블록 b-e1/);
  assert.match(ids, /- 문서 레아: d-lea/);
  assert.match(ids, /- 상태 블록 레아 \[첫 만남\]: s-1/);
  assert.match(ids, /- 다음 구간 "이별": sec-2/);
});

test("patch bodyEdits: 본문 일부만 바꿈, old 없음 · 중복 · bodyMd 동시 사용은 오류", () => {
  const data = novel();
  applyPatch(
    data,
    { upsert: { wikiDocs: [{ id: "d-lea", bodyMd: "## 작가 메모\n\n- 1화 등장\n- @[첫 만남](d-e1)에서 만남" }] } },
    NOW,
  );
  applyPatch(
    data,
    {
      upsert: {
        wikiDocs: [
          { id: "d-lea", bodyEdits: [{ old: "- 1화 등장", new: "- 1화 등장\n- 2화 떠남" }] },
        ],
      },
    },
    NOW,
  );
  const md = docs(data, ["d-lea"]);
  assert.match(md, /- 1화 등장\n- 2화 떠남\n- @\[첫 만남\]\(d-e1\)에서 만남/);
  const edit = (bodyEdits, extra = {}) =>
    applyPatch(data, { upsert: { wikiDocs: [{ id: "d-lea", bodyEdits, ...extra }] } }, NOW);
  assert.throws(() => edit([{ old: "없는 문장", new: "x" }]), /없음/);
  assert.throws(() => edit([{ old: "화 ", new: "x" }]), /2번 나옴/);
  assert.throws(() => edit([{ old: "1화", new: "x" }], { bodyMd: "x" }), /함께/);
});

test("patch bodyEdits { under, add }: 제목 절 끝 · 본문 끝에 붙임, 없는 제목은 오류", () => {
  const data = novel();
  const edit = (bodyEdits, extra = {}) =>
    applyPatch(data, { upsert: { wikiDocs: [{ id: "d-lea", bodyEdits, ...extra }] } }, NOW);
  edit(undefined, { bodyMd: "## 행적\n\n- 1화 등장\n  - 하위\n\n## 작가 메모\n\n메모 문단" });
  edit([
    { under: "행적", add: "- 2화 떠남" },
    { under: "작가 메모", add: "- 목록 아닌 문단 뒤" },
    { add: "## 원고 세부 (2화)\n\n- @[첫 만남] 회상" },
  ]);
  const md = docs(data, ["d-lea"]);
  assert.match(md, /- 1화 등장\n  - 하위\n- 2화 떠남\n\n## 작가 메모\n\n메모 문단\n\n- 목록 아닌 문단 뒤\n\n## 원고 세부 \(2화\)\n\n- @\[첫 만남\]\(d-e1\) 회상/);
  assert.throws(() => edit([{ under: "없는 제목", add: "- x" }]), /없음 — 있는 제목: 행적 · 작가 메모 · 원고 세부 \(2화\)/);
});

test("check --episode: 장면별 글자 수", () => {
  const data = novel();
  putManuscript(data, 1, "@[첫 만남]이 왔다.\n\n* * *\n\n막간 한 줄", {}, NOW);
  const r = checkEpisode(data, 1);
  assert.ok(r.info.some((l) => l === "장면별 글자 수: 1) 9 · 2) 6"), r.info.join("\n"));
});

test("context: 상태 변화는 등장 인물 절에 한 번만", () => {
  const text = context(novel(), 1);
  assert.doesNotMatch(text, /- 상태 · /);
  assert.equal(text.match(/▲ 등장/g).length, 1);
  assert.match(text, /- \*\*이 회차 변화\*\*: ▲ 등장/);
});

test("overview: 사건 목록 · 문서 id는 --docs, 뒤 구간은 생략", () => {
  const data = novel();
  applyPatch(
    data,
    {
      upsert: {
        narrativeSections: [2, 3, 4, 5, 6, 7].map((i) => ({ id: `sec-${i}`, name: `구간${i}` })),
      },
    },
    NOW,
  );
  const text = overview(data);
  assert.doesNotMatch(text, /\(d-e1\)|\(d-lea\)/);
  assert.match(text, /\(목록 · id: overview --docs\)/);
  assert.match(text, /\n레아\n/);
  assert.match(text, /구간4\(0\)\n… 이후 3개 구간 생략/);
  const docs = overview(data, { allDocs: true });
  assert.match(docs, /- 첫 만남 \(d-e1\)/);
  assert.match(docs, /- 레아 \(d-lea\)/);
  assert.match(overview(data, { allEpisodes: true }), /구간7\(0\)/);
});

test("파일 쓰기: exportedAt 유지 · .bak 남김 · 레코드 1개 = 1줄", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wn-"));
  const file = path.join(dir, "n.whitenoard.json");
  fs.writeFileSync(file, JSON.stringify(novel()));
  const before = JSON.parse(fs.readFileSync(file, "utf8")).exportedAt;
  update(file, (d) => {
    d.exportedAt = "바꾸면 안 됨";
    putManuscript(d, 1, "본문");
  });
  const after = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(after.exportedAt, before);
  assert.equal(after.manuscripts.length, 1);
  assert.ok(fs.existsSync(`${file}.bak`));
  // 앱 fileText와 같은 줄 구성: 최상위 키 1줄씩, 배열 레코드 1줄씩
  const lines = fs.readFileSync(file, "utf8").split("\n");
  const ms = lines.find((l) => l.includes('"episodeId"'));
  assert.ok(ms.startsWith("    {") && JSON.parse(ms.trim().replace(/,$/, "")).body);
  assert.ok(lines.includes('  "images": []'));
  fs.rmSync(dir, { recursive: true });
});

test("voice: 종결 분류 · 호칭", () => {
  assert.equal(classify("모르죠."), "존");
  assert.equal(classify("네."), "존");
  assert.equal(classify("일 잘하네."), "반");
  assert.equal(classify("바로 보내."), "반");
  assert.equal(classify("리뷰 끊으면 니들 책임임"), "명");
  assert.equal(classify("그 태양 길드?"), null);
  assert.equal(classify("……"), null);
  assert.deepEqual(vocatives("선배, 서다인 님 나와요? 날씨 좋네. 아님 말고"), [
    "선배",
    "서다인 님",
  ]);
});

test("voice: 화자 추정 (같은 문단 · 뒤 서술 · 목소리 · 서술자 · 막간 닉네임 · 약한 추정)", () => {
  const data = novel();
  applyPatch(
    data,
    {
      upsert: {
        wikiDocs: [
          {
            id: "d-kim",
            categoryId: "c-character",
            title: "김철수",
            aliases: ["철수냥"],
            setProps: { 말투: "반말" },
          },
        ],
      },
    },
    NOW,
  );
  const md = [
    '"안녕." 김철수가 손을 흔들었다.',
    '"반가워요."',
    "레아는 고개를 숙였다.",
    '"밥은?"',
    "김철수의 목소리가 들렸다.",
    '"먹었어요."',
    "나는 대답하고 돌아섰다.",
    "레아가 문을 열었다.",
    '"누구세요?"',
    "ㄴ 철수냥: 이거 실화임",
    "ㄴ ㅇㅇ: ㄴ ㄹㅇ",
  ].join("\n\n");
  putManuscript(data, 1, md, {}, NOW);
  const ix = indexNovel(data);
  const lines = dialogues(ix, data.manuscripts[0].body, { narrator: "레아" });
  const who = lines.map((d) => `${ix.titleOf(d.speaker) ?? d.speaker}${d.weak ? "?" : ""}`);
  assert.deepEqual(who, ["김철수", "레아", "김철수", "레아", "레아?", "김철수", "ㅇㅇ"]);
  // 말투 속성(반말)과 다른 존댓말 문장은 확인 항목, 약한 추정은 집계 제외
  const report = voiceReport(data, 1, { narrator: "레아" });
  assert.match(report, /약한 추정 1/);
  assert.match(report, /### 김철수 — 말투: 반말\n- 대사 3/);
  // 대사표 기본은 미상 · 약한 추정만, --all은 전체
  assert.match(report, /## 대사표 \(미상 · 약한 추정 1개/);
  assert.doesNotMatch(report, /\[김철수\] /);
  assert.match(report, /\[레아\?\]/);
  assert.match(voiceReport(data, 1, { narrator: "레아", all: true }), /\[김철수\] /);
});

test("--draft 검사는 파일을 바꾸지 않음 (wn.mjs)", async () => {
  const { execFileSync } = await import("node:child_process");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wn-"));
  const file = path.join(dir, "n.whitenoard.json");
  const draft = path.join(dir, "d.md");
  fs.writeFileSync(file, JSON.stringify(novel()));
  fs.writeFileSync(draft, '@[첫 만남]이 시작됐다.\n\n"레아, 왔어?"\n\n레아가 웃었다.');
  const before = fs.readFileSync(file, "utf8");
  const wn = new URL("../wn.mjs", import.meta.url);
  const run = (...args) => {
    try {
      return execFileSync(process.execPath, [wn.pathname.replace(/^\/(\w:)/, "$1"), ...args], {
        encoding: "utf8",
      });
    } catch (e) {
      return e.stdout; // check 오류 = 종료 코드 1
    }
  };
  assert.match(run("check", file, "--episode", "1", "--draft", draft), /초안 검사/);
  assert.match(run("voice", file, "--episode", "1", "--draft", draft), /대사표/);
  assert.equal(fs.readFileSync(file, "utf8"), before);
  assert.ok(!fs.existsSync(`${file}.bak`));
  fs.rmSync(dir, { recursive: true });
});

test("put-manuscript --patch: 한 번에 기록, 새 오류면 둘 다 그대로 (wn.mjs)", async () => {
  const { spawnSync } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wn-"));
  const p = (name) => path.join(dir, name);
  const file = p("n.whitenoard.json");
  fs.writeFileSync(file, JSON.stringify(novel()));
  fs.writeFileSync(p("d.md"), "레아가 웃었다.");
  const put = (patch) => {
    fs.writeFileSync(p("p.json"), JSON.stringify(patch));
    return spawnSync(
      process.execPath,
      [fileURLToPath(new URL("../wn.mjs", import.meta.url)), "put-manuscript", file]
        .concat("--episode", "1", p("d.md"), "--patch", p("p.json")),
      { encoding: "utf8" },
    );
  };
  const before = fs.readFileSync(file, "utf8");
  const bad = put({ upsert: { narrativeSlots: [{ id: "x", sectionId: "없음", eventDocId: "d-e1" }] } });
  assert.notEqual(bad.status, 0);
  assert.equal(fs.readFileSync(file, "utf8"), before);
  const ok = put({ upsert: { memos: [{ id: "m-2", body: "새 메모" }] } });
  assert.equal(ok.status, 0, ok.stderr);
  const data = parse(fs.readFileSync(file, "utf8"));
  assert.equal(data.manuscripts.length, 1);
  assert.ok(data.memos.some((m) => m.id === "m-2"));
  fs.rmSync(dir, { recursive: true });
});

test("parse: schemaVersion 불일치 안내", () => {
  const text = (v) => JSON.stringify({ format: "whitenoard-novel", schemaVersion: v });
  assert.throws(() => parse(text(SCHEMA_VERSION + 1)), /플러그인\)을 업데이트[\s\S]*claude plugin update whitenoard@whitenoard-skills[\s\S]*codex plugin marketplace upgrade/);
  assert.throws(() => parse(text(SCHEMA_VERSION - 1)), /앱에서 파일을 연결해 최신 형식/);
  assert.equal(parse(text(SCHEMA_VERSION)).schemaVersion, SCHEMA_VERSION);
});

test("patch: __proto__ · constructor · prototype 키는 거부 (원형 오염 방지)", () => {
  const data = novel();
  const bad = [
    '{"board":{"__proto__":{"polluted":"yes"}}}',
    '{"novel":{"__proto__":{"polluted":"yes"}}}',
    '{"upsert":{"memos":[{"id":"m-1","__proto__":{"polluted":"yes"}}]}}',
    '{"board":{"constructor":{"prototype":{"polluted":"yes"}}}}',
  ];
  for (const json of bad) assert.throws(() => applyPatch(data, JSON.parse(json), NOW), /쓸 수 없는 키/);
  assert.equal({}.polluted, undefined);
});
