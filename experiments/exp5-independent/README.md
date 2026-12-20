# exp5. 해외 두 번째 측정 소스, The Independent

2026-12-07~08. NPR 날짜 아카이브가 막혀 해외 보도량이 Wikipedia Current events 하나로 줄었다. 위키는 경제·기업이 약해 W38 연준 금리 인상 같은 사안이 다시 빠질 수 있다. 지난 날짜를 받을 수 있고 robots.txt 가 Claude 계열 접속을 막지 않는 매체를 찾고, 위키에 더하면 순위가 어떻게 바뀌는지 잰다. 결정은 `docs/DECISIONS.md` 수집 절에 있다.

## 목표

- 날짜 목록을 주는 해외 종합 매체 가운데 robots.txt 가 Claude-User·ClaudeBot·anthropic-ai·`*` 어느 것에도 `Disallow: /` 를 걸지 않는 곳을 찾는다.
- 4주 넘게 지난 날짜도 빠짐없이 받아지는지, 경제 기사가 있는지, W38 연준 인상이 잡히는지 본다.
- 고른 매체를 위키에 더하면 해외 보도량 순서가 발행 당시 기록값에 얼마나 가까워지는지 잰다.

## 후보

- 매체마다 robots.txt 를 한 번 받았다. 요청은 수집기와 같은 UA 로 보냈고, 막힌 곳은 다시 시도하지 않았다.
- 제외한 매체는 아래와 같다.
  - Claude-User 차단: AP, France 24, Bloomberg, NBC News, USA Today, NYT, CNN
  - `*` 차단: Reuters
  - ClaudeBot·anthropic-ai 차단: Sky News, DW, The Hindu, Al Jazeera, BBC, Fox News, Washington Post, ABC Australia, RTE, LA Times
  - anthropic-ai 차단: ABC News, CBC
  - robots.txt 부터 403: CNBC, PBS, Axios, Politico, NPR
- 남은 곳 가운데 날짜 목록이 있는 곳은 The Independent(일별 사이트맵), CBS News(반달 사이트맵), Euronews(월별), SCMP·Straits Times(월별), Gulf News(일별)다. 모두 W38 연준 인상 기사가 있었다.
- The Independent 를 골랐다.
  - 하루 1파일(`/sitemaps/sitemap-articles-YYYY-MM-DD.xml`)이라 날짜가 정확하다.
  - URL 에 섹션(`news/world`, `news/business`, `news/uk`)이 있어 해외·경제 기사만 고를 수 있다.
  - 막힌 Guardian 과 같은 영국 종합지다.
- CBS News 는 미국 경제를 가장 두껍게 잡았지만 URL 에 섹션이 없고, 금리·모기지 재테크 기사가 연준 날을 부풀린다.

## 설계

- 대상: W42~W49 8주. 경제 사안 확인용으로 W38 을 더했다.
- 네 값을 같은 사안 정의(`data/topics/<WEEK>.json` 의 해외)로 비교한다.
  - R: 발행 당시 기록값(`data/runs/<WEEK>.json`). W42\~W44 는 Guardian, W45~W48 은 NPR 을 포함하고 W49 는 위키만이다.
  - W: 지금 받아지는 위키만
  - Iw: W + Independent `news/world`
  - Ia: Iw + `news/business` + 섹션 없는 `news/<slug>`(AP 통신 기사)
- Independent 는 기사 수와 관계없이 하루 1곳이다. 위키가 인용한 independent.co.uk 와 같은 날이면 한 쌍이다.
- 사이트맵은 UTC 하루 단위다. 월요일 전날 파일부터 받아 lastmod 를 KST 로 다시 잘랐다.
- 제목은 URL 단어열이다. The Verge 와 같다.
- 지표는 exp4 와 같다.
  - 선정 기록에 오른 후보 쌍마다 보도량 순서가 R 과 같은지 센다. R 이 동점인 쌍은 뺀다.
  - 실린 5건이 보도량 상위 5에 몇 건 드는지 본다.

