#!/usr/bin/env node
// WhiteNoard 소설 파일 도구. 사용법: node wn.mjs help
import fs from "node:fs";
import { auditRange, checkEpisode, checkNovel, formatReport } from "./lib/check.mjs";
import { BOM, create, load, update, waitApplied } from "./lib/file.mjs";
import { context, docs, manuscript, overview, search } from "./lib/read.mjs";
import { charCount } from "./lib/tiptap.mjs";
import { voiceReport } from "./lib/voice.mjs";
import { wikiMdToPatch } from "./lib/wiki-md.mjs";
import { applyPatch, putManuscript, skeleton } from "./lib/write.mjs";

const HELP = `node wn.mjs <명령> <소설 파일> [인자]

읽기
  overview [--docs] [--all]         소설 요약 · 메모 · 문서 목록 · 회차 · 구간
                                    (--docs: 분류별 전체 문서 + id, --all: 회차 · 구간 전체)
  context --episode N [--tail K] [--with 문서,…] [--full]
                                    N화 집필 컨텍스트 (서술 배치 · 사건 · 인물 상태 · 직전 회차 끝)
                                    인물 문서는 N화 이후 서술 · 상태 이력을 뺌 (--full: 전부)
  doc <id|제목> [...]               문서 속성 · 본문(md) · 상태 이력 · 서술 위치
  manuscript --episode N [--tail K | --head K] [--out 파일]
                                    원고 md (mention = @[제목](id))
  search <검색어> [--manuscripts] [--from N] [--to M]
                                    사전 · 원고 · 메모 검색 (--manuscripts 또는 회차 범위: 원고만, 개수 제한 없이)

검증
  check [--episode N [--draft md] [--title 제목]] [--range 5000-6000]
                                    형식 · 참조 · 규칙 검사 (+ N화 원고 검사). 오류가 있으면 종료 코드 1
  audit [--from N] [--to M]         여러 회차 점검: 회차별 검사 요약 · 배치 ↔ 원고 · 시점 순서 · 인물 등장 · 복선 회수
                                    (기본: 1화 ~ 마지막 원고 회차, 경고만)
  voice --episode N [--draft md] [--narrator 이름] [--all]
                                    말투 보조: 대사 화자 추정 · 존댓말/반말/명사형 · 호칭 (직전 3화와 비교)
                                    대사표는 화자 미상 · 약한 추정만 (--all: 전체)
  --draft: 초안 md를 메모리에서만 N화 원고로 넣고 검사 (파일은 그대로)

쓰기 (exportedAt 유지, 직전 내용은 <파일>.bak)
  put-manuscript --episode N <md 파일> [--title 제목] [--patch <patch.json>] [--wait [초]]
                                    --patch: 원고와 설정을 한 번에 기록 (새 오류가 생기면 둘 다 기록하지 않음)
  patch <patch.json> [--force] [--wait [초]]
  init --title 제목 [--genre 장르] [--synopsis 소개]   (<소설 파일>은 새로 만들 경로)
  wiki-patch <사전 md> --out <patch.json>
                                    사전 초안 md → patch.json (파일은 그대로, 적용은 patch로)

--wait: 앱이 반영해 파일을 다시 쓸 때까지 기다림 (기본 15초)`;

function parseArgs(argv) {
  const pos = [];
  const opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        opt[key] = next;
        i++;
      } else opt[key] = true;
    } else pos.push(a);
  }
  return { pos, opt };
}

const num = (v, name) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new Error(`--${name}: 1 이상의 정수가 필요`);
  return n;
};

// 파일 읽기 + --draft면 초안을 메모리에서만 N화 원고로 넣음 (파일에 쓰지 않음)
function loadWithDraft(file, opt, n) {
  const data = load(file);
  if (typeof opt.draft === "string") {
    const title = typeof opt.title === "string" ? opt.title : undefined;
    putManuscript(data, n, fs.readFileSync(opt.draft, "utf8"), { title });
  }
  return data;
}

const readPatch = (path) => JSON.parse(fs.readFileSync(path, "utf8").replace(BOM, ""));

// 바꾼 뒤 새 오류가 생기면 던져서 파일에 쓰지 않음 (update 안에서 씀)
function applyChecked(data, force, change) {
  const before = new Set(checkNovel(data).errors);
  const log = change();
  const added = checkNovel(data).errors.filter((e) => !before.has(e));
  if (added.length && !force)
    throw new Error(
      `patch가 새 오류를 만듦 — 파일은 그대로 (무시하려면 --force)\n  ${added.join("\n  ")}`,
    );
  return { log, added };
}

