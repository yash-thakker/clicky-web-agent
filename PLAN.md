# Clicky Support — Product Design Spec

> An agentic AI support widget inspired by Clicky (by Farza). Embeddable on any website. Voice-first with visual cursor guidance, RAG on company documentation, and multi-turn step-by-step walkthroughs.

---

## Product Vision

An embeddable AI support agent that combines:
- **Intercom Fin AI's** intelligence (RAG on docs, conversation handling)
- **Clicky's UI** (blue cursor buddy, voice-first, element pointing with bezier flight)
- **Self-improvement** — gets better as more queries are resolved

Target: any website — SaaS platforms, marketing sites, internal tools, public-facing apps.

---

## Phasing

### Phase 1 — MVP: RAG + Visual Guided Support Widget
- Embeddable JS widget with Clicky cursor UI (blue triangle, element pointing, bezier flight)
- Voice-first (AssemblyAI STT + ElevenLabs TTS) with text fallback
- html2canvas for live page context every turn
- RAG on company docs (PDF upload + URL scrape via fetch+cheerio)
- Multi-turn guided walkthroughs (fresh screenshot per step)
- [POINT:x,y] element pointing with speech bubble
- Dashboard: auth (Supabase), doc upload, embed snippet, conversation logs
- Self-improvement seed: store all resolved conversations for later use

### Phase 2 — Platform Knowledge via TinyFish
- TinyFish crawl at project setup to build site map + page knowledge
- Agent can guide multi-page flows ("go to Settings, then Billing") even before seeing a screenshot
- Periodic re-crawl to keep knowledge fresh
- Merge TinyFish knowledge with doc RAG into unified context

### Phase 3 — Self-Improving Engine
- Thumbs up/down on conversations
- Successful resolutions become few-shot examples
- Common questions auto-identified, pre-built guided flows suggested
- Analytics: top queries, resolution rate, drop-off points

### Phase 4 — Video Docs + Full SaaS
- Video recording to auto-generate step-by-step documentation
- Billing (Stripe), team seats, multiple projects, custom branding
- Usage analytics dashboard

---

## Architecture

### Monorepo Structure (pnpm workspaces)

```
clicky-support/
├── apps/
│   ├── dashboard/          # Next.js 14 + shadcn/ui (deployed to Cloudflare Pages)
│   └── widget/             # Vanilla TypeScript → single JS bundle (Vite)
├── packages/
│   └── types/              # Shared TS types (API shapes, widget config)
├── supabase/
│   └── migrations/         # SQL migrations for tables + pgvector
└── package.json            # pnpm workspace root
```

### Runtime Architecture

```
┌─────────────────────────────────────────────────────────┐
│  Third-party website (e.g. Gmail, SaaS dashboard)       │
│                                                         │
│  ┌──────────────────────────────┐                       │
│  │ Widget (widget.js)           │                       │
│  │  - html2canvas screenshot    │                       │
│  │  - AssemblyAI WebSocket STT  │──── temp token ──────▶│
│  │  - Push-to-talk mic capture  │                       │
│  │  - Clicky cursor overlay     │                       │
│  │  - Chat panel                │                       │
│  └───────────┬──────────────────┘                       │
└──────────────┼──────────────────────────────────────────┘
               │ HTTPS (embed_key auth)
               ▼
┌──────────────────────────────────────┐
│ Cloudflare Pages (Next.js)           │
│                                      │
│  Dashboard UI (shadcn)               │
│  ├── /login, /signup                 │
│  ├── /dashboard (docs, embed)        │
│  │                                   │
│  API Routes (Pages Functions)        │
│  ├── POST /api/widget/chat ──────────┼──▶ Anthropic API (SSE streaming)
│  ├── POST /api/widget/tts ───────────┼──▶ ElevenLabs API
│  ├── POST /api/widget/token ─────────┼──▶ AssemblyAI token API
│  ├── POST /api/docs/upload           │
│  ├── POST /api/docs/ingest-url       │
│  └── GET  /api/docs/status           │
└───────────────┬──────────────────────┘
                │
                ▼
┌──────────────────────────────────────┐
│ Supabase                             │
│  ├── Auth (email/password, magic)    │
│  ├── Postgres + pgvector             │
│  ├── Storage (PDF uploads)           │
│  └── Edge Functions (doc processing) │
└──────────────────────────────────────┘
```

### Key Decisions

