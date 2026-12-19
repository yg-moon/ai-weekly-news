# exp6. 수집 범위와 2026년 1분기 백필

2026-12-16\~17. 지금 소스 가운데 네이버 뉴스, TechCrunch, The Verge 는 robots.txt 가 모든 봇이나 Claude 계열을 막는다. robots.txt 가 막지 않는 소스로 바꿔도 같은 품질이 나오는지, 2026년 1분기를 백필할 수 있는지 잰다. 결정은 `docs/DECISIONS.md` 수집 절과 운영 절에 있다.

## 목표

- robots.txt 가 막지 않는 소스로 바꾸면 국내·AI 순위가 지금과 얼마나 같은지 잰다.
- 1분기 날짜 자료가 같은 품질로 받아지는지 본다.

## robots.txt 조사

기준은 exp5 와 같다. Claude-User·ClaudeBot·anthropic-ai·`*` 가운데 하나라도 `Disallow: /` 면 막힌 것으로 본다.

- 국내, 막지 않음: 조선·동아·서울·세계·문화일보, SBS, YTN, BIGKinds, 한국경제, zum
- 국내, Claude-User 만 허용: 중앙·경향·한국·국민일보, KBS, JTBC, 매일경제, 연합뉴스
- 국내, 막음: 네이버, 다음, 네이트, 한겨레, MBC
- AI 매체, 막지 않음: The Decoder, SiliconANGLE, Engadget, 404 Media, Tom's Hardware, InfoQ, MarkTechPost, Techmeme
- AI 매체, 막음: TechCrunch, The Verge, Wired, The Register, MIT Technology Review, Ars Technica, ZDNet

## 국내 재현

W14\~W39 26주의 1면 집계(`experiments/exp1-news-selection/data/domestic-front`)로 잰다. 지금 방식(일간지 10곳 1면, 동점은 클릭)의 상위 5건을 기준으로, 소스를 줄였을 때 상위 5건이 몇 건 같은지 센다. 동점은 기댓값으로 나눈다. `domestic.py` 로 다시 돌릴 수 있다.

| 소스 | 상위 5건 겹침 | 1위 일치(26주) |
|---|---|---|
| 10곳, 클릭 없음 | 4.94 | 24.5 |
| robots.txt 가 막지 않는 5곳(조선·동아·서울·세계·문화) | 4.06 | 20 |
| 동아·서울·문화 | 3.68 | 14.7 |
| 동아·서울·문화 + 연합뉴스 날 수 | 3.78 | 15.5 |
| 연합뉴스만 | 2.56 | 9.5 |

- 클릭은 순위를 거의 바꾸지 않는다. 일간지 수가 순위를 정한다.
- 5곳으로 줄이면 주마다 약 1건이 바뀌고, 1위가 26주 중 6주 달라진다.

## AI 재현

W14\~W50 35주에 실린 AI 175건을 두 테크 매체의 같은 주 AI 기사 제목과 대조했다. The Decoder 는 전체, SiliconANGLE 은 AI 분류 기사를 WordPress API 로 받았다. 기계 대조에서 0건인 항목은 제목을 넓게 다시 찾았다.

| 매체 | 두 매체 모두에 없음 | 실린 1위가 보도량 공동 1위 |
|---|---|---|
| TechCrunch + The Verge (지금) | 12건(7%) | 27/35주 |
| The Decoder + SiliconANGLE | 약 35건(20%) | 20/35주 |

## 1분기 자료

- 국내: 네이버 날짜 아카이브가 1분기도 받아진다.
- 해외: Wikipedia Current events 와 The Independent 사이트맵이 1분기도 받아진다.
- AI 뉴스룸: OpenAI·Hugging Face 는 전체, Google DeepMind 는 2026-03-03 부터, NVIDIA·Microsoft 는 최근 것만 받아진다.
- AI 매체: The Verge 의 AI 경로 기사는 1월 28건, 2월 88건, 3월 100건이다. 4·5월은 달마다 176\~185건이다. 3월 이전에는 AI 기사 상당수가 AI 경로 밖에 있어 날짜 사이트맵으로 셀 수 없다. 기사마다 열어 분류를 읽으면 1분기 사이트맵의 약 3,200건을 모두 요청해야 한다.

## 결론

- 지금 소스를 유지한다. robots.txt 가 막지 않는 소스로 바꾸면 국내는 상위 5건이 주마다 약 1건 바뀌고, AI 는 실린 항목을 놓치는 비율이 7%에서 20%로 는다.
- 1분기는 백필하지 않는다. AI 보도량을 다른 분기와 같은 품질로 셀 수 없다.

버린 것: robots.txt 가 막는 소스를 모두 빼기(위 결과), 1분기만 The Decoder 로 세기(분기끼리 품질이 달라진다), The Verge 기사를 하나씩 열어 분류 읽기(주 1회 날짜 목록만 받는 수집 범위를 넘는다).
