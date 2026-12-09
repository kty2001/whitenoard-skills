// 소설 데이터 색인 · 계산 (앱 stateCalc.ts · boardLinks.ts · narrative.ts · categories.ts 기준)

const order = (p) => (p?.mode === "timed" ? p.t : Infinity);
// 시점순: 눈금 → 세로 위치 → z, 미정은 뒤
export const byPlace = (a, b) =>
  order(a.place) - order(b.place) || (a.place?.y ?? 0) - (b.place?.y ?? 0) || a.z - b.z;

export function indexNovel(data) {
  const byId = (list) => new Map(list.map((r) => [r.id, r]));
  const docs = byId(data.wikiDocs);
  const cats = byId(data.wikiCategories);
  const items = byId(data.boardItems);
  const scale = data.board?.timeScale ?? { tickLabels: {} };

  // 최상위 분류의 system ("character" · "event" · undefined)
  const family = (catId) => {
    let c = cats.get(catId);
    const seen = new Set();
    while (c?.parentId && cats.has(c.parentId) && !seen.has(c.id)) {
      seen.add(c.id);
      c = cats.get(c.parentId);
    }
    return c?.system;
  };
  const docFamily = (docId) => family(docs.get(docId)?.categoryId);
  const categoryPath = (catId) => {
    const path = [];
    for (let c = cats.get(catId); c && !path.includes(c); c = cats.get(c.parentId)) path.unshift(c);
    return path.map((c) => c.name).join(" > ");
  };

  const events = data.boardItems.filter((i) => i.kind === "event");
  const states = data.boardItems.filter((i) => i.kind === "state");
  const eventBlock = (docId) => events.find((i) => i.docId === docId);
  const stateHistory = (docId) => states.filter((s) => s.docId === docId).sort(byPlace);

  const tickText = (t) => scale.tickLabels?.[t] || String(t);
  const placeText = (place) => {
    if (!place) return "보드 없음";
    if (place.mode === "undated") return "미정";
    if (place.mode !== "timed") return "자유 배치";
    const start = tickText(place.t);
    return place.tEnd !== undefined && place.tEnd !== place.t
      ? `${start} ~ ${tickText(place.tEnd)}`
      : start;
  };

  const propText = (p) => (p.docId ? (docs.get(p.docId)?.title ?? p.value) : p.value);
  const titleOf = (id) => docs.get(id)?.title;

  // 시점 t까지의 누적 상태: 문서 속성 위에 시점 ≤ t(strict면 < t) 상태 블록 changes를 순서대로 덮어씀
  const stateAt = (docId, t, { strict = false, excludeId } = {}) => {
    const out = {};
    for (const p of docs.get(docId)?.props ?? []) if (p.value) out[p.key] = propText(p);
    const r = Math.round(t);
    const blocks = states
      .filter(
        (s) =>
          s.docId === docId &&
          s.id !== excludeId &&
          s.place?.mode === "timed" &&
          (strict ? Math.round(s.place.t) < r : Math.round(s.place.t) <= r),
      )
      .sort(byPlace);
    for (const s of blocks) for (const c of s.changes ?? []) out[c.key] = c.to;
    return out;
  };

  // 사건 블록에 연결된 상태 블록 (시점순)
  const linkedStates = (eventDocId) => {
    const ev = eventBlock(eventDocId);
    return ev ? states.filter((s) => s.linkedEventItemId === ev.id).sort(byPlace) : [];
  };

  const episodes = [...data.episodes].sort((a, b) => a.number - b.number);
  const manuscriptOf = (episodeId) => data.manuscripts.find((m) => m.episodeId === episodeId);
  const episodeByNumber = (n) => episodes.filter((e) => e.number === n);

  const sections = [...data.narrativeSections].sort((a, b) => a.order - b.order);
  const sectionSlots = (sectionId) =>
    data.narrativeSlots.filter((s) => s.sectionId === sectionId).sort((a, b) => a.order - b.order);
  const sectionName = (s) => s.name || `구간 ${s.order + 1}`;
  // 회차 = 회차 제목과 같은 이름의 구간
  const sectionOfEpisode = (ep) => sections.find((s) => ep?.title && s.name === ep.title);
  const placements = (docId) =>
    sections.flatMap((sec) =>
      sectionSlots(sec.id)
        .filter((s) => s.eventDocId === docId)
        .map((slot) => ({ slot, section: sec })),
    );

  return {
    data,
    docs,
    cats,
    items,
    family,
    docFamily,
    categoryPath,
    events,
    states,
    eventBlock,
    stateHistory,
    tickText,
    placeText,
    propText,
    titleOf,
    stateAt,
    linkedStates,
    episodes,
    manuscriptOf,
    episodeByNumber,
    sections,
    sectionSlots,
    sectionName,
    sectionOfEpisode,
    placements,
  };
}

// 회차 기준 시점: 정상 진행 배치 사건의 눈금 (없으면 전체 배치). start = 가장 이른 눈금, end = 가장 늦은 눈금
export function episodeTicks(ix, slots) {
  const ticks = (mode) =>
    slots
      .filter((s) => !mode || s.mode === mode)
      .map((s) => ix.eventBlock(s.eventDocId)?.place)
      .filter((p) => p?.mode === "timed")
      .map((p) => Math.round(p.t));
  const base = ticks("linear").length ? ticks("linear") : ticks();
  return base.length ? { start: Math.min(...base), end: Math.max(...base) } : {};
}

export const MODE_LABEL = {
  linear: "정상 진행",
  flashback: "회상",
  flashforward: "예고",
  foreshadow: "복선",
  payoff: "복선 회수",
};

const changeText = (c) => (c.from ? `${c.key}: ${c.from} → ${c.to}` : `${c.key}: ${c.to}`);

// ▲ 등장 / ◆ 키: 이전 → 새 / ▼ 퇴장 (+ note)
export function stateText(s) {
  const head =
    s.stateType === "appear"
      ? "▲ 등장"
      : s.stateType === "exit"
        ? "▼ 퇴장"
        : `◆ ${(s.changes ?? []).map(changeText).join(", ") || "변화"}`;
  const extra =
    s.stateType !== "change" && s.changes?.length
      ? ` (${s.changes.map(changeText).join(", ")})`
      : "";
  return `${head}${extra}${s.note ? ` — ${s.note}` : ""}`;
}
