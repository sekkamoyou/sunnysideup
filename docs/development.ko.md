# SunnySideUp 개발 가이드

[English](development.md) · **한국어** · [README로 돌아가기](../README.ko.md)

## 로컬 환경

Node.js 24, npm, Git을 사용합니다. 앱이 `file:../libyolk`를 참조하므로 두 저장소를 같은 상위 디렉터리에 둡니다.

```text
workspace/
├── libyolk/
└── sunnysideup/
```

```sh
git clone https://github.com/sekkamoyou/libyolk.git
git clone https://github.com/sekkamoyou/sunnysideup.git
git -C libyolk checkout --detach 2007faf30e80f51cc9705db8d8854048475b45d6
npm ci --prefix libyolk
npm run build --prefix libyolk
cd sunnysideup
npm ci
npm run dev
```

터미널에 표시된 로컬 주소로 접속합니다. 마우스 없이 테스트하려면 주소 끝에 `?virtual=1`을 붙입니다. 상단에 **가상 기기**가 표시되며, 설정 적용과 복원은 가상 기기에만 반영됩니다.

## 코드 위치

| 경로 | 역할 |
| --- | --- |
| `src/App.svelte` | 연결, 탭 전환, 프리셋 저장과 불러오기 |
| `src/components/MouseStage.svelte` | 기기 그림과 버튼 선택 |
| `src/components/PerformancePanel.svelte` | CPI, 폴링레이트, LED |
| `src/components/ButtonsPanel.svelte` | 버튼 할당과 스위치 |
| `src/components/SensorPanel.svelte` | LOD, Glass Mode, 센서 각도 |
| `src/lib/session-store.ts` | 실물과 가상 기기의 세션 및 쓰기 권한 |
| `src/lib/driver-draft.ts` | 편집 값과 변경 내역 |
| `src/lib/backup-store.ts` | 프리셋과 백업의 로컬 저장 |
| `src/styles/app.css` | 대시보드 레이아웃과 Neyuki 스타일 적용 |

## 검사와 빌드

```sh
npm run check
npm test
npm run build
npm run preview
```

개발 서버는 `libyolk` 소스를 직접 읽습니다. 프로덕션 빌드는 먼저 `../libyolk`를 빌드한 뒤 패키지의 공개 진입점을 사용합니다. 정적 사이트 결과물은 `sunnysideup/dist/`에 생성됩니다.

## 성능 측정

`npm run bench`는 jsdom에서 이벤트 기록 64건을 채운 뒤 입력 한 건마다 Svelte 화면 갱신까지 걸린 시간을 측정합니다. 같은 Node.js 버전에서 변경 전후의 동일 항목을 비교하세요. 가상 기기 세션은 연결부터 설정 적용, 검증, 연결 해제까지 별도로 측정합니다. 브라우저 레이아웃과 화면 그리기, USB 통신 시간은 측정에서 제외합니다.

## 실물 기기 테스트

WebHID와 Web Locks를 지원하는 브라우저에서 OP1 8K v2(V1.11)를 연결합니다.

1. **프리셋 → 기기 백업**에서 원본을 다운로드합니다.
2. **리프트오프 시 LED 끄기**를 현재와 반대로 바꾸고 **마우스에 적용**을 누릅니다.
3. 기기 메뉴에서 **마우스에서 다시 읽기**를 선택해 변경된 값을 확인합니다.
4. LED 설정을 원래 값으로 바꾸고 마우스에 적용한 뒤 다시 읽어 확인합니다.
