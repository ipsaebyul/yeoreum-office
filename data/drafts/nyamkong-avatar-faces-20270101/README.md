# 냠콩 마이 키친 — 얼굴 파츠 9종 (피에트로 2027-01-01)

관리자 승인 시안의 판매용 8종 + 무료 기본 추천 1종. **아바타 본체 저장소와 라이브 배포는 변경하지 않았습니다.** 토르 검토·적용용 신규 파츠입니다.

## 바로 넣을 파일
`parts/`의 9개 WebP: 384×384 px, RGBA, 투명 배경, x=192 중심. 투명 픽셀 제외 경계는 모두 x=147~237, y=92~160 안쪽. 앉기용 파츠 별도 생성 불필요(현재 CSS translateY(18.62%) 사용). 원래 머리·옷·몸통·앵커 값을 변경하지 않습니다.

| ID 제안 (확장자 .webp) | 이름 | 분류 |
| --- | --- | --- |
| face_pietro_00_gentle_default | 포근한 첫 미소 | 무료 기본 추천 |
| face_pietro_01_first_teeth | 첫니 방긋 | 판매 후보 |
| face_pietro_02_peach_dimple | 복숭아 보조개 | 판매 후보 |
| face_pietro_03_sunshine_laugh | 햇살 눈웃음 | 판매 후보 |
| face_pietro_04_choco_smile | 초코 생긋 | 판매 후보 |
| face_pietro_05_soft_smile | 사르르 미소 | 판매 후보 |
| face_pietro_06_strawberry_freckles | 딸기 방울 | 판매 후보 |
| face_pietro_07_bunny_smile | 폭신 토끼 | 판매 후보 |
| face_pietro_08_puffy_cheeks | 볼빵빵 | 판매 후보 |

기본 추천은 누구에게나 어울리는 자연스러운 둥근 갈색 눈, 차분한 대칭 미소, 연한 볼 포인트. 첫니·보조개·주근깨처럼 기억에 남는 특징은 유료 후보에만 유지합니다. 가격은 미확정.

## 참고와 검증
- `approved-concept.webp`: 사용자와 비교한 판매 8종 시안. 실제 투명 파츠는 생성·분리·정규화 과정에서 선/표정에 작은 차이가 있을 수 있으므로 구현 기준은 실제 파츠와 아래 합성 결과입니다.
- `face-preview.webp`: 9종을 기존 곰돌이 멜빵과 별 헤어핀 숏헤어에 실제 합성한 결과(순서 01~08, 00).
- `pose-compatibility.webp`: 기존 니트/곰돌이 멜빵/딸기 원피스, 기본 숏·별 핀·리본 단발로 조합. 위 서기·아래 앉기, CSS 18.62% 이동을 384px 기준 71.5px로 환산하여 확인함. 실제 3개 옷 3개 조합에 대한 파일 수준 검증이며 모든 헤어·옷 조합 또는 라이브 앱은 미검증.
- WebP는 무손실 인코딩 사용. 썸네일은 토르의 기존 `build_mykitchen_single_thumbs.py`로 256×256 생성.
- 기존 구매/착용 기록과 4종 face ID 보존. 새 무료 기본은 신규 가입/기본 슬롯 추천이며 기존 사용자 얼굴을 강제로 바꾸거나 기존 유료 아이템 무단 삭제하지 않도록 정책 확정 후 적용. 실제 적용·가격·기존 기본 ID 변경 여부는 관리자 님/토르 확인.
- 입혀보기, 구매 전 미리보기, 서기·앉기, 작은 모바일 아이콘, 후드/특수 앞머리, 투명 가장자리와 겹침을 토르가 적용 후 확인.


## 추가 6종 (관리자 요청 1/1 10:49 KST)

| 신규 ID | 이름 |
| --- | --- |
| face_pietro_09_heart_eyes | 하트 퐁당 |
| face_pietro_10_wink | 윙크 찡긋 |
| face_pietro_11_strawberry_pout | 삐죽 딸기 |
| face_pietro_12_moonlight | 달빛 미소 |
| face_pietro_13_playful_tongue | 메롱 아기 |
| face_pietro_14_little_tear | 눈물 한 방울 |

동일 `parts/` 아래에 6장 추가, 기존 9장 보존. 384×384 RGBA 무손실 WebP이며 6장 모두 x147~237, y92~160 이내. `extra-concept-09-11.webp`, `extra-concept-12-14.webp`는 사용자가 선택한 얼굴 시안, `extra-six-preview.webp`는 기존 파츠와 실제 합성한 추가 6종 (09~11 서기, 12~14 앉기)입니다. 총 15종(무료 기본 1 + 판매 후보 14), 가격 미확정.
