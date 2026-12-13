// Tiptap JSON ↔ 간이 md 변환 · 글자 수 (앱 src/pages/manuscript/manuscript.ts · src/db/wikiDerived.ts 기준)
//
// 간이 md
// - 원고(manuscript): 빈 줄로 나눈 덩어리 = 문단 1개, 덩어리 안 줄바꿈 = hardBreak. 문단 사이에 빈 문단을 넣음
// - 문서(doc): `#`~`######` 제목, `- ` 목록(2칸 들여쓰기 = 하위), `1. ` 번호 목록, `> ` 인용, 그 외 문단
// - 인라인: `**굵게**`, `@[제목](id)` mention (`@[제목]`만 쓰면 resolve로 id를 찾음)

import { BOM } from "./format.mjs";

const MENTION = /@\[([^\]\n]+)\](?:\(([^)\s]+)\))?/g;

// ── Tiptap → 문자열 ──

// mention 표시: ids = `@[제목](id)`(다시 넣을 수 있는 형태), 아니면 제목만
function inlineMd(nodes = [], opt = {}) {
  return nodes
    .map((n) => {
      if (n.type === "text") {
        const t = n.text ?? "";
        return opt.marks !== false && n.marks?.some((m) => m.type === "bold") ? `**${t}**` : t;
      }
      if (n.type === "hardBreak") return "\n";
      if (n.type === "mention") {
        const id = n.attrs?.id;
        const label = (id && opt.titleOf?.(id)) ?? n.attrs?.label ?? "";
        return opt.ids && id ? `@[${label}](${id})` : label;
      }
      return n.content ? inlineMd(n.content, opt) : "";
    })
    .join("");
}

// 원고 → md: 빈 문단은 버리고 문단 사이 빈 줄 1개
export function manuscriptToMd(body, opt = {}) {
  return paragraphNodes(body)
    .map((p) => inlineMd(p.content, opt))
    .filter((t) => t.trim())
    .join("\n\n");
}

// 문서 본문 → md (빈 문단 버림)
export function docToMd(body, opt = {}) {
  const out = [];
  const block = (n, indent = "") => {
    switch (n.type) {
      case "heading":
        out.push(
          `${"#".repeat(Math.min(6, (n.attrs?.level ?? 2) + (opt.shift ?? 0)))} ${inlineMd(n.content, opt)}`,
        );
        break;
      case "paragraph": {
        const t = inlineMd(n.content, opt);
        if (t.trim()) out.push(indent + t);
        break;
      }
      case "bulletList":
      case "orderedList":
        (n.content ?? []).forEach((li, i) => {
          const mark = n.type === "bulletList" ? "- " : `${i + 1}. `;
          (li.content ?? []).forEach((c, j) => {
            if (c.type === "paragraph") {
              const t = inlineMd(c.content, opt);
              out.push(`${indent}${j === 0 ? mark : "  "}${t}`);
            } else block(c, indent + "  ");
          });
        });
        break;
      case "blockquote":
        for (const c of n.content ?? []) out.push(`> ${inlineMd(c.content, opt)}`);
        break;
      default:
        (n.content ?? []).forEach((c) => block(c, indent));
    }
  };
  if (body) (body.content ?? []).forEach((n) => block(n));
  // 목록 · 인용 줄끼리는 붙이고, 그 외 블록 사이에는 빈 줄
  const kind = (l) => (/^> /.test(l) ? "quote" : /^\s*(- |\d+\. |  )/.test(l) ? "list" : null);
  return out.reduce((acc, line, i) => {
    if (i === 0) return line;
    const k = kind(line);
    const sep = k && k === kind(out[i - 1]) ? "\n" : "\n\n";
    return acc + sep + line;
  }, "");
}

// 글자를 담는 블록(문단 · 제목) 노드 목록
function paragraphNodes(body) {
  const out = [];
  const walk = (n) => {
    if (n.type === "paragraph" || n.type === "heading") out.push(n);
    else n.content?.forEach(walk);
  };
  if (body) walk(body);
  return out;
}

// 앱 paragraphs()와 같음: 문단별 글자, hardBreak = \n, mention = 현재 제목 또는 label
export const paragraphs = (body, titleOf) =>
  paragraphNodes(body).map((p) => inlineMd(p.content, { titleOf, marks: false }));

// 앱 charCount()와 같음: 공백 포함(줄바꿈 제외) / 공백 제외
export function charCount(body) {
  if (!body) return { withSpaces: 0, noSpaces: 0 };
  const text = paragraphNodes(body)
    .map((p) => plainInline(p.content))
    .join("");
  const len = (s) => [...s].length;
  return { withSpaces: len(text.replace(/[\r\n]/g, "")), noSpaces: len(text.replace(/\s/g, "")) };
}

const plainInline = (nodes = []) =>
  nodes
    .map((n) =>
      n.type === "text"
        ? (n.text ?? "")
        : n.type === "hardBreak"
          ? "\n"
          : n.type === "mention"
            ? (n.attrs?.label ?? "")
            : "",
    )
    .join("");

// 본문의 mention id (등장순, 중복 제거)
export function mentionIds(body) {
  const ids = [];
  const walk = (n) => {
    if (n.type === "mention" && n.attrs?.id && !ids.includes(n.attrs.id)) ids.push(n.attrs.id);
    n.content?.forEach(walk);
  };
  if (body) walk(body);
  return ids;
}

// 모든 mention 노드 (id · label)
export function mentionNodes(body) {
  const out = [];
  const walk = (n) => {
    if (n.type === "mention") out.push(n.attrs ?? {});
    n.content?.forEach(walk);
  };
  if (body) walk(body);
  return out;
}