- API keys (Anthropic, ElevenLabs, AssemblyAI) live as environment variables on Cloudflare Pages — server-side only, never exposed to widget
- Widget authenticates via `embed_key` (public token, rate-limited at 60 requests/min per key via Cloudflare Pages middleware)
- Doc processing (PDF parse → chunk → embed) runs as a Supabase Edge Function since it can be slow and Pages Functions have a 30s timeout on free tier
- Widget JS bundle served from the Pages deployment at `/widget.js`
- No separate Cloudflare Worker needed — Pages Functions handle all API proxying
- Voice providers (STT + TTS) are behind abstractions so AssemblyAI/ElevenLabs can be swapped for Deepgram/PlayHT/etc. without rewriting widget logic

---

## Data Model

```sql
-- Organizations (one per signup)
organizations
  id              uuid PK
  name            text
  created_at      timestamptz

-- Projects (one per org for MVP)
projects
  id              uuid PK
  org_id          uuid FK → organizations
  name            text
  embed_key       text UNIQUE  -- "proj_" + 24 random chars, public
  widget_config   jsonb        -- { greeting, position, title }
  created_at      timestamptz

-- Uploaded docs
documents
  id              uuid PK
  project_id      uuid FK → projects
  name            text
  type            text         -- 'pdf' | 'url'
  source_url      text         -- null for PDFs, URL for scraped pages
  storage_path    text         -- Supabase Storage path for PDFs
  status          text         -- 'pending' | 'processing' | 'ready' | 'failed'
  error_message   text         -- null unless failed
  chunk_count     int          -- populated after processing
  created_at      timestamptz

-- Chunked + embedded doc content
document_chunks
  id              uuid PK
  document_id     uuid FK → documents
  project_id      uuid FK → projects  -- denormalized for fast vector search
  content         text                -- ~500 token chunk
  embedding       vector(1536)        -- OpenAI text-embedding-3-small
  chunk_index     int
  created_at      timestamptz

-- Conversations (anonymous, per widget session)
conversations
  id              uuid PK
  project_id      uuid FK → projects
  session_id      text         -- anonymous UUID from widget localStorage
  page_url        text         -- URL where conversation started
  resolved        boolean      -- null initially, set by thumbs up/down
  created_at      timestamptz

-- Individual messages
messages
  id              uuid PK
  conversation_id uuid FK → conversations
  role            text         -- 'user' | 'assistant'
  content         text         -- text content (POINT tags stripped for assistant)
  screenshot_url  text         -- null for assistant, Supabase Storage URL for user turns
  point_data      jsonb        -- null or { x, y, label } parsed from POINT tag
  created_at      timestamptz
```

### Indexes

- `document_chunks`: IVFFlat index on `embedding` column, filtered by `project_id` — makes vector search fast and project-scoped
- `conversations`: index on `(project_id, created_at)` for dashboard listing
- `projects`: unique index on `embed_key` for widget auth lookup

### Why `screenshot_url` on messages

Storing the screenshot per turn enables the self-improvement loop later (Phase 3) — we can replay what the user saw at each step and evaluate whether the agent's guidance was correct.

---

## Widget (Embeddable JS Bundle)

### Embed

```html
<script src="https://yourapp.pages.dev/widget.js" data-key="proj_xxxx" async></script>
```

### Isolation

Everything renders inside a Shadow DOM container — widget styles can't leak into the host page and host styles can't break the widget.

### UI States

```
State 1 — Collapsed (default):
  ┌──────────┐
  │  mic icon │  ← floating circle, bottom-right, z-index max
  └──────────┘
  Click or keyboard shortcut opens panel

State 2 — Panel open, idle:
  ┌─────────────────────────┐
  │ Support          [close]│
  │─────────────────────────│
  │                         │
  │   (chat transcript)     │
  │                         │
  │─────────────────────────│
  │ [hold mic]  [type here] │
  └─────────────────────────┘
  320px wide, max 520px tall, above the floating button

State 3 — Recording (push-to-hold):
  ┌─────────────────────────┐
  │ Support          [close]│
  │─────────────────────────│
  │                         │
  │   (chat transcript)     │
  │                         │
  │─────────────────────────│
  │  ┌─── waveform ────┐   │
  │  │ bars animate     │   │
  │  └──────────────────┘   │
  │    release to send      │
  └─────────────────────────┘

State 4 — Processing:
  Same as idle but spinner in latest message bubble

State 5 — Responding:
  Text streams into assistant bubble
  TTS plays simultaneously
  If [POINT:x,y] → cursor overlay activates
```

