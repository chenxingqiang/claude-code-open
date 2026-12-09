# Claude LLM Gateway

Claude-compatible API gateway for Claude Code and other clients. One `OPENROUTER_API_KEY` reaches the models OpenRouter serves. The gateway picks a model from the task, keeps a live catalog, and speaks both the Claude Messages API and the OpenAI chat API.

[![npm](https://img.shields.io/npm/v/claude-llm-gateway)](https://www.npmjs.com/package/claude-llm-gateway)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![node](https://img.shields.io/badge/node-%3E%3D16-green)](https://nodejs.org/)

![Dashboard](https://raw.githubusercontent.com/chenxingqiang/claude-code-open/main/asset/dashboard.png)

| Configuration | API | Models | Logs |
|---|---|---|---|
| ![Configuration](https://raw.githubusercontent.com/chenxingqiang/claude-code-open/main/asset/configs.png) | ![API](https://raw.githubusercontent.com/chenxingqiang/claude-code-open/main/asset/api-endpoints.png) | ![Models](https://raw.githubusercontent.com/chenxingqiang/claude-code-open/main/asset/modelsection.png) | ![Logs](https://raw.githubusercontent.com/chenxingqiang/claude-code-open/main/asset/realtime-logs.png) |

## Install

Node.js 16 or newer.

**Use it anywhere**

```bash
npm install -g claude-llm-gateway
claude-llm-gateway install
cp .env.example .env
```

`claude-llm-gateway install` copies `.env.example` into the current directory. A global install does not put that file in your shell's working directory by itself.

**Work on this repository**

```bash
git clone https://github.com/chenxingqiang/claude-code-open.git
cd claude-code-open
npm install
cp .env.example .env
```

Set `OPENROUTER_API_KEY` in `.env`. That key is what the gateway uses to call models. Other provider keys in the sample file are optional.

```env
OPENROUTER_API_KEY=your_openrouter_api_key_here
GATEWAY_PORT=8765
GATEWAY_HOST=localhost
```

## Start

```bash
claude-llm-gateway start
claude-llm-gateway start --port 8765 --host 127.0.0.1
claude-llm-gateway start --daemon
```

From a clone:

```bash
npm start
npm run dev
npm run start:bg
npm run web          # UI only, http://localhost:9000
npm run both         # API on 8765 and UI on 9000
```

Open http://localhost:8765 for the dashboard that ships with the API process.

Point Claude Code at the gateway:

```bash
export ANTHROPIC_BASE_URL=http://127.0.0.1:8765
claude
```

Claude Code sends a long system prompt, `max_tokens` well above 8192, and `tool_use` / `tool_result` turns. Those are forwarded to OpenRouter. When the model calls a tool, the gateway returns a Claude `tool_use` block so Claude Code can run it. Streaming uses Anthropic SSE events (`message_start`, `content_block_*`, `message_delta`, `message_stop`).

## CLI

| Command | What it does |
|---|---|
| `claude-llm-gateway start` | Run the API. `--port`, `--host`, `--daemon`, `--debug` |
| `claude-llm-gateway stop` | Stop a daemon started by this CLI |
| `claude-llm-gateway status` | Health and provider summary. `--url` for a remote gateway |
| `claude-llm-gateway models status` | Show the synced catalog |
| `claude-llm-gateway models sync` | Refresh model ids, prices, and capabilities |
| `claude-llm-gateway models list -p openai` | List models, optionally for one provider |
| `claude-llm-gateway config --show` | Print the saved catalog |
| `claude-llm-gateway config --update` | Rediscover providers |
| `claude-llm-gateway config --reset` | Delete the saved catalog and rebuild it |
| `claude-llm-gateway install` | Copy `.env.example` into the working directory |
| `claude-llm-gateway --help` | Full option list |

`models` accepts `--url http://127.0.0.1:8765` when you want to talk to a gateway that is already running.

From a clone you can also use `npm run status`, `npm run logs`, `npm run stop`, and `./scripts/daemon.sh`.

## Call the API

Claude Messages:

```bash
curl -s http://127.0.0.1:8765/v1/messages \
  -H 'content-type: application/json' \
  -d '{
    "max_tokens": 256,
    "messages": [{"role": "user", "content": "Write a Python function that checks a palindrome."}]
  }'
```

Leave `model` unset and the gateway chooses one. Pass a model id from the catalog, such as `openai/gpt-4o` or `deepseek/deepseek-chat`, when you want a specific model.

OpenAI chat completions:

```bash
curl -s http://127.0.0.1:8765/v1/chat/completions \
  -H 'content-type: application/json' \
  -d '{
    "messages": [{"role": "user", "content": "Hello"}]
  }'
```

The same Messages handler is also mounted at `POST /anthropic/v1/messages`.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/health` | Process health and provider counts |
| `GET` | `/providers` | Provider status |
| `GET` | `/models` | Claude-facing model list |
| `GET` | `/models/catalog` | Live catalog grouped by provider |
| `GET` | `/models/sync-status` | Last OpenRouter sync |
| `GET` | `/stats` | Request counters |
| `POST` | `/v1/messages` | Claude Messages |
| `POST` | `/v1/chat/completions` | OpenAI chat |
| `GET` | `/providers/refresh` | Refresh the catalog |

Add `"stream": true` to stream Claude content deltas as server-sent events.

## How a request is routed

1. The catalog comes from OpenRouter and is cached in `config/providers.json`. It refreshes in the background. `ENABLE_OPENROUTER_SYNC=false` keeps the built-in static list.
2. Task detection reads the latest user message (coding, math, vision, conversation, and others) and scores the healthy models. Cost is part of that score, so a cheap model that fits the task can beat a premium one.
3. Every completion is sent to OpenRouter with the chosen model id. Reasoning models get a higher `max_tokens` floor (`REASONING_MIN_TOKENS`, default 1024) so the hidden reasoning budget does not eat the whole answer.
4. Set `EXPOSE_REASONING=true` to include a reasoning summary on the response.

If you still have `claude-llm-gateway/.env` or `claude-llm-gateway/config/providers.json` from the old nested layout, the first start copies them to the repository root when the new files are missing.

## Configuration

See `.env.example` for the full list. The ones you will actually change:

| Variable | Default | Role |
|---|---|---|
| `OPENROUTER_API_KEY` | | Required to call models |
| `GATEWAY_PORT` | `8765` | API port |
| `GATEWAY_HOST` | `localhost` | Bind address. Use `0.0.0.0` to listen beyond localhost |
| `WEB_PORT` | `9000` | Port for `npm run web` |
| `ENABLE_OPENROUTER_SYNC` | `true` | Pull the live model catalog |
| `MODEL_SYNC_TTL_HOURS` | `24` | How long a saved catalog stays fresh |
| `REASONING_MIN_TOKENS` | `1024` | Minimum `max_tokens` for reasoning models |
| `EXPOSE_REASONING` | `false` | Return reasoning text to the client |
| `LOG_LEVEL` | `info` | Winston log level |
| `RATE_LIMIT_MAX_REQUESTS` | `100` | Requests per `RATE_LIMIT_WINDOW_MS` (default 60000) |
| `GATEWAY_API_KEY` | empty | When set, require this value on every request except `/health` |
| `MAX_OUTPUT_TOKENS` | unset | Optional cap on forwarded `max_tokens` |

## Develop

```bash
npm install
cp .env.example .env
npm test
npm run dev
```

| Script | Purpose |
|---|---|
| `npm test` | Jest |
| `npm run test:unit` | Unit tests only |
| `npm run lint` | ESLint on `src`, `test`, and `bin` |
| `npm run check` | Tests, then lint |
| `npm run update-config` | Refresh `config/providers.json` |

Public library entry:

```js
const { ClaudeLLMGateway } = require('claude-llm-gateway');

const gateway = new ClaudeLLMGateway();
await gateway.start(8765);
```

## License

MIT. See [LICENSE](LICENSE).
