# 6단계 구조 patch (drafts/구조_patch.json)

규칙: whitenoard-novel의 `reference/patch.md` · `reference/board-rules.md`. 문서 id는 `wn overview --docs`로 확인.

- `novel`: `synopsis`(로그라인) · `synopsisMd`(시놉시스 3~5문단)
- `memos`: 결정 사항(pinned) · 회차 형식(`공백 포함 5,000~6,000자`처럼 분량 범위를 적음 — `check`가 읽음) · 검증 보강 요약
- `board.timeScale.tickLabels`: 5단계 눈금 계획대로 (`"10": "1부 · 1년차 봄"`)
- 상태 블록: 주요 인물마다 첫 등장 사건에 `appear`, 전개 구조의 핵심 변화(소속 · 정체 · 관계)에 `change`, 해당 사건 블록에 `linkedEventItemId`
- `episodes`: 1부터 총 회차까지 연속. 사건이 있는 회차만 `title`(= 서술 구간 이름), 나머지는 제목 없이
- `narrativeSections` · `narrativeSlots`: 사건이 있는 회차마다 구간 하나(이름 = 회차 제목), 그 회차 사건을 배치. `mode`는 복선 배치에서(`foreshadow` 복선 · `payoff` 회수 · `flashback` 회상, 나머지 `linear`), 연출 지시는 `note`
- 마지막에 `"commands": ["arrangeEvents"]`
