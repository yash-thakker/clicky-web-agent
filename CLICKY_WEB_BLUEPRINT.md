# Clicky — Complete Technical Blueprint for Web Port

> This document is a full architectural analysis of the macOS Clicky app, written as a reference for rebuilding an equivalent product on the web. Every major system, data flow, UI component, and design decision is documented here.

---

## 1. What Clicky Is

Clicky is an AI screen companion that lives persistently on your screen and responds to push-to-talk voice commands. The user holds a keyboard shortcut (Control+Option on Mac), speaks a question, and within a few seconds:

1. Their speech is transcribed in real time
2. A screenshot of their screen(s) is captured
3. The transcript + screenshot is sent to Claude
4. Claude streams back a short, spoken-style response
5. A blue cursor "buddy" animates to fly across the screen and point at the UI element Claude is referencing
6. ElevenLabs speaks the response aloud

The app has no main window and no dock icon — it lives entirely in the macOS menu bar as a small triangle icon. Clicking the icon opens a control panel with settings and onboarding.

---

## 2. Core User Experience Flow

```
User is doing anything on their computer
  │
  ▼
User holds Control+Option (push-to-talk)
  │
  ├─→ Blue triangle cursor appears following mouse
  ├─→ Waveform visualizer appears (shows audio levels)
  └─→ Speech-to-text begins streaming (AssemblyAI WebSocket)
  │
User releases Control+Option
  │
  ├─→ Transcript finalized
  ├─→ Screenshot captured (all monitors, JPEG, max 1280px)
  ├─→ Spinner appears on cursor
  └─→ Claude API called (transcript + screenshot + conversation history)
  │
Claude streams SSE response
  │
  ├─→ Response text accumulated
  ├─→ [POINT:x,y:label:screenN] tag parsed from end of response
  ├─→ If pointing: buddy flies (bezier arc) to that screen coordinate
  ├─→ If pointing: speech bubble types out "right here!" / "over here!" etc.
  └─→ ElevenLabs TTS speaks the response (audio streamed as MP3)
  │
After TTS ends + pointing animation ends
  └─→ Buddy returns to following cursor (or overlay fades out if "Show Clicky" is off)
```

---

## 3. Architecture Overview

### 3.1 macOS App (Swift/SwiftUI)

| Layer | Role |
|---|---|
| `MenuBarPanelManager` | NSStatusItem icon + floating NSPanel lifecycle |
| `CompanionManager` | Central state machine, orchestrates everything |
| `CompanionPanelView` | SwiftUI control panel (settings, onboarding, model picker) |
| `OverlayWindow` + `BlueCursorView` | Full-screen transparent overlay with animated cursor |
| `BuddyDictationManager` | Push-to-talk audio capture pipeline |
| `GlobalPushToTalkShortcutMonitor` | CGEvent tap for system-wide modifier key detection |
| Transcription Providers | AssemblyAI (primary), OpenAI (fallback), Apple Speech (local fallback) |
| `ClaudeAPI` | Streaming vision chat client |
| `ElevenLabsTTSClient` | TTS audio playback |
| `CompanionScreenCaptureUtility` | Multi-monitor JPEG screenshot via ScreenCaptureKit |
| `ElementLocationDetector` | Claude Computer Use API for pixel-accurate element location |
| `DesignSystem` | Centralized colors, spacing, animation constants |
| `ClickyAnalytics` | PostHog event tracking |

### 3.2 Backend (Cloudflare Worker)

A single TypeScript Worker at `worker/src/index.ts` proxies all external API calls. The app **never holds API keys** — every call goes through this proxy.

| Route | Upstream | Purpose |
|---|---|---|
| `POST /chat` | `api.anthropic.com/v1/messages` | Claude vision + streaming SSE |
| `POST /tts` | `api.elevenlabs.io/v1/text-to-speech/{voiceId}` | ElevenLabs MP3 audio |
| `POST /transcribe-token` | `streaming.assemblyai.com/v3/token` | Short-lived AssemblyAI WebSocket token (480s) |

Worker secrets: `ANTHROPIC_API_KEY`, `ASSEMBLYAI_API_KEY`, `ELEVENLABS_API_KEY`  
Worker vars: `ELEVENLABS_VOICE_ID`

---

## 4. Voice Input Pipeline

### 4.1 Push-to-Talk Architecture

The voice input flow has three pluggable transcription backends behind a shared protocol. Provider selection is configured in `Info.plist` (`VoiceTranscriptionProvider` key):

```
Priority order:
1. AssemblyAI streaming (if configured) — primary, real-time WebSocket
2. OpenAI audio (if AssemblyAI not configured) — batch, slower
3. Apple Speech — local, offline fallback
```

### 4.2 AssemblyAI Streaming (Primary Path)

**Setup:**
1. App calls `POST /transcribe-token` on Cloudflare Worker
2. Worker calls `streaming.assemblyai.com/v3/token?expires_in_seconds=480`
3. Returns a short-lived token
4. App opens WebSocket: `wss://streaming.assemblyai.com/v3/ws?token={token}`

**Audio format:** PCM16 mono @ 16kHz (converted from 44.1kHz float32 via AVAudioConverter)

**Streaming protocol:**
```
Client sends: raw PCM16 audio frames (continuous during recording)
AssemblyAI sends: turn messages with partial/final transcripts
  {
    "type": "turn",
    "order": 1,
    "transcript": "how do I...",
    "end_of_turn": false
  }

On key-release:
Client sends: { "type": "ForceEndpoint" }
AssemblyAI responds: turn with end_of_turn: true
```

