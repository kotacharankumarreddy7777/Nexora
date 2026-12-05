import { audit } from './audit.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { safeResolve } from './fsx.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export type AiProviderId = 'gemini' | 'openai' | 'anthropic' | 'openai-compatible';
export type AiConfig = {
  provider: AiProviderId;
  apiKey: string;
  model: string;
  baseUrl?: string;
};

const DEFAULT_MODELS: Record<AiProviderId, string> = {
  gemini: 'gemini-2.0-flash',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-sonnet-latest',
  'openai-compatible': 'llama-3.1-8b-instant',
};

const DEFAULT_BASES: Record<AiProviderId, string> = {
  gemini: 'https://generativelanguage.googleapis.com',
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  'openai-compatible': 'https://api.groq.com/openai/v1',
};

export function resolveAiConfig(overrides?: Partial<AiConfig>): AiConfig {
  const provider = (overrides?.provider || (process.env.AI_PROVIDER as AiProviderId) || 'gemini') as AiProviderId;
  const envKey =
    provider === 'openai' ? (process.env.OPENAI_API_KEY || '') :
    provider === 'anthropic' ? (process.env.ANTHROPIC_API_KEY || '') :
    provider === 'openai-compatible' ? (process.env.AI_COMPATIBLE_API_KEY || process.env.OPENAI_API_KEY || '') :
    (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '');
  return {
    provider,
    apiKey: (overrides?.apiKey || envKey || '').trim(),
    model: (overrides?.model || process.env.AI_MODEL || DEFAULT_MODELS[provider] || '').trim(),
    baseUrl: overrides?.baseUrl || process.env.AI_BASE_URL || DEFAULT_BASES[provider],
  };
}

export function aiConfigured(cfg: AiConfig): boolean { return cfg.apiKey.length > 0; }

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

async function callOpenAiCompatible(cfg: AiConfig, messages: ChatMessage[]): Promise<string> {
  const base = (cfg.baseUrl || DEFAULT_BASES[cfg.provider]).replace(/\/$/, '');
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
    body: JSON.stringify({ model: cfg.model, messages, temperature: 0.2 }),
  });
  if (!res.ok) throw new Error(`AI ${res.status}: ${(await res.text()).slice(0, 400)}`);
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error('AI response had no content');
  return text;
}

async function callGemini(cfg: AiConfig, messages: ChatMessage[]): Promise<string> {
  const base = (cfg.baseUrl || DEFAULT_BASES.gemini).replace(/\/$/, '');
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
  const contents = messages.filter((m) => m.role !== 'system').map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));
  const res = await fetch(`${base}/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.apiKey },
    body: JSON.stringify({
      ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
      contents,
      generationConfig: { temperature: 0.2 },
    }),
  });
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 400)}`);
  const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('');
  if (!text) throw new Error('Gemini response had no content');
  return text;
}