async function waitIfAsked(file, opt, exportedAt) {
  if (!opt.wait) return;
  const sec = opt.wait === true ? 15 : Number(opt.wait);
  const ok = await waitApplied(file, exportedAt, sec);
  console.log(
    ok
      ? "앱 반영 확인: 앱이 파일을 다시 씀 (exportedAt 바뀜)"
      : `앱 반영 미확인 (${sec}초): 앱이 닫혀 있거나 파일 형식 오류 · 권한 요청 상태일 수 있음 — 앱 상단 상태 확인`,
  );
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === "help" || cmd === "--help") return console.log(HELP);
  const { pos, opt } = parseArgs(rest);
  const file = pos.shift();
  if (!file) throw new Error("소설 파일 경로가 필요 (node wn.mjs help)");

  switch (cmd) {
    case "overview":
      return console.log(overview(load(file), { allEpisodes: !!opt.all, allDocs: !!opt.docs }));
    case "context":
      return console.log(
        context(load(file), num(opt.episode, "episode"), {
          tail: opt.tail ? num(opt.tail, "tail") : 8,
          extra: typeof opt.with === "string" ? opt.with.split(",").map((s) => s.trim()) : [],
          full: !!opt.full,
        }),
      );
    case "doc":
      if (!pos.length) throw new Error("문서 id 또는 제목이 필요");
      return console.log(docs(load(file), pos));
    case "manuscript": {
      const text = manuscript(load(file), num(opt.episode, "episode"), {
        tail: opt.tail && num(opt.tail, "tail"),
        head: opt.head && num(opt.head, "head"),
      });
      if (typeof opt.out === "string") {
        fs.writeFileSync(opt.out, text + "\n");
        return console.log(`저장: ${opt.out}`);
      }
      return console.log(text);
    }
    case "search":
      if (typeof opt.manuscripts === "string") pos.unshift(opt.manuscripts); // 검색어를 옵션 뒤에 쓴 경우
      if (!pos.length) throw new Error("검색어가 필요");
      return console.log(
        search(load(file), pos.join(" "), {
          manuscripts: !!opt.manuscripts,
          from: opt.from ? num(opt.from, "from") : undefined,
          to: opt.to ? num(opt.to, "to") : undefined,
        }),
      );
    case "voice": {
      const n = num(opt.episode, "episode");
      const narrator = typeof opt.narrator === "string" ? opt.narrator : undefined;
      return console.log(voiceReport(loadWithDraft(file, opt, n), n, { narrator, all: !!opt.all }));
    }
    case "check": {
      const data = opt.episode ? loadWithDraft(file, opt, num(opt.episode, "episode")) : load(file);
      if (typeof opt.draft === "string") console.log(`(초안 검사: ${opt.draft} — 파일은 그대로)\n`);
      const novel = checkNovel(data);
      console.log("[소설 전체]\n" + formatReport(novel));
      let failed = novel.errors.length > 0;
      if (opt.episode) {
        const range =
          typeof opt.range === "string"
            ? opt.range.split(/[-~]/).map((s) => Number(s.replace(/,/g, "")))
            : undefined;
        const ep = checkEpisode(data, num(opt.episode, "episode"), range);
        console.log(`\n[${opt.episode}화 원고]\n` + formatReport(ep));
        failed ||= ep.errors.length > 0;
      }
      if (failed) process.exitCode = 1;
      return;
    }
    case "audit": {
      const from = opt.from ? num(opt.from, "from") : undefined;
      const to = opt.to ? num(opt.to, "to") : undefined;
      return console.log(formatReport(auditRange(load(file), from, to)));
    }
    case "put-manuscript": {
      const md = pos[0];
      if (!md) throw new Error("원고 md 파일 경로가 필요");
      const text = fs.readFileSync(md, "utf8");
      const n = num(opt.episode, "episode");
      const patch = typeof opt.patch === "string" ? readPatch(opt.patch) : undefined;
      const { result, exportedAt } = update(file, (data) => {
        const put = () =>
          putManuscript(data, n, text, {
            title: typeof opt.title === "string" ? opt.title : undefined,
          });
        if (!patch) return put();
        let r;
        const { log } = applyChecked(data, opt.force, () => {
          r = put();
          return [...r.log, ...applyPatch(data, patch)];
        });
        return { ...r, log };
      });
      console.log(result.log.join("\n"));
      console.log(`글자 수: 공백 포함 ${charCount(result.body).withSpaces.toLocaleString()}자`);
      console.log(`다음: node wn.mjs check <파일> --episode ${n}`);
      return waitIfAsked(file, opt, exportedAt);
    }
    case "patch": {
      const p = pos[0];
      if (!p) throw new Error("patch.json 경로가 필요");
      const patch = readPatch(p);
      const { result, exportedAt } = update(file, (data) =>
        applyChecked(data, opt.force, () => applyPatch(data, patch)),
      );
      console.log(result.log.join("\n"));
      if (result.added.length) console.log(`새 오류 ${result.added.length}개 (--force로 기록)`);
      return waitIfAsked(file, opt, exportedAt);
    }
    case "wiki-patch": {
      const md = pos[0];
      if (!md || typeof opt.out !== "string")
        throw new Error("사전 md 경로와 --out <patch.json> 필요");
      const patch = wikiMdToPatch(load(file), fs.readFileSync(md, "utf8").replace(BOM, ""));
      fs.writeFileSync(opt.out, JSON.stringify(patch, null, 2) + "\n");
      const n = patch.upsert.wikiDocs.length;
      const b = patch.upsert.boardItems?.length ?? 0;
      return console.log(
        `저장: ${opt.out} (문서 ${n}개, 새 사건 블록 ${b}개)\n다음: node wn.mjs patch <파일> ${opt.out}`,
      );
    }
    case "init": {
      if (typeof opt.title !== "string") throw new Error("--title 필요");
      create(file, skeleton({ title: opt.title, genre: opt.genre, synopsis: opt.synopsis }));
      return console.log(
        `생성: ${file}\n다음: patch로 문서 · 사건 · 회차 추가 → 앱 서재에서 "파일 열어 연결"`,
      );
    }
    default:
      throw new Error(`알 수 없는 명령: ${cmd} (node wn.mjs help)`);
  }
}

main().catch((e) => {
  console.error(`오류: ${e.message}`);
  process.exitCode = 1;
});