**Turn tracking:** Each turn has an order number. Multiple turns can accumulate into a full transcript. The final transcript is all turns joined together.

**Keyterms:** App can pass domain-specific words in the WebSocket URL to boost transcription accuracy for specialized vocabulary.

**Shared URLSession:** A single URLSession is shared across all AssemblyAI sessions (not recreated per session). Recreating URLSession per connection corrupts the OS connection pool after a few rapid reconnections.

**Fallback timeout:** 2.4 seconds after key release if no `end_of_turn` received.

### 4.3 OpenAI Audio Transcription (Fallback)

- Buffer all PCM16 audio during recording
- On key release, wrap in WAV container and POST to OpenAI audio transcription API
- Fallback timeout: 8 seconds (batch processing is slower)
- Response: `{ "text": "transcribed text" }`

### 4.4 Apple Speech Recognition (Local Fallback)

- Uses `SFSpeechRecognizer` (built-in macOS)
- Streams live audio buffers
- Returns partial transcripts in real time
- Works offline

### 4.5 Audio Level Visualization

While recording, audio power level is computed each frame:
```
RMS over PCM buffer → normalize to 0.0–1.0 → circular buffer of 44 samples
→ published as currentAudioPowerLevel
→ consumed by waveform view (bar heights proportional to level)
```

---

## 5. Screenshot Capture System

### 5.1 What Gets Captured

- All connected monitors captured simultaneously
- Cursor screen always sorted first in the array
- App's own windows (overlay, panel) excluded from capture
- Max 1280px on longest edge (aspect ratio preserved)
- JPEG quality 0.8 for size/quality balance

### 5.2 Capture Process

```
1. Get all SCDisplay objects from ScreenCaptureKit
2. Filter out app's own windows
3. Sort: cursor screen first, then by index
4. For each display:
   a. Calculate target resolution (max 1280px, preserve aspect ratio)
   b. Capture via SCScreenshotManager.captureImage()
   c. Convert to JPEG (NSBitmapImageRep, 0.8 compression)
   d. Label with position + pixel dimensions
5. Return array of (imageData, label, displayFrame, pixelDimensions)
```

### 5.3 Screen Labels

Labels are included in Claude's prompt so it knows which image is which:
- Single monitor: `"user's screen (cursor is here)"`
- Primary (cursor) screen: `"screen 1 of 2 — cursor is on this screen (primary focus) (image dimensions: 1280×831 pixels)"`
- Secondary screen: `"screen 2 of 2 — secondary screen (image dimensions: 1920×1200 pixels)"`

The pixel dimensions in the label are critical — Claude reads them and interprets any `[POINT:x,y]` coordinates in that pixel space.

---

## 6. Claude API Integration

### 6.1 Request Format

```json
{
  "model": "claude-sonnet-4-6",
  "max_tokens": 1024,
  "stream": true,
  "system": "<system prompt>",
  "messages": [
    { "role": "user", "content": "previous user message" },
    { "role": "assistant", "content": "previous assistant response" },
    {
      "role": "user",
      "content": [
        { "type": "image", "source": { "type": "base64", "media_type": "image/jpeg", "data": "..." } },
        { "type": "text", "text": "screen 1 of 2 — cursor is here (image dimensions: 1280×800 pixels)" },
        { "type": "image", "source": { "type": "base64", "media_type": "image/jpeg", "data": "..." } },
        { "type": "text", "text": "screen 2 of 2 — secondary screen (image dimensions: 1280×960 pixels)" },
        { "type": "text", "text": "how do I center this div?" }
      ]
    }
  ]
}
```

**Model options:** `claude-sonnet-4-6` (default), `claude-opus-4-6` (optional)

### 6.2 System Prompt Philosophy

The system prompt shapes Claude's voice completely:

- One or two sentences by default, elaborate only if asked
- Casual, all lowercase, warm and friendly tone
- Written for the ear, not the eye — no emojis, abbreviations, bullet points, headers
- References what's on screen when relevant
- Plants seeds for follow-up learning ("curious what you'd ask next")
- Ends responses with the `[POINT:x,y:label:screenN]` tag when pointing at a UI element

**Element pointing tag format:**
- `[POINT:none]` — no specific element to point at
- `[POINT:320,450]` — point at pixel coordinate in screenshot space
- `[POINT:320,450:the submit button]` — with custom label
- `[POINT:320,450:the submit button:screen2]` — on secondary screen

The tag always appears at the very end of the response and is stripped before TTS.

### 6.3 Streaming Response Parsing (SSE)

The Claude API streams Server-Sent Events:
```
data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"here"}}
data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"'s how"}}
data: [DONE]
```

Each `text_delta` chunk is accumulated and the `onTextChunk` callback fires after each, with the full accumulated text so far.

### 6.4 Conversation History

- Last 10 exchanges kept in memory
- Sent as alternating user/assistant messages before the current turn
- Screenshots from past turns are NOT re-sent (only text) to avoid token explosion
- If history exceeds 10, oldest entries are removed

### 6.5 MIME Type Detection

Before sending images, the app detects the actual format by magic bytes:
- `89 50 4E 47` → `image/png`
- Everything else → `image/jpeg`

This is required because Claude API rejects mismatched `media_type` declarations.

### 6.6 TLS Warmup

