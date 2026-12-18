# AI Group Chat — Phase 1 조사 결과 및 개발 계획서

> 작성일: 2026-12-18 · 상태: **승인 대기** (이 단계에서는 코드를 수정하지 않았습니다)
> 표기: ✅ 확인됨 · ⚠️ **확인 필요** · ❓ 사용자 결정 필요

---

## 0. 요약

| 항목 | 결론 |
|---|---|
| 현재 저장소 | `linknamu` = **링크나무(Link in Bio)** 서비스. AI 채팅 관련 코드는 전혀 없음 |
| 재사용 가능한 것 | Next.js 14 App Router, TypeScript, Tailwind(다크모드 class), MongoDB 드라이버 + 연결 캐시 패턴, `.env.local` 규칙 |
| OpenAI / Anthropic | 둘 다 서버 SDK·스트리밍·토큰 사용량 응답 제공. **모델 ID·단가는 설정값으로 분리**하고 단가는 ⚠️ 확인 필요로 시작 |
| Muse | 가장 유력한 후보는 **Meta의 Muse Spark (Meta Model API)**. 단, 공식 문서를 직접 열람하지 못해 엔드포인트·인증은 ⚠️ **확인 필요** → 사용자 확인 전까지 **연동 미완료** 상태로 둠 |
| 권장 아키텍처 | **저비용 라우터(발언자 선정) + 선정된 AI의 자기 판단(발언/패스) + 오케스트레이터의 하드 가드레일**. 어댑터 계층과 조율 계층 완전 분리 |
| 가장 큰 리스크 | ① 인증 없는 공개 배포 시 API 비용 탈취 ② Vercel 함수 실행 시간 제한 ③ 스트리밍 중 구조화 판단 파싱 |

---

## 1. 현재 프로젝트 구조와 구현 상태 ✅

```
linknamu/
├─ CLAUDE.md, PRD.md         # 링크나무 서비스 정의
├─ .env.example              # MONGODB_URI, MONGODB_DB
├─ src/app/page.tsx          # 프로필 + 링크 카드 페이지 (동적 렌더링)
├─ src/app/api/click/route.ts# 링크 클릭 수 GET/POST
├─ src/components/           # LinkCard, Profile, SocialIcons, ThemeToggle
├─ src/data/profile.ts       # 프로필·링크 데이터
└─ src/lib/mongodb.ts        # MongoClient 전역 캐시, clicks 컬렉션
```

- 의존성: `next@14.2.35`, `react@18`, `mongodb@^7.9`, `tailwindcss@3.4`, `typescript@5`
- 테스트 프레임워크 없음, AI SDK 없음, 인증 없음
- `.gitignore`에 `.env*.local` 포함 ✅ (단 `.env` 자체는 미포함 → 추가 필요)
- 실행 환경 Node 22 ✅

### ❓ 결정 필요: 어디에 만들 것인가
이 저장소의 CLAUDE.md는 "링크나무"를 정의하고 있고, 작업 원칙상 기존 기능을 변경하면 안 됩니다.

| 선택지 | 장점 | 단점 |
|---|---|---|
| **A. 같은 저장소에 `/chat` 라우트로 추가** | 기존 스택·Mongo 연결 재사용, 링크나무에서 링크로 연결 가능 | 서로 다른 두 제품이 한 저장소에 섞임, CLAUDE.md 갱신 필요 |
| **B. 새 저장소 (권장)** | 책임 분리, 독립 배포·예산·환경변수 | 초기 셋업 1회 필요 |

권장: **B**. 두 서비스의 수명·배포·보안 요구(유료 API 키)가 달라 분리가 안전합니다. A를 선택하더라도 기존 파일은 수정하지 않고 `src/app/chat`, `src/lib/ai/*` 등에만 추가합니다.

---

## 2. OpenAI · Anthropic API 연동 방법

