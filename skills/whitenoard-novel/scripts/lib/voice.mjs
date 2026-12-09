// 말투 보조: 대사 · 화자 추정 · 종결(존댓말/반말/명사형) · 호칭. 판단 자료일 뿐 오류 · 경고가 아님
import { indexNovel } from "./state.mjs";
import { paragraphs } from "./tiptap.mjs";

const QUOTE_START = /^["“「『]/u;
const QUOTED = /["“「『]([^"”」』]*)["”」』]?/gu;
// 막간 댓글 줄: "ㄴ 닉네임: 내용" (중첩 "ㄴ ㄴ"은 앞의 ㄴ만)
const COMMENT = /^ㄴ\s*([^:\n]{1,15}?):\s*(.+)$/u;
const NARRATOR_START = /^(나는|내가|나도|나의|나를|내)\s/u;
// 서술 문단에서 화자로 볼 이름: 주어 조사가 붙은 것만 ("이도윤의 강의" 같은 소유격 · 화제는 제외)
const SUBJECT = "(?:이|가|은|는|도)";

// 호칭: ○○ 님 · ○○씨 · 선배 · 아저씨 등 (앞뒤가 다른 글자에 붙지 않은 것)
const VOCATIVE =
  /(?<![가-힣])((?:[가-힣]{1,4} ?)(?:님|씨)|선배|아저씨|팀장|형|누나|언니|오빠)(?=$|[^가-힣]|[은는이가도요랑])/gu;
// 님 · 씨로 끝나지만 호칭이 아닌 낱말
const NOT_VOCATIVE = new Set([
  "아님",
  "날씨",
  "글씨",
  "솜씨",
  "마음씨",
  "말씨",
  "맵씨",
  "불씨",
  "씨씨",
]);

const strip = (s) => s.replace(/[\s"'“”‘’「」『』)…!?.~,·-]+$/u, "");

// 문장 종결 분류: 존 · 반 · 명. 명사로 끝나는 조각("그 태양 길드?") · 한글 없음 = null
export function classify(sentence) {
  const t = strip(sentence);
  if (!/[가-힣]$/u.test(t)) return null;
  if (/^(네|예|넵|넹)$/u.test(t)) return "존";
  if (/(요|니다|니까|세요|십시오|시오|죠|지요)$/u.test(t)) return "존";
  const code = t.at(-1).charCodeAt(0) - 0xac00;
  const jong = code % 28;
  const vowel = Math.floor(code / 28) % 21;
  // 받침 ㅁ으로 끝나는 명사형(-음 · -함 · -임 · -됨 등). 한 글자 문장은 제외
  if (t.length >= 2 && jong === 16) return "명";
  // 반말 종결 어미, 또는 받침 없는 -아/-어 줄임(보내 · 가 · 줘 · 켜 · 돼)
  if (/(다|야|지|냐|니|자|걸|군|나|라|까|든|고|마|렴|구나|잖아)$/u.test(t)) return "반";
  if (jong === 0 && [0, 1, 4, 5, 6, 9, 10, 14, 15].includes(vowel)) return "반";
  return null;
}

const sentences = (text) =>
  text
    .split(/(?<=[.?!…])\s+/u)
    .map((s) => s.trim())
    .filter(Boolean);

export const vocatives = (text) =>
  [...text.matchAll(VOCATIVE)].map((m) => m[1]).filter((v) => !NOT_VOCATIVE.has(v));

// 캐릭터 이름 표: 제목 · 별칭 (긴 것부터)
export function nameTable(ix) {
  const rows = [];
  for (const d of ix.data.wikiDocs) {
    if (ix.docFamily(d.id) !== "character") continue;
    for (const key of [d.title, ...d.aliases]) if (key) rows.push({ key, id: d.id });
  }
  return rows.sort((a, b) => b.key.length - a.key.length);
}

// 문단에서 이름이 나오는 위치 목록
export function namesIn(text, table) {
  const found = [];
  for (const { key, id } of table) {
    let i = text.indexOf(key);
    while (i >= 0) {
      if (!found.some((f) => i >= f.at && i < f.at + f.len))
        found.push({ id, at: i, len: key.length });
      i = text.indexOf(key, i + key.length);
    }
  }
  return found.sort((a, b) => a.at - b.at);
}

// 대사 목록 (원고 순서). speaker = 캐릭터 id · 막간 닉네임 · null
export function dialogues(ix, body, { narrator } = {}) {
  const table = nameTable(ix);
  const narratorId =
    narrator && (ix.docs.get(narrator)?.id ?? table.find((r) => r.key === narrator)?.id);
  const paras = paragraphs(body, ix.titleOf).filter((p) => p.trim() && p.trim() !== "* * *");
  const isDialogue = (p) => QUOTE_START.test(p.trim());
  const out = [];
  paras.forEach((p, i) => {
    const text = p.trim();
    const comment = COMMENT.exec(text);
    if (comment && !isDialogue(text)) {
      const nick = comment[1].replace(/^ㄴ\s*/u, "").trim();
      const id = table.find((r) => r.key === nick)?.id;
      out.push({ n: out.length + 1, speaker: id ?? nick, text: comment[2], comment: true });
      return;
    }
    if (!isDialogue(text)) return;
    const quoted = [...text.matchAll(QUOTED)].map((m) => m[1]).join(" ");
    let speaker = null;
    // ① 같은 문단 따옴표 밖
    const outside = text.replace(QUOTED, " ");
    const same = subjects(outside, table);
    if (same.length) speaker = same[0].id;
    // ② 바로 뒤 서술 첫머리 "이름이/은/는…" · 서술자
    const next = paras[i + 1]?.trim();
    const prev = paras[i - 1]?.trim();
    const narration = (s) => (s && !isDialogue(s) ? s : "");
    if (!speaker && narration(next)) {
      const first = subjects(next, table)[0];
      if (first?.at === 0) speaker = first.id;
      else if (narratorId && NARRATOR_START.test(next)) speaker = narratorId;
    }
    // ③ 앞뒤 서술의 "이름의 목소리"
    if (!speaker) {
      const voice = table.find((r) =>
        [narration(prev), narration(next)].some((s) => s.includes(`${r.key}의 목소리`)),
      );
      if (voice) speaker = voice.id;
    }
    // ④ 바로 앞 서술의 마지막 주어 이름 — 약한 추정 (대사표에 "?" 표시, 인물별 집계 제외)
    let weak = false;
    if (!speaker && narration(prev)) {
      const names = subjects(prev, table);
      if (names.length) {
        speaker = names.at(-1).id;
        weak = true;
      }
    }
    out.push({ n: out.length + 1, speaker, weak, text: quoted || text });
  });
  for (const d of out) {
    d.classes = sentences(d.text).map(classify).filter(Boolean);
    d.vocatives = vocatives(d.text);
  }
  return out;
}

// 주어 조사가 붙은 이름만 ("이도윤이 " · "서다인은," — "한별이라는"은 제외)
const subjects = (text, table) =>
  namesIn(text, table).filter((f) =>
    new RegExp(`^${SUBJECT}(?![가-힣])`, "u").test(text.slice(f.at + f.len)),
  );

const tally = (list) => {
  const m = new Map();
  for (const x of list) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]);
};
const tallyText = (pairs) => pairs.map(([k, n]) => `${k} ${n}`).join(", ") || "없음";
const short = (s, n = 60) => (s.length > n ? `${s.slice(0, n)}…` : s);

// 말투 속성에서 기대 종결: 존댓말만 → 존, 반말만 → 반, 둘 다 · 없음 → null
const expected = (tone = "") =>
  /존댓말/u.test(tone) && !/반말/u.test(tone)
    ? "존"
    : /반말/u.test(tone) && !/존댓말/u.test(tone)
      ? "반"
      : null;

export function voiceReport(data, number, { narrator, all = false } = {}) {
  const ix = indexNovel(data);
  const pick = (n) => {
    const eps = ix.episodeByNumber(n);
    return eps.find((e) => ix.manuscriptOf(e.id)) ?? eps[0];
  };
  const ep = pick(number);
  const ms = ep && ix.manuscriptOf(ep.id);
  if (!ms?.body) throw new Error(`${number}화 원고 없음 (초안은 --draft)`);
  const lines = dialogues(ix, ms.body, { narrator });

  // 직전 3개 회차의 인물별 호칭
  const prevEps = ix.episodes.filter((e) => e.number < number && ix.manuscriptOf(e.id)).slice(-3);
  const prevVoc = new Map();
  for (const e of prevEps)
    for (const d of dialogues(ix, ix.manuscriptOf(e.id).body, { narrator }))
      if (d.speaker && !d.weak)
        prevVoc.set(d.speaker, [...(prevVoc.get(d.speaker) ?? []), ...d.vocatives]);

  const name = (s) => (s ? (ix.titleOf(s) ?? s) : "?");
  const known = lines.filter((d) => d.speaker && !d.weak);
  const weak = lines.filter((d) => d.weak).length;
  const out = [];
  out.push(`# 말투 보조 — ${number}화 ${ep.title ?? ""} (자동 추정 · 판단은 직접)`);
  out.push(
    `대사 ${lines.length} · 화자 추정 ${known.length} · 약한 추정 ${weak} · 미상 ${lines.length - known.length - weak}${narrator ? ` · 서술자 ${narrator}` : ""}`,
  );
  out.push("존 = 존댓말 · 반 = 반말 · 명 = 명사형(-음 · -함 · -임)");

  out.push("", "## 인물별");
  const speakers = [...new Set(known.map((d) => d.speaker))];
  for (const s of speakers) {
    const mine = known.filter((d) => d.speaker === s);
    const doc = ix.docs.get(s);
    const tone = doc?.props.find((p) => p.key === "말투")?.value;
    out.push("", `### ${name(s)}${tone ? ` — 말투: ${tone}` : doc ? "" : " (사전 인물 아님)"}`);
    const classes = mine.flatMap((d) => d.classes);
    const c = (k) => classes.filter((x) => x === k).length;
    out.push(`- 대사 ${mine.length} (문장 존 ${c("존")} · 반 ${c("반")} · 명 ${c("명")})`);
    const voc = tally(mine.flatMap((d) => d.vocatives));
    const before = tally(prevVoc.get(s) ?? []);
    out.push(
      `- 호칭: ${tallyText(voc)}${prevEps.length ? ` | 직전 ${prevEps.length}화: ${tallyText(before)}` : ""}`,
    );
    const checks = [];
    const want = expected(tone);
    if (want) {
      const odd = mine.filter((d) => d.classes.includes(want === "존" ? "반" : "존"));
      if (odd.length)
        checks.push(
          `말투 속성(${want === "존" ? "존댓말" : "반말"})과 다른 문장 ${odd.length}개: ${odd
            .slice(0, 3)
            .map((d) => `${d.n}「${short(d.text, 40)}」`)
            .join(" ")}`,
        );
    }
    if (before.length) {
      const seen = new Set(before.map(([k]) => k));
      const fresh = voc.filter(([k]) => !seen.has(k)).map(([k]) => k);
      if (fresh.length) checks.push(`직전 회차에 없던 호칭: ${fresh.join(", ")}`);
    }
    for (const x of checks) out.push(`- 확인: ${x}`);
  }

  // 기본: 화자 미상 · 약한 추정만 (확정 화자는 위 인물별 집계 · 확인 항목으로 충분)
  const rows = all ? lines : lines.filter((d) => !d.speaker || d.weak);
  out.push("", all ? "## 대사표" : `## 대사표 (미상 · 약한 추정 ${rows.length}개, 전체: --all)`);
  for (const d of rows) {
    const tag = [...new Set(d.classes)].join("/") || "-";
    out.push(`${d.n} [${name(d.speaker)}${d.weak ? "?" : ""}] ${tag} 「${short(d.text)}」`);
  }
  return out.join("\n");
}