On app launch, a background HEAD request is fired to the Claude API host. This pre-establishes the TLS connection so the first real API call (with large image payloads) doesn't fail due to cold handshake timeout.

---

## 7. Text-to-Speech (ElevenLabs)

### 7.1 Request to Worker

```json
POST /tts
{
  "text": "here's how to center a div — just add flexbox to the parent...",
  "model_id": "eleven_flash_v2_5",
  "voice_settings": {
    "stability": 0.5,
    "similarity_boost": 0.75
  }
}
```

The response is raw `audio/mpeg` (MP3) data.

### 7.2 Model Choice

`eleven_flash_v2_5` is used for lowest latency (< 1s to first audio). Stability 0.5 + similarity 0.75 gives natural-sounding speech with some variety.

### 7.3 Playback

On macOS: `AVAudioPlayer` plays the MP3 data directly. The player is kept in an instance variable so it doesn't deallocate during playback.

`isPlaying` is observed by the transient hide scheduler — overlay won't hide until audio finishes.

---

## 8. Cursor Overlay System

### 8.1 Overlay Architecture

One full-screen transparent NSPanel per connected monitor:
- Level: `.screenSaver` (always on top of everything)
- Ignores mouse events (click-through)
- Joins all Spaces
- Never steals focus
- Clear background, borderless

Each panel hosts a `BlueCursorView` (SwiftUI) via `NSHostingView`.

### 8.2 Cursor Tracking (60fps)

A timer runs at 60fps tracking `NSEvent.mouseLocation` (global AppKit coordinates). The buddy sits 35px right and 25px below the cursor in screen-local SwiftUI coordinates.

```
Global AppKit coords (bottom-left origin)
  → Convert to screen-local coords: x = globalX - screenOriginX
  → Flip Y: y = (screenOriginY + screenHeight) - globalY
  → Add offset: x += 35, y += 25
  → Apply spring animation (response: 0.2s, damping: 0.6)
```

### 8.3 Buddy States

```
enum CompanionVoiceState:
  idle       → Blue triangle follows cursor, normal rotation
  listening  → Waveform replaces triangle, audio levels animate bars
  processing → Spinner replaces triangle (dots animation)
  responding → Blue triangle visible, TTS playing
```

All three visual states (triangle, waveform, spinner) are always in the view tree. State switches via opacity cross-fades to avoid pop artifacts.

### 8.4 Element Navigation Flight

**Trigger:** `companionManager.detectedElementScreenLocation` is set (non-nil) after Claude response parsed.

**Flight algorithm — Quadratic Bezier Arc:**
``` 
P0 = current buddy position (screen-local SwiftUI coords)
P2 = target element position (clamped to screen bounds with 20px padding)
P1 = control point = midpoint(P0, P2) + (0, -arcHeight)  ← upward arc

arcHeight = distance(P0, P2) / 3  (proportional to travel distance)

Duration = clamp(distance / 800, 0.6, 1.4) seconds
  - 100px away  → ~0.6s
  - 800px away  → ~1.0s
  - 4000px away → 1.4s

Per-frame (60fps):
  t = elapsed / duration  (0 → 1)
  t' = smoothstep(t) = 3t² - 2t³  (ease in-out)
  
  position = (1-t')²·P0 + 2(1-t')t'·P1 + t'²·P2
  
  tangent = 2(1-t')(P1-P0) + 2t'(P2-P1)
  rotation = atan2(tangentY, tangentX) + 90°  (triangle tip points in travel direction)
  
  scale = 1.0 + sin(t' · π) · 0.3  (peaks 1.3x at midpoint — "swooping" feel)
  glow = intensifies during flight (shadow radius grows)
```

**After landing:**

1. Set `buddyNavigationMode = .pointingAtTarget`
2. Show speech bubble
3. Type out random phrase character by character (30–60ms per char): `"right here!"`, `"over here!"`, `"this one!"`, `"click this!"`, `"found it!"`
4. Or use custom label from `[POINT:x,y:custom label]`
5. Bubble bounces in (scale 0.5 → 1.0, spring animation)
6. Hold for 3 seconds
7. Fade bubble out
8. Fly back to current cursor position
9. `buddyNavigationMode = .followingCursor`
10. Clear `detectedElementScreenLocation`

**Return flight cancellation:** If user moves cursor > 100px during flight, navigation cancels and buddy immediately resumes following cursor.

### 8.5 Transient Mode

When "Show Clicky" is toggled off in the control panel:
- Overlay hides by default
- Pressing push-to-talk fades overlay in
- After response: wait for TTS to finish + pointing animation to complete + 1s pause → fade overlay out

### 8.6 Welcome Animation (First Launch)

On first appearance with cursor on screen:
1. Cursor fades in over 2 seconds
2. Typewriter effect: `"hey! i'm clicky"` (30ms per char)
3. Hold 2 seconds
4. Fade out text
5. Start onboarding video

### 8.7 Visual Design

```
Blue triangle cursor: #3380FF
Glow: same color, 8–24px radius (breathing during flight)
Shadow: same color, 50% opacity

Triangle shape: equilateral, rotates to face direction of travel
  - Default rotation: -35° (standard cursor angle)
  - During flight: continuously updated to face bezier tangent

Speech bubble:
  - Background: #3380FF
  - Text: white, bold
  - Rounded rectangle
  - Drop shadow: #3380FF at 50% opacity, 6px blur
  - Scale bounces in from 0.5x
```

---

## 9. Control Panel UI

### 9.1 Panel Specs

