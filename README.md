# Moto Passbook

오토바이 정비 이력과 차계부를 기록하고, 중고 인계 시 정비 내역만 12자리 코드로 넘길 수 있는 Expo React Native 앱입니다. Android, iPhone, 웹 확인을 모두 지원합니다.

## 클릭 실행

Windows에서는 `Start Expo.cmd`를 더블클릭하면 Expo Web이 열립니다.

터미널에서 직접 실행하려면 아래 명령을 사용합니다.

```bash
npm install
npx expo start --web
```

## 빌드 전 점검

`Check App Build.cmd`를 더블클릭하면 아래 검사를 순서대로 실행합니다.

```bash
npm run typecheck
npm run export:android
npm run export:ios
```

이 검사는 Android/iOS용 JavaScript 번들이 만들어지는지 확인합니다. 실제 스토어 파일 생성은 EAS 클라우드 빌드를 사용합니다.

## Android Play Console용 AAB

Play Console 업로드용 파일은 Android App Bundle, 즉 `.aab`입니다.

### 방법 1: EAS 클라우드 빌드

1. `Build Android Store AAB.cmd`를 더블클릭합니다.
2. 처음 실행이면 Expo 계정 로그인을 진행합니다.
3. EAS가 Android 서명 키를 만들거나 기존 키를 선택하라고 물어보면 안내에 따라 진행합니다.
4. 빌드가 끝나면 Expo 대시보드에서 `.aab` 파일을 내려받습니다.
5. Play Console의 내부 테스트 또는 프로덕션 릴리스에 `.aab`를 업로드합니다.

테스트 APK가 먼저 필요하면 `Build Android APK.cmd`를 사용합니다. APK는 테스트 설치용이고, 신규 Play Console 등록은 AAB로 진행합니다.

EAS Submit으로 최신 Android 빌드를 Play Console에 바로 제출하려면 `Submit Android Play Console.cmd`를 사용합니다. Google Play 서비스 계정 연결 또는 Play Console 권한이 필요합니다.

### 방법 2: 로컬 Gradle AAB 빌드

Expo 클라우드 없이 이 PC에서 직접 `.aab`를 만들 수도 있습니다. 이 방식은 Android Studio 또는 JDK 17+와 Android SDK가 필요합니다.

1. Android Studio를 설치하고 SDK Manager에서 Android SDK Platform 35 이상과 Build-Tools를 설치합니다.
2. `Generate Android Upload Keystore.cmd`를 더블클릭해서 업로드 키를 만듭니다.
3. `Build Android Local AAB.cmd`를 더블클릭합니다.
4. 빌드 결과는 `android/app/build/outputs/bundle/release/app-release.aab`에 생성됩니다.

`android/app/keystores/upload-key.jks`와 `android/local-signing.properties`는 절대 공유하지 마세요. 이 키를 잃어버리면 같은 Play Console 앱의 업데이트가 막힐 수 있습니다.

현재 프로젝트는 기본적으로 Expo 관리형 빌드 기준입니다. 로컬 Gradle 빌드는 실행 시 `android/` 폴더를 생성합니다. 기존 Android prebuild 산출물은 `work/android-prebuild-backup-*`에 백업해두었습니다.

## iPhone 빌드

TestFlight/App Store용 빌드는 `Build iOS Store.cmd`를 사용합니다. Apple Developer 계정 로그인이 필요합니다.

iOS 시뮬레이터 테스트 빌드는 `Build iOS Simulator.cmd`를 사용합니다.

## 데이터 보호와 백업

저장 파일을 불러오거나 검증하는 데 실패하면 쓰기를 차단합니다. 오류 화면에서 다시 불러오기, 이전 정상 기록 복원, 외부 백업 파일 복원을 선택할 수 있습니다. 설정의 백업에는 전체 바이크, 정비, 주유, 키로수 기록과 정비주기가 포함되며 인계 접근 토큰은 제외됩니다. 복원은 확인 후 현재 데이터를 교체합니다.

키로수만 입력한 이력은 설정의 **키로수 입력 이력**에서 수정하거나 삭제합니다. 현재 주행거리는 가장 최근 날짜의 기록을 사용하며, 같은 날짜는 마지막 수정 기록을 우선합니다. 과거 날짜 기록은 현재 주행거리를 덮어쓰지 않습니다.

