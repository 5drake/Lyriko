# Lyriko

> 일본어 노래의 **후리가나 · 한국어 발음(촉음/다중독음 자동 판별) · 한국어 해석 · AI 음소 정밀 싱크 · 1080p MP4 가라오케 영상**을 한곳에서 만드는 스튜디오

- **Live Demo (Web)**: https://5drake.github.io/Lyriko/
- **GitHub**: https://github.com/5drake/Lyriko
- **Portable Worker Releases**: https://github.com/5drake/Lyriko/releases

---

## 두 가지 화면

- **노래방 (기본)**: 가사 화면을 넓게 쓰고, `리모컨` 버튼이나 `R` 키로 리모컨을 띄웁니다. 공유 라이브러리와 새 곡을 찾아 `시작` 또는 `예약`을 누르면 다음 곡까지 이어서 재생합니다. 원곡·MR·노래방 반주, 빠르기, 가사 싱크를 바꾸고 긴 간주는 건너뛸 수 있습니다. 키 조절은 로컬 워커를 켜면 됩니다. 휴대폰에서도 같은 화면으로 동작합니다.
- **편집**: 가사·발음·싱크·스타일을 다듬고 MP4로 저장하는 화면입니다. 마지막에 쓴 화면을 기억합니다.

---

## 주요 특징

- **원클릭 YouTube 곡 검색 & 4트랙 자동 매칭**: 원곡 + MR(반주) + 노래방 + 가사/싱크 후보를 한 번에 비교·선택하고, AI 싱크 완료 시 공유 라이브러리에 자동 등록됩니다.
- **정교한 일본어 → 한국어 발음 엔진**: Kuromoji 형태소 분석 기반으로 촉음(`っ` → `ㅅ` 받침), 장음, 요음, 한자 다중독음 후보 칩(1클릭 교정)을 제공합니다.
- **AI 보컬 분리 & 음소 정밀 싱크**: 로컬 GPU(BS-RoFormer + Meta MMS-FA Forced Alignment)로 보컬을 분리하고 단어 단위 와이프 타이밍을 맞춥니다.
- **프리미어 스타일 정밀 편집**: `,` / `.` 1프레임 이동 + 오디오 스크럽 재생, `Shift + , / .` ±5프레임 점프, `Ctrl+Z / Ctrl+Y` 실행 취소, 소절·단어 청크별 타이밍 스탬프.
- **초경량 1080p Full HD MP4 내보내기**: 6종 테마 프리셋, 4종 루프 배경, 6종 실시간 오디오 비주얼라이저, WebCodecs GPU 고속 캡처 + x264 압축.

---

## 웹 전용 vs 로컬 GPU 워커 기능 구분

Lyriko는 저작권·컴퓨팅 비용 보호를 위해 **음원 다운로드·AI 연산·영상 인코딩은 사용자의 로컬 PC에서만 처리**하며, 공용 DB에는 타이밍·가사·발음 JSON 메타데이터만 저장합니다.