- Width: 320px
- Position: below menu bar icon, anchored to right edge
- Dark background: `#101211`
- Rounded corners, custom drop shadow
- Non-activating (doesn't steal focus from active app)
- Auto-dismisses on click-outside (with 0.3s delay after open to avoid premature dismiss)

### 9.2 Onboarding Flow

**State 1 — First launch:**
```
Header: "Hi, I'm Farza. This is Clicky."
Body: "Clicky needs a few permissions..."
Permission rows (mic, accessibility, screen recording, screen content)
Email input field
Submit button ("Start")
```

**State 2 — After email submit:**
```
"You're all set. Hit Start to continue."
Start button → triggers animated first-launch experience
```

**State 3 — Normal (post-onboarding):**
```
Header: "Clicky" + status text
Body: "Hold Control+Option to talk."
Model picker (Sonnet | Opus)
"Got feedback? DM me" button
Footer: [Quit] [Watch Onboarding Again]
```

**State 4 — Permissions revoked:**
```
All 4 permission rows visible
Each shows current status + Grant button
"Some permissions were revoked" warning
```

### 9.3 Permission Rows

Four permissions required:

| Permission | API | How to Grant |
|---|---|---|
| Microphone | `AVCaptureDevice.authorizationStatus` | System prompt |
| Accessibility | `AXIsProcessTrusted()` | System Settings > Privacy > Accessibility |
| Screen Recording | `CGPreflightScreenCaptureAccess()` | System prompt (requires app restart) |
| Screen Content | `SCShareableContent` picker | In-app picker dialog |

Permissions are polled every 1.5s. Individual grants fire analytics events.

### 9.4 Model Picker

Two buttons: Sonnet / Opus. Selected model is highlighted with background color. Persisted to UserDefaults as `selectedClaudeModel`.

---

## 10. Design System

All UI tokens are in `DS` namespace (`DesignSystem.swift`).

### 10.1 Colors

**Backgrounds (layered system, dark):**
```
background  #101211  (deepest layer)
surface1    #171918
surface2    #202221
surface3    #272A29
surface4    #2E3130
```

**Borders:**
```
borderSubtle  #373B39
borderStrong  #444947
```

**Text:**
```
textPrimary    #ECEEED  (main content)
textSecondary  #ADB5B2  (descriptions, labels)
textTertiary   #6B736F  (muted, placeholders)
textOnAccent   white
```

**Accent (Blue, Tailwind-based):**
```
accent       #2563eb  (blue600, 5.1:1 contrast on white)
accentHover  #1d4ed8  (blue700, 6.5:1 contrast)
accentText   #60a5fa  (blue400, for links/highlights on dark bg)
```

**Semantic:**
```
success      #34D399  (emerald 400)
warning      #FFB224  (amber)
destructive  #E5484D  (red)
info         #70B8FF  (light blue)
```

**Overlay cursor:**
```
overlayCursorBlue  #3380FF  (distinct from accent for screen overlay visibility)
```

### 10.2 Spacing

```
xs: 4px  sm: 8px  md: 12px  lg: 16px  xl: 20px  xxl: 24px  xxxl: 32px
```

### 10.3 Corner Radii

```
small: 6px  medium: 8px  large: 10px  extraLarge: 12px  pill: 9999px
```

### 10.4 Animation Durations

```
fast: 0.15s  normal: 0.25s  slow: 0.4s
```

### 10.5 Primary Button Style

- Capsule shape (full pill radius)
- Accent background (`#2563eb`), white text
- Hover: scale to 1.03x over 0.6s + building glow pulse
- Pressed: snap to 0.97x scale (0.15s)
- Glow: breathing oscillation on hover (opacity 0.6–1.0, radius 4–12px)
- All interactive elements show pointer cursor on hover

---

## 11. State Management

### 11.1 Published State (CompanionManager)

```swift
// Voice pipeline
voiceState: CompanionVoiceState  // idle | listening | processing | responding
lastTranscript: String?
currentAudioPowerLevel: CGFloat  // 0.0–1.0

// Permissions
hasAccessibilityPermission: Bool
hasScreenRecordingPermission: Bool
hasMicrophonePermission: Bool
hasScreenContentPermission: Bool

// UI state
isOverlayVisible: Bool
selectedModel: String
isClickyCursorEnabled: Bool  // Toggle for transient mode
hasSubmittedEmail: Bool

// Element pointing
detectedElementScreenLocation: CGPoint?  // Global AppKit coords
detectedElementDisplayFrame: CGRect?     // Which screen
detectedElementBubbleText: String?       // Custom label

// Onboarding
showOnboardingVideo: Bool
onboardingVideoOpacity: Double
onboardingPromptText: String
onboardingPromptOpacity: Double
```

### 11.2 Persisted State (UserDefaults)

```
selectedClaudeModel                   → "claude-sonnet-4-6" or "claude-opus-4-6"
isClickyCursorEnabled                 → Bool (default true)
hasCompletedOnboarding                → Bool
hasSubmittedEmail                     → Bool
hasScreenContentPermission            → Bool
hasPreviouslyConfirmedScreenRecording → Bool
```

### 11.3 In-Memory State

```
conversationHistory: [(userTranscript, assistantResponse)]  → max 10 entries
```

---

## 12. Coordinate System Details

Understanding the coordinate mapping is essential for the element-pointing feature.

### 12.1 macOS Coordinate Systems

```
AppKit (NSEvent, NSScreen): Bottom-left origin. Y increases upward.
CoreGraphics (SCDisplay):   Top-left origin.  Y increases downward.
SwiftUI:                    Top-left origin.  Y increases downward.
```

### 12.2 Coordinate Transformation Pipeline

**From screenshot pixel to global AppKit screen coordinate:**

```
Claude response: [POINT:320,450:label:screen1]
                   ↓ x=320, y=450 in screenshot pixel space (top-left origin)

Step 1: Clamp to screenshot bounds
        x = clamp(320, 0, screenshotWidth)
        y = clamp(450, 0, screenshotHeight)

Step 2: Scale to display points
        displayX = x / screenshotWidth  × displayWidthInPoints
        displayY = y / screenshotHeight × displayHeightInPoints
        (still top-left origin)

Step 3: Convert top-left → bottom-left (AppKit)
        displayYFlipped = displayHeightInPoints - displayY

Step 4: Add display frame origin (for multi-monitor global coords)
        globalX = displayX         + displayFrame.origin.x
        globalY = displayYFlipped  + displayFrame.origin.y

Result: Global AppKit coordinate suitable for NSEvent/NSScreen comparisons
```

**From global AppKit to SwiftUI overlay-local:**

```
localX = globalX - screenFrame.origin.x
localY = (screenFrame.origin.y + screenFrame.height) - globalY
```

---

## 13. Analytics Events

All tracked via PostHog (`phc_xcQPygmhTMzzYh8wNW92CCwoXmnzqyChAixh8zgpqC3C`).

| Event | Properties | When |
|---|---|---|
| `app_opened` | version | App launch |
| `onboarding_started` | — | User clicks Start |
| `onboarding_replayed` | — | User clicks Watch Again |
| `onboarding_video_completed` | — | Video finishes |
| `onboarding_demo_triggered` | — | Auto pointing at 40s mark |
| `all_permissions_granted` | — | All 4 granted |
| `permission_granted` | name | Each individual grant |
| `push_to_talk_started` | — | Key pressed |
| `push_to_talk_released` | — | Key released |
| `user_message_sent` | transcript, characterCount | Transcript submitted |
| `ai_response_received` | response, characterCount | Claude response ready |
| `element_pointed` | label | Buddy flies to element |
| `response_error` | error | API failure |
| `tts_error` | error | TTS failure |

User identity set on email submit: `PostHog.identify(email)`.

---

## 14. Cloudflare Worker — Full Implementation

```typescript
// worker/src/index.ts

interface Env {
  ANTHROPIC_API_KEY: string;
  ELEVENLABS_API_KEY: string;
  ELEVENLABS_VOICE_ID: string;
  ASSEMBLYAI_API_KEY: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Route: Claude chat (SSE streaming)
    if (url.pathname === '/chat' && request.method === 'POST') {
      const body = await request.text();
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': env.ANTHROPIC_API_KEY,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        body,
      });
      return new Response(response.body, {
        status: response.status,
        headers: { 'content-type': response.headers.get('content-type') || 'text/event-stream' },
      });
    }

    // Route: ElevenLabs TTS
    if (url.pathname === '/tts' && request.method === 'POST') {
      const body = await request.text();
      const response = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${env.ELEVENLABS_VOICE_ID}`,
        {
          method: 'POST',
          headers: {
            'xi-api-key': env.ELEVENLABS_API_KEY,
            'content-type': 'application/json',
            'accept': 'audio/mpeg',
          },
          body,
        }
      );
      return new Response(response.body, {
        status: response.status,
        headers: { 'content-type': 'audio/mpeg' },
      });
    }

    // Route: AssemblyAI temp token
    if (url.pathname === '/transcribe-token' && request.method === 'POST') {
      const response = await fetch(
        'https://streaming.assemblyai.com/v3/token?expires_in_seconds=480',
        {
          method: 'POST',
          headers: {
            'Authorization': env.ASSEMBLYAI_API_KEY,
          },
        }
      );
      return new Response(response.body, {
        status: response.status,
        headers: { 'content-type': 'application/json' },
      });
    }

    return new Response('Not found', { status: 404 });
  },
};
```

---

## 15. Web Port — Technical Mapping

Here is how every macOS-specific feature maps to a web equivalent.

### 15.1 Feature Mapping Table

| macOS Feature | Web Equivalent | Notes |
|---|---|---|
| Menu bar icon | Browser extension popup OR floating widget | Can't live in OS menu bar from a web app |
| NSPanel floating window | HTML overlay `position: fixed` | Use `z-index: 9999`, pointer-events: none for click-through |
| `LSUIElement=true` (no dock) | n/a | Web apps don't have OS-level presence |
| `AVAudioEngine` mic capture | `getUserMedia({ audio: true })` + Web Audio API | Same concept, browser API |
| Control+Option global shortcut | `document.addEventListener('keydown')` + button | Can't intercept OS-wide; must be in-page or extension |
| CGEvent tap (modifier keys) | `keydown` with `ctrlKey + altKey` | Works in-page; extension needed for system-wide |
| `AVAudioConverter` (PCM16) | `AudioWorkletProcessor` for real-time conversion | Convert Float32 → Int16 PCM in audio worklet |
| AssemblyAI WebSocket | Same WebSocket URL, same token flow | Identical protocol |
| ScreenCaptureKit | `getDisplayMedia()` → `ImageCapture` or Canvas | Limited to what user explicitly shares |
| Multi-monitor awareness | `window.screen` (limited) or no support | Browsers can't reliably detect multi-monitor |
| `NSScreen.frame` (display bounds) | `window.screen.width/height` | Only current display |
| Full-screen transparent overlay | `<div>` covering viewport, `pointer-events: none` | Can't cover other apps without extension |
| `NSEvent.mouseLocation` | `document.addEventListener('mousemove')` | In-page only |
| Bezier animation | CSS animation + `requestAnimationFrame` | Same math, different implementation |
| `AVAudioPlayer` (TTS playback) | `<audio>` element or Web Audio API | Both work well |
| `UserDefaults` persistence | `localStorage` | Same concept |
| Accessibility permission | n/a for web | No equivalent needed |
| Screen recording permission | `getDisplayMedia()` prompt | Browser handles it |
| PostHog analytics | PostHog JS SDK | Identical |
| Login item (auto-start) | Browser extension startup | Only possible in extension |

### 15.2 Push-to-Talk on Web

**Option A: In-page button (recommended for web app)**
```javascript
// Mouse down → start recording
// Mouse up → stop recording + submit