정비 기록은 선택한 정비주기에만 연결됩니다. 이전 버전 기록은 이름이 정확히 일치할 때만 주기에 반영합니다. 필요한 경우 정비 기록의 **정비주기 연결**에서 항목을 지정하세요.

## 휴대폰 알림

설정에서 키로수 입력 알림을 켜면 시스템 권한을 요청합니다. 마지막 기록으로부터 30일 후 오전 10시에 기기 로컬 알림을 예약합니다. 이후 기록 입력, 수정, 삭제와 바이크 삭제 시 예약을 갱신합니다. 웹에서는 휴대폰 알림을 설정할 수 없습니다. 네이티브 패키지가 추가되었으므로 기존 AAB/APK를 새로 빌드해야 합니다.

## 버그 바운티 반영

- 인계 중인 바이크의 기록 변경은 취소/완료 전까지 차단합니다. 다른 바이크는 계속 관리할 수 있습니다. 승인 시 서버에 보관한 내용과 로컬 기록을 비교하고, 변경이 있으면 새 인계 코드를 요구합니다.
- 인계 완료 시 판매자 기록은 휴지통으로 이동합니다. 이전 버전에서 코드 생성 후 추가한 기록도 함께 보존합니다. 다른 바이크를 삭제해도 진행 중인 인계 접근 정보는 유지됩니다.
- `odometerUpdatedAt`은 날짜/주행거리를 바꿀 때만 갱신합니다. 제목, 비용, 메모 수정은 현재 주행거리나 같은 날짜 정비 순서를 바꾸지 않습니다.
- `scheduleId: null`은 명시적 연결 해제, 누락은 이전 버전 이름 매칭입니다. 저장/백업/인계에서 이 차이를 보존합니다.
- Honda ADV160은 CVT로 분류합니다. 잘못 생성된 체인/스프로킷 자동 항목은 휴지통으로 옮기며 수동 항목은 보존합니다. CVT에는 외부 구동 벨트 장력 점검을 적용하지 않습니다. 연식/판매 지역에 맞는 매뉴얼을 확인해 구동계 주기를 직접 추가하세요. 근거: [Honda ADV160 공식 사양](https://powersports.honda.com/motorcycle/scooter/adv160/2026/adv160).

## 기록 관리 개선

- 정비·주유·키로수·정비주기·바이크 삭제는 30일 휴지통으로 이동하며 직후 삭제 취소가 가능합니다. 휴지통은 바이크가 없는 첫 화면에서도 접근할 수 있습니다. 복원 시 ID가 같은 수정된 기록을 덮어쓰지 않습니다.
- 파일/이전 정상 기록/휴지통 복원 전에 종류별 현재/복원 후 건수, 추가·변경·제거 수와 차량별 기록을 미리 보여줍니다. 파일 복원은 전체 교체이며 진행 중인 인계가 있으면 차단합니다.
- 정비주기는 km, 개월 또는 둘 다 입력할 수 있습니다. 둘 중 먼저 도래한 조건으로 상태를 판정하며, 기간은 마지막 연결 정비일 또는 사용자가 입력한 기준일에서 계산합니다. 월말은 대상 월의 마지막 날짜로 보정합니다. 기간 값은 임의의 제조사 권장값으로 채우지 않습니다.
- 기기 알림을 켜면 미래의 기간 정비 예정일 오전 10시도 예약합니다. 가까운 알림 최대 60건을 유지하고 지난 기한은 홈의 주의 항목에 표시합니다. 실기기 권한/수신 테스트는 별도로 필요합니다.
- 정비와 주유 기록에서 텍스트·포함 날짜 범위·정비소/주유소 필터를 함께 적용합니다. 조회 금액/주유량은 검색 결과 기준입니다. 필터는 바이크별 화면 전환 시 초기화됩니다.
- 자동 복구용 사본 및 이미 내보낸 백업은 휴지통 삭제와 별개로 남을 수 있습니다.

## 차량 인계 서버

Node.js 24 이상에서 실행합니다.

```bash
npm run server:handover
```

기본 주소는 `http://127.0.0.1:19007`이며 SQLite 파일은 `server/data/handovers.sqlite`에 저장됩니다. 배포 시 `HOST=0.0.0.0`, 영속 볼륨, HTTPS 프록시를 사용하세요. 서버는 `PORT`, `HANDOVER_DB_PATH`, `ALLOWED_ORIGINS` 환경변수를 지원합니다. 서버 컨테이너 정의는 `server/Dockerfile`입니다.

앱 빌드 시 `.env.example`의 공개 설정을 사용합니다. `EXPO_PUBLIC_HANDOVER_API_URL`은 `/handovers`를 제외한 서버 주소입니다. 비밀 키를 앱 환경변수에 넣지 마세요. 주소가 없으면 앱은 인계를 준비 중으로 표시합니다. 로컬 HTTP 연결은 개발 빌드의 localhost, 127.0.0.1, Android 에뮬레이터 10.0.2.2에서만 허용합니다.

API는 판매자와 구매자 각각의 무작위 접근 토큰을 사용합니다. 서버는 토큰 해시만 보관하며 승인 전에는 구매자에게 바이크 정보나 정비 이력을 보내지 않습니다.

- `POST /handovers`: 판매자가 인계를 생성합니다. 동일 토큰의 재시도는 기존 코드를 반환합니다.
- `POST /handovers/{code}/request`: 구매자가 요청합니다.
- `GET /handovers/{code}`: 해당 판매자/구매자만 상태를 조회합니다.
- `POST /handovers/{code}/approve`: 판매자가 승인합니다.
- `POST /handovers/{code}/complete`: 구매자 기기에 저장 성공 후 완료합니다.
- `POST /handovers/{code}/withdraw`: 완료 전 구매자 요청을 취소합니다.
- `DELETE /handovers/{code}`: 판매자가 취소하거나 수신 완료 후 서버 데이터를 정리합니다.

각 요청은 `Authorization: Bearer <64자리 무작위 토큰>`을 사용합니다. 인계 데이터에는 선택한 바이크 정보, 현재 주행거리, 정비 이력만 포함됩니다. 서버가 생성 시각부터 48시간 만료를 강제하고 주기적으로 삭제합니다. 판매자 기록 삭제는 구매자 저장 성공이 확인된 뒤에만 수행합니다. 서버 외부 백업/로그 정책도 인계 데이터 보관 기간에 맞춰 구성해야 합니다.

## 검증과 출시 설정

```bash
npm test
npm run typecheck
npm run check:release
```

`check:release`는 실제 HTTPS 인계 서버 주소, 공개 개인정보처리방침 URL, 운영자명, 문의 이메일이 있는지 검사합니다. 운영 정보가 없으면 실패하는 것이 정상입니다. 현재 로컬 테스트 통과는 실제 휴대폰 알림 수신이나 Play Console 심사 통과를 의미하지 않습니다.

개인정보처리방침 본문은 앱의 설정에서 볼 수 있습니다. 배포할 방침에는 `.env.example`의 운영자/문의 정보를 반영하고 공개 URL에 게시한 뒤 앱을 빌드하세요. 데이터 보안 설문은 로컬 기록, 사용자가 시작한 인계, NHTSA 목록 조회, 카카오맵 연결 및 사용하는 호스팅 서비스의 실제 처리를 기준으로 작성해야 합니다.

## 현재 출시 전 확인된 점

- Expo SDK 54, React Native 0.81 기반입니다.
- Android/iOS JavaScript 번들 export가 통과해야 빌드로 넘어갑니다.
- Android 앱 권한은 네트워크 접근 중심으로 정리했습니다.
- 인계 서버 주소는 공개 환경 설정으로 지정하며, 서버 관리자 비밀 키를 앱에 포함하지 않습니다. 인계별 판매자/구매자 접근 토큰을 사용합니다.
- 호환 범위의 의존성 보안 업데이트를 반영했습니다. SDK 54 도구 체인의 잔여 취약점은 SDK 업그레이드와 함께 별도 검증해야 하며, `npm audit fix --force`로 패키지 버전을 강제 변경하지 마세요.

## Play Console에서 추가로 준비할 것

- 앱 이름, 간단한 설명, 전체 설명
- 앱 아이콘, 스크린샷, 그래픽 이미지
- 개인정보처리방침 URL
- 데이터 보안 설문
- 콘텐츠 등급 설문
- 내부 테스트 트랙 또는 프로덕션 릴리스
