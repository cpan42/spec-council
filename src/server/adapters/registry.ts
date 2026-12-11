import type { AgentId, AgentInfo } from '../../shared/types.js';
import type { AgentAdapter } from './types.js';
import { ClaudeAdapter } from './claude.js';
import { CodexAdapter } from './codex.js';
import { OpenCodeAdapter } from './opencode.js';
import { AgyAdapter } from './agy.js';
import { CursorAdapter } from './cursor.js';
import { PiAdapter } from './pi.js';

export class AdapterRegistry {
  private adapters = new Map<AgentId, AgentAdapter>();
  private detectCache?: { at: number; infos: AgentInfo[] };
  private detectInFlight?: Promise<AgentInfo[]>;

  constructor(adapters?: AgentAdapter[]) {
    const list = adapters ?? [
      new ClaudeAdapter(),
      new CodexAdapter(),
      new OpenCodeAdapter(),
      new AgyAdapter(),
      new CursorAdapter(),
      new PiAdapter(),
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
    // Cache detected CLIs & model catalogs for 10 minutes (manual refresh button passes forceRefresh=true)
    if (!forceRefresh && this.detectCache && Date.now() - this.detectCache.at < 10 * 60_000) {
      return this.detectCache.infos;
    }
    if (!forceRefresh && this.detectInFlight) {
      return this.detectInFlight;
    }
    const run = Promise.all(this.all().map((a) => a.detect()))
      .then((infos) => {
        this.detectCache = { at: Date.now(), infos };
        return infos;
      })
      .finally(() => {
        if (this.detectInFlight === run) this.detectInFlight = undefined;
      });
    this.detectInFlight = run;
    return run;
  }
}