button.addEventListener('mousedown', startRecording);
button.addEventListener('mouseup', stopRecording);

// Also support keyboard: spacebar while focused, or ctrl+option
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.altKey && !isRecording) startRecording();
});
document.addEventListener('keyup', (e) => {
  if (isRecording) stopRecording();
});
```

**Option B: Browser extension (full OS-level shortcut)**
- Background service worker listens for keyboard commands
- Can intercept modifier keys even when browser not in focus
- Communicates with web page via `chrome.tabs.sendMessage`

### 15.3 Web Audio Pipeline

```javascript
// 1. Get microphone stream
const stream = await navigator.mediaDevices.getUserMedia({ audio: true });

// 2. Create AudioContext for processing
const audioContext = new AudioContext({ sampleRate: 16000 });
const sourceNode = audioContext.createMediaStreamSource(stream);

// 3. AudioWorklet for PCM16 conversion (needed for AssemblyAI)
await audioContext.audioWorklet.addModule('pcm16-processor.js');
const workletNode = new AudioWorkletNode(audioContext, 'pcm16-processor');

// 4. Connect pipeline
sourceNode.connect(workletNode);

// 5. Receive PCM16 data from worklet
workletNode.port.onmessage = (event) => {
  const pcm16Data = event.data; // Int16Array
  websocket.send(pcm16Data.buffer); // Send to AssemblyAI
};

