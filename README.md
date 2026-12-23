# whitenoard-skills

웹소설 기획 · 집필용 Claude Code 플러그인 마켓플레이스.

[WhiteNoard](https://whitenoard.com/) 소설 파일(`*.whitenoard.json`)을 내 컴퓨터에서 직접 쓰고 고치는 로컬 경로. 설치 없이 AI 앱(claude.ai 등)에 연결하는 커넥터 경로와 비교는 앱 안 [AI로 작업하기](https://whitenoard.com/guide) 참고.

## 설치

```
/plugin marketplace add kty2001/whitenoard-skills
/plugin install whitenoard@whitenoard-skills
```

설치한 뒤 [자동 업데이트](#업데이트)를 켜 두는 것을 권장.

### Codex

```
codex plugin marketplace add kty2001/whitenoard-skills
```

추가한 뒤 ChatGPT 데스크톱 앱에서 `whitenoard` 플러그인을 설치하거나, `~/.codex/config.toml`에 다음을 넣어 활성화.

```toml
[plugins."whitenoard@whitenoard-skills"]
enabled = true
```

Codex에서는 `$novel-planning`, `$whitenoard-novel`로 호출 (또는 `/skills`에서 선택).

## 스킬

- `/whitenoard:novel-planning` — 아이디어 · 시놉시스에서 전체 스토리 구조, 캐릭터 · 세계관 사전을 거쳐 WhiteNoard 소설 파일(`*.whitenoard.json`) 생성
- `/whitenoard:whitenoard-novel` — WhiteNoard 소설 파일로 회차 집필 · 퇴고 · 연속성 점검 · 설정 추출 · 설정 수정

동봉 스크립트는 Node 20 이상 필요 (외부 패키지 없음).

소설 파일(`*.whitenoard.json`)이 있는 폴더 = 소설 폴더. 작업 폴더에서 Claude Code · Codex를 열면 그 아래의 소설 파일을 찾아 씀(여러 개면 물음). 새 기획은 작업 폴더 아래 `<제목>/`에 만들고, 임시 파일은 소설 폴더의 `drafts/`에 둠.

## 작업 흐름

1. 앱과 파일 연결 (Chrome · Edge)
   - 앱에 있는 소설: 작업공간 ⋯ → **파일과 연결…** → 작업 폴더에 저장
   - 스킬로 기획한 새 소설: 서재 **파일 열어 연결**로 그 파일 선택
2. 작업 폴더에서 Claude Code(또는 Codex)를 열고 스킬 호출 (아래 예)
3. 스킬이 파일에 쓰면 열려 있는 앱에 2초 안에 반영, 앱에서 고친 내용은 1초 뒤 파일에 기록

회차 집필은 한 번 호출로 지침 확인 → 계획 → 작성 → 검토 → 수정 → 최종 기록까지 진행 (초안 · 계획은 `drafts/`에 남음). 작업 폴더에 소설 파일이 여러 개면 파일 경로를 함께 적음.

여러 회차는 2화마다 검토하고, 한 세션에 4화까지 진행. 4화가 넘는 요청은 4화 뒤에 멈추고 이어 갈 명령을 알려 줌 → 새 세션에서 실행하면 사용량이 적음 (멈추지 않으려면 "끝까지"라고 요청).

집필을 시작할 때 회차 내용(서술 배치 · 사건)을 보고 회차별 집필 모델을 한 번 제안. 감정 · 복선 회수 · 마무리 회차는 기본 모델(Claude는 Opus), 전개 · 대화 위주 회차는 절약 모델(Claude는 Sonnet), 독자 검토는 늘 기본 모델. 묻지 않게 하려면 요청에 모델을 적음(예: "11~12화 소넷으로 써줘"). Claude 외의 AI는 같은 기준으로 제안하지만 시험하지 않은 조합이며, 하위 에이전트의 모델을 고를 수 없으면 사용자가 직접 모델을 바꿔야 함.

```
/whitenoard:whitenoard-novel 11화 써줘
/whitenoard:whitenoard-novel 11~13화 써줘
/whitenoard:whitenoard-novel 11화 계획만
/whitenoard:whitenoard-novel 11화 계획 확인 후 진행
/whitenoard:whitenoard-novel 1~10화 연속성 · 복선 점검
/whitenoard:whitenoard-novel 3~5화 고쳐줘: <지시> (검토만이면 "검토만")
/whitenoard:whitenoard-novel 1~10화 원고에서 설정 뽑아줘
/whitenoard:whitenoard-novel 사건 "새벽 급습" 추가 (15화 무렵, 한별 · 최만석 등장)
/whitenoard:whitenoard-novel 서다인 말투 설정 바꿔줘: …
/whitenoard:novel-planning 새 소설 기획: <아이디어 · 시놉시스 · 장르>
/whitenoard:novel-planning <소설 폴더> 기획 이어서
/whitenoard:novel-planning <소설 폴더> 기획 변경: <바꿀 전개 · 설정>
```

## 파일 연결 규칙

- 연결하면 앱이 그 파일을 바로 다시 씀(ID → UUID, 형식 최신화, 레코드 1개 = 1줄). 원본을 남기려면 사본을 연결
- 이미 연결된 파일을 서재에서 다시 **파일 열어 연결**하면 그 소설이 열림 (새로 가져오지 않음 → ID 유지). 다른 소설을 같은 파일과 연결하면 이전 소설의 연결은 풀림
- 앱이 열려 있어야 반영됨 (닫혀 있으면 다음에 열 때). 새로고침하거나 브라우저를 다시 열면 "파일 권한 허용" 1회
- 병합: 앱은 파일의 `exportedAt`으로 AI가 읽어 간 버전을 찾아 기준으로 씀 → 그 뒤 앱에서 고치거나 만든 레코드는 유지
  - 고친 레코드만 앱에 덮어쓰고, 지운 레코드는 앱에서도 삭제 (문서를 지우면 그 문서의 블록 · 연결선 · 서술 배치도 정리)
  - 같은 레코드를 양쪽에서 고치면 필드 · 본문 문단 단위로 합침: 같은 문단은 파일 문단 뒤에 앱 문단도 남김, 속성은 키 단위(같은 속성은 파일 우선), 제목 등 그 외 값은 파일 우선
- 문법 · 형식 오류(회차 번호 · 회차당 원고 중복 포함)면 앱 상단 "파일 형식 오류" → 고칠 때까지 반영 · 기록 모두 멈춤 (앱 쪽 편집은 유지). 스킬의 `check`가 미리 잡아냄
- 이미지는 앱 → 파일만 (파일의 `images` 수정은 반영 안 함)
- 스크립트가 쓰기 전 내용은 `<파일>.bak`으로 남음 (git을 쓰면 올리지 않기)
- 파일을 예전 버전으로 되돌리면 앱은 "그 버전 이후 바뀐 것 없음"으로 보고 되돌리지 않음 → 되돌리려면 `exportedAt`을 아무 값으로 바꿔 저장 (파일 내용 우선으로 병합)
- 스킬 없이 직접 고칠 때: 고치기 전에 항상 다시 읽기, 기존 레코드는 **지금 파일에 있는 ID**로 고침(없는 ID는 새 레코드로 추가됨), `exportedAt`은 고치지 않기, 레코드 1줄 형식 유지. 스킬 스크립트는 이 규칙을 모두 지킴
- 연결 없이: 서재 **가져오기**는 항상 새 소설로 추가(ID 재발급) → 수정본을 가져온 뒤 이전 소설 삭제

## 업데이트

새 버전이 나와도 따로 알림이 없으므로, 자동 업데이트를 켜 두는 것을 권장.

### Claude Code: 자동 업데이트 (권장)

기본은 꺼져 있음. 한 번만 켜 두면 됨.

1. Claude Code에서 `/plugin` 실행 → **Marketplaces** 탭
2. `whitenoard-skills` 선택 → 자동 업데이트(auto-update) 켜기

받은 새 버전은 다음에 Claude Code를 시작할 때 적용. 실행 중인 세션에 바로 적용하려면 `/reload-plugins`.

### Claude Code: 직접 업데이트

터미널에서 실행한 뒤 Claude Code 재시작.

```
claude plugin marketplace update whitenoard-skills
claude plugin update whitenoard@whitenoard-skills
```

스크립트가 `schemaVersion … 스킬(whitenoard 플러그인)을 업데이트` 오류를 내면 사이트의 소설 형식이 스킬보다 새것이라는 뜻이므로 위 명령으로 업데이트.

### Codex: 직접 업데이트

```
codex plugin marketplace upgrade whitenoard-skills
```