| 구분 | 가능한 작업 | 비고 |
| --- | --- | --- |
| **로컬 워커 없이 가능 (웹 전용)** | **새 곡 검색 후 바로 시작** (가사 · 후리가나 · 한국어 발음 자동 입력, 줄 단위 싱크)<br>가사 검색 · 직접 붙여넣기 (일반 텍스트 · LRC · SRT)<br>공유 라이브러리 곡 탐색·좋아요 및 **YouTube 스트리밍 바로 재생** *(외부 재생이 막힌 영상은 같은 곡의 다른 영상으로 자동 전환)*<br>**자동 저장 · 이어서 작업** (이 브라우저에 보관)<br>**원곡 · MR · 노래방 트랙 전환** 및 저장된 싱크 오프셋·배속 적용<br>가사 · 후리가나 · 발음 · 해석 · 타이밍 편집<br>화면 꾸미기(`테마 · 글자 · 배경 · 효과`)와 내 스타일 저장 | 별도 설치 없이 브라우저에서 즉시 사용·감상 *(첫 발음 변환 때 일본어 사전 약 17MB를 한 번 내려받습니다. 모바일 접속 시 편집 UI를 숨긴 전용 **모바일 노래방 모드**로 동작하며, 새 곡 추가·편집은 PC 지원)* |
| **로컬 워커 연결 시 가능 (내 PC GPU)** | 오디오/영상(`yt-dlp`) 다운로드 · 웹 후리가나 매칭 · 자동 번역<br>**실시간 키 조절(±6키)** · MR 자동 싱크 맞춤 · 겹쳐 듣기<br>AI 보컬 분리 및 음소 정밀 강제 정렬(Forced Alignment)<br>오디오 파형 · 스펙트럼 비주얼라이저 · `, / .` 1프레임 오디오 스크럽<br>**1080p / 60fps MP4 영상 파일 렌더링 및 저장** | [Lyriko-Worker-Portable](https://github.com/5drake/Lyriko/releases) 실행 (무설치·폴더 삭제 시 100% 제거) |

> **AI 작업 예상 시간 (4분 곡 보컬 분리 + 음소 정밀 싱크 기준)**: **RTX 3060** 약 `30~45초` · **RTX 5090** 약 `10~15초` *(최초 1회 AI 모델 다운로드 제외)*

---

## 공유 라이브러리 & 수정본 기여 방법

* **공유 라이브러리란?**
  음원 파일을 업로드하지 않고 **가사 · 후리가나 · 한국어 발음 · 해석 · 타이밍 메타데이터(JSON)** 만 저장해 나누는 공동 저장소입니다. 누군가 한 번 분석·등록해 둔 곡은 다른 사용자도 AI 대기 시간이나 로컬 워커 없이 **YouTube 스트리밍과 함께 바로 재생·감상**할 수 있습니다.
* **수정본을 올려 커뮤니티에 기여하는 방법 (3단계 · 로컬 워커 불필요)**:
  1. 상단 `곡 검색` → `공유 라이브러리`에서 다듬고 싶은 곡을 **불러오기** 합니다.
  2. 우측 `[가사 편집]`에서 한자 다중독음(1클릭 칩), 한국어 해석, 소절/단어 싱크를 교정합니다.
  3. 편집 화면 오른쪽 위 **`수정본 올리기`** 버튼을 누르고 닉네임과 고친 내용(예: `발음 수정`)을 적어 등록하면 **새 버전(`v2`, `v3`…)으로 기록되어 모든 사용자와 공유**됩니다. *(기존 버전은 버전 기록에 안전하게 보존되어 언제든 비교·복구할 수 있습니다.)*

---

## PC 최소 / 권장 사양

| 항목 | 웹 전용 (워커 없음) | 로컬 GPU 워커 최소 사양 | 로컬 GPU 워커 권장 사양 |
| --- | --- | --- | --- |
| **OS** | 브라우저 지원 모든 OS | Windows 10 / 11 (64-bit) | Windows 10 / 11 (64-bit) |
| **GPU / VRAM** | 제한 없음 | NVIDIA GTX 16 / RTX 20 이상 (VRAM 6 GB+) *(CPU 폴백 가능)* | **RTX 3060 (8\~12 GB) 이상** (최신 NVIDIA 드라이버) |
| **RAM** | 4 GB+ | 8 GB | 16 GB 이상 |
| **여유 저장공간** | 불필요 | **10 GB** *(PyTorch CUDA + AI 모델 1.8 GB + Node.js/Python)* | **15 GB 이상** |
| **사전 설치** | 없음 | 없음 *(첫 실행 시 Node.js·Python 폴더 내부 자동 구성)* | 없음 *(첫 실행 시 자동 구성)* |
| **AI 싱크 (4분 곡)** | 해당 없음 (공유 곡 즉시 감상) | GTX 1660·RTX 2060 약 60\~120초 / CPU 모드 수 분 | **RTX 3060 약 30\~45초 · RTX 5090 약 10\~15초** |

> - 포터블 워커는 **Windows 10/11 (64-bit) 전용**입니다. *(macOS · Linux 및 모바일에서는 웹 브라우저로 공용 라이브러리 감상·가사/스타일 편집·수정본 기여를 이용할 수 있습니다.)*
> - 최초 실행 시 Windows Defender SmartScreen("Windows의 PC 보호") 파란 창이 뜨면 **`[추가 정보]` → `[실행]`** 을 눌러 진행하며, Node.js · Python · PyTorch CUDA 자동 설치에 **약 3\~5분**이 소요되므로 완료될 때까지 검은 창을 닫지 마세요. *(2회차부터는 즉시 실행)*
> - 방화벽·사내망 등으로 포터블 Node.js 자동 다운로드가 실패하면 [nodejs.org](https://nodejs.org)에서 LTS 버전을 수동 설치하거나 터미널에서 `winget install OpenJS.NodeJS.LTS`를 실행한 뒤 `Lyriko-Worker.bat`를 다시 실행해 주세요.

---

## 단축키

| 단축키 | 동작 |
| --- | --- |
| `Ctrl + K` | 노래 찾기 (편집 화면에서는 곡 검색 · 공유 라이브러리 팝업) |
| `Space` / 화면 클릭 | 재생 · 일시정지 |
| `←` / `→` | 5초 이동 (`Shift` 조합 시 1초) |
| `,` / `.` | 1프레임(1/30초) 이동 + 오디오 스크럽 (`Shift` 조합 시 ±5프레임, 한글 입력 상태 지원) |
| `Ctrl + Z` / `Ctrl + Y` | 실행 취소 / 다시 실행 (`Ctrl + Shift + Z` 지원) |
| `Esc` | 열린 팝업 닫기 |

---

## 로컬 개발 실행

### 사전 요구사항
- **Node.js** 20+ (`npm`)
- **Python** 3.11+ (AI 보컬 분리/정렬용, 포터블 워커 사용 시 자동 구성)
- **yt-dlp** (`server/bin/yt-dlp.exe` 또는 PATH)
- **NVIDIA GPU + CUDA** 권장 (CPU 폴백 지원)

### 설치 및 실행

```bash
npm install
cp .env.example .env   # 선택: Supabase 공용 DB 연결 시 입력
npm run dev
```

- 프론트엔드(Vite): `http://localhost:5173`
- 백엔드/워커(Express + WS): `http://localhost:3840`

---

## 무설치 포터블 워커 빌드 (Windows)

```bash
npm run build:worker
```

생성된 `dist/Lyriko-Worker-Portable.zip` 압축을 풀고 `Lyriko-Worker.bat`를 실행하면 PC에 Node.js(20+)가 없을 때 포터블 Node.js 22 LTS(`.\node\node.exe`)를, 이어서 포터블 Python AI 환경(`.\python`)을 폴더 내부에만 자동 구성합니다. 레지스트리나 `AppData`에 흔적을 남기지 않고 `.\node`, `.\python`, `.\data`에서만 동작하므로 폴더를 통째로 삭제하면 100% 제거됩니다.

---

## 배포 가이드 (GitHub Pages / Vercel + Supabase)

1. **웹 프론트엔드 (GitHub Pages / Vercel)**
   - **GitHub Pages**: `npm run deploy:pages` 실행 시 `dist/client`를 `gh-pages` 브랜치에 빌드·배포합니다 ([Live Demo](https://5drake.github.io/Lyriko/)).
   - **Vercel**: [vercel.json](./vercel.json) 설정으로 `npm run build` → `dist/client` 정적 배포를 바로 지원합니다.
2. **공용 곡 라이브러리 DB (Supabase, 선택)**
   - [supabase/schema.sql](./supabase/schema.sql)을 Supabase SQL Editor에서 실행합니다.
   - **Supabase**: [supabase/schema.sql](./supabase/schema.sql)을 Supabase SQL Editor에서 실행한 뒤 `.env`(또는 Vercel 환경변수)에 `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`(또는 `VITE_SUPABASE_ANON_KEY`)를 설정합니다.
   - 환경변수가 비어 있으면 로컬 Express JSON DB 또는 스타터 카탈로그(`starter-library.json` + 브라우저 캐시)로 동작합니다.
3. **관리자 인증 (선택)**
   - **Supabase 공용 DB 사용 시**: `supabase/functions/library-admin` Edge Function이 `private.lyriko_admin_credentials`(앱 `설정 → 정보`에서 비밀번호 변경 가능) 또는 Supabase Edge Function Secret `LYRIKO_ADMIN_KEY`로 인증하여 검수·잠금·버전 복구·삭제를 처리합니다.
   - **로컬 워커 단독 사용 시**: 서버 환경변수 `LYRIKO_ADMIN_KEY`(미설정 시 `server/data/admin_key.txt` 자동 생성)를 통해 인증합니다.

---

## 기술 스택 & 크레딧

- **AI · 오디오 처리**: BS-RoFormer (`audio-separator`), Meta MMS-FA (`torchaudio`), `yt-dlp`, `ffmpeg-static`
- **일본어 형태소·발음**: `kuromoji` (IPADIC) + Lyriko 한국어 발음·촉음·다중독음 엔진
- **가사·메타데이터**: LRCLIB, iTunes Search API
- **웹 UI**: React 19, TypeScript, Vite 6, Tailwind CSS v4, Lucide Icons

---

## 라이선스

[MIT License](./LICENSE) © 2026 [5drake](https://github.com/5drake)