// 6. Visualize audio levels
// Compute RMS from Float32Array in worklet, post to main thread
```

**AudioWorklet for PCM16 (pcm16-processor.js):**
```javascript
class PCM16Processor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0][0]; // Float32Array (mono)
    if (!input) return true;
    
    // Convert Float32 to Int16
    const pcm16 = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const clamped = Math.max(-1, Math.min(1, input[i]));
      pcm16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7FFF;
    }
    
    // Compute RMS for visualization
    const rms = Math.sqrt(input.reduce((sum, s) => sum + s * s, 0) / input.length);
    
    this.port.postMessage({ pcm16: pcm16.buffer, rms }, [pcm16.buffer]);
    return true;
  }
}
registerProcessor('pcm16-processor', PCM16Processor);
```

### 15.4 Screen Capture on Web

```javascript
// Request screen share
const stream = await navigator.mediaDevices.getDisplayMedia({
  video: { mediaSource: 'screen' }
});

// Capture a frame as JPEG
const video = document.createElement('video');
video.srcObject = stream;
await video.play();

const canvas = document.createElement('canvas');
const maxDim = 1280;
const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
canvas.width = video.videoWidth * scale;
canvas.height = video.videoHeight * scale;

canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
const jpegBase64 = canvas.toDataURL('image/jpeg', 0.8).split(',')[1];

// Stop capture
stream.getTracks().forEach(t => t.stop());
```

**Limitations on web:**
- User must explicitly grant screen share permission each time (or browser re-uses)
- Can only capture what user selected (tab, window, or screen)
- No automatic multi-monitor support — user selects one source
- Cannot exclude specific windows from capture

### 15.5 Cursor Overlay on Web

The blue cursor buddy can be implemented as a DOM overlay:

```html
<div id="clicky-overlay" style="
  position: fixed;
  top: 0; left: 0;
  width: 100vw; height: 100vh;
  pointer-events: none;
  z-index: 2147483647;
">
  <canvas id="buddy-canvas"></canvas>
</div>
```

```javascript
// Track mouse position
document.addEventListener('mousemove', (e) => {
  targetX = e.clientX + 35;
  targetY = e.clientY + 25;
});

// Spring animation loop (60fps)
function animationLoop() {
  // Spring physics: position → target with damping
  velocityX += (targetX - buddyX) * stiffness;
  velocityY += (targetY - buddyY) * stiffness;
  velocityX *= damping;
  velocityY *= damping;
  buddyX += velocityX;
  buddyY += velocityY;
  
  drawBuddy(ctx, buddyX, buddyY, rotation, glowIntensity);
  requestAnimationFrame(animationLoop);
}

