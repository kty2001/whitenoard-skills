# 6단계 구조 patch (drafts/구조_patch.json)

규칙: whitenoard-novel의 `reference/patch.md` · `reference/board-rules.md`. 문서 id는 `wn overview --docs`로 확인.

- `novel`: `synopsis`(로그라인) · `synopsisMd`(시놉시스 3~5문단)
- `memos`: 결정 사항(pinned) · 회차 형식(`공백 포함 5,000~6,000자`처럼 분량 범위를 적음 — `check`가 읽음) · 문체(pinned, story.md '문체' 그대로. 금지 표현은 `- 금지 표현: a · b` 한 줄, 대사에서만 쓰는 말은 `- 서술 금지 표현: a · b` 한 줄 — `check`가 읽음) · 검증 보강 요약
- `board.timeScale.tickLabels`: 5단계 눈금 계획대로 (`"10": "1부 · 1년차 봄"`)
- 상태 블록: 주요 인물마다 첫 등장 사건에 `appear`, 전개 구조의 핵심 변화(소속 · 정체 · 관계)에 `change`, 해당 사건 블록에 `linkedEventItemId`
- `episodes`: 1부터 총 회차까지 연속. 사건이 있는 회차만 `title`(= 서술 구간 이름), 나머지는 제목 없이
- `narrativeSections` · `narrativeSlots`: 사건이 있는 회차마다 구간 하나(이름 = 회차 제목), 그 회차 사건을 배치. `mode`는 복선 배치에서(`foreshadow` 복선 · `payoff` 회수 · `flashback` 회상, 나머지 `linear`), 연출 지시는 `note`
- 마지막에 `"commands": ["arrangeEvents"]`

## 부 세분화 반영

1. 신규 사건 · 조연 · 장소: 새 문서만 `drafts/N부_사전.md`에 씀([wiki-format.md](wiki-format.md) 형식, 사건은 `라인` · `시점` 메타 + 사건 본문 템플릿, 시점 = 앞뒤 사건 사이 눈금) → `wn wiki-patch` → `wn patch`. `wiki_draft.md` 전체를 다시 변환하지 않음(같은 제목 문서를 덮어써서 집필 중 고친 사전 본문이 되돌아감). `[[링크]]`는 소설 파일에 있는 문서도 가리킬 수 있음
2. `drafts/N부_세분화_patch.json` → `wn patch`. 문서 · 회차 · 구간 id는 `wn overview --docs --all`로 확인
   - `episodes`: 제목이 없던 회차에 `title`(= 세분화 표 제목). 기존 회차 id로, 이미 제목 · 원고가 있는 회차는 건드리지 않음
   - `narrativeSections`: 구간이 없던 회차마다 하나(`name` = 회차 제목). `order` = 그 회차 뒤에 오는 첫 기존 구간의 order(없으면 생략 → 맨 뒤). 같은 order를 받는 새 구간은 배열에 회차 순서대로 — patch가 새 구간을 기존 구간 앞에, 배열 순서대로 끼우고 다시 매김
   - `narrativeSlots`: 표의 사건을 회차 구간에 배치. `mode`는 `[복선]` → `foreshadow`, `[회수]` → `payoff`, 회상 → `flashback`, 나머지 `linear`. 나눠 배치한 사건은 `note` 앞에 "전반 — ○○까지" · "후반 — …"
   - 상태 블록: 신규 사건에서 처음 나오는 주요 인물 `appear`, 소속 · 정체 · 관계가 바뀌면 `change`(`linkedEventItemId` = 그 사건 블록)
   - 마지막에 `"commands": ["arrangeEvents"]`
