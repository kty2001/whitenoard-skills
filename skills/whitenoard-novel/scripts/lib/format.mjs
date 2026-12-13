// 소설 파일 형식 상수 (Node 의존 없음 → 서버(Worker)의 AI 커넥터도 같은 lib 사용, docs/design/mcp.md)

// 파일 앞 BOM (메모장 등이 붙임)
export const BOM = new RegExp(`^${String.fromCharCode(0xfeff)}`);

export const FORMAT = "whitenoard-novel";
export const SCHEMA_VERSION = 5;
export const LIST_KEYS = [
  "boardItems",
  "boardEdges",
  "wikiCategories",
  "wikiDocs",
  "storyLines",
  "episodes",
  "narrativeSections",
  "narrativeSlots",
  "memos",
  "manuscripts",
  "images",
];
