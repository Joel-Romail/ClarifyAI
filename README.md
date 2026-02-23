# ClarifyAI — Adaptive Code Explainer for VS Code

**Created by [Joial Danyal](https://github.com/joialdanyal)**

ClarifyAI explains code in plain language using AI. Select a block of code, choose your level — beginner, intermediate, or expert — and get a clear explanation in a side panel. Then ask follow-up questions without losing context.

No code is ever sent to the AI without your explicit action.

## Features

### Three Explanation Levels

| Level | Audience | Style |
|-------|----------|-------|
| **Beginner** | Non-programmers, total beginners | Plain English, real-world analogies, zero jargon |
| **Intermediate** | Learners, devs new to this language | Proper terminology (defined inline), patterns, alternatives |
| **Expert** | Experienced devs reading unfamiliar code | Concise, design patterns, complexity, edge cases, security |

### Conversational Follow-Up

After the initial explanation, ask follow-up questions in the input box at the bottom of the panel. ClarifyAI maintains full conversation context — it remembers both the original code and all previous questions, so each answer builds on the last.

Context is automatically trimmed when it exceeds the configured turn limit, but the original code snippet is always preserved.

### Multi-Provider Support

Choose between Anthropic (Claude) and OpenAI (GPT) as your backend:

| Setting | Default | Description |
|---------|---------|-------------|
| `clarifyai.provider` | `anthropic` | LLM provider: `anthropic` or `openai` |
| `clarifyai.model` | *(auto)* | Model name. Empty = provider default |
| `clarifyai.maxTokens` | `1500` | Max response length (200–4000) |
| `clarifyai.temperature` | `0.3` | Creativity vs determinism (0.0–1.0) |

API keys are stored in VS Code's encrypted SecretStorage — never in settings.json or plaintext.

### Privacy by Design

- **No code leaves your machine without explicit action.** You must select code AND trigger the command.
- **No background telemetry.** The extension only contacts the LLM API when you explicitly ask for an explanation.
- **API keys are encrypted.** Stored in VS Code's SecretStorage, inaccessible to other extensions.
- **Context lines are transparent.** If you enable `codeContextLines`, extra surrounding code is sent to the LLM for better explanations but is never displayed in the panel.

## Getting Started

### 1. Install

From `.vsix`:
- Open VS Code → `Ctrl+Shift+P` → **Extensions: Install from VSIX** → select `clarifyai-1.0.0.vsix`

From source:
```bash
git clone https://github.com/joialdanyal/clarifyai-vscode.git
cd clarifyai-vscode
npm install && npm run compile
# Press F5 to launch Extension Development Host
```

### 2. Set Your API Key

- Run `Ctrl+Shift+P` → **ClarifyAI: Set API Key**
- Paste your Anthropic or OpenAI API key (stored encrypted, never in plaintext)

### 3. Explain Code

1. Select any code in the editor
2. Press `Ctrl+Shift+E` (or right-click → **ClarifyAI: Explain Selected Code**)
3. Choose your level: Beginner, Intermediate, or Expert
4. Read the explanation in the side panel
5. Ask follow-up questions in the input box

## Commands

| Command | Keybinding | Description |
|---------|-----------|-------------|
| **ClarifyAI: Explain Selected Code** | `Ctrl+Shift+E` | Pick level, then explain |
| **ClarifyAI: Explain — Beginner** | — | Direct beginner explanation |
| **ClarifyAI: Explain — Intermediate** | — | Direct intermediate explanation |
| **ClarifyAI: Explain — Expert** | — | Direct expert explanation |
| **ClarifyAI: Set API Key** | — | Configure your API key |
| **ClarifyAI: Clear Conversation** | — | Reset conversation context |

The main command also appears in the editor right-click context menu when text is selected.

## All Settings

| Setting | Default | Description |
|---------|---------|-------------|
| `clarifyai.provider` | `anthropic` | LLM provider |
| `clarifyai.model` | *(auto)* | Model override |
| `clarifyai.defaultLevel` | `intermediate` | Default explanation level |
| `clarifyai.maxTokens` | `1500` | Max response tokens |
| `clarifyai.temperature` | `0.3` | LLM temperature |
| `clarifyai.maxConversationTurns` | `10` | Follow-up turns before trimming |
| `clarifyai.showTokenCount` | `false` | Show token usage in panel |
| `clarifyai.codeContextLines` | `0` | Extra context lines sent to LLM |

All settings are available in VS Code Settings UI under "ClarifyAI".

## Architecture

```
src/
  extension.ts            Entry point, command registration, orchestration
  llmClient.ts            Anthropic + OpenAI API client, key management
  conversationManager.ts  Multi-turn context with auto-trimming
  explainPanel.ts         Webview side panel (HTML/CSS/JS)
  prompts.ts              System prompts for each complexity level
```

The extension follows a clean separation of concerns: the LLM client knows nothing about the UI, the conversation manager knows nothing about the API, and the webview panel communicates with the extension host only through message passing.

---

## Adaptive Explanation Design Rationale

This section documents why ClarifyAI uses three distinct levels rather than a single "simplify" button, and the thinking behind each level's prompt design.

### Why Three Levels?

The fundamental insight is that **"explain this code" means completely different things to different people.** A non-programmer asking "what does this do?" wants a different answer than a senior developer asking the same question about unfamiliar framework code.

Most code explanation tools offer a single mode — usually equivalent to our "intermediate" level. This fails two audiences:

**Beginners are underserved** because even "simplified" explanations typically use programming terminology. Telling a non-programmer that "this function iterates over an array and maps each element" is meaningless — every word after "this" is jargon. The beginner level explicitly bans all programming vocabulary and requires real-world analogies.

**Experts are underserved** because they don't need definitions or step-by-step walkthroughs. They need to quickly understand intent, spot patterns, and identify risks. The expert level is deliberately concise and focuses on what an experienced developer can't easily infer from reading the code alone: design intent, hidden edge cases, security implications, and performance characteristics.

### Why Not Auto-Detect Level?

We considered having the LLM infer the appropriate level from the question. We chose explicit selection for three reasons:

1. **Predictability matters more than convenience.** Users should know exactly what kind of response they'll get. Auto-detection creates uncertainty — "will it explain this simply enough for my student?" — that undermines trust.

2. **The same person needs different levels at different times.** A senior developer might use beginner mode to generate documentation for non-technical stakeholders, then switch to expert mode for their own review.

3. **Explicit choice creates a learning tool.** Comparing the same code at three levels helps learners see which concepts are foundational versus advanced — the gaps between levels are themselves educational.

### Conversation Context Management

Follow-up questions are central to understanding code. A single explanation is rarely sufficient — users need to drill into specific lines, ask "what happens if X?", or request clarification on a concept.

ClarifyAI maintains conversation context across turns so each follow-up builds on the previous ones. The conversation manager implements a specific trimming strategy:

- The **original code snippet** (first user message) and the **initial explanation** (first assistant message) are always preserved, regardless of conversation length.
- When the conversation exceeds the configured turn limit, the **oldest follow-up pairs** are removed first, preserving recent exchanges.
- This means the LLM always has the code context (most important) and the most recent discussion (most relevant), even after many turns.

### Privacy Model

The extension's privacy design reflects a simple principle: **the user should never wonder "did my code just get sent somewhere?"** 

Code is only sent to the LLM API when the user explicitly selects code AND triggers the command. There is no background analysis, no automatic suggestions, no telemetry. The `codeContextLines` setting (which sends surrounding lines for better explanations) is opt-in and defaults to zero.

API keys are stored in VS Code's SecretStorage, which is the platform's encrypted credential store — the same system used for GitHub tokens and other sensitive credentials. Keys never appear in settings.json, logs, or extension state.

## Author

**Joial Danyal** — Programming Engineer at EDI Riga's Robotics and Machine Perception Laboratory, with research in explainable AI, human-centered computing, and accessible technology.

- GitHub: [github.com/joialdanyal](https://github.com/joialdanyal)

## License

MIT © Joial Danyal
