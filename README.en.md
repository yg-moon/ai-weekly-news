# AI Weekly News

[한국어](README.md) | **English**

### Website: [yg-moon.github.io/ai-weekly-news/en/](https://yg-moon.github.io/ai-weekly-news/en/)

The past week's news in five stories each: Korea, World, and AI. Weekly briefings build up into quarterly and annual reviews of the trends.

## Publications

- **Weekly**: published every Monday at 6 AM KST.
- **Quarterly**: gathers the weekly briefings into the quarter's developing stories. Writing starts once four or more of the quarter's weekly briefings are in, and the review is revised every week.
- **Annual**: gathers the quarterly reviews into the year.

## Principles

- **Read every headline of the week.** Each briefing starts from the full headline lists of major outlets and headline sources.
- **Rank by coverage.** How many days and how many outlets carried a story measures how big it was. Korean news is counted on the front pages of ten dailies, so stories editors put first rank above stories that drew clicks.
- **Check against the original articles.** Figures, dates, and quotes are written only after checking the source article.
- **Write only what was known that week.** Each weekly briefing stays a record of its own week.

## How it is made

- A person plans and runs the project: ideas, design decisions, quality checks, documents, and improvements to the agent workflow. AI does the concrete execution and research within that, such as collecting and summarizing. That is why most commits carry the agent's name.
- Every item links to its sources.
- Cost and time, and the outlets cited, are published on the site's Stats page.
- English editions are translations of the Korean originals. Project documents in `docs/` are written in Korean.

## Design

![Publishing pipeline](docs/images/pipeline.en.png)

- **An agent publishes by following the docs.** A person designs the procedures and quality standards as documents. Every Monday a Claude Code routine reads them and runs everything from collection to deployment. The routine prompt only points to the docs, so changing the procedure means editing the docs.
- **Code measures, AI judges.** Scripts collect headlines and count how widely each story was covered. The AI ranks the stories from those counts and writes the items. When the AI first found candidates through search, it missed the biggest story of the week twice in a row.
- **The build blocks what no person reviews.** Deployment stops when evidence links, date formats, English–Korean consistency, or the quarterly ranking rules don't check out. Every change goes through a pull request, merged after tests, a build, and a screenshot comparison of the pages it changes.
- **Decisions are recorded with their reasons.** Each decision lists its reasons and the options rejected. Contested ones are measured in an experiment first. When a foreign outlet blocked collection, for example, candidate replacements were compared by how well they reproduced the past seven weeks' rankings.
- **It stays small.** A static site whose only build dependency is a Markdown converter. A weekly briefing reads about 1,300 headlines and takes 15–40 minutes and $6–9 to publish.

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