## 결과

**지난 날짜도 받아진다.** 2026-09-13\~12-06 사이 사이트맵 65개가 모두 200 이고 기사 목록이 있었다. 주 365\~422건(Iw), 671~799건(Ia)이다.

**R 과 순서가 더 맞는다.** W49 는 R 이 위키만이라 합에서 뺐다.

| 주 | W 일치·불일치 | Iw | Ia |
|---|---|---|---|
| W42 | 15·7 | 17·5 | 18·4 |
| W43 | 22·2 | 22·2 | 22·2 |
| W44 | 27·12 | 32·7 | 30·9 |
| W45 | 21·4 | 19·6 | 20·5 |
| W46 | 29·10 | 26·13 | 27·12 |
| W47 | 62·19 | 66·15 | 65·16 |
| W48 | 67·17 | 77·7 | 83·1 |
| 합 | 243·71 | 259·55 | 265·49 |
| (W49) | 43·0 | 30·13 | 32·11 |

- Guardian 시절(W42~W44)은 W 64·21, Iw 71·14, Ia 70·15 다.
- NPR 시절(W45~W48)은 W 179·50, Iw 188·41, Ia 195·34 다.
- 실린 5건이 보도량 상위 5에 든 수(W42~W48)는 W 19, Iw 18, Ia 18 로 거의 같다. 선정은 보도량 밖의 판단(국면 없음, 원문 확인 불가)이 많이 갈랐다.

**경제 사안이 잡힌다.** 값은 보도량(날짜·매체 쌍)이다.

| 사안 | R | W | Iw | Ia |
|---|---|---|---|---|
| W38 연준 금리 인상 | - | 0 | 1 | 3 |
| W44 바이낸스 해킹 | 7 | 4 | 5 | 6 |
| W46 젠슨 황 사임 | 4 | 2 | 9 | 9 |
| W47 미국 증시 급락 | 2 | 0 | 0 | 2 |
| W48 미국 은행 파산 | 2 | 2 | 3 | 3 |

- W38 연준 인상은 위키에 없다. Ia 가 9-16~18 사흘을 잡았고, Iw 는 9-17 하루다.
- W47 증시 급락은 Ia 만 잡았다. AP 통신 시장 기사다.

## 한계

- 하루 `news/world` 가 50건 안팎이라 이어지는 전쟁(이란, 가자, 우크라이나)이 매주 6~7일 잡힌다. W49 키이우 공습은 W 6, Ia 12 다.
- 제목이 URL 단어열이라 소유격과 따옴표가 빠진다. 사안 정규식은 위키 제목에 맞춰 짜여 Independent 가 조금 덜 잡혔을 수 있다.
- `news/business` 는 영국은행·영국 예산 기사가 많다. 이번 사안 정의에서는 오탐이 없었다. '금리'처럼 넓은 정규식에는 영국 기사가 걸린다.
- 위키는 2026-12-07 에 다시 받았다. 발행 뒤 고쳐진 항목이 있어 W 가 발행 당시와 조금 다를 수 있다.
- R 은 정답이 아니라 이전 측정값이다.
- 받은 원본은 남기지 않았다. 지금 수집기(`collect-headlines.mjs` 의 `world`)가 Ia 를 그대로 받는다.

## 결론

해외 수집에 The Independent 를 `news/world`·`news/business`·AP 통신 기사와 함께 하루 1곳으로 붙인다. 응답에 기사 목록(`<urlset`)이 없으면 실패로 보고 경고한다. 넓은 정규식은 영국 경제 기사를 `exclude` 로 뺀다.

버린 것: CBS News(섹션이 없고 재테크 기사가 연준 날을 부풀린다), Euronews·SCMP·Straits Times·Gulf News(지역 시각이 강하다), `news/world` 만 붙이기(W38 연준과 W47 증시 급락을 놓친다), robots.txt 가 Claude 계열을 막는 매체(막지 않는 The Independent 가 있었다).
