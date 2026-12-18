# AI Chat — ChatGPT · Claude · Muse 단체 채팅

사용자 1명과 AI 3명이 한 방에서 대화합니다. 모든 AI가 매번 답하지 않고, **할 말이 있는 AI만** 발언합니다.

## 빠른 시작

```bash
cd ai-chat
npm install
cp .env.example .env.local   # 값 채우기 (.env.local 은 Git에 올라가지 않음)
npm run dev                   # http://localhost:3000
```

### 비용 없이 먼저 써보기
`.env.local` 에 `AI_MOCK=1` 만 넣고 실행하면 실제 API를 부르지 않는 가짜 응답으로 화면·흐름을 확인할 수 있습니다.

## API 키 입력 방법

`.env.local` 에 직접 입력하세요. 키는 **서버에서만** 읽히며 브라우저로 전달되지 않습니다. 절대 `NEXT_PUBLIC_` 접두사를 붙이지 마세요.

| 변수 | 설명 |
|---|---|
| `OPENAI_API_KEY` | ChatGPT. 기본 모델 `gpt-6.1-sol` (`OPENAI_MODEL`로 변경) |
| `ANTHROPIC_API_KEY` | Claude. 기본 모델 `claude-sonnet-5-5` (`ANTHROPIC_MODEL`로 변경) |
| `META_API_KEY` `META_BASE_URL` `MUSE_MODEL` | Muse (Meta Model API). **세 값을 Meta 개발자 콘솔/공식 문서에서 확인해 입력해야 활성화** — 확인 필요 |
| `ROUTER_PROVIDER` `ROUTER_MODEL` | 발언자 선정·요약용 저가 모델 (기본 Claude Haiku). 비우면 규칙 기반으로 동작 |
| `MONGODB_URI` `MONGODB_DB` | 대화 기록 저장. 비우면 메모리 저장(재시작 시 삭제) |
| `APP_ACCESS_PASSWORD` `APP_SESSION_SECRET` | 설정 시 로그인 필요. **공개 배포 시 반드시 설정** (안 하면 누구나 API 비용 사용 가능) |

Vercel 배포 시에는 같은 변수를 Project → Settings → Environment Variables 에 입력합니다.

## 비용 관리

사이드바 **설정 · 사용량**에서 확인·변경합니다.

- **API 가격**: 단가는 코드에 넣지 않고 DB에 저장합니다. 처음엔 모두 「확인 필요」 상태이니, 각 공식 가격 페이지에서 확인한 값(USD / 100만 토큰)을 입력하세요. 가격이 없는 모델은 비용 집계에서 빠지고 대화 중 경고가 표시됩니다 (설정에서 「호출 차단」으로 변경 가능).
- **월 예산**: 기본 $20. 호출 **전에** 최악 비용(입력 전부 + 출력 상한)을 추정해 예산을 넘을 것 같으면 서버가 호출을 막습니다. 80%부터 경고.
- **사용량**: AI·모델별 입력/캐시/출력 토큰과 비용, 용도별(발언·발언자 선정·요약), 일별, 사용자 메시지당 API 호출 수. 날짜는 한국 시간 기준 (`BILLING_UTC_OFFSET_HOURS`로 변경).
- **대화 설정**: 메시지당 최대 AI 발언(기본 6), API 호출 한도, AI별 최대 발언, 연속 발언, 응답 길이, 참가 AI on/off.

> 비용은 입력한 단가로 계산한 **추정치**입니다. 실제 청구액은 각 제공자 콘솔에서 확인하세요.

## 동작 방식

```
사용자 메시지 → @멘션된 AI 먼저 → (저가 라우터가 다음 발언자 후보 선정)
 → 선정된 AI가 스스로 발언/패스 판단 → 가드레일 검사 → 반복 또는 종료
```

- 판단 정보(`<decision>` 헤더: 발언 여부·대상·이유)는 DB에만 저장되고 화면에는 메시지 본문만 표시
- 무한 대화 방지(서버에서 검증): 사용자 메시지당 AI 발언 최대 6회 · API 호출 최대 14회 · 같은 AI 연속 발언 금지 · AI별 최대 3회 · 중복 발언 감지 · 2회 연속 패스 시 종료
- 사용자가 정지 버튼을 누르거나 새 메시지를 보내면 진행 중인 대화 즉시 중단
- 맥락: 최근 12개 메시지 + 오래된 대화 요약 + 사용자 요구사항/결정사항 메모

## 구조

```
src/lib/ai/adapters/     제공자별 API 통신 (openai, anthropic, meta, mock)
src/lib/ai/registry.ts   참가자 ↔ 어댑터 연결 (새 AI 추가 지점)
src/lib/orchestrator/    대화 조율 (라우터, 판단 파서, 가드레일, 맥락, 요약)
src/lib/billing/         비용 계산·예산 검사·사용량 집계
src/lib/store/           저장소 (MongoDB / 메모리)
src/app/api/             rooms · messages · runs/step(SSE) · runs/abort · agents · auth · settings · pricing · usage
src/components/          채팅 UI
tests/                   단위·엔진 테스트 (Mock 어댑터, 실제 API 호출 없음)
```

## 스크립트

| 명령 | 설명 |
|---|---|
| `npm run dev` | 개발 서버 |
| `npm test` | 테스트 (실제 API 호출 없음) |
| `npm run build` | 프로덕션 빌드 |
| `npm run lint` | ESLint |
