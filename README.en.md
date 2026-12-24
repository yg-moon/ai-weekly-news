# AI Weekly News

[한국어](README.md) | **English**

### Website: [yg-moon.github.io/ai-weekly-news/en/](https://yg-moon.github.io/ai-weekly-news/en/)

The past week's news in five stories each: Korea, World, and AI. Weekly briefings build up into quarterly and annual reviews of the trends.

## Publications

- **Weekly**: published every Monday at 6 AM KST.
- **Quarterly**: gathers the weekly briefings into the quarter's developing stories. Writing starts once four or more of the quarter's weekly briefings are in, and the review is revised every week.
- **Annual**: gathers the quarterly reviews into the year.

## Principles

- **Start from headline lists.** Each briefing starts by reading a full week of lists: the most-read stories and newspaper pages of major Korean outlets, and headlines from international media and company announcements.
- **Rank by coverage.** How many days and how many outlets carried a story measures how big it was.
- **Check against the original articles.** Figures, dates, and quotes are checked against the source article. When a company announcement cannot be opened, its content is checked against articles that covered it.
- **Write only what was known that week.** The same rule holds when a past briefing is written or corrected later, and every correction is kept in git.

## How it is made

- AI collects and summarizes the news, following procedures designed by a person. Every item links to its sources.
- The AI is Claude, made by Anthropic. News about Anthropic also appears in the AI section and is selected by the same rules as any other company.
- Cost and time, and the outlets cited, are published on the site's Stats page.
- English editions are translations of the Korean originals. Project documents in `docs/` are written in Korean.

## Design

![Publishing pipeline](docs/images/pipeline.en.png)

- **An agent publishes by following the docs.** A person designs the procedures and quality standards as documents. Every Monday a Claude Code routine reads them and runs everything from collection to deployment. The routine prompt only points to the docs, so changing the procedure means editing the docs.
- **Code measures, AI judges.** Scripts collect headlines and count how widely each story was covered. The AI ranks the stories from those counts and writes the items. When the AI first found candidates through search, it missed the biggest story of the week twice in a row.
- **The build blocks what no person reviews.** Deployment stops when evidence links, date formats, English–Korean consistency, or the quarterly ranking rules don't check out. Every change goes through a pull request, merged after tests, a build, and a screenshot comparison of the pages it changes.
- **Decisions are recorded with their reasons.** Each decision lists its reasons and the options rejected. Contested ones are measured in an experiment first. When a foreign outlet blocked collection, for example, candidate replacements were compared by how well they reproduced past rankings.
- **It stays small.** A static site whose only build dependency is a Markdown converter.

### Where to start

- [`docs/INTENT.md`](docs/INTENT.md): purpose and quality standards
- [`docs/DECISIONS.md`](docs/DECISIONS.md): design decisions and rejected options
- [`experiments/`](experiments/): experiments behind the decisions
- [`AGENTS.md`](AGENTS.md), `docs/RUNBOOK_*.md`: rules and publishing procedures the agent follows

## Repository

```
content/        manuscripts (week/ · quarter/ · en/ for English)
data/
  runs/         run records: cost · time · selection evidence
  topics/       weekly story counts
docs/           design documents and runbooks (Korean)
experiments/    experiments behind design decisions (Korean)
scripts/        collection · counting · build · check scripts
static/         static files such as images
```

## License

CC BY-NC-SA 4.0. The original articles and headlines cited belong to their publishers.
