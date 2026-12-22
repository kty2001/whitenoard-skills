// 읽기 명령 출력 (md). 원본 JSON 대신 이 출력만 컨텍스트에 올림
import { checkNovel, rangeFromMemos } from "./check.mjs";
import { MODE_LABEL, episodeTicks, indexNovel, stateText } from "./state.mjs";
import { charCount, docToMd, manuscriptToMd } from "./tiptap.mjs";

const fmt = (n) => n.toLocaleString("ko-KR");
const kv = (obj) =>
  Object.entries(obj)
    .map(([k, v]) => `${k}: ${v}`)
    .join(" · ");

// 기본: 사건 목록은 개수만, 다른 분류는 제목만(id 없음), 회차 · 구간은 원고 회차 + 3까지
// allDocs(--docs): 분류별 전체 문서 + id · allEpisodes(--all): 회차 · 구간 전체
export function overview(data, { allEpisodes = false, allDocs = false } = {}) {
  const ix = indexNovel(data);
  const out = [];
  const n = data.novel;
  out.push(`# ${n.title}${n.genre ? ` (${n.genre})` : ""}`);
  out.push(`schemaVersion ${data.schemaVersion} · exportedAt ${data.exportedAt}`);
  if (n.synopsis) out.push("", n.synopsis);
  if (n.synopsisBody) out.push("", docToMd(n.synopsisBody, { titleOf: ix.titleOf }));

  out.push("", "## 메모");
  const memos = [...data.memos].sort((a, b) => Number(b.pinned) - Number(a.pinned));
  for (const m of memos) out.push(`### ${m.pinned ? "📌 " : ""}(${m.id})`, m.body);

  out.push("", "## 스토리라인");
  out.push(
    [...data.storyLines]
      .sort((a, b) => a.order - b.order)
      .map((l) => `${l.name} (${l.id})`)
      .join(" · "),
  );

  out.push("", "## 사전");
  const cats = [...data.wikiCategories].sort((a, b) => a.order - b.order);
  const lineName = (id) => data.storyLines.find((l) => l.id === id)?.name;
  for (const c of cats) {
    const docs = data.wikiDocs.filter((d) => d.categoryId === c.id);
    const meta = [
      c.system && `system ${c.system}`,
      c.templateProps.length && `속성 ${c.templateProps.join("·")}`,
    ]
      .filter(Boolean)
      .join(" · ");
    out.push(
      `### ${ix.categoryPath(c.id)} (${c.id})${meta ? ` — ${meta}` : ""} · ${docs.length}개`,
    );
    const isEvent = ix.family(c.id) === "event";
    if (!allDocs) {
      if (isEvent) out.push("(목록 · id: overview --docs)");
      else if (docs.length)
        out.push(
          docs
            .map((d) => `${d.title}${d.aliases.length ? `(${d.aliases.join("·")})` : ""}`)
            .join(" · "),
        );
      continue;
    }
    const rows = isEvent
      ? docs
          .map((d) => ({ d, b: ix.eventBlock(d.id) }))
          .sort((a, b) => (a.b?.place?.t ?? Infinity) - (b.b?.place?.t ?? Infinity))
      : docs.map((d) => ({ d }));
    for (const { d, b } of rows) {
      const extra = [
        d.aliases.length && `별칭 ${d.aliases.join("·")}`,
        isEvent && ix.placeText(b?.place),
        d.lineId && lineName(d.lineId),
      ]
        .filter(Boolean)
        .join(" · ");
      out.push(`- ${d.title} (${d.id})${extra ? ` — ${extra}` : ""}`);
    }
  }

  out.push("", `## 회차 (${data.episodes.length}개, 원고 ${data.manuscripts.length}개)`);
  const range = rangeFromMemos(data);
  if (range) out.push(`분량 범위(메모): 공백 포함 ${fmt(range[0])}~${fmt(range[1])}자`);
  const written = new Set(data.manuscripts.map((m) => m.episodeId));
  const lastWritten = Math.max(
    0,
    ...ix.episodes.filter((e) => written.has(e.id)).map((e) => e.number),
  );
  for (const e of ix.episodes) {
    const ms = ix.manuscriptOf(e.id);
    if (!allEpisodes && !ms && e.number > lastWritten + 3) continue;
    out.push(
      `- ${e.number}화 ${e.title ?? "(제목 없음)"}${ms ? ` — ${fmt(charCount(ms.body).withSpaces)}자` : ""}`,
    );
  }
  const hidden = ix.episodes.filter(
    (e) => !ix.manuscriptOf(e.id) && e.number > lastWritten + 3,
  ).length;
  if (!allEpisodes && hidden) out.push(`- … 이후 ${hidden}개 회차 생략 (--all 로 전체)`);

  // 구간: 보이는 회차(원고 회차 + 3)에 맞는 구간까지 + 3개
  const shownOrders = ix.episodes
    .filter((e) => e.number <= lastWritten + 3)
    .map((e) => ix.sectionOfEpisode(e)?.order)
    .filter((o) => o !== undefined);
  const lastOrder = allEpisodes ? Infinity : Math.max(-1, ...shownOrders) + 3;
  const shownSecs = ix.sections.filter((s) => s.order <= lastOrder);
  out.push("", `## 서술 구간 (${ix.sections.length}개)`);
  out.push(
    shownSecs
      .map((s) => `${s.order}:${ix.sectionName(s)}(${ix.sectionSlots(s.id).length})`)
      .join(" · "),
  );
  const hiddenSecs = ix.sections.length - shownSecs.length;
  if (hiddenSecs) out.push(`… 이후 ${hiddenSecs}개 구간 생략 (--all 로 전체)`);

  const labels = Object.entries(data.board.timeScale?.tickLabels ?? {}).sort((a, b) => a[0] - b[0]);
  if (labels.length) out.push("", "## 시간 눈금", labels.map(([t, l]) => `${t}=${l}`).join(" · "));

  const c = checkNovel(data);
  out.push("", `## 검사: 오류 ${c.errors.length} · 경고 ${c.warnings.length} (자세히: check)`);
  return out.join("\n");
}

