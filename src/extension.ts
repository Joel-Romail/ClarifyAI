import * as vscode from "vscode";
import { ExplainPanel } from "./explainPanel";
import { LlmClient } from "./llmClient";
import { ConversationManager } from "./conversationManager";
import { buildExplainPrompt, ExplanationLevel } from "./prompts";

let panel: ExplainPanel | undefined;
let llmClient: LlmClient;
let conversations: ConversationManager;

export function activate(context: vscode.ExtensionContext): void {
  console.log("ClarifyAI: Activating");

  llmClient = new LlmClient(context);
  conversations = new ConversationManager();

  // Main command — shows level picker then explains
  context.subscriptions.push(
    vscode.commands.registerCommand("clarifyai.explainCode", async () => {
      const level = await pickLevel();
      if (level) {
        await explainSelection(context, level);
      }
    })
  );

  // Direct level commands (skip the picker)
  context.subscriptions.push(
    vscode.commands.registerCommand("clarifyai.explainCodeBeginner", () =>
      explainSelection(context, "beginner")
    ),
    vscode.commands.registerCommand("clarifyai.explainCodeIntermediate", () =>
      explainSelection(context, "intermediate")
    ),
    vscode.commands.registerCommand("clarifyai.explainCodeExpert", () =>
      explainSelection(context, "expert")
    )
  );

  // Utility commands
  context.subscriptions.push(
    vscode.commands.registerCommand("clarifyai.clearConversation", () => {
      conversations.clear();
      panel?.postMessage({ type: "cleared" });
      vscode.window.showInformationMessage("ClarifyAI: Conversation cleared.");
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("clarifyai.setApiKey", () =>
      llmClient.promptForApiKey()
    )
  );

  console.log("ClarifyAI: Activation complete");
}

export function deactivate(): void {
  panel?.dispose();
}

// ---------------------------------------------------------------------------
// Core flow
// ---------------------------------------------------------------------------

async function explainSelection(
  context: vscode.ExtensionContext,
  level: ExplanationLevel
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    vscode.window.showWarningMessage("ClarifyAI: No active editor.");
    return;
  }

  const selection = editor.selection;
  if (selection.isEmpty) {
    vscode.window.showWarningMessage(
      "ClarifyAI: Select some code first, then run the command."
    );
    return;
  }

  // Gather the selected code
  const selectedCode = editor.document.getText(selection);
  const languageId = editor.document.languageId;
  const fileName = editor.document.fileName.split(/[/\\]/).pop() ?? "";

  // Optionally include surrounding context lines (not shown to user)
  const config = getConfig();
  const contextLines = config.get<number>("codeContextLines", 0);
  let surroundingContext = "";
  if (contextLines > 0) {
    const startLine = Math.max(0, selection.start.line - contextLines);
    const endLine = Math.min(
      editor.document.lineCount - 1,
      selection.end.line + contextLines
    );
    const fullRange = new vscode.Range(startLine, 0, endLine, Number.MAX_SAFE_INTEGER);
    surroundingContext = editor.document.getText(fullRange);
  }

  // Verify API key is set
  const hasKey = await llmClient.hasApiKey();
  if (!hasKey) {
    const action = await vscode.window.showWarningMessage(
      "ClarifyAI: No API key configured. Set one now?",
      "Set API Key",
      "Cancel"
    );
    if (action === "Set API Key") {
      await llmClient.promptForApiKey();
      // Re-check after prompt
      if (!(await llmClient.hasApiKey())) {
        return;
      }
    } else {
      return;
    }
  }

  // Start a new conversation for this code block
  conversations.startNew(selectedCode, languageId, fileName, level);

  // Create or reveal the panel
  if (!panel || panel.isDisposed) {
    panel = new ExplainPanel(context, handleFollowUp);
  }
  panel.reveal();

  // Show the code and level in the panel, indicate loading
  panel.postMessage({
    type: "newExplanation",
    code: selectedCode,
    language: languageId,
    fileName,
    level,
  });

  // Build the initial prompt and send to LLM
  const systemPrompt = buildExplainPrompt(level);
  const userMessage = formatCodeMessage(
    selectedCode,
    languageId,
    fileName,
    surroundingContext
  );

  conversations.addUserMessage(userMessage);

  await streamExplanation(systemPrompt);
}

async function handleFollowUp(question: string): Promise<void> {
  if (!conversations.hasActive()) {
    panel?.postMessage({
      type: "error",
      message: "No active conversation. Select and explain code first.",
    });
    return;
  }

  conversations.addUserMessage(question);

  const level = conversations.currentLevel();
  const systemPrompt = buildExplainPrompt(level);

  panel?.postMessage({ type: "followUpStart", question });

  await streamExplanation(systemPrompt);
}

async function streamExplanation(systemPrompt: string): Promise<void> {
  const messages = conversations.getMessages();

  panel?.postMessage({ type: "loadingStart" });

  try {
    const response = await llmClient.complete(systemPrompt, messages);

    conversations.addAssistantMessage(response.content);

    panel?.postMessage({
      type: "explanationResult",
      content: response.content,
      tokenCount: response.tokenCount,
    });
  } catch (err) {
    const errorMessage = formatError(err);
    panel?.postMessage({ type: "error", message: errorMessage });
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function pickLevel(): Promise<ExplanationLevel | undefined> {
  const config = getConfig();
  const defaultLevel = config.get<ExplanationLevel>("defaultLevel", "intermediate");

  const items: Array<vscode.QuickPickItem & { level: ExplanationLevel }> = [
    {
      label: "$(mortar-board) Beginner",
      description: "Plain English, no jargon",
      detail: "Explains like you've never programmed before",
      level: "beginner",
    },
    {
      label: "$(book) Intermediate",
      description: "Conceptual with some terminology",
      detail: "For someone learning to code or new to this language",
      level: "intermediate",
    },
    {
      label: "$(beaker) Expert",
      description: "Technical and precise",
      detail: "For experienced developers reviewing unfamiliar code",
      level: "expert",
    },
  ];

  // Put the default level first
  items.sort((a, b) => {
    if (a.level === defaultLevel) return -1;
    if (b.level === defaultLevel) return 1;
    return 0;
  });

  const picked = await vscode.window.showQuickPick(items, {
    placeHolder: "Choose explanation level",
  });

  return picked?.level;
}

function formatCodeMessage(
  code: string,
  language: string,
  fileName: string,
  surroundingContext: string
): string {
  let message = `Explain this ${language} code from ${fileName}:\n\n\`\`\`${language}\n${code}\n\`\`\``;

  if (surroundingContext && surroundingContext !== code) {
    message += `\n\nFor additional context, here is the surrounding code (the user selected only the block above):\n\n\`\`\`${language}\n${surroundingContext}\n\`\`\``;
  }

  return message;
}

function formatError(err: unknown): string {
  if (err instanceof Error) {
    const msg = err.message;

    if (msg.includes("401") || msg.includes("authentication")) {
      return "Authentication failed. Check your API key via 'ClarifyAI: Set API Key'.";
    }
    if (msg.includes("429") || msg.includes("rate limit")) {
      return "Rate limit exceeded. Wait a moment and try again.";
    }
    if (msg.includes("500") || msg.includes("502") || msg.includes("503")) {
      return "The API service is temporarily unavailable. Try again in a few seconds.";
    }
    if (msg.includes("ENOTFOUND") || msg.includes("ECONNREFUSED") || msg.includes("fetch failed")) {
      return "Network error — couldn't reach the API. Check your internet connection.";
    }
    if (msg.includes("timeout")) {
      return "Request timed out. The code snippet might be too long, or the service is slow.";
    }

    return `API error: ${msg}`;
  }
  return "An unexpected error occurred. Check the Output panel for details.";
}

export function getConfig(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration("clarifyai");
}