### 2-1. 공통 원칙
- 서버(Route Handler)에서만 호출, 키는 `process.env`에서만 읽음
- 모델 ID는 환경변수/설정으로 주입 (`OPENAI_MODEL`, `ANTHROPIC_MODEL`) — 코드 하드코딩 금지
- 응답의 `usage`(입력/출력/캐시 토큰)를 그대로 기록하여 비용 계산

### 2-2. OpenAI
| 항목 | 내용 | 상태 |
|---|---|---|
| SDK | 공식 `openai` npm 패키지 | ✅ |
| API | Responses API(신규 권장) / Chat Completions(호환용) | ✅ (스트리밍 이벤트 상세는 구현 시 공식 레퍼런스로 재확인) |
| 스트리밍 | `stream: true` → SSE 이벤트 | ✅ |
| 중단 | 요청에 `AbortSignal` 전달 | ✅ |
| 토큰 사용량 | 응답 `usage` 필드 (캐시 토큰 포함) | ✅ |
| 사용 모델 | 대화용 1개 + (선택) 라우터/요약용 저가 모델 1개 | ⚠️ 확인 필요 — 검색된 가격표 스냅샷끼리 모델명·단가가 서로 달라 확정 불가 |
| 단가 | [공식 가격 페이지](https://developers.openai.com/api/docs/pricing) | ⚠️ 확인 필요 |
| 참고 | Batch API 50% 할인(비동기, 실시간 채팅엔 부적합), 일정 길이 이상 프롬프트 자동 캐싱 | ⚠️ 캐싱 조건 세부 확인 필요 |

### 2-3. Anthropic (Claude)
| 항목 | 내용 | 상태 |
|---|---|---|
| SDK | 공식 `@anthropic-ai/sdk` | ✅ |
| API | Messages API (`system` 별도 필드, `max_tokens` 필수) | ✅ |
| 스트리밍 | `messages.stream()` / `stream: true` SSE | ✅ |
| 프롬프트 캐싱 | `cache_control` 로 시스템 프롬프트·요약 캐싱 → 반복 입력 비용 절감 | ✅ |
| 토큰 사전 계산 | `count_tokens` 엔드포인트 | ✅ (과금 여부·속도 제한 ⚠️ 확인 필요) |
| 모델 후보 | `claude-sonnet-5-5`(대화), `claude-haiku-5-5`(라우터/요약 후보) | ⚠️ 사용자 선택 필요 |
| 단가 | [공식 가격 페이지](https://platform.claude.com/docs/en/about-claude/pricing) | ⚠️ 확인 필요 — 캐시된 페이지 버전이 서로 달라 수치 미기재 |

---

## 3. Muse 조사 결과 ⚠️ 확인 필요

### 3-1. 후보
조사 결과 "Muse"라는 이름의 텍스트 대화 LLM으로는 **Meta Superintelligence Labs의 Muse Spark** 계열이 가장 유력합니다.

| 항목 | 조사 내용 | 출처 신뢰도 |
|---|---|---|
| 제공자 | Meta — **Meta Model API** ([dev.meta.ai](https://dev.meta.ai/products/meta-model-api)) | Meta 공식 제품 페이지 존재 |
| 모델 | `muse-spark-1.1` / `1.2` / `1.3` | Meta 페이지 모델표(검색 요약 기준) |
| 단가 | 입력 $1.25 / 캐시 입력 $0.15 / 출력 $4.25 (1M 토큰당), 1M 컨텍스트 | Meta 페이지 기준으로 보고됨, **직접 열람 못 함 → 확인 필요** |
| Contributor 요금제 | 더 저렴하나 **프롬프트·응답을 Meta 학습에 사용 허용** 조건 | 개인정보 측면에서 **기본 비활성 권장** |
| Base URL | `https://api.meta.ai/v1` | 제3자 가이드만 → **확인 필요** |
| 인증 | Bearer API 키 (Meta 개발자 콘솔 발급) | 제3자 가이드만 → **확인 필요** |
| 요청 형식 | OpenAI 호환 Chat Completions / Responses, Anthropic 호환 Messages 지원 | 제3자 가이드만 → **확인 필요** |
| 이용 가능 지역 | "미국 한정 프리뷰" vs "9월 전세계 GA" — 출처 간 **충돌** | **확인 필요 (한국에서 사용 가능한지)** |

다른 동명 서비스(예: Microsoft의 게임 월드 모델 "Muse", 영상 호스팅 muse.ai 등)는 채팅 LLM API가 아니므로 제외했습니다. 비공식 래퍼(`useapi/muse-api` 등)는 사용하지 않습니다.

### 3-2. 처리 방침
1. 사용자가 **"Muse = Meta Muse Spark"** 임을 확인하고, 공식 문서 URL 또는 콘솔에서 base URL·모델 ID를 알려주시기 전까지 Muse 어댑터는 **`status: "unverified"` 로 비활성**합니다.
2. 확인되면, 문서상 OpenAI 호환이 맞을 경우 **추가 라이브러리 없이** `openai` SDK에 `baseURL`만 바꿔 어댑터를 구현합니다(호환 여부는 실제 1회 호출로 검증).
3. 그 전까지 UI에는 Muse가 "연동 미완료"로 표시되고 라우팅 대상에서 제외됩니다. 나머지 시스템은 2개 AI로도 완전히 동작하도록 설계합니다.

---

## 4. 전체 시스템 아키텍처

```
┌──────────── Browser (Next.js Client) ────────────┐
│ ChatRoom UI · RoomList · Settings · UsageDashboard │
│  └ fetch + ReadableStream(SSE) · AbortController   │
└───────────────────────┬───────────────────────────┘
                        │ HTTPS (키 없음)
┌───────────────────────▼───────────────────────────┐
│ Next.js Route Handlers (Node runtime, 서버 전용)    │
│  /api/rooms  /api/runs  /api/settings  /api/usage   │
│        │                                           │
│  ┌─────▼──────────── Orchestrator ───────────────┐  │
│  │ Router(발언자 선정) → Speaker 호출 → Guards     │  │
│  │ ContextBuilder · BudgetGuard · DuplicateCheck │  │
│  └─────┬─────────────────────────────────────────┘  │
│        │ 공통 인터페이스 LLMAdapter                  │
│  ┌─────▼─────┬──────────────┬──────────────┐        │
│  │ OpenAI    │ Anthropic    │ Muse(Meta)   │  ← 어댑터 │
│  └───────────┴──────────────┴──────────────┘        │
│  Persistence (MongoDB) · Pricing/Usage Service      │
└────────────────────────────────────────────────────┘
```

### 4-1. 계층 분리
| 계층 | 책임 | 의존 방향 |
|---|---|---|
| `lib/ai/adapters/*` | 제공자 API 호출, 스트림을 **공통 이벤트**로 변환, usage 정규화 | 외부 SDK만 |
| `lib/ai/registry.ts` | 참가자 정의(이름, 멘션 핸들, 색, 페르소나, 어댑터, 모델, 활성 여부) | 어댑터 |
| `lib/orchestrator/*` | 라우팅·판단 파싱·가드레일·종료 조건 | registry, context, budget (어댑터 구현은 모름) |
| `lib/context/*` | 최근 N개 + 요약 + 고정 메모 조립 | DB |
| `lib/billing/*` | 가격 설정, 사전 비용 추정, 사용량 기록, 예산 검사 | DB |
| `app/api/*` | 입력 검증, 인증, 스트리밍 응답 | orchestrator |

### 4-2. 어댑터 인터페이스 (설계안)
```ts
interface LLMAdapter {
  id: string;                         // "openai" | "anthropic" | "meta"
  status: "ready" | "unverified" | "missing_key";
  stream(req: {
    model: string;
    system: string;
    messages: { role: "user" | "assistant"; content: string }[];
    maxOutputTokens: number;
    signal: AbortSignal;
  }): AsyncIterable<
    | { type: "delta"; text: string }
    | { type: "done"; usage: { input: number; output: number; cachedInput?: number } }
    | { type: "error"; retryable: boolean; message: string }
  >;
}
```
새 AI 추가 = 어댑터 파일 1개 + registry 항목 1개. 오케스트레이터 수정 없음.

---

## 5. AI 간 자유 대화 — 가장 효율적인 구조

### 5-1. 검토한 방식
| 방식 | 사용자 메시지당 호출 | 판단 독립성 | 비용 | 평가 |
|---|---|---|---|---|
| ① 순차 응답 (모두 답변) | 3+ | 없음 | 높음 | 요구사항 위반 |
| ② 매 라운드 전원 폴링 (각자 발언/패스 판단) | 라운드×3 | 높음 | **매우 높음** (패스해도 입력 토큰 전액 과금) | 비효율 |
| ③ 중앙 라우터만 결정 | 라운드×(1+1) | 낮음 (라우터가 대신 판단) | 낮음 | 개성 약화 |
| **④ 하이브리드 (권장)** | 라운드×(저가 라우터 1 + 발언자 1) | 높음 (발언자가 거부 가능) | 낮음 | ✅ |

### 5-2. 권장 흐름 (하이브리드)
1. **멘션 파싱 (코드, 무료)**: `@ChatGPT/@Claude/@Muse` 감지 → 해당 AI를 첫 발언자로 확정(라우터 생략).
2. **라우터 (저가 모델 1회, 짧은 출력)**: 최근 대화 요약 + 마지막 발언들 + 참가자 역할을 보고 JSON 반환
   ```json
   { "candidates": [{ "agent": "claude", "intent": "rebut", "reason": "ChatGPT의 비용 가정 누락" }],
     "stop": false, "stopReason": null }
   ```
   `intent` ∈ `answer | add | rebut | expertise | ask_user`. 상황 A~E에 대응.
   `stop: true` 이면 라운드 종료(상황 D: 아무도 기여할 것 없음).
3. **발언자 호출 (스트리밍)**: 선정된 AI는 자기 페르소나로 **먼저 판단 헤더를 출력한 뒤 본문**을 작성
   ```
   <decision>{"speak":true,"target":"chatgpt","reason":"근거 보완"}</decision>
   실제 메시지 본문...
   ```
   - 서버는 헤더가 닫힐 때까지 버퍼링 → 판단은 DB에만 저장(4-2 요구: 판단과 메시지 분리)
   - `speak:false` 면 본문 없이 종료, **사용자에게 아무것도 표시하지 않음** (라우터가 틀렸을 때 AI 스스로 거부 = 독립적 판단 보장)
4. **가드레일 검사 (코드)** 후 다음 라운드 또는 종료.

> 라우터 모델은 설정에서 선택(기본: 가장 저렴한 연결된 모델). "정밀 모드"(방식 ②) 토글을 설정에 두어 비용을 감수하고 전원 판단을 받을 수도 있게 합니다.

### 5-3. 무한 대화 방지 (오케스트레이터 하드 규칙)
| 규칙 | 기본값 (설정에서 변경) |
|---|---|
| 사용자 메시지당 AI 추가 발언 최대 | **6** |
| 사용자 메시지당 API 호출 최대 (라우터 포함) | 14 |
| 동일 AI 연속 발언 | 금지 (연속 1회까지) |
| 동일 AI 한 런에서 최대 발언 | 3 |
| 중복 감지 | 새 메시지와 최근 메시지 간 n-gram/토큰 자카드 유사도 ≥ 0.8 → 표시 안 함·런 종료 |
| 진전 없음 | 연속 2회 `speak:false` 또는 라우터 `stop` → 종료 |
| 사용자 중단 | 클라이언트 Abort → 서버 signal 전파 → 진행 중 스트림 취소, 런 `aborted` |
| 사용자 개입 | 새 사용자 메시지 전송 시 진행 중 런 자동 중단 후 새 런 시작 |
| 예산 | 사전 추정 비용이 월 예산 잔액 초과 시 호출 차단 |

모든 제한은 **서버에서 DB의 run 문서 카운터로 검증**(클라이언트 값 신뢰 안 함).

### 5-4. 대화 맥락 관리
```
[시스템] 공통 규칙 + AI별 페르소나           ← 캐시 대상
[고정 메모] 사용자 요구사항·결정사항 (최대 ~500토큰) ← 캐시 대상
[요약] 오래된 대화 요약 (최대 ~800토큰)        ← 캐시 대상
[최근] 최근 12개 메시지 원문 (발화자 이름 포함)
```
- 요약/메모 갱신: 요약 안 된 메시지가 20개를 넘으면 저가 모델로 1회 요약(런 종료 후 비동기)
- 멀티 화자 표현: 각 제공자 API는 user/assistant 2역할만 있으므로, **자기 발언 = assistant, 사용자·다른 AI 발언 = user 역할에 `[Claude]: ...` 처럼 이름 접두**로 변환
- 라우터에게는 원문 대신 요약 + 마지막 3~4개 메시지만 전달

---

## 6. 주요 기능별 구현 방법

| 기능 | 구현 |
|---|---|
| 실시간 표시 | `POST /api/runs/:id/step` 응답을 SSE 스트림(`text/event-stream`)으로, 클라이언트는 `fetch`+`ReadableStream` 파싱. 추가 라이브러리 없음 |
| 실행 방식 | **클라이언트 구동 스텝 루프**: 한 요청 = 한 라운드(라우터+발언자). 서버가 run 상태로 다음 스텝 허용 여부 판단 → Vercel 실행 시간 제한 회피, 탭 닫으면 자연 종료 |
| 프로필 구분 | registry의 이름·색·아바타 이니셜, 메시지 버블 좌측 아바타 |
| 시간 표시 | `createdAt` → `Intl.DateTimeFormat('ko-KR')` |
| 생성 중 상태 | SSE `typing` 이벤트 → "Claude가 입력 중…" 표시 (라우터 단계엔 "생각 중…") |
| 중단 | 정지 버튼 → AbortController.abort() + `POST /api/runs/:id/abort` |
| 대화방 CRUD | `/api/rooms` GET/POST, `/api/rooms/:id` GET/DELETE (메시지·런 연쇄 삭제) |
| 멘션 | 입력창 `@` 입력 시 자동완성, 서버에서 정규식으로 재파싱(클라 값 신뢰 안 함) |
| 설정 화면 | 최대 발언 수, 연속 제한, 라우터 모델, 월 예산, 참가자 on/off, 가격표 편집 |
| 사용량 대시보드 | 일/월별 AI별 토큰·비용, 사용자 메시지당 호출 수 (Mongo aggregate) |
| 재시도 | 429/5xx/네트워크 오류만 지수 백오프 최대 2회, 스트림 시작 후 실패는 재시도 안 함(중복 과금 방지) |
| 접근 보호 | ❓ 개인용이라도 공개 URL이면 비용 탈취 위험 → `APP_ACCESS_PASSWORD` 기반 서명 쿠키 미들웨어(라이브러리 불필요) 권장 |

---

## 7. 데이터베이스 구조 (MongoDB)

```ts
rooms      { _id, title, createdAt, updatedAt, participants: string[], summary?: string,
             summarizedUntil?: ObjectId, memory: { kind: "requirement"|"decision", text }[] }

messages   { _id, roomId, runId?, author: "user"|"openai"|"anthropic"|"meta",
             content, mentions: string[], createdAt,
             decision?: { speak, target, reason, intent },   // UI 미표시
             status: "complete"|"aborted"|"error" }
             index: { roomId: 1, createdAt: 1 }

runs       { _id, roomId, userMessageId, status: "running"|"done"|"aborted"|"limit"|"budget",
             aiTurns, apiCalls, lastSpeaker, consecutivePasses, endReason, createdAt }

usage      { _id, runId, roomId, provider, model, purpose: "speak"|"router"|"summary",
             inputTokens, cachedInputTokens, outputTokens,
             costUsd: number|null, priceStatus: "verified"|"unverified", createdAt }
             index: { createdAt: 1, provider: 1 }

pricing    { _id: "<provider>:<model>", inputPerMTok: number|null, cachedInputPerMTok,
             outputPerMTok, status: "verified"|"unverified", sourceUrl, checkedAt }

settings   { _id: "global", maxAiTurns: 6, maxApiCalls: 14, maxConsecutiveSameAgent: 1,
             maxTurnsPerAgent: 3, monthlyBudgetUsd: number|null, warnAtPercent: 80,
             routerModel, participants: { [id]: { enabled, model } } }
```
- 가격은 코드가 아닌 `pricing` 컬렉션(초기 시드는 모두 `null` + `unverified`). 가격이 null인 모델은 비용 "확인 필요"로 표시하고 **예산 검사 시 보수적으로 처리**(설정: 차단 또는 경고만).
- 기존 `clicks` 컬렉션은 건드리지 않음(같은 저장소 선택 시에도 DB 이름 분리 권장: `MONGODB_DB_CHAT`).

---

## 8. API 호출 및 메시지 전달 흐름

```
사용자 전송
 └ POST /api/rooms/:id/messages  {content}
     ├ 인증·길이(≤4000자) 검증, 멘션 파싱
     ├ 진행 중 run 있으면 aborted 처리
     ├ message 저장, run 생성 → { runId }
클라이언트 루프: while (!done)
 └ POST /api/runs/:runId/step   (SSE)
     ├ run 카운터·예산 검사 ─(초과)→ event: end {reason}
     ├ 발언자 결정: 멘션 대기열 → 없으면 Router 호출(usage 기록)
     │   └ stop → event: end {reason:"no_contribution"}
     ├ 사전 비용 추정 (컨텍스트 토큰 추정 + maxOutputTokens 최악치) → 초과 시 end/warn
     ├ event: typing {agent}
     ├ adapter.stream() → 헤더 파싱 → event: delta {text}...
     ├ speak:false → 메시지 미생성, consecutivePasses++
     ├ 중복 검사 → 중복이면 폐기 + end
     ├ message·usage 저장, run 카운터 갱신
     └ event: message {id, agent, createdAt} / end?
```

---

## 9. 예상 API 비용 분석 (구조 기준, 단가는 변수)

단가가 확정되지 않았으므로 **토큰량 기준**으로 산정합니다. (단가 P_in, P_out은 $/1M 토큰)

| 호출 | 입력 토큰(추정) | 출력 토큰(상한) |
|---|---|---|
| 라우터 | ~1,500 | ~150 |
| 발언자 | ~3,000 (시스템·메모·요약·최근 12개) | 600 (`max_tokens`) |
| 요약 (20메시지마다) | ~4,000 | ~600 |

- 사용자 메시지 1개 평균(가정: 라운드 3회) ≈ 라우터 3 + 발언 3 → 입력 ~13,500, 출력 ~2,250
- 최악(6라운드 상한) ≈ 입력 ~27,000, 출력 ~4,500
- 예) 발언자 단가가 Muse Spark 보고치($1.25/$4.25)라면 평균 약 $0.026/메시지 — **⚠️ 단가 확인 전 참고용**, 라우터는 저가 모델이면 그 이하
- 캐싱 적용 시 시스템·메모·요약(입력의 약 40~50%)이 캐시 단가로 내려감

---

## 10. API 비용 절감 방안
1. **필요한 AI만 호출** (하이브리드 라우터) — 전원 폴링 대비 발언자 호출 약 1/3
2. 라우터·요약은 **저가 모델**, 라우터 출력은 짧은 JSON
3. 멘션 시 첫 라운드 라우터 생략
4. **프롬프트 캐싱**: 고정 prefix(시스템→메모→요약)를 앞에 두는 순서 고정 (Anthropic `cache_control`, OpenAI·Meta 자동/캐시 단가 ⚠️ 조건 확인 필요)
5. 컨텍스트 윈도 제한(최근 12개) + 요약
6. `max_tokens` 상한, 채팅체 짧은 답변 지시
7. 중복·진전 없음 조기 종료
8. 사전 비용 추정 + 월 예산 하드 리밋 + 80% 경고
9. Meta Contributor 요금제는 저렴하지만 데이터 학습 동의 조건 → 기본 off

---

## 11. 예상되는 기술적 문제와 대응

| 문제 | 대응 |
|---|---|
| Vercel 함수 최대 실행 시간 (플랜별 상이, ⚠️ 확인 필요) | 한 요청 = 한 라운드 구조, `maxDuration` 설정 |
| 스트리밍 중 구조화 판단 파싱 | `<decision>` 헤더 우선 출력 규약 + 헤더 파싱 실패 시 `speak:true`로 간주하지 않고 폐기(안전 측) |
| 모델이 헤더를 빠뜨리거나 JSON 깨짐 | 헤더 미검출 시 1회 비스트리밍 재요청 없이 폐기·로그 → 프롬프트 개선 |
| 멀티 화자 역할 매핑 | 이름 접두 + 자기 발언만 assistant, 연속 동일 role 병합 (Anthropic은 교대 필요) |
| AI가 다른 AI 흉내/대신 발언 | 시스템 규칙 + 출력 내 `[Name]:` 접두 제거 후처리 |
| 서로 칭찬만 반복(동의 루프) | 라우터 `intent=add`일 때 "새 정보 1개 이상" 요구, 중복 유사도 검사 |
| 중단 후 과금 | Abort 시점까지 생성 토큰은 과금 가능 → 부분 usage 기록(스트림 마지막 usage 미수신 시 추정치 + `estimated:true`) |
| 동시 요청(더블 클릭) | run 문서 `status` 조건부 업데이트로 스텝 직렬화 |
| 제공자 장애 | 해당 AI만 오류 메시지 표시, 런은 다른 AI로 계속 |
| Muse API 지역 제한 | 확인 전 비활성, 사용 불가 시 2-AI 모드 |
| 비용 탈취 | 접근 비밀번호 + 서버측 예산 + 요청 속도 제한(메모리/DB 기반 간단 구현) |

---

## 12. 보안
- 키: `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `META_API_KEY` — 서버 전용(`NEXT_PUBLIC_` 접두 금지), `import "server-only"` 로 클라이언트 번들 유입 차단
- `.gitignore`에 `.env` 추가, `.env.example`엔 키 이름만
- 에러 로깅 시 요청 헤더·키 제거한 메시지만 기록
- 모든 API 입력 검증(길이, ObjectId 형식, enum), 설정값 범위 검증(예: maxAiTurns 0~20)
- 비용·횟수 제한은 서버 DB 기준으로 재검증

---

## 13. 라이브러리 계획 (최소화)
| 패키지 | 이유 | 대안 검토 |
|---|---|---|
| `openai` | 공식 SDK: 스트림 파싱·재시도·타입. Muse가 OpenAI 호환이면 재사용 | fetch 직접 구현은 SSE 파싱 버그 위험 |
| `@anthropic-ai/sdk` | 공식 SDK: 스트리밍·캐싱·count_tokens | 동일 |
| `vitest` (dev) | 오케스트레이터·가드레일·비용 계산 단위 테스트 | 테스트 도구가 현재 없음 |

입력 검증은 직접 작성(zod 미도입), UI 라이브러리·상태관리 라이브러리 미도입.

---

## 14. 개발 단계별 완료 기준

| Phase | 작업 | 완료 기준 |
|---|---|---|
| **2. 기본 시스템** | 구조 정리, 채팅 UI(모바일 우선), Mongo 컬렉션, `.env.example`, 어댑터 3종(Muse는 미검증 스텁), 접근 보호 | 대화방 생성/삭제/불러오기 동작, **Mock 어댑터**로 스트리밍 표시·중단 확인, 키 미설정 시 친절한 상태 표시, 빌드·lint 통과 |
| **3. 대화 시스템** | 라우터, 판단 헤더 파서, 런 루프, 멘션, 가드레일, 맥락 조립·요약 | Mock 기반 테스트: 멘션 우선, `speak:false` 미표시, 6회 상한, 연속 발언 금지, 중복 종료, 중단 즉시 정지 모두 통과. 실제 API 소량 수동 확인(사용자 승인 후) |
| **4. 비용 관리** | usage 기록, pricing 설정, 사전 추정, 예산 차단·경고, 대시보드 | 고정 usage 픽스처로 비용 합계 정확성 테스트 통과, 가격 null → "확인 필요" 표시, 예산 초과 시 서버가 호출 거부 |
| **5. 검증** | 개별 AI·AI 간·멘션·무한루프·오류/재시도·비용·모바일 | 단위 테스트 + Playwright 모바일/데스크톱 스크린샷, 실제 API 테스트는 **승인된 호출 수 이내**로만 진행 후 결과 보고 |

---

## 15. 승인 전 필요한 사용자 결정 ❓
1. **저장소 위치**: 새 저장소(권장) vs 링크나무 저장소에 `/chat` 추가
2. **Muse 정체 확인**: Meta Muse Spark (Meta Model API)가 맞는지, 맞다면 공식 문서 URL·모델 ID·한국에서 키 발급 가능 여부
3. **사용 모델**: ChatGPT/Claude 대화용 모델과 라우터용 저가 모델 (비용·품질 선택)
4. **접근 보호**: 배포 시 비밀번호 보호 적용 여부
5. **월 예산 초기값** 및 가격 미확인 모델의 처리(차단 vs 경고만)

---

### 참고 출처
- OpenAI 가격: https://developers.openai.com/api/docs/pricing
- Anthropic 가격: https://platform.claude.com/docs/en/about-claude/pricing
- Meta Model API: https://dev.meta.ai/products/meta-model-api
- (제3자, 교차 확인용) https://www.layer3labs.io/guides/meta-model-api-guide · https://foundrysoft.co/blog/meta-model-api-muse-spark-getting-started · https://skills-hub.ai/blog/meta-muse-spark-1-1-model-api-preview-2026 · https://www.unite.ai/meta-opens-muse-realtime-voice-to-developers-through-model-api/

---

## 16. 사용자 결정 반영 (2026-12-18)
- 위치: 저장소 내 새 폴더 `ai-chat/` (경로 공백 문제로 하이픈 사용, 표시 이름 "AI Chat")
- Muse: Meta Muse (Meta Model API) 확정. base URL·모델 ID는 사용자가 콘솔에서 확인 후 입력
- 모델: ChatGPT = `gpt-6.1-sol` (OpenAI 문서 확인), Claude = `claude-sonnet-5-5`
- 월 예산: $20. 가격 미확인 모델은 **경고만** (차단하지 않음) — Phase 4에서 구현
- 라우터 모델·접근 비밀번호: 미정 → 기본 Claude Haiku, 비밀번호는 환경변수 설정 시 활성

## 17. 진행 상황
- [x] Phase 2 기본 시스템 — 채팅 UI, 저장소(MongoDB/메모리), 어댑터 3종 + Mock, 접근 보호
- [x] Phase 3 대화 시스템 — 멘션, 라우터, 판단 헤더, 가드레일, 맥락·요약 (Mock 테스트 30개 통과)
- [x] Phase 4 비용 관리 — 가격 설정(DB, 기본 확인 필요), 호출 전 비용 추정, 월 예산 $20 차단·80% 경고, 미확인 가격 경고, 설정·사용량 화면 (테스트 45개 통과)
- [ ] Phase 5 검증 — 실제 API 소량 테스트 (사용자 승인 후)
