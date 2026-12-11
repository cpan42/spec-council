import type { AgentId, AgentInfo } from '../../shared/types.js';
import type { AgentAdapter } from './types.js';
import { ClaudeAdapter } from './claude.js';
import { CodexAdapter } from './codex.js';
import { OpenCodeAdapter } from './opencode.js';
import { AgyAdapter } from './agy.js';
import { CursorAdapter } from './cursor.js';

export class AdapterRegistry {
  private adapters = new Map<AgentId, AgentAdapter>();
  private detectCache?: { at: number; infos: AgentInfo[] };

  constructor(adapters?: AgentAdapter[]) {
    const list = adapters ?? [
      new ClaudeAdapter(),
      new CodexAdapter(),
      new OpenCodeAdapter(),
      new AgyAdapter(),
      new CursorAdapter(),
    ];
    for (const adapter of list) this.adapters.set(adapter.id, adapter);
  }

  get(id: AgentId): AgentAdapter {
    const adapter = this.adapters.get(id);
    if (!adapter) throw new Error(`Unknown agent adapter: ${id}`);
    return adapter;
  }

  all(): AgentAdapter[] {
    return [...this.adapters.values()];
  }

  async detectAll(forceRefresh = false): Promise<AgentInfo[]> {
    if (!forceRefresh && this.detectCache && Date.now() - this.detectCache.at < 60_000) {
      return this.detectCache.infos;
    }
    const infos = await Promise.all(this.all().map((a) => a.detect()));
    this.detectCache = { at: Date.now(), infos };
    return infos;
  }
}