// Draw triangle cursor
function drawBuddy(ctx, x, y, rotationDeg, glow) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((rotationDeg * Math.PI) / 180);
  
  // Glow effect
  ctx.shadowColor = '#3380FF';
  ctx.shadowBlur = 8 + glow;
  
  // Triangle
  ctx.fillStyle = '#3380FF';
  ctx.beginPath();
  ctx.moveTo(0, -8);   // tip
  ctx.lineTo(-7, 8);   // bottom-left
  ctx.lineTo(7, 8);    // bottom-right
  ctx.closePath();
  ctx.fill();
  
  ctx.restore();
}
```

### 15.6 Bezier Flight Animation on Web

```javascript
function flyBuddyToElement(targetX, targetY) {
  const startX = buddyX, startY = buddyY;
  const distance = Math.hypot(targetX - startX, targetY - startY);
  const duration = Math.min(Math.max(distance / 800, 0.6), 1.4) * 1000; // ms
  
  // Control point: midpoint + upward arc
  const midX = (startX + targetX) / 2;
  const midY = (startY + targetY) / 2 - distance / 3;
  
  let startTime = null;
  
  function step(timestamp) {
    if (!startTime) startTime = timestamp;
    const elapsed = timestamp - startTime;
    let t = Math.min(elapsed / duration, 1);
    
    // Smoothstep easing
    t = t * t * (3 - 2 * t);
    
    // Quadratic bezier
    const u = 1 - t;
    buddyX = u*u*startX + 2*u*t*midX + t*t*targetX;
    buddyY = u*u*startY + 2*u*t*midY + t*t*targetY;
    
    // Tangent for rotation
    const tangentX = 2*(1-t)*(midX-startX) + 2*t*(targetX-midX);
    const tangentY = 2*(1-t)*(midY-startY) + 2*t*(targetY-midY);
    buddyRotation = Math.atan2(tangentY, tangentX) * 180/Math.PI + 90;
    
    // Scale pulse
    buddyScale = 1.0 + Math.sin(t * Math.PI) * 0.3;
    
    if (t < 1) requestAnimationFrame(step);
    else onLanded();
  }
  
  requestAnimationFrame(step);
}
```

### 15.7 TTS Playback on Web

```javascript
async function playTTS(text) {
  const response = await fetch('/tts', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      text,
      model_id: 'eleven_flash_v2_5',
      voice_settings: { stability: 0.5, similarity_boost: 0.75 }
    })
  });
  
  const audioBlob = await response.blob();
  const audioUrl = URL.createObjectURL(audioBlob);
  
  const audio = new Audio(audioUrl);
  audio.onended = () => {
    URL.revokeObjectURL(audioUrl);
    onTTSFinished();
  };
  audio.play();
}
```

### 15.8 SSE Streaming on Web

```javascript
async function streamClaudeResponse(transcript, screenshotBase64) {
  const response = await fetch('/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'claude-sonnet-4-6',
      max_tokens: 1024,
      stream: true,
      system: SYSTEM_PROMPT,
      messages: [
        ...buildHistoryMessages(conversationHistory),
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: screenshotBase64 } },
            { type: 'text', text: "user's screen" },
            { type: 'text', text: transcript }
          ]
        }
      ]
    })
  });
  
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let accumulated = '';
  
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    
    const chunk = decoder.decode(value);
    const lines = chunk.split('\n');
    
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      const data = line.slice(6);
      if (data === '[DONE]') return accumulated;
      
      try {
        const event = JSON.parse(data);
        if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
          accumulated += event.delta.text;
          onTextChunk(accumulated);
        }
      } catch {}
    }
  }
  
  return accumulated;
}
```

---

## 16. [POINT] Tag Parsing — Web Implementation

```javascript
// Parse Claude's pointing tag from end of response
function parsePointingTag(responseText) {
  const regex = /\[POINT:(?:none|(\d+)\s*,\s*(\d+)(?::([^\]:\s][^\]:]*?))?(?::screen(\d+))?)\]\s*$/;
  const match = responseText.match(regex);
  
  if (!match) return { hasPoint: false, spokenText: responseText };
  
  const spokenText = responseText.slice(0, match.index).trim();
  
  if (!match[1]) return { hasPoint: false, spokenText }; // [POINT:none]
  
  return {
    hasPoint: true,
    x: parseInt(match[1]),
    y: parseInt(match[2]),
    label: match[3] || null,
    screenNumber: parseInt(match[4] || '1'),
    spokenText
  };
}

// Convert screenshot pixel coords to viewport coords
function screenshotPixelToViewport(pixelX, pixelY, screenshotWidth, screenshotHeight) {
  // Scale from screenshot space to viewport space
  const viewportX = (pixelX / screenshotWidth) * window.innerWidth;
  const viewportY = (pixelY / screenshotHeight) * window.innerHeight;
  return { x: viewportX, y: viewportY };
}
```

---

## 17. System Prompt (Exact Content)

The system prompt is a critical design artifact. Here is the full intent:

```
You are Clicky, a helpful AI assistant that can see the user's screen.
You help users understand what they're looking at and guide them through tasks.

Response style:
- Keep responses short: 1-2 sentences unless elaboration is requested
- Speak casually and warmly, all lowercase
- Write for the ear: no bullet points, headers, or markdown formatting
- No emojis or abbreviations
- Reference specific things you see on screen when relevant
- Plant seeds for follow-up learning

Element pointing:
- At the END of your response (not middle), optionally include ONE pointing tag:
  [POINT:x,y:label] or [POINT:x,y:label:screenN] or [POINT:none]