// ── 문자열 → Tiptap ──

// mention 해석: ctx.resolve(제목) → id. 기존 본문에 같은 id mention이 있으면 그 속성을 그대로 씀
// (앱 병합이 문단을 비교하므로 바꾸지 않은 문단이 바뀐 것으로 보이지 않게)
function makeCtx(resolve, prevBody) {
  const prev = new Map(mentionNodes(prevBody).map((a) => [a.id, a]));
  return {
    resolve,
    attrs: (id, label) => {
      const old = prev.get(id);
      // 새 mention은 앱(Tiptap Mention)이 만드는 형식과 같게
      return old ? { ...old, label } : { id, label, mentionSuggestionChar: "@" };
    },
  };
}

// 인라인: **굵게** · @[제목](id). 제목만 있으면 ctx.resolve로 id를 찾음 (없으면 오류)
function parseInline(text, ctx) {
  const nodes = [];
  const pushText = (s, bold) => {
    if (!s) return;
    s.split("\n").forEach((part, i) => {
      if (i > 0) nodes.push({ type: "hardBreak" });
      if (part)
        nodes.push({ type: "text", text: part, ...(bold && { marks: [{ type: "bold" }] }) });
    });
  };
  const plain = (s, bold) => {
    let last = 0;
    for (const m of s.matchAll(MENTION)) {
      pushText(s.slice(last, m.index), bold);
      const label = m[1].trim();
      const id = m[2] ?? ctx.resolve?.(label);
      if (!id)
        throw new Error(`mention 대상 없음: @[${label}] — @[제목](id) 형식으로 id를 적어 주세요`);
      nodes.push({ type: "mention", attrs: ctx.attrs(id, label) });
      last = m.index + m[0].length;
    }
    pushText(s.slice(last), bold);
  };
  const parts = text.split(/\*\*/);
  // 짝이 안 맞는 ** 는 글자 그대로
  if (parts.length % 2 === 0) plain(text, false);
  else parts.forEach((p, i) => plain(p, i % 2 === 1));
  return nodes;
}

const para = (text, ctx) => {
  const content = parseInline(text, ctx);
  return content.length ? { type: "paragraph", content } : { type: "paragraph" };
};

// 앞쪽 HTML 주석 줄(`<!-- … -->`, 출력 머리줄) 제거 · 줄바꿈 통일
const clean = (md) =>
  md
    .replace(BOM, "")
    .replace(/\r\n?/g, "\n")
    .replace(/^(\s*<!--[\s\S]*?-->\s*\n)+/, "");

// 원고 md → Tiptap: 빈 줄로 나눈 덩어리 = 문단, 문단 사이 빈 문단
export function mdToManuscript(md, resolve, prevBody) {
  const ctx = makeCtx(resolve, prevBody);
  const chunks = clean(md)
    .split(/\n\s*\n/)
    .map((c) => c.replace(/^\n+|\n+$/g, ""))
    .filter((c) => c.trim());
  const content = [];
  chunks.forEach((c, i) => {
    if (i > 0) content.push({ type: "paragraph" });
    content.push(para(c, ctx));
  });
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

// 문서 md → Tiptap
export function mdToDoc(md, resolve, prevBody) {
  const ctx = makeCtx(resolve, prevBody);
  const lines = clean(md).split("\n");
  const content = [];
  let i = 0;
  const LIST = /^(\s*)(- |\* |\d+\. )(.*)$/;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      content.push({
        type: "heading",
        attrs: { level: h[1].length },
        content: parseInline(h[2], ctx),
      });
      i++;
      continue;
    }
    if (/^>\s?/.test(line)) {
      const inner = [];
      while (i < lines.length && /^>\s?/.test(lines[i]))
        inner.push(lines[i++].replace(/^>\s?/, ""));
      content.push({
        type: "blockquote",
        content: inner.filter((l) => l.trim()).map((l) => para(l, ctx)),
      });
      continue;
    }
    if (LIST.test(line) && line.trim() !== "* * *") {
      const items = [];
      while (i < lines.length && LIST.test(lines[i]) && lines[i].trim() !== "* * *") {
        const m = LIST.exec(lines[i++]);
        items.push({ depth: Math.floor(m[1].length / 2), ordered: /\d/.test(m[2]), text: m[3] });
      }
      content.push(...buildLists(items, ctx));
      continue;
    }
    const buf = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,6})\s|^>/.test(lines[i]) &&
      !(LIST.test(lines[i]) && lines[i].trim() !== "* * *")
    )
      buf.push(lines[i++]);
    content.push(para(buf.join("\n"), ctx));
  }
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

// 들여쓰기 깊이로 중첩 목록 구성
function buildLists(items, ctx) {
  const out = [];
  let idx = 0;
  const build = (depth) => {
    const lists = [];
    while (idx < items.length && items[idx].depth >= depth) {
      const it = items[idx];
      if (it.depth > depth) {
        // 부모 없이 깊어진 줄은 현재 깊이로 취급
        it.depth = depth;
      }
      const type = it.ordered ? "orderedList" : "bulletList";
      let list = lists[lists.length - 1];
      if (!list || list.type !== type) {
        list = { type, content: [] };
        lists.push(list);
      }
      idx++;
      const li = { type: "listItem", content: [para(it.text, ctx)] };
      if (idx < items.length && items[idx].depth > depth) li.content.push(...build(depth + 1));
      list.content.push(li);
    }
    return lists;
  };
  while (idx < items.length) out.push(...build(items[idx].depth));
  return out;
}
