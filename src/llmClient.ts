import * as vscode from "vscode";
import { getConfig } from "./extension";

export interface LlmResponse {
  content: string;
  tokenCount?: number;
}

export interface ConversationMessage {
  role: "user" | "assistant";
  content: string;
}

const DEFAULT_MODELS: Record<string, string> = {
  anthropic: "claude-sonnet-4-20250514",
  openai: "gpt-4o-mini",
};

const API_URLS: Record<string, string> = {
  anthropic: "https://api.anthropic.com/v1/messages",
  openai: "https://api.openai.com/v1/chat/completions",
};

/**
 * Handles all LLM API communication. Supports Anthropic and OpenAI with a
 * unified interface. API keys are stored in VS Code's SecretStorage (encrypted,
 * never in settings.json or plaintext).
 */
export class LlmClient {
  private secrets: vscode.SecretStorage;

  constructor(context: vscode.ExtensionContext) {
    this.secrets = context.secrets;
  }

  async hasApiKey(): Promise<boolean> {
    const provider = this.getProvider();
    const key = await this.secrets.get(`clarifyai.${provider}.apiKey`);
    return !!key && key.length > 0;
  }

  async promptForApiKey(): Promise<void> {
    const provider = this.getProvider();
    const providerName = provider === "anthropic" ? "Anthropic" : "OpenAI";

    const key = await vscode.window.showInputBox({
      title: `ClarifyAI — Enter ${providerName} API Key`,
      prompt: `Paste your ${providerName} API key. It will be stored securely in VS Code's secret storage (never in plaintext).`,
      password: true,
      placeHolder: provider === "anthropic" ? "sk-ant-..." : "sk-...",
      ignoreFocusOut: true,
      validateInput: (value) => {
        if (!value || value.trim().length < 10) {
          return "API key seems too short. Please paste the full key.";
        }
        return undefined;
      },
    });

    if (key) {
      await this.secrets.store(`clarifyai.${provider}.apiKey`, key.trim());
      vscode.window.showInformationMessage(
        `ClarifyAI: ${providerName} API key saved securely.`
      );
    }
  }

  async complete(
    systemPrompt: string,
    messages: ConversationMessage[]
  ): Promise<LlmResponse> {
    const provider = this.getProvider();
    const apiKey = await this.secrets.get(`clarifyai.${provider}.apiKey`);

    if (!apiKey) {
      throw new Error("No API key configured. Run 'ClarifyAI: Set API Key'.");
    }

    const config = getConfig();
    const model =
      config.get<string>("model")?.trim() || DEFAULT_MODELS[provider];
    const maxTokens = config.get<number>("maxTokens", 1500);
    const temperature = config.get<number>("temperature", 0.3);

    if (provider === "anthropic") {
      return this.callAnthropic(
        apiKey,
        model,
        systemPrompt,
        messages,
        maxTokens,
        temperature
      );
    } else {
      return this.callOpenAI(
        apiKey,
        model,
        systemPrompt,
        messages,
        maxTokens,
        temperature
      );
    }
  }

  // -------------------------------------------------------------------------
  // Anthropic Messages API
  // -------------------------------------------------------------------------

  private async callAnthropic(
    apiKey: string,
    model: string,
    systemPrompt: string,
    messages: ConversationMessage[],
    maxTokens: number,
    temperature: number
  ): Promise<LlmResponse> {
    const body = {
      model,
      max_tokens: maxTokens,
      temperature,
      system: systemPrompt,
      messages: messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
    };

    const response = await fetch(API_URLS.anthropic, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(
        `Anthropic API ${response.status}: ${this.extractErrorMessage(errorBody)}`
      );
    }

    const data = (await response.json()) as {
      content: Array<{ type: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };

    const content = data.content
      .filter((block) => block.type === "text")
      .map((block) => block.text ?? "")
      .join("\n");

    const tokenCount =
      (data.usage?.input_tokens ?? 0) + (data.usage?.output_tokens ?? 0);

    return { content, tokenCount: tokenCount || undefined };
  }

  // -------------------------------------------------------------------------
  // OpenAI Chat Completions API
  // -------------------------------------------------------------------------

  private async callOpenAI(
    apiKey: string,
    model: string,
    systemPrompt: string,
    messages: ConversationMessage[],
    maxTokens: number,
    temperature: number
  ): Promise<LlmResponse> {
    const openaiMessages = [
      { role: "system" as const, content: systemPrompt },
      ...messages.map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content,
      })),
    ];

    const body = {
      model,
      max_tokens: maxTokens,
      temperature,
      messages: openaiMessages,
    };

    const response = await fetch(API_URLS.openai, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(
        `OpenAI API ${response.status}: ${this.extractErrorMessage(errorBody)}`
      );
    }

    const data = (await response.json()) as {
      choices: Array<{ message: { content: string } }>;
      usage?: { total_tokens?: number };
    };

    const content = data.choices?.[0]?.message?.content ?? "";
    const tokenCount = data.usage?.total_tokens;

    return { content, tokenCount };
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  private getProvider(): string {
    return getConfig().get<string>("provider", "anthropic");
  }

  private extractErrorMessage(body: string): string {
    try {
      const parsed = JSON.parse(body);
      return (
        parsed?.error?.message ??
        parsed?.message ??
        parsed?.error ??
        body.slice(0, 200)
      );
    } catch {
      return body.slice(0, 200);
    }
  }
}