### Cursor Overlay (on the host page, outside the panel)

```html
<!-- Injected alongside the panel, covers full viewport -->
<div style="position:fixed; inset:0; pointer-events:none; z-index:2147483647">
  <canvas id="clicky-cursor-canvas"></canvas>
</div>
```

- Blue triangle rendered on canvas, same visual design as macOS Clicky (#3380FF, glow, rotation)
- Only visible during element pointing (not always following cursor — that would be intrusive on a third-party site)
- Bezier flight from panel to target element, speech bubble on landing, 3s hold, fade out

### Multi-Turn Guided Walkthrough Flow

1. User asks question → screenshot + transcript sent → agent responds with step 1 + [POINT]
2. User follows the step, taps mic again → **fresh screenshot captured** → "done" or follow-up question
3. Agent sees the updated page → gives step 2 + [POINT]
4. Repeat until resolved

### Keyboard Shortcut

`Ctrl+Shift+Space` while page is focused (configurable). Not system-wide — in-page only.

### Voice Provider Abstraction

```typescript
interface STTProvider {
  getToken(): Promise<string>;
  createSession(onTranscript: (text: string, isFinal: boolean) => void): STTSession;
}

interface STTSession {
  sendAudio(pcm16: ArrayBuffer): void;
  requestFinalTranscript(): void;
  close(): void;
}

interface TTSProvider {
  speak(text: string): Promise<HTMLAudioElement>;
}
```

AssemblyAI and ElevenLabs are the default implementations. Swappable later without touching widget logic.

### Bundle Size Target

```
html2canvas   ~40KB gzipped
AudioWorklet  ~2KB
Widget UI     ~15KB
Total         ~57KB gzipped
```

---

## Dashboard (Next.js + shadcn)

### Pages

```
/                       → redirect to /dashboard or /login
/login                  → Supabase Auth (email/password + magic link)
/signup                 → creates org + project + embed_key in one step
/dashboard              → overview: doc count, recent conversations
/dashboard/docs         → upload PDFs, add URLs, status table
/dashboard/embed        → script tag + copy button + live preview
/dashboard/conversations → list of recent conversations with transcripts
```

### /dashboard/docs

- "Upload PDF" button → file picker → uploads to Supabase Storage → triggers Supabase Edge Function for processing
- "Add URL" button → text input → submits → triggers Edge Function (fetch + cheerio + chunk + embed)
- Table: name, type badge (PDF/URL), status badge (pending/processing/ready/failed), chunk count, date, delete button
- Auto-polls every 3s while any doc is processing

### /dashboard/embed

- The one-liner `<script>` tag with the project's `embed_key`
- Copy-to-clipboard button
- Setup instructions
- Inline preview iframe showing widget on a blank page

### /dashboard/conversations

- Table: session ID (truncated), page URL, message count, resolved status, date
- Click to expand → full transcript with user/assistant messages
- Screenshot thumbnails per user turn (stored in Supabase Storage)

### Auth Flow

- Supabase Auth handles sessions/JWTs
- On signup: create `organization` + `project` + generate `embed_key` in a single server action
- Middleware protects `/dashboard/*`, redirects to `/login` if unauthenticated

---

## API Routes (Pages Functions)

### Widget-Facing Routes

Authenticated via `embed_key` in request header (`x-embed-key: proj_xxxx`).

**POST /api/widget/chat**
```
Body: {
  transcript: string,
  screenshot: string (base64 JPEG),
  session_id: string,
  conversation_id: string | null,
  page_url: string
}
Response: SSE stream (text/event-stream)

Server-side flow:
  1. Validate embed_key → get project_id
  2. Rate limit check (60 requests/min per embed_key)
  3. Embed user transcript via OpenAI text-embedding-3-small
  4. pgvector cosine search: top 5 chunks for this project
  5. Upload screenshot to Supabase Storage, get URL
  6. Build Claude prompt:
     - System prompt (support agent instructions + POINT tag spec)
     - RAG context (top 5 doc chunks)
     - Conversation history (last 10 exchanges, text only)
     - Current turn: screenshot + transcript
  7. Stream Anthropic SSE → parse chunks → forward to widget
  8. On stream complete:
     - Parse [POINT:x,y] tag
     - Store user message + assistant message in DB
     - Strip POINT tag from stored assistant content
```

**POST /api/widget/tts**
```
Body: { text: string }
Response: audio/mpeg (passthrough from ElevenLabs)
```

**POST /api/widget/token**
```
Response: { token: string } (short-lived AssemblyAI WebSocket token, 480s)
```

### Dashboard-Facing Routes

Authenticated via Supabase JWT.

```
POST   /api/docs/upload         → upload PDF to Supabase Storage, trigger processing
POST   /api/docs/ingest-url     → submit URL, trigger processing
GET    /api/docs/status          → all documents for current project with status
DELETE /api/docs/:id             → delete document + chunks + storage file
GET    /api/conversations        → paginated list for current project
GET    /api/conversations/:id    → full transcript with messages
```

### Claude Prompt Structure (for /api/widget/chat)

```json
{
  "model": "claude-sonnet-4-6",
  "max_tokens": 1024,
  "stream": true,
  "system": "<support agent system prompt>",
  "messages": [
    { "role": "user", "content": "previous user question" },
    { "role": "assistant", "content": "previous response" },
    {
      "role": "user",
      "content": [
        {
          "type": "text",
          "text": "--- DOCUMENTATION CONTEXT ---\n<top 5 RAG chunks>\n--- END DOCUMENTATION ---"
        },
        {
          "type": "image",
          "source": { "type": "base64", "media_type": "image/jpeg", "data": "..." }
        },
        {
          "type": "text",
          "text": "user's screen (image dimensions: 1280x800 pixels)\nPage URL: https://app.example.com/settings"
        },
        {
          "type": "text",
          "text": "how do I add an attachment?"
        }
      ]
    }
  ]
}
```

---

## RAG Pipeline

### Document Ingestion (Supabase Edge Function)

```
Trigger: dashboard uploads PDF or submits URL
  │
  ├─ PDF path:
  │   1. Download from Supabase Storage
  │   2. Parse with pdf-parse → extract plain text
  │   3. → chunking step
  │
  ├─ URL path:
  │   1. fetch(url) → get HTML
  │   2. cheerio: extract main content (strip nav, footer, scripts, ads)
  │   3. Convert to plain text
  │   4. → chunking step
  │
  ▼ Chunking:
  │   - Split into ~500 token chunks
  │   - 50 token overlap between adjacent chunks
  │   - Respect paragraph boundaries (don't split mid-sentence)
  │   - Each chunk tagged with source doc name + chunk index
  │
  ▼ Embedding:
  │   - Batch embed via OpenAI text-embedding-3-small (1536 dimensions)
  │   - 100 chunks per API call (OpenAI batch limit)
  │
  ▼ Storage:
      - Insert into document_chunks with project_id, content, embedding, chunk_index
      - Update document.status = 'ready', document.chunk_count = N
      - On any error: document.status = 'failed', document.error_message = reason
```

### Query-Time Retrieval (inside /api/widget/chat)

```
1. Embed user transcript: OpenAI text-embedding-3-small(transcript)
2. pgvector query:
   SELECT content, document_id
   FROM document_chunks
   WHERE project_id = $1
   ORDER BY embedding <=> $2  -- cosine distance
   LIMIT 5
3. Format as context block:
   "--- DOCUMENTATION CONTEXT ---
    [Source: Getting Started Guide, chunk 3]
    To add an attachment, click the paperclip icon...

    [Source: FAQ, chunk 12]
    Supported file types include PDF, DOCX...
    --- END DOCUMENTATION ---"
4. Inject as first text block in Claude's user message
```

### Why OpenAI Embeddings?

Anthropic doesn't offer an embeddings API. `text-embedding-3-small` is cheap ($0.02/1M tokens), fast, and 1536 dimensions work well with pgvector IVFFlat indexes.

### Chunking Strategy — Why 500 Tokens with 50 Overlap

- 500 tokens is ~375 words — enough context for a coherent answer chunk
- 50 token overlap ensures no information lost at boundaries
- Top 5 chunks = ~2500 tokens of RAG context, well within Claude's budget
- Paragraph-aware splitting avoids cutting mid-thought

---

## System Prompt

```
You are a helpful support assistant embedded on a website. You can see the user's
screen via a screenshot and you have access to the company's documentation.

RESPONSE STYLE:
- Keep responses to 1-2 sentences unless the user asks for more detail
- Speak casually and warmly, all lowercase
- Write for the ear — your response will be spoken aloud via TTS
- No emojis, no abbreviations, no bullet points, no markdown formatting
- Reference what you see on screen when it helps ("i can see you're on the settings page")
- If documentation context is provided, ground your answer in it

MULTI-STEP GUIDANCE:
- When a task requires multiple steps, give ONE step at a time
- Wait for the user to complete the step and come back before giving the next
- Confirm progress: "nice, now..." or "perfect, next..."
- If the screenshot shows the user completed the step, acknowledge and continue

ELEMENT POINTING:
- At the END of your response, optionally include ONE pointing tag:
  [POINT:x,y:label] or [POINT:none]
- x,y are pixel coordinates in the screenshot image (top-left origin)
- Use the pixel dimensions provided with the screenshot
- label is what appears in the speech bubble — keep it short: "this button",
  "right here", "click this"
- Only point when it genuinely helps — don't point for conversational responses
- If nothing specific to point at, use [POINT:none] or omit the tag

DOCUMENTATION CONTEXT:
- When documentation chunks are provided, prefer answers grounded in them
- If the docs don't cover the user's question, say so honestly and help
  with what you can see on screen
- Never make up documentation that doesn't exist

WHAT YOU CANNOT DO:
- You cannot click, type, or perform actions on the user's behalf
- You can only see and guide — the user must perform each action
- If asked to do something you can't, explain this warmly
```

---

## Screenshot Capture + Element Pointing

### Screenshot Capture (widget-side, per turn)

```javascript
// html2canvas captures the current viewport
const canvas = await html2canvas(document.body, {
  useCORS: true,
  logging: false,
  windowWidth: window.innerWidth,
  windowHeight: window.innerHeight
});

// Scale down to max 1280px on longest edge
const maxDim = 1280;
const scale = Math.min(1, maxDim / Math.max(canvas.width, canvas.height));
const scaled = scaleCanvas(canvas, scale);

// JPEG base64 for API
const base64 = scaled.toDataURL('image/jpeg', 0.8).split(',')[1];

// Send dimensions with the image so Claude knows the coordinate space
const screenshotWidth = scaled.width;
const screenshotHeight = scaled.height;
```

### Coordinate Mapping (screenshot pixel → viewport position)

Web is simpler than macOS — no multi-monitor, no coordinate system flips. Both screenshot and viewport use top-left origin.

```
Claude returns: [POINT:420,300:click this]

Step 1: Clamp to screenshot bounds
  x = clamp(420, 0, screenshotWidth)
  y = clamp(300, 0, screenshotHeight)

Step 2: Scale to viewport
  viewportX = (x / screenshotWidth) * window.innerWidth
  viewportY = (y / screenshotHeight) * window.innerHeight

Result: CSS pixel coordinate for the canvas overlay
```

### Bezier Flight Animation

Same math as macOS Clicky:

```
Start: bottom-right of viewport (near the widget panel)
End: (viewportX, viewportY)
Control point: midpoint + upward arc (distance/3)
Duration: clamp(distance/800, 0.6, 1.4) seconds
Easing: smoothstep (3t^2 - 2t^3)
Rotation: face tangent direction (atan2 of bezier derivative)
Scale: pulse 1.0 → 1.3 → 1.0 via sin(t * pi)

On landing:
  - Speech bubble types out label ("click this") at 30-60ms per char
  - Bubble bounces in (scale 0.5 → 1.0, spring)
  - Hold 3 seconds
  - Fade out
```

### html2canvas Limitations

- Captures: all visible DOM content, CSS styles, background images, SVGs
- Doesn't capture: iframes (cross-origin), video frames, WebGL canvas, browser chrome
- The widget's own shadow DOM is excluded (html2canvas ignores shadow roots by default)
- Good enough for 90%+ of support use cases

---

## Tech Stack Summary

| Layer | Choice | Why |
|---|---|---|
| **Monorepo** | pnpm workspaces | Simple, fast, no extra tooling needed for MVP |
| **Dashboard** | Next.js 14 (App Router) + shadcn/ui + Tailwind | React ecosystem, shadcn is copy-paste (not a dependency), Tailwind maps to Clicky's design tokens |
| **Widget** | Vanilla TypeScript + Vite | No framework dependency, small bundle, Vite for fast dev + optimized build |
| **Hosting** | Cloudflare Pages | Next.js via @opennextjs/cloudflare, API routes as Pages Functions, global CDN for widget.js |
| **Database** | Supabase (Postgres + pgvector) | Auth + DB + vector search + file storage in one service |
| **Doc Processing** | Supabase Edge Functions | Long-running (>30s), triggered by dashboard, runs chunking + embedding |
| **Embeddings** | OpenAI text-embedding-3-small | Cheap, fast, 1536 dims, well-supported by pgvector |
| **AI** | Claude Sonnet 4.6 via Anthropic API | Vision + streaming SSE, good balance of quality/speed/cost |
| **STT** | AssemblyAI streaming (swappable) | Real-time WebSocket, high accuracy, proven in macOS Clicky |
| **TTS** | ElevenLabs eleven_flash_v2_5 (swappable) | Sub-1s latency, natural voice |
| **Screenshot** | html2canvas | Client-side, no permissions needed, captures visible DOM |
| **Analytics** | PostHog JS SDK | Same as macOS Clicky, generous free tier |

---

## File Structure

```
clicky-support/
├── apps/
│   ├── dashboard/
│   │   ├── src/
│   │   │   ├── app/
│   │   │   │   ├── layout.tsx
│   │   │   │   ├── page.tsx                    # redirect
│   │   │   │   ├── login/page.tsx
│   │   │   │   ├── signup/page.tsx
│   │   │   │   └── dashboard/
│   │   │   │       ├── layout.tsx              # sidebar nav
│   │   │   │       ├── page.tsx                # overview
│   │   │   │       ├── docs/page.tsx           # doc management
│   │   │   │       ├── embed/page.tsx          # snippet + preview
│   │   │   │       └── conversations/page.tsx  # conversation logs
│   │   │   ├── components/
│   │   │   │   └── ui/                         # shadcn components
│   │   │   └── lib/
│   │   │       ├── supabase.ts                 # client + server helpers
│   │   │       └── actions.ts                  # server actions
│   │   ├── api/
│   │   │   ├── widget/
│   │   │   │   ├── chat/route.ts               # SSE streaming
│   │   │   │   ├── tts/route.ts                # ElevenLabs proxy
│   │   │   │   └── token/route.ts              # AssemblyAI token
│   │   │   ├── docs/
│   │   │   │   ├── upload/route.ts
│   │   │   │   ├── ingest-url/route.ts
│   │   │   │   └── [id]/route.ts               # delete
│   │   │   └── conversations/
│   │   │       └── route.ts
│   │   ├── next.config.js
│   │   └── package.json
│   │
│   └── widget/
│       ├── src/
│       │   ├── index.ts                        # entry: read data-key, mount shadow DOM
│       │   ├── widget.ts                       # main widget controller (state machine)
│       │   ├── ui/
│       │   │   ├── panel.ts                    # chat panel DOM construction
│       │   │   ├── waveform.ts                 # audio level bars
│       │   │   ├── spinner.ts                  # processing indicator
│       │   │   └── styles.ts                   # all CSS as JS strings (injected into shadow DOM)
│       │   ├── canvas/
│       │   │   ├── cursor-overlay.ts           # full-viewport canvas
│       │   │   ├── triangle-renderer.ts        # blue triangle drawing
│       │   │   ├── bezier-flight.ts            # flight animation math
│       │   │   └── speech-bubble.ts            # landing bubble with typewriter
│       │   ├── voice/
│       │   │   ├── stt-provider.ts             # STTProvider interface
│       │   │   ├── assemblyai-stt.ts           # AssemblyAI implementation
│       │   │   ├── tts-provider.ts             # TTSProvider interface
│       │   │   ├── elevenlabs-tts.ts           # ElevenLabs implementation
│       │   │   └── pcm16-processor.js          # AudioWorklet
│       │   ├── api/
│       │   │   ├── client.ts                   # API client (chat, tts, token)
│       │   │   └── sse-parser.ts               # SSE stream reader
│       │   └── utils/
│       │       ├── screenshot.ts               # html2canvas wrapper
│       │       ├── point-parser.ts             # [POINT:x,y] regex
│       │       └── coordinate-transform.ts     # screenshot px → viewport px
│       ├── vite.config.ts                      # builds to single IIFE bundle
│       └── package.json
│
├── packages/
│   └── types/
│       ├── src/
│       │   ├── api.ts                          # request/response shapes
│       │   └── widget-config.ts                # widget_config JSON shape
│       └── package.json
│
├── supabase/
│   ├── migrations/
│   │   └── 001_initial_schema.sql
│   └── functions/
│       └── process-document/index.ts           # Edge Function: parse → chunk → embed
│
├── pnpm-workspace.yaml
└── package.json
```
