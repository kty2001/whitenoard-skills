# whitenoard-skills

웹소설 기획 · 집필용 Claude Code 플러그인 마켓플레이스.

## 설치

```
/plugin marketplace add kty2001/whitenoard-skills
/plugin install whitenoard@whitenoard-skills
```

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

동봉 스크립트는 Node 18 이상 필요 (외부 패키지 없음).

## 업데이트

```
/plugin marketplace update whitenoard-skills
```

Codex:

```
codex plugin marketplace upgrade whitenoard-skills
```
