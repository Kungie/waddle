// Which of the five a provider belongs to.
export type Family = 'claude' | 'chatgpt' | 'gemini' | 'grok' | 'local';
export const PROVIDERS: Record<Exclude<Family, 'local'>, string[]> = { claude: ['anthropic'], chatgpt: ['openai-codex', 'openai'], gemini: ['google-ai-ultra', 'google'], grok: ['xai'] };
/** The ones that are not on this machine. */
export const CLOUDS = Object.keys(PROVIDERS) as Exclude<Family, 'local'>[];
export function familyOf(provider: string): Family | undefined {
  if (provider.startsWith('local-')) return 'local';
  for (const [family, ids] of Object.entries(PROVIDERS)) if (ids.includes(provider)) return family as Family;
}
/** The model pi itself starts with, for each provider. */
export const PREFERRED: Record<string, string> = { anthropic: 'claude-opus-5-6', 'openai-codex': 'gpt-6.2-sol', openai: 'gpt-6.2-sol', xai: 'grok-4.7' };
