# AI Weekly News

[한국어](README.md) | **English**

### Website: [yg-moon.github.io/ai-weekly-news/en/](https://yg-moon.github.io/ai-weekly-news/en/)

The past week's news in five stories each: Korea, World, and AI. Weekly briefings build up into quarterly and annual reviews of the trends.

## Publications

- **Weekly**: published every Monday at 6 AM KST.
- **Quarterly**: gathers the weekly briefings into the quarter's developing stories. Writing starts once four or more of the quarter's weekly briefings are in, and the review is revised every week.
- **Annual**: gathers the quarterly reviews into the year.

## Principles

- **Read a full week of headline lists.** Each briefing starts from the full headline lists of major outlets and headline sources.
- **Put the most important first.** Stories are ordered by how hard they are to undo and how widely and deeply they affect people. How many days and outlets carried a story is counted for reference.
- **Check against the original articles.** Figures, dates, and quotes are checked against the source articles.
- **Write only what was known that week.** The same rule holds when a past briefing is written or corrected later, and every correction is kept in git.

## How it is made

- AI collects and summarizes the news, following procedures designed by a person. Every item links to its sources.
- Cost and time, and the outlets cited, are published on the site's Stats page.
- English editions are translations of the Korean originals. Project documents in `docs/` are written in Korean.

## Design

![Publishing pipeline](docs/images/pipeline.en.png)

- **An agent publishes to set standards.** A person designs the procedures and quality standards as documents. Every Monday a Claude Code routine reads them and runs everything from collection to deployment. The routine prompt only points to the docs, so changing the procedure means editing the docs.
- **Code measures, AI judges.** Scripts collect headlines and count how widely each story was covered. The AI orders the stories with those counts at hand and writes the items. The AI that orders and the AI that writes run separately. When the AI first found candidates through search, it missed the biggest story of the week twice in a row.
- **The build handles the mechanical checks.** Deployment stops when evidence links, date formats, English–Korean consistency, or the selection records don't check out. Every change goes through a pull request, merged after tests, a build, and a screenshot comparison of the pages it changes.
- **Decisions are recorded with their reasons.** Each decision lists its reasons and the options rejected. Contested ones are measured in an experiment first. When a foreign outlet blocked collection, for example, candidate replacements were compared by how well they reproduced past rankings.
- **It stays small.** A static site whose only build dependency is a Markdown converter.

### Where to start

- [`docs/QNA.md`](docs/QNA.md): Q&A on the main technical decisions (Korean)
- [`docs/INTENT.md`](docs/INTENT.md): purpose and quality standards
- [`docs/DECISIONS.md`](docs/DECISIONS.md): design decisions and rejected options
- [`experiments/`](experiments/): experiments behind the decisions
- [`AGENTS.md`](AGENTS.md), `docs/RUNBOOK_*.md`: rules and publishing procedures the agent follows

## Repository

```
content/        manuscripts (week/ · quarter/ · en/ for English)
data/
  runs/         run records: cost · time · selection evidence
  topics/       weekly story definitions for counting
  headlines/    weekly headline lists for recounting
docs/           design documents and runbooks (Korean)
experiments/    experiments behind design decisions (Korean)
scripts/        collection · counting · build · check scripts
static/         static files such as images
```

## License

CC BY-NC-SA 4.0. The original articles and headlines cited belong to their publishers.
