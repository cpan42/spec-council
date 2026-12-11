import type { AgentId, AgentInfo } from '../../shared/types.js';
import type { AgentAdapter } from './types.js';
import { ClaudeAdapter } from './claude.js';
import { CodexAdapter } from './codex.js';
import { OpenCodeAdapter } from './opencode.js';
import { AgyAdapter } from './agy.js';
import { CursorAdapter } from './cursor.js';
import { PiAdapter } from './pi.js';

const DETECT_CACHE_TTL_MS = 10 * 60_000;

export class AdapterRegistry {
  private adapters = new Map<AgentId, AgentAdapter>();
  private perAgentCache = new Map<AgentId, { at: number; info: AgentInfo }>();
  private perAgentInFlight = new Map<AgentId, Promise<AgentInfo>>();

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

  /** Instant initial state for progressive UI rendering: returns cached info when warm, or a detecting stub. */
  getInitialStates(forceRefresh = false): AgentInfo[] {
    const now = Date.now();
    return this.all().map((a) => {
      const cached = this.perAgentCache.get(a.id);
      if (!forceRefresh && cached && now - cached.at < DETECT_CACHE_TTL_MS) {
        return cached.info;
      }
      return {
        id: a.id,
        name: a.name,
        binary: a.binary,
        installed: false,
        detecting: true,
        supportsDynamicModels: false,
        defaultModel: 'default',
        readOnlySummary: a.readOnlySummary,
        models: [],
      };
    });
  }

  async detectOne(id: AgentId, forceRefresh = false): Promise<AgentInfo> {
    const adapter = this.get(id);
    const cached = this.perAgentCache.get(id);
    if (!forceRefresh && cached && Date.now() - cached.at < DETECT_CACHE_TTL_MS) {
      return cached.info;
    }
    const existing = !forceRefresh ? this.perAgentInFlight.get(id) : undefined;
    if (existing) return existing;

    const run = adapter
      .detect()
      .then((info) => {
        const clean: AgentInfo = { ...info, detecting: false };
        this.perAgentCache.set(id, { at: Date.now(), info: clean });
        return clean;
      })
      .finally(() => {
        if (this.perAgentInFlight.get(id) === run) this.perAgentInFlight.delete(id);
      });

    this.perAgentInFlight.set(id, run);
    return run;
  }

  async detectAll(forceRefresh = false): Promise<AgentInfo[]> {
    return Promise.all(this.all().map((a) => this.detectOne(a.id, forceRefresh)));
  }
}