- x,y are pixel coordinates in the screenshot image (top-left origin)
- Use the pixel dimensions labeled with each screenshot image
- Only point at something that would genuinely help the user
- The label appears in the speech bubble (keep it short: "right here", "this button")
- If referencing something on a specific screen, use :screenN suffix
- If nothing specific to point at, use [POINT:none] or omit the tag
```

---

## 18. Key Architectural Decisions to Carry Forward

1. **Proxy pattern is mandatory.** Never expose API keys in frontend code. Cloudflare Worker is lightweight and free-tier covers typical usage.

2. **AssemblyAI WebSocket requires a temp token** — fetch from server, don't embed the real API key. Token expires in 480s.

3. **Screenshot pixel dimensions must be labeled** in the Claude message so coordinates are unambiguous.

4. **[POINT] tag must be at the END of the response** — this allows clean parsing and the spoken text is everything before it.

5. **Strip the tag before TTS** — never speak the `[POINT:...]` tag.

6. **Conversation history is text only** — don't re-send screenshots from previous turns (token cost explodes).

7. **Keep history bounded** — max 10 exchanges to avoid slow responses.

8. **TTS latency matters** — use `eleven_flash_v2_5`, not a higher quality slower model.

9. **Spring animation for cursor tracking** (not direct position follow) — gives personality and smoothness.

10. **Bezier arc with tangent rotation** — the buddy should face the direction it's flying, not stay upright.

11. **All three buddy states in DOM simultaneously** — fade via opacity, don't mount/unmount. Prevents layout shift artifacts.

12. **Shared WebSocket connection per session** — don't create a new one per utterance; open on first use and reuse.

---

## 19. Suggested Web Tech Stack

Based on the macOS app's patterns, here is a recommended web stack:

| Layer | Recommendation | Why |
|---|---|---|
| Framework | React + TypeScript | Component model matches SwiftUI pattern |
| Animation | Framer Motion + requestAnimationFrame | Spring animations + canvas for buddy |
| Audio | Web Audio API + AudioWorklet | Real-time PCM16 conversion needed |
| State | Zustand or React Context | Mirrors CompanionManager's @Published |
| Streaming | Fetch API with ReadableStream | Same SSE pattern |
| Styling | Tailwind CSS | DS colors map directly to Tailwind scale |
| Proxy | Cloudflare Worker (same one) | No changes needed |
| Analytics | PostHog JS SDK | Same events, same API key |
| Persistence | localStorage | Mirrors UserDefaults |
| Screen Capture | getDisplayMedia() | Browser equivalent |

---

## 20. File Structure Suggestion for Web App

```
web/
├── src/
│   ├── components/
│   │   ├── BuddyOverlay/
│   │   │   ├── BuddyCanvas.tsx          # Canvas rendering the blue triangle
│   │   │   ├── WaveformView.tsx         # Bar chart waveform visualization
│   │   │   ├── SpinnerView.tsx          # Processing spinner
│   │   │   ├── SpeechBubble.tsx         # "right here!" typewriter bubble
│   │   │   └── BuddyOverlay.tsx         # Main overlay container
│   │   ├── ControlPanel/
│   │   │   ├── ControlPanel.tsx         # Main panel container
│   │   │   ├── OnboardingFlow.tsx        # Email + permissions onboarding
│   │   │   ├── PermissionRow.tsx         # Individual permission status row
│   │   │   ├── ModelPicker.tsx           # Sonnet / Opus selector
│   │   │   └── PushToTalkButton.tsx      # The main record button
│   │   └── DesignSystem/
│   │       ├── tokens.ts                 # Colors, spacing, radii (port from DS.swift)
│   │       └── Button.tsx                # Primary button with glow animation
│   ├── hooks/
│   │   ├── usePushToTalk.ts             # Microphone capture + state
│   │   ├── useAssemblyAI.ts             # WebSocket streaming transcription
│   │   ├── useScreenCapture.ts          # getDisplayMedia screenshot
│   │   ├── useClaudeStream.ts           # Fetch + SSE parsing
│   │   ├── useTTS.ts                    # ElevenLabs playback
│   │   └── useBuddyAnimation.ts         # Spring + bezier animation state
│   ├── stores/
│   │   └── companionStore.ts            # Central state (mirrors CompanionManager)
│   ├── utils/
│   │   ├── pointTagParser.ts            # [POINT:x,y] regex parser
│   │   ├── coordinateTransform.ts       # Screenshot pixel → viewport px
│   │   ├── bezierFlight.ts              # Quadratic bezier + smoothstep math
│   │   └── audioConverter.ts            # Float32 → PCM16 helpers
│   └── workers/
│       └── pcm16-processor.js           # AudioWorklet for real-time conversion
worker/
├── src/index.ts                         # Cloudflare Worker (no changes needed)
└── wrangler.toml
```

---

## 21. Open Questions for Web Port

1. **Global push-to-talk**: Will the web app require a browser extension for system-wide shortcut? Or is an in-page button + in-page keyboard shortcut acceptable?

2. **Screen capture UX**: On web, `getDisplayMedia()` shows a picker every time (or can be persistent in some browsers). How to make this feel seamless?

3. **Multi-monitor**: The Mac app detects which screen the cursor is on and can point across monitors. On web, you only have viewport coordinates. Is single-screen pointing sufficient?

4. **Overlay scope**: On macOS, the overlay covers all applications. On web, it only covers the browser window. Is this acceptable or does it require a browser extension?

5. **Persistent presence**: Should this be a browser extension (persistent, system-level access) or a web app (only active when tab is open)?

6. **Voice activation**: The Mac app uses a system-wide key that works when any app is focused. Web needs either an extension or the user to keep the tab focused.
