import { getConfig } from "./extension";
import { ConversationMessage } from "./llmClient";
import { ExplanationLevel } from "./prompts";

/**
 * Manages multi-turn conversation state for follow-up questions.
 *
 * Design decisions:
 * - The original code snippet is always preserved as the first message,
 *   even when older follow-ups are trimmed. This ensures the LLM always
 *   has the code context regardless of how long the conversation runs.
 * - Trimming removes the OLDEST follow-up pairs (user + assistant) first,
 *   preserving recency — recent questions are more likely to be relevant
 *   to the next question.
 * - The conversation is tied to a specific code selection. When the user
 *   selects new code, the old conversation is replaced entirely.
 */
export class ConversationManager {
  private messages: ConversationMessage[] = [];
  private _level: ExplanationLevel = "intermediate";
  private _codeSnippet = "";
  private _language = "";
  private _fileName = "";

  startNew(
    code: string,
    language: string,
    fileName: string,
    level: ExplanationLevel
  ): void {
    this.messages = [];
    this._codeSnippet = code;
    this._language = language;
    this._fileName = fileName;
    this._level = level;
  }

  hasActive(): boolean {
    return this._codeSnippet.length > 0;
  }

  currentLevel(): ExplanationLevel {
    return this._level;
  }

  get codeSnippet(): string {
    return this._codeSnippet;
  }

  get language(): string {
    return this._language;
  }

  get fileName(): string {
    return this._fileName;
  }

  addUserMessage(content: string): void {
    this.messages.push({ role: "user", content });
    this.trim();
  }

  addAssistantMessage(content: string): void {
    this.messages.push({ role: "assistant", content });
  }

  getMessages(): ConversationMessage[] {
    return [...this.messages];
  }

  clear(): void {
    this.messages = [];
    this._codeSnippet = "";
    this._language = "";
    this._fileName = "";
  }

  /**
   * Trims the conversation to stay within the configured turn limit.
   * Always preserves the first user message (the code snippet) and the
   * first assistant response (the initial explanation). Removes the oldest
   * follow-up pairs after that.
   */
  private trim(): void {
    const config = getConfig();
    const maxTurns = config.get<number>("maxConversationTurns", 10);
    // Each "turn" is a user+assistant pair → maxTurns * 2 messages
    const maxMessages = maxTurns * 2;

    if (this.messages.length <= maxMessages) {
      return;
    }

    // Keep first 2 messages (initial code + first explanation),
    // then keep the most recent messages to fill the limit
    const preserved = this.messages.slice(0, 2);
    const recentCount = maxMessages - 2;
    const recent = this.messages.slice(-recentCount);

    this.messages = [...preserved, ...recent];
  }
}
