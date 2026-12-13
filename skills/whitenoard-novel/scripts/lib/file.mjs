// 연결 파일 읽기 · 안전 쓰기. exportedAt은 절대 바꾸지 않음 (앱이 이 값으로 병합 기준 버전을 찾음)
import fs from "node:fs";
import { BOM, FORMAT, SCHEMA_VERSION } from "./format.mjs";

export { BOM, FORMAT, LIST_KEYS, SCHEMA_VERSION } from "./format.mjs";

export function parse(text, path = "파일") {
  let data;
  try {
    data = JSON.parse(text.replace(BOM, ""));
  } catch (e) {
    throw new Error(`${path}: JSON 문법 오류 — ${e.message}`);
  }
  if (data?.format !== FORMAT) throw new Error(`${path}: WhiteNoard 소설 파일이 아님`);
  if (data.schemaVersion !== SCHEMA_VERSION)
    throw new Error(
      data.schemaVersion > SCHEMA_VERSION
        ? `${path}: schemaVersion ${data.schemaVersion} — 이 스킬은 ${SCHEMA_VERSION}까지 지원. 스킬(whitenoard 플러그인)을 업데이트한 뒤 다시 실행\n` +
          `  Claude Code: claude plugin marketplace update whitenoard-skills → claude plugin update whitenoard@whitenoard-skills → 재시작\n` +
          `  Codex: codex plugin marketplace upgrade whitenoard-skills\n` +
          `  스킬 폴더를 직접 복사해 쓰는 경우: 최신 whitenoard-skills 저장소의 skills/ 폴더로 교체`
        : `${path}: schemaVersion ${data.schemaVersion} — 앱에서 파일을 연결해 최신 형식(${SCHEMA_VERSION})으로 바꾼 뒤 사용`,
    );
  return data;
}

export const load = (path) => parse(fs.readFileSync(path, "utf8"), path);

// 앱과 같은 형식: 레코드 1개 = 1줄 (src/store/fileLink.ts fileText)
export function serialize(data) {
  const value = (v) =>
    Array.isArray(v) && v.length
      ? `[\n${v.map((r) => `    ${JSON.stringify(r)}`).join(",\n")}\n  ]`
      : JSON.stringify(v);
  const lines = Object.entries(data).map(([k, v]) => `  ${JSON.stringify(k)}: ${value(v)}`);
  return `{\n${lines.join(",\n")}\n}`;
}

// 쓰기 직전에 다시 읽어 mutate 적용 → 직전 내용은 <파일>.bak, 임시 파일 → 교체.
// 읽는 사이 앱이 파일을 다시 쓰면 처음부터 다시 (최대 3회)
export function update(path, mutate) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const before = fs.statSync(path).mtimeMs;
    const text = fs.readFileSync(path, "utf8");
    const data = parse(text, path);
    const exportedAt = data.exportedAt;
    const result = mutate(data);
    if (data.exportedAt !== exportedAt) data.exportedAt = exportedAt;
    if (fs.statSync(path).mtimeMs !== before) continue;
    fs.writeFileSync(`${path}.bak`, text);
    writeAtomic(path, serialize(data));
    return { result, exportedAt };
  }
  throw new Error("앱이 파일을 계속 다시 쓰는 중 — 잠시 뒤 다시 실행");
}

export function create(path, data) {
  if (fs.existsSync(path)) throw new Error(`이미 있는 파일: ${path}`);
  fs.writeFileSync(path, serialize(data));
}

function writeAtomic(path, text) {
  const tmp = `${path}.tmp`;
  fs.writeFileSync(tmp, text);
  try {
    fs.renameSync(tmp, path);
  } catch {
    // 브라우저가 파일을 잡고 있어 교체가 막히면 직접 씀
    fs.writeFileSync(path, text);
    fs.rmSync(tmp, { force: true });
  }
}

// 앱 반영 확인: 앱이 파일을 다시 쓰면 exportedAt이 바뀜
export async function waitApplied(path, exportedAt, seconds) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    await new Promise((r) => setTimeout(r, 500));
    try {
      const now = JSON.parse(fs.readFileSync(path, "utf8").replace(BOM, "")).exportedAt;
      if (now !== exportedAt) return true;
    } catch {
      // 앱이 쓰는 중
    }
  }
  return false;
}
