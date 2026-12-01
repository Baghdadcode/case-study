# Working in parallel: frontend, backend and product

How I would make API work stop being the bottleneck, so frontend and backend can build the same
feature at the same time. This repository was built the same way, so each idea below points to
where you can see it working.

## The problem, in short

- The API is defined **late**, often while (or after) the backend is being built.
- The frontend **waits** for a working endpoint before it can do real work.
- The people who can design a good API are **few**, so every new endpoint queues behind them.
- Product managers know *what* the screen needs but not how to describe it **technically**, and
  less experienced developers need that description to get started.

All four have the same root cause: there is no shared, written agreement about the API until the
code exists. So the fix is to make that agreement **first**, and make it cheap.

## The idea: contract first

The API contract (an OpenAPI file) is written and agreed **before** any code. It becomes the one
thing frontend, backend and product all work from.

```mermaid
flowchart LR
  A["1. Kickoff<br/>PM + FE + BE<br/>screen → data"] --> B["2. Contract PR<br/>openapi.yaml<br/>reviewed by all"]
  B --> C["3a. Frontend<br/>builds on a mock<br/>from the contract"]
  B --> D["3b. Backend<br/>implements, contract<br/>tests keep it honest"]
  C --> E["4. Integrate<br/>switch the base URL"]
  D --> E
```

| Step | Who | What happens | Result |
|---|---|---|---|
| **1. Kickoff** (≈ 1 hour) | PM, frontend, backend | Walk through the design screen by screen: what is shown, what the user can do, what can go wrong | A filled-in **API brief** (see below) and a rough endpoint list |
| **2. Contract** (≈ 1 day) | Backend writes, frontend and PM review | The contract is a pull request: endpoints, fields, examples, errors. The frontend checks the shape fits the screen; the PM checks the descriptions match the intent | A merged `openapi.yaml`. **This is the starting gun for both sides** |
| **3a. Frontend** | Frontend | Builds against a mock server and typed client **generated from the contract** (e.g. Prism, openapi-typescript), with the examples as data | Real screens on day 2, not week 3 |
| **3b. Backend** | Backend | Implements the contract. A contract test fails if any documented response differs from the code | No silent drift |
| **4. Integrate** | Both | Point the app at the real API | A short step, because both sides were built against the same contract |

**Changes go through the contract first.** If the frontend needs a new field halfway through, that's
a small PR to `openapi.yaml`, reviewed like code, and both sides pick it up from there.

## How each problem is solved

| Problem | What changes | Where to see it in this repo |
|---|---|---|
| API defined too late | The contract is the first deliverable of a feature, not a by-product | [`openapi.yaml`](openapi.yaml) was written before any endpoint code |
| Frontend waits for the backend | The frontend starts on a mock the day the contract is merged | `npm run mock` starts a mock server (Prism) from `openapi.yaml`, with no database: it returns the documented examples, and `Prefer: code=409` returns an error |
| Spec and code drift apart | Automated contract test in CI | The contract test makes the app produce all 21 documented responses and validates them; a final test fails if one is missing |
| Few people can design APIs | Shared conventions + a reference project, so design is mostly applying rules | The conventions at the top of `openapi.yaml`; `src/` uses the same folder pattern for every feature |
| PMs can't describe the technical side | PMs fill in a plain-language brief; backend turns it into the contract | The [screen-to-API table](architecture.md#from-screen-to-api) is exactly that translation |
| Less experienced developers need guidance | The contract + a feature template tell them *what* to build and *where* | One feature = one folder with routes, service, repository and schemas |

## Making API design less scarce

The goal is that most endpoints need **review** from an experienced person, not **design** by one.

- **An API style guide** (one page): naming, money as integer minor units, dates, pagination with
  cursors, errors as RFC 9457 Problem Details, and "not found and not yours are the same 404". This
  repository follows those rules; see the conventions at the top of `openapi.yaml`.
- **Lint the contract in CI** (e.g. Spectral) so style-guide mistakes are caught by a machine, not
  in review.
- **A reference project.** One small, well-tested service that shows the pattern end to end. A new
  feature starts by copying a feature folder.
- **Pairing and review rotation.** Less experienced developers write contracts with a senior
  reviewer; after a few features they review each other's.

## Helping product managers

- **An API brief template** they can fill in without technical knowledge:
  1. Which screen, and what does the user see on it? (attach the design)
  2. What can the user do? (buttons, links)
  3. What rules apply? (for example: "remaining can't go below zero", "only inactive cards can be activated")
  4. What can go wrong, and what should the user see then?
  5. Who is allowed to see or do this?
- **The contract is readable by non-developers.** Every endpoint and field has a plain-language
  description, and rendered docs (e.g. Redoc) make it a web page, not a YAML file.
- **The screen-to-API table is the meeting point.** A PM can check it against the design line by line
  and spot a missing field before anyone builds anything.

## Rolling it out

Start small and measure, rather than announce a new process.

1. **Pilot on one feature** with one frontend and one backend developer. This card screen is a good
   size for it.
2. **Measure before and after:**
   - days from "design ready" to "frontend can start";
   - bugs found during integration;
   - how often the contract changed after it was merged.
3. **Hold a short retro**, adjust the templates, then offer it to the next team.

## What could go wrong

| Risk | Mitigation |
|---|---|
| The contract is designed without the frontend and doesn't fit the screen | The frontend reviews the contract PR; the kickoff walks the actual design |
| Heavy process for tiny changes | Adding an optional field is a one-line PR; the full kickoff is only for new features |
| Mocks drift from the real API | Mocks are generated from the contract, and the contract test checks the backend against the same file |
| The contract gets over-designed upfront | Contract only what the current screen needs; this repo puts the rest in [future work](future-work.md) |

## How this fits the company values

**Transparency.**
- The contract, its review and every change to it are visible to frontend, backend and product in one place.
- Decisions and trade-offs are written down next to the code: [`architecture.md`](architecture.md) and [`future-work.md`](future-work.md).
- The before/after numbers from the pilot are shared openly, including if they're disappointing.

**Innovation.**
- The tooling turns a document into running things: a mock server, a typed client, contract tests.
- The process itself is treated as something to experiment with: pilot it, measure it, adjust it.

**Passion.**
- Caring about the developer experience on *both* sides: the frontend developer who doesn't have to wait, and the junior backend developer who gets a clear starting point.
- Caring about the details that matter in a bank: money without rounding errors, no leaking card numbers, every activation audited.
