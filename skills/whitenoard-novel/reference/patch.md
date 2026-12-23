# patch.json 작성법

`node wn.mjs patch <소설 파일> <patch.json>`. 파일은 소설 파일과 같은 폴더의 `drafts/`에 만들고, 끝나면 지워도 됨.

```json
{
  "upsert": { "<목록>": [{ "id": "…", "필드": "값" }] },
  "delete": { "<목록>": ["id", "…"] },
  "novel": { "title": "…", "genre": "…", "synopsis": "…", "synopsisMd": "…" },
  "board": { "timeScale": { "tickLabels": { "12": "1부 · 1년차 봄" } } },
  "commands": ["arrangeEvents"]
}
```

- 목록: `wikiDocs` `boardItems` `boardEdges` `wikiCategories` `storyLines` `episodes` `narrativeSections` `narrativeSlots` `memos` `manuscripts`
- **upsert**: 같은 id가 있으면 준 필드만 덮어씀(배열 필드는 통째로 교체), 없으면 새로 추가. `novelId` · `updatedAt` · `createdAt`과 아래 기본값은 자동
- **새 id**: 파일 안에서 겹치지 않는 읽기 쉬운 문자열(`d-mira`, `b-e12`, `s-mira-3`). 같은 patch 안에서 서로 참조해도 됨. 앱이 연결 파일을 반영하면 UUID로 바뀜
- **delete**: 지운 문서의 사건 · 상태 블록 · 연결선 · 서술 배치, 지운 회차의 원고는 함께 정리됨
- **board**: 객체는 키 단위로 합침 (tickLabels에 눈금 하나만 추가 가능)
- **commands**: `arrangeEvents` = 앱이 반영 후 사건 블록 위치를 정리하고 필드를 지움
- 없는 대상을 가리키거나 새 오류(`check` 기준)가 생기면 파일을 고치지 않고 이유를 출력

## 편의 필드

- `bodyMd` (wikiDocs · manuscripts): md → Tiptap 본문. `## 제목`, `- 목록`(2칸 들여쓰기 = 하위), `1. 번호`, `> 인용`, `**굵게**`, `@[제목]` · `@[제목](id)` mention. 원고는 `put-manuscript` 권장
- `bodyEdits` (wikiDocs): `[{ "old": "…", "new": "…" }]` 본문 일부만 바꿈. `old`는 `doc`이 출력한 본문 md의 한 부분(줄 · 문장)을 그대로 복사 — 정확히 1번 나와야 하고, 없거나 여러 번이면 파일을 고치지 않음(앞뒤 문장을 더 넣어 하나로). **줄 · 절 추가는 `{ "under": "<제목>", "add": "<줄들>" }`** — 그 제목 절 끝(다음 제목 앞)에 붙임. 앞 줄과 `add`가 둘 다 `- ` 목록이면 같은 목록으로 이어지고 아니면 빈 줄을 둠. `under`를 빼면 본문 끝에 붙임(새 `## …` 절). 제목 텍스트만 쓰므로 붙일 줄을 찾으려고 `doc`을 조회하지 않음(제목이 없거나 여러 번이면 있는 제목 목록과 함께 오류). 기존 문장을 고칠 때만 `{ old, new }`. `bodyMd`와 함께 쓰지 않음
- `setProps` (wikiDocs): `{ "소속": "태양 길드" }` 속성 값만 바꾸거나 추가 (나머지 속성 유지)
- `synopsisMd` (novel): 개요 탭 시놉시스 본문

본문 몇 줄을 고치거나 덧붙일 때는 `bodyEdits`, 본문을 새로 쓰거나 대부분 바꿀 때는 `doc`이 출력한 md(mention이 `@[제목](id)`로 들어 있음)를 바탕으로 `bodyMd`. 둘 다 굵게 외의 서식(기울임 등)은 남지 않음. patch를 만드는 임시 스크립트는 쓰지 않음.

## 자동 처리

- 새 사건 블록 `place.y` 생략 → -140 · -200 · -260 번갈아
- 새 상태 블록 `place.y` 생략 → 60 + 80 × 캐릭터 순번
- 상태 블록 `changes[].from` 생략 → 그 시점 직전 누적값
- 회차 `number` · 구간 `order` · 배치 `order` 생략 → 맨 뒤. 이미 있는 번호를 주면 그 자리에 끼워 넣고 뒤를 밀어 다시 매김 (회차 번호가 중복된 파일은 먼저 정리해야 회차를 고칠 수 있음)
- 새 문서 `props` 생략 → 분류의 속성 템플릿 키를 빈 값으로

## 레코드 필드 (schemaVersion 5)

- **novel**: `title` `genre` `synopsis`(한두 문장) `synopsisBody`
- **board**: `timeScale: { pxPerTick, collapsedPx, snap, tickLabels: { "0": "1년차 봄" }, collapsed: [{ from, to }] }`, `stateLanes: { enabled, order: [캐릭터 문서 id] }`
- **wikiCategories**: `name` `order` `color` `templateProps[]` `system?`(`character` · `event`) `parentId?`
- **storyLines**: `name` `order` `color: "muted"` — 메인 · 서브 · 사이드
- **wikiDocs**: `categoryId` `title` `aliases[]` `tags[]` `props[{ key, value, docId? }]` `body` `lineId?`(사건만)
- **boardItems**: 공통 `kind` `z` `parentFrameId?`
  - `event`: `place` `docId`(사건 문서) `color`(`brand-peach` · `brand-pink` · `brand-coral`)
  - `state`: `place` `docId`(캐릭터 문서) `stateType`(`appear` · `change` · `exit`) `changes[{ key, from?, to }]` `note` `linkedEventItemId?`(사건 블록)
  - `sticky`: `place`(free) `w` `h` `text` `color`(`sticky-yellow/pink/mint/lavender/peach`). `text` · `frame`(`title`) · `shape`(`rect/ellipse/diamond`)도 가능