async function callAnthropic(cfg: AiConfig, messages: ChatMessage[]): Promise<string> {
  const base = (cfg.baseUrl || DEFAULT_BASES.anthropic).replace(/\/$/, '');
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
  const anthropicMessages = messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, content: m.content }));
  const res = await fetch(`${base}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': cfg.apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({ model: cfg.model, max_tokens: 4096, system, messages: anthropicMessages }),
  });
  if (!res.ok) throw new Error(`Anthropic ${res.status}: ${(await res.text()).slice(0, 400)}`);
  const data = (await res.json()) as { content?: { type?: string; text?: string }[] };
  const text = (data.content || []).filter((c) => c.type === 'text').map((c) => c.text || '').join('');
  if (!text) throw new Error('Anthropic response had no content');
  return text;
}

export async function aiChat(cfg: AiConfig, messages: ChatMessage[]): Promise<string> {
  if (!aiConfigured(cfg)) {
    throw new Error('AI provider not configured. Set GEMINI_API_KEY (or OPENAI_API_KEY / ANTHROPIC_API_KEY / AI_COMPATIBLE_API_KEY) in local-agent/.env and restart the agent.');
  }
  if (cfg.provider === 'gemini') return callGemini(cfg, messages);
  if (cfg.provider === 'anthropic') return callAnthropic(cfg, messages);
  return callOpenAiCompatible(cfg, messages);
}

export async function aiPing(cfg: Partial<AiConfig>): Promise<{ ok: boolean; provider: string; model: string; detail: string }> {
  const resolved = resolveAiConfig(cfg);
  if (!aiConfigured(resolved)) {
    return { ok: false, provider: resolved.provider, model: resolved.model, detail: 'No API key configured on the agent (.env).' };
  }
  try {
    const text = await aiChat(resolved, [
      { role: 'system', content: 'Reply with the single word: OK' },
      { role: 'user', content: 'ping' },
    ]);
    return { ok: text.trim().length > 0, provider: resolved.provider, model: resolved.model, detail: text.trim().slice(0, 120) };
  } catch (e) {
    return { ok: false, provider: resolved.provider, model: resolved.model, detail: e instanceof Error ? e.message : String(e) };
  }
}

/* ---------------- Project context ---------------- */
export async function projectContext(root: string, maxFiles = 60): Promise<{ files: string[]; tree: string }> {
  const SKIP = new Set(['node_modules', '.git', '.venv', 'dist', 'build', 'bin', 'obj', '__pycache__']);
  const files: string[] = [];
  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > 4 || files.length >= maxFiles) return;
    let entries;
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      if (files.length >= maxFiles) return;
      if (SKIP.has(ent.name)) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) await walk(full, depth + 1);
      else files.push(path.relative(root, full).split(path.sep).join('/'));
    }
  }
  await walk(root, 0);
  return { files, tree: files.join('\n') };
}

export async function readContextFiles(root: string, relPaths: string[]): Promise<{ path: string; content: string }[]> {
  const out: { path: string; content: string }[] = [];
  for (const rel of relPaths.slice(0, 8)) {
    try {
      const full = await safeResolve(root, rel);
      const st = await fs.stat(full);
      if (!st.isFile() || st.size > 200_000) continue;
      const content = await fs.readFile(full, 'utf8');
      if (content.includes('\u0000')) continue;
      out.push({ path: rel, content: content.slice(0, 12000) });
    } catch { /* skip unreadable */ }
  }
  return out;
}

/* ---------------- Agent mode plan ---------------- */
export type ProposedChange = { path: string; action: 'create' | 'edit'; content: string; summary: string };
export type AgentPlan = { summary: string; steps: string[]; changes: ProposedChange[]; testCommand?: string };

export function parsePlan(text: string): AgentPlan {
  const changes: ProposedChange[] = [];
  const plan: AgentPlan = { summary: '', steps: [], changes };
  const lines = text.split(/\r?\n/);
  let mode: 'none' | 'json' = 'none';
  let buf = '';
  for (const line of lines) {
    if (line.trim().startsWith('```')) {
      if (mode === 'none') { mode = 'json'; buf = ''; }
      else {
        try {
          const parsed = JSON.parse(buf) as AgentPlan;
          if (parsed && Array.isArray(parsed.changes)) {
            plan.summary = parsed.summary || plan.summary;
            plan.steps = parsed.steps || plan.steps;
            plan.changes.push(...parsed.changes);
            if (parsed.testCommand) plan.testCommand = parsed.testCommand;
          }
        } catch { /* not a plan block */ }
        mode = 'none';
      }
      continue;
    }
    if (mode === 'json') buf += line + '\n';
  }
  if (!plan.summary) {
    const first = lines.find((l) => l.trim() && !l.trim().startsWith('```'));
    plan.summary = first ? first.trim().slice(0, 300) : 'Proposed changes';
  }
  if (!plan.steps.length) plan.steps = ['Review the proposed diffs below, then approve to apply.'];
  return plan;
}

export const AGENT_PLAN_SYSTEM = [
  'You are a senior software engineer planning a change in a local project.',
  'Respond with a short summary, numbered steps, then ONE fenced json block in exactly this shape:',
  '{"summary":"...","steps":["..."],"changes":[{"path":"src/file.ts","action":"create|edit","content":"FULL NEW FILE CONTENT","summary":"what changes"}],"testCommand":"npm test"}',
  'Rules: only include files you are confident about; content must be the complete new file content;',
  'never include secrets; prefer small safe changes; testCommand must be a single allow-listed tool invocation like "npm test" or "dotnet build" if useful.',
].join('\n');

export async function applyChanges(root: string, changes: ProposedChange[], device?: string): Promise<{ applied: string[]; errors: string[] }> {
  const applied: string[] = [];
  const errors: string[] = [];
  for (const ch of changes) {
    try {
      const full = await safeResolve(root, ch.path);
      await fs.mkdir(path.dirname(full), { recursive: true });
      await fs.writeFile(full, ch.content, 'utf8');
      applied.push(ch.path);
      audit('ai.apply', `${ch.action} ${ch.path}`, device);
    } catch (e) {
      errors.push(`${ch.path}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { applied, errors };
}

export async function rollbackChanges(root: string, snapshot: { path: string; existed: boolean; content?: string }[], device?: string): Promise<{ restored: string[] }> {
  const restored: string[] = [];
  for (const item of snapshot) {
    try {
      const full = await safeResolve(root, item.path);
      if (item.existed && item.content !== undefined) {
        await fs.mkdir(path.dirname(full), { recursive: true });
        await fs.writeFile(full, item.content, 'utf8');
      } else {
        await fs.unlink(full).catch(() => {});
      }
      restored.push(item.path);
      audit('ai.rollback', item.path, device);
    } catch { /* best effort */ }
  }
  return { restored };
}

export async function runApprovedCommand(root: string, commandLine: string): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  const parts = commandLine.trim().split(/\s+/).filter(Boolean);
  const [cmd, ...args] = parts;
  if (!cmd) return { ok: false, stdout: '', stderr: 'Empty command' };
  try {
    const r = await execFileAsync(cmd, args, { cwd: root, timeout: 180000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
    return { ok: true, stdout: r.stdout, stderr: r.stderr };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; message?: string };
    return { ok: false, stdout: err.stdout || '', stderr: err.stderr || err.message || '' };
  }
}

export function logAi(action: string, detail: string, device?: string): void {
  audit(`ai.${action}`, detail.slice(0, 300), device);
}