// until화 이후 서술(가장 큰 "N화"가 until 초과, 결말 · 에필로그)을 줄마다 그 문장부터 끝까지 빼고,
// 문장이 다 빠진 줄 · 내용이 다 빠진 소제목도 뺌.
// 작가 메모 · 정합성 주의 소제목 아래와 "N화 전까지 · 안에" 같은 제약 문장은 그대로 둠
const FUTURE_WORD = /결말|에필로그/;
const KEEP_HEADING = /작가 메모|정합성/;
const LIMIT = /\d+화\s*(전|까지|안에|이전)/;
function dropFuture(md, until) {
  const isFuture = (s) =>
    !LIMIT.test(s) &&
    (FUTURE_WORD.test(s) ||
      Math.max(0, ...[...s.matchAll(/(\d+)화/g)].map((m) => Number(m[1]))) > until);
  let dropped = 0;
  let keepAll = false;
  const kept = [];
  for (const line of md.split("\n")) {
    if (/^#+ /.test(line)) keepAll = KEEP_HEADING.test(line);
    const [, mark, rest] = line.match(/^(\s*(?:[-*] |\d+\. |> )?)(.*)$/);
    const sentences = rest.split(/(?<=\.)\s+/);
    const cut = /^#+ /.test(line) || keepAll ? -1 : sentences.findIndex(isFuture);
    if (cut < 0) {
      kept.push(line);
      continue;
    }
    dropped += sentences.length - cut;
    if (cut > 0) kept.push(mark + sentences.slice(0, cut).join(" "));
  }
  // 소제목 아래(다음 소제목 전까지)에 빈 줄만 남으면 소제목도 뺌
  const out = kept.filter((line, i) => {
    if (!/^#+ /.test(line)) return true;
    for (let j = i + 1; j < kept.length && !/^#+ /.test(kept[j]); j++)
      if (kept[j].trim()) return true;
    return false;
  });
  return {
    md: out
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
    dropped,
  };
}

// 문서 한 개: 속성 · 본문(md, mention id 포함) · 보드 · 서술 위치
// until(회차) · tEnd(눈금): 본문의 until화 이후 서술과 tEnd 뒤 상태 이력을 뺌 (context용)
// skipStates: 상태 이력에서 뺄 블록 id (notes에 이미 보인 것)
export function docText(
  ix,
  doc,
  { ids = true, at, shift = 0, notes = [], until, tEnd, skipStates } = {},
) {
  const out = [];
  const fam = ix.docFamily(doc.id);
  out.push(`## ${doc.title} (${doc.id}) — ${ix.categoryPath(doc.categoryId)}`);
  const meta = [
    doc.aliases.length && `별칭: ${doc.aliases.join(", ")}`,
    doc.tags.length && `태그: ${doc.tags.join(", ")}`,
    doc.lineId &&
      `라인: ${ix.data.storyLines.find((l) => l.id === doc.lineId)?.name ?? doc.lineId}`,
  ].filter(Boolean);
  if (meta.length) out.push(meta.join(" · "));
  // 시점 상태를 보일 때는 속성 목록 대신 그 상태(속성 + 누적 변화)만
  const showAt = at !== undefined && fam === "character";
  if (doc.props.length && !showAt)
    out.push(
      doc.props
        .map((p) => `- ${p.key}: ${ix.propText(p)}${p.docId && ids ? ` (${p.docId})` : ""}`)
        .join("\n"),
    );
  if (showAt) out.push(`- **회차 시작 상태**: ${kv(ix.stateAt(doc.id, at.t, at))}`);
  out.push(...notes);
  let body = docToMd(doc.body, { ids, titleOf: ix.titleOf, shift });
  if (until !== undefined) {
    const r = dropFuture(body, until);
    body = r.md;
    if (r.dropped) out.push(`(${until}화 이후 서술 ${r.dropped}문장 생략 — 전체: doc 또는 --full)`);
  }
  if (body) out.push("", body);

  if (fam === "event") {
    const b = ix.eventBlock(doc.id);
    out.push("", `시점: ${ix.placeText(b?.place)}${b ? ` · 블록 ${b.id}` : ""}`);
    for (const s of ix.linkedStates(doc.id))
      out.push(`- ${ix.titleOf(s.docId)}: ${stateText(s)} (${s.id})`);
    const pl = ix.placements(doc.id);
    if (pl.length)
      out.push(
        `서술: ${pl.map(({ slot, section }) => `${ix.sectionName(section)}[${MODE_LABEL[slot.mode]}]`).join(", ")}`,
      );
  }
  if (fam === "character") {
    const hist = ix
      .stateHistory(doc.id)
      .filter(
        (s) => tEnd === undefined || (s.place?.mode === "timed" && Math.round(s.place.t) <= tEnd),
      )
      .filter((s) => !skipStates?.has(s.id));
    if (hist.length) {
      out.push(
        "",
        tEnd === undefined
          ? "상태 이력:"
          : skipStates?.size
            ? "상태 이력 (이 회차 전까지):"
            : "상태 이력 (이 회차까지):",
      );
      for (const s of hist) {
        const ev = s.linkedEventItemId && ix.items.get(s.linkedEventItemId);
        out.push(
          `- ${ix.placeText(s.place)} ${stateText(s)}${ev ? ` [${ix.titleOf(ev.docId)}]` : ""}${ids || until === undefined ? ` (${s.id})` : ""}`,
        );
      }
    }
  }
  return out.join("\n");
}

export function docs(data, keys) {
  const ix = indexNovel(data);
  return keys
    .map((k) => {
      const found =
        ix.docs.get(k) ?? data.wikiDocs.find((d) => d.title === k || d.aliases.includes(k));
      return found ? docText(ix, found) : `## ${k}: 문서 없음 (search로 찾기)`;
    })
    .join("\n\n---\n\n");
}

function pickEpisode(ix, number) {
  const eps = ix.episodeByNumber(number);
  return eps.find((e) => ix.manuscriptOf(e.id)) ?? eps[0];
}

// 원고 md (mention = @[제목](id), 다시 넣을 수 있는 형태). 머리줄은 HTML 주석
export function manuscript(data, number, { tail, head } = {}) {
  const ix = indexNovel(data);
  const ep = pickEpisode(ix, number);
  if (!ep) throw new Error(`${number}화 없음`);
  const ms = ix.manuscriptOf(ep.id);
  if (!ms) return `<!-- ${number}화 ${ep.title ?? ""} · 원고 없음 -->`;
  let parts = manuscriptToMd(ms.body, { ids: true, titleOf: ix.titleOf }).split("\n\n");
  const total = parts.length;
  if (head) parts = parts.slice(0, head);
  if (tail) parts = parts.slice(-tail);
  const c = charCount(ms.body);
  const partial = parts.length < total ? ` · 문단 ${parts.length}/${total} (일부)` : "";
  return `<!-- ${number}화 ${ep.title ?? ""} · 공백 포함 ${fmt(c.withSpaces)}자${partial} -->\n\n${parts.join("\n\n")}`;
}

// 회차 집필 컨텍스트
// full이 아니면 인물 문서에서 N화 이후 서술 · 상태 이력을 뺌 (사건 문서는 복선 대상이 필요해 그대로)
export function context(data, number, { tail = 8, extra = [], full = false } = {}) {
  const ix = indexNovel(data);
  const ep = pickEpisode(ix, number);
  const out = [];
  out.push(
    `# ${number}화 ${ep ? (ep.title ?? "(제목 없음)") : "(회차 없음 — put-manuscript --title로 만듦)"} 집필 컨텍스트`,
  );
  const range = rangeFromMemos(data);
  if (range)
    out.push(`분량: 공백 포함 ${fmt(range[0])}~${fmt(range[1])}자 (회차 형식은 overview 메모)`);

  const section = ep && ix.sectionOfEpisode(ep);
  const slots = section ? ix.sectionSlots(section.id) : [];
  if (!section) {
    // 후보: 직전 회차 구간의 다음 구간
    const prevSec = ix.sectionOfEpisode(pickEpisode(ix, number - 1));
    const cand = prevSec && ix.sections.find((s) => s.order === prevSec.order + 1);
    out.push(
      "",
      `⚠ 회차 제목과 같은 이름의 서술 구간 없음${cand ? ` — 후보: 직전 회차 다음 구간 "${ix.sectionName(cand)}"` : ""}. 회차 제목 · 서술 배치를 사용자에게 확인`,
    );
  }

  const { start, end } = episodeTicks(ix, slots);
  if (start !== undefined)
    out.push(`작중 시점: ${ix.tickText(start)}${end !== start ? ` ~ ${ix.tickText(end)}` : ""}`);

  if (section) {
    out.push("", `## 서술 배치 — 구간 "${ix.sectionName(section)}" (순서대로 모두 다룸)`);
    slots.forEach((s, i) => {
      const doc = ix.docs.get(s.eventDocId);
      out.push(
        "",
        `### ${i + 1}. [${MODE_LABEL[s.mode]}] ${doc?.title ?? s.eventDocId} (${s.eventDocId}) — ${ix.placeText(ix.eventBlock(s.eventDocId)?.place)}`,
      );
      if (s.note) out.push(`연출 지시: ${s.note}`);
      if (s.mode === "foreshadow") out.push("(복선: 결과는 드러내지 않고 암시만)");
      if (doc) {
        const body = docToMd(doc.body, { titleOf: ix.titleOf, shift: 2 });
        if (doc.props.length)
          out.push(doc.props.map((p) => `- ${p.key}: ${ix.propText(p)}`).join("\n"));
        if (body) out.push(body);
        // 연결된 상태 블록은 아래 등장 인물의 "이 회차 변화"에 나옴
      }
    });
  }

  // 등장 캐릭터: 배치 사건에 연결된 상태 블록의 캐릭터 + --with
  const chars = [];
  for (const s of slots)
    for (const st of ix.linkedStates(s.eventDocId))
      if (!chars.includes(st.docId)) chars.push(st.docId);
  for (const k of extra) {
    const d = ix.docs.get(k) ?? data.wikiDocs.find((x) => x.title === k || x.aliases.includes(k));
    if (d && !chars.includes(d.id)) chars.push(d.id);
  }
  if (chars.length) {
    out.push("", "## 등장 인물 · 문서");
    for (const id of chars) {
      const d = ix.docs.get(id);
      const inEp = slots.flatMap((s) =>
        ix.linkedStates(s.eventDocId).filter((st) => st.docId === id),
      );
      const evTitle = (st) => {
        const ev = st.linkedEventItemId && ix.items.get(st.linkedEventItemId);
        return ev ? ` [${ix.titleOf(ev.docId)}]` : "";
      };
      out.push("");
      out.push(
        docText(ix, d, {
          ids: false,
          shift: 2,
          at: start !== undefined ? { t: start, strict: true } : undefined,
          notes: inEp.length
            ? [`- **이 회차 변화**: ${inEp.map((st) => stateText(st) + evTitle(st)).join(" / ")}`]
            : [],
          skipStates: new Set(inEp.map((st) => st.id)),
          ...(full ? {} : { until: number, tEnd: end }),
        }).replace(/^## /, "### "),
      );
    }
  }

  const prev = pickEpisode(ix, number - 1);
  const prevMs = prev && ix.manuscriptOf(prev.id);
  if (prevMs) {
    const parts = manuscriptToMd(prevMs.body, { titleOf: ix.titleOf }).split("\n\n");
    out.push(
      "",
      `## 직전 회차 끝 — ${prev.number}화 ${prev.title ?? ""} (마지막 ${Math.min(tail, parts.length)}문단)`,
      parts.slice(-tail).join("\n\n"),
    );
  }
  const next = pickEpisode(ix, number + 1);
  if (next) {
    const ns = ix.sectionOfEpisode(next);
    const titles = ns ? ix.sectionSlots(ns.id).map((s) => ix.titleOf(s.eventDocId)) : [];
    out.push(
      "",
      `## 다음 회차 (앞당기지 말 것) — ${next.number}화 ${next.title ?? ""}${titles.length ? `: ${titles.join(", ")}` : ""}`,
    );
  }

  // patch에 쓸 id — 스크립트 소스를 뒤지지 않게
  const nextSec =
    (section && ix.sections.find((s) => s.order === section.order + 1)) ??
    (!section && ix.sections.find((s) => s.order === (ix.sectionOfEpisode(prev)?.order ?? -9) + 1));
  const epLine = (e) => e && `- ${e.number}화 회차: ${e.id}${e.title ? ` "${e.title}"` : " (제목 없음)"}`;
  const ids = [
    epLine(ep),
    section && `- 구간 "${ix.sectionName(section)}": ${section.id} (order ${section.order})`,
    ...slots.map(
      (s, i) =>
        `- 배치 ${i + 1}: ${s.id} → 사건 ${ix.titleOf(s.eventDocId) ?? "?"} ${s.eventDocId} · 사건 블록 ${ix.eventBlock(s.eventDocId)?.id ?? "없음"}`,
    ),
    ...chars.map((id) => `- 문서 ${ix.titleOf(id)}: ${id}`),
    ...slots.flatMap((s) =>
      ix
        .linkedStates(s.eventDocId)
        .map((st) => `- 상태 블록 ${ix.titleOf(st.docId)} [${ix.titleOf(s.eventDocId)}]: ${st.id}`),
    ),
    epLine(next),
    nextSec &&
      `- ${section ? "다음 구간" : "후보 구간(직전 회차 다음)"} "${ix.sectionName(nextSec)}": ${nextSec.id} (order ${nextSec.order})`,
  ].filter(Boolean);
  if (ids.length) out.push("", "## 기록용 ID (patch용)", ...ids);
  return out.join("\n");
}

// 제목 · 별칭 · 문서 본문 · 원고 검색
// manuscripts(또는 from · to 지정): 원고만, 개수 제한 없이 (앞 회차 사실 확인용)
export function search(data, query, { limit = 30, manuscripts = false, from: lo, to: hi } = {}) {
  const ix = indexNovel(data);
  const only = manuscripts || lo !== undefined || hi !== undefined;
  const q = query.toLowerCase();
  const out = [];
  const snippet = (text) => {
    const i = text.toLowerCase().indexOf(q);
    if (i < 0) return null;
    const s = Math.max(0, i - 40);
    return `${s > 0 ? "…" : ""}${text.slice(s, i + q.length + 40).replace(/\n/g, " ")}${i + q.length + 40 < text.length ? "…" : ""}`;
  };
  for (const d of only ? [] : data.wikiDocs) {
    const hitTitle =
      d.title.toLowerCase().includes(q) || d.aliases.some((a) => a.toLowerCase().includes(q));
    const props = d.props.map((p) => `${p.key}: ${ix.propText(p)}`).join("\n");
    const sn = snippet(props) ?? snippet(docToMd(d.body, { titleOf: ix.titleOf }));
    if (hitTitle || sn) out.push(`- [사전] ${d.title} (${d.id})${sn ? `: ${sn}` : ""}`);
  }
  for (const e of ix.episodes) {
    const ms = ix.manuscriptOf(e.id);
    if (!ms || e.number < (lo ?? 1) || e.number > (hi ?? Infinity)) continue;
    const text = manuscriptToMd(ms.body, { titleOf: ix.titleOf });
    let from = 0;
    let n = 0;
    const lower = text.toLowerCase();
    while ((from = lower.indexOf(q, from)) >= 0 && (only || n < 3)) {
      out.push(
        `- [원고 ${e.number}화] ${snippet(text.slice(Math.max(0, from - 40), from + q.length + 40))}`,
      );
      from += q.length;
      n++;
    }
  }
  if (only) return out.join("\n") || "결과 없음";
  for (const m of data.memos) {
    const sn = snippet(m.body);
    if (sn) out.push(`- [메모] ${sn}`);
  }
  const more = out.length > limit ? `\n… ${out.length - limit}건 더` : "";
  return (out.slice(0, limit).join("\n") || "결과 없음") + more;
}