- **boardEdges**: `source` `target`(블록 id) `label` `dashed`(복선 true)
- **episodes**: `number`(1부터 연속) `title` — 원고 회차
- **narrativeSections**: `order`(0부터 연속) `name?` — 서술 순서 묶음. 회차를 쓰려면 회차 제목과 같은 이름
- **narrativeSlots**: `sectionId` `order`(구간 안 0부터) `eventDocId`(사건 문서) `mode`(`linear` · `flashback` · `flashforward` · `foreshadow` · `payoff`) `note?`(연출 지시)
- **manuscripts**: `episodeId`(회차당 1개) `body`
- **memos**: `body`(평문) `pinned`

`place`: `{ "mode": "timed", "t": 12, "tEnd"?: 14, "y": -140 }` · `{ "mode": "undated", "x": -260, "y": 60 }`(시점 미정) · `{ "mode": "free", "x": 0, "y": 0 }`

기본 분류 6개: 캐릭터(`system: "character"`, `brand-mint`, 나이·성별·소속·능력·성격·말투) · 사건(`system: "event"`, `brand-peach`) · 장소(`brand-teal`, 지역·특징) · 세력·조직(`brand-pink`, 대표·거점) · 아이템(`brand-ochre`, 소유자·능력) · 세계관 설정(`brand-lavender`). `init`이 만듦.

## 예시: 사건 하나와 상태 변화 추가

```json
{
  "upsert": {
    "wikiDocs": [
      {
        "id": "d-e-raid",
        "categoryId": "<사건 분류 id>",
        "title": "새벽 급습",
        "lineId": "<메인 라인 id>",
        "bodyMd": "## 배경\n\n…\n\n## 전개\n\n- …\n\n## 결과\n\n- …"
      }
    ],
    "boardItems": [
      {
        "id": "b-e-raid",
        "kind": "event",
        "docId": "d-e-raid",
        "place": { "mode": "timed", "t": 16 }
      },
      {
        "id": "s-han-raid",
        "kind": "state",
        "docId": "<인물 id>",
        "stateType": "change",
        "changes": [{ "key": "소속", "to": "감찰 대상" }],
        "note": "급습 현장에 있음",
        "place": { "mode": "timed", "t": 16 },
        "linkedEventItemId": "b-e-raid"
      }
    ],
    "narrativeSlots": [
      {
        "id": "sl-raid",
        "sectionId": "<구간 id>",
        "eventDocId": "d-e-raid",
        "mode": "linear",
        "note": "끝 장면에서만 공개"
      }
    ]
  },
  "commands": ["arrangeEvents"]
}
```

## 예시: 회차 기록과 함께 설정 반영 (회차 집필 7)

`put-manuscript --episode N <md> --patch <이 파일>`로 원고와 한 번에 기록.

id는 `context --episode N` 끝의 **기록용 ID**에서 가져옴. 필요한 항목만 넣음.

```json
{
  "upsert": {
    "wikiDocs": [
      {
        "id": "<사건 문서 id>",
        "bodyEdits": [
          { "old": "- <원래 결과 줄>", "new": "- <원고에서 정해진 결과>" },
          { "add": "## 원고 세부 (N화)\n\n- <원고에서 정해진 세부>" }
        ]
      },
      {
        "id": "<인물 문서 id>",
        "setProps": { "소속": "<바뀐 소속>" },
        "bodyEdits": [{ "under": "<행적 · 부별 변화 등 절 제목>", "add": "- N화: <이번 회차 행적>" }]
      },
      { "id": "d-<새 조연>", "categoryId": "<캐릭터 분류 id>", "title": "<새 조연>", "bodyMd": "## 개요\n\n- N화 첫 등장 …" }
    ],
    "boardItems": [
      {
        "id": "s-<인물>-eN",
        "kind": "state",
        "docId": "<인물 문서 id>",
        "stateType": "change",
        "changes": [{ "key": "소속", "to": "<바뀐 소속>" }],
        "note": "<원고에서 바뀐 점>",
        "place": { "mode": "timed", "t": 0 },
        "linkedEventItemId": "<사건 블록 id>"
      }
    ],
    "narrativeSections": [{ "id": "sec-eN1", "order": 7, "name": "<다음 회차 새 제목>" }],
    "narrativeSlots": [
      { "id": "<넘길 배치 id>", "sectionId": "sec-eN1", "order": 0 }
    ],
    "episodes": [{ "id": "<다음 회차 id>", "title": "<다음 회차 새 제목>" }]
  }
}
```

- 상태 블록 `place.t`는 연결할 사건 블록과 같은 시점(사건 문서 `doc`의 "시점")
- 아래 세 목록(`narrativeSections` · `narrativeSlots` · `episodes`)은 이월할 때만 (새 구간 `order` = 기록용 ID의 이번 구간 order + 1, 숫자) — [writing-rules.md](writing-rules.md) 배치 조정. 사건을 나눠 넘기면 배치 id 대신 새 배치(`sectionId` · `eventDocId` · `mode` · `note: "후반 — …"`)를 추가하고 원래 배치 `note` 앞에 "전반 — …"
