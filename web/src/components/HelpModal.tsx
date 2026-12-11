import { useEffect, useState } from 'react';
import { HelpCircle, Keyboard, ShieldCheck, Sparkles, X } from 'lucide-react';

interface HelpModalProps {
  onClose: () => void;
}

type Lang = 'zh' | 'en';

const LANG_KEY = 'spec-council-help-lang';

function readInitialLang(): Lang {
  try {
    const saved = window.localStorage.getItem(LANG_KEY);
    if (saved === 'en' || saved === 'zh') return saved;
  } catch {
    /* ignore */
  }
  return 'zh';
}

const CONTENT: Record<
  Lang,
  {
    title: string;
    subtitle: string;
    workflowHeading: string;
    steps: Array<{ num: string; title: string; desc: string }>;
    guaranteesHeading: string;
    guarantees: Array<{ label: string; desc: string }>;
    tipsHeading: string;
    tips: string[];
  }
> = {
  zh: {
    title: 'Spec Council 使用指南',
    subtitle: '面向复杂 Tech Design 的本地多 Agent 只读评审与 Design Diff 工作台',
    workflowHeading: '核心工作流（5 步闭环）',
    steps: [
      {
        num: '1',
        title: '绑定本地仓库 & 组建 Agent × Model 阵容',
        desc: '点击左侧 + New Council，填入本地代码库路径并选择参会成员。支持同一个 CLI Agent（如 OpenCode / Cursor）多开不同 Model，直接复用本机 CLI 订阅，无需额外配置 API Key。',
      },
      {
        num: '2',
        title: '并行只读探索真实代码库',
        desc: '提交设计问题后，所有成员并行读取真实仓库并流式输出方案。在左侧目录树点击任意成员即可全宽精读，或点 Split Compare All 并排对比。',
      },
      {
        num: '3',
        title: '广播 / 定向多轮追问',
        desc: '在单成员阅读页底部，可选择只向当前 Agent 定向追问，或广播追问全部成员；系统会自动复用各 CLI 原生 Session Resume 延续上下文。',
      },
      {
        num: '4',
        title: '单 / 多 Leader 匿名盲审（Blind Review & Design Diff）',
        desc: '点击左侧 Run New Leader Review，选择 1 个或多个 Leader LLM。默认开启匿名盲审（Proposal A/B/C 随机打乱），自动输出共识、方案异同矩阵、独有风险/盲点、融合方案与待人类拍板清单。新发起的 Leader 会自动纳入最新的全部追问轮次。',
      },
      {
        num: '5',
        title: '与 Leader 继续 Refine 并导出 design.md',
        desc: '选定最满意的 Leader，在底部输入框继续迭代细节直到定稿；点击右上角 Export Bundle 导出到独立时间戳目录（design.md + proposals/*.md），随后交给你常用的开发 Agent 写代码即可。',
      },
    ],
    guaranteesHeading: '安全与数据说明',
    guarantees: [
      {
        label: '只读隔离 + Git Guard',
        desc: '所有 Member 与 Leader 均以原生只读/Plan 模式运行，每轮前后自动校验 git status，止步于设计定稿、绝不修改业务代码。',
      },
      {
        label: 'servedModel 核验',
        desc: '自动展示 CLI 实际服务的 Model；若出现静默模型替换，卡片顶部会弹出预警徽章。',
      },
      {
        label: '本地持久化',
        desc: '所有会话数据自动保存在本机 ~/.spec-council/sessions/，关闭或重启 localhost:3000 后历史记录完整保留。',
      },
    ],
    tipsHeading: '效率小贴士',
    tips: [
      '按 ⌘ + Enter（或 Ctrl + Enter）快速发送提问、追问或 Leader Refine。',
      '按住 ⌘ 点击左侧目录树中的任意 Member 或 Leader，可在新标签页并行打开对照（每个视图都有独立 URL）。',
      '阅读区与导出弹窗右上角支持 Preview | Raw 一键切换 Markdown 渲染与源码；左侧顶部可切换 Light / Dark 主题。',
    ],
  },
  en: {
    title: 'Spec Council Guide',
    subtitle: 'Local-first multi-agent read-only deliberation & Design Diff workbench',
    workflowHeading: 'Core Workflow (5 Steps)',
    steps: [
      {
        num: '1',
        title: 'Select Workspace & Build Agent × Model Roster',
        desc: 'Click + New Council, choose a local repository path, and pick your council members. You can add the same CLI Agent multiple times with different Models (e.g. OpenCode or Cursor) — zero extra API keys needed.',
      },
      {
        num: '2',
        title: 'Parallel Read-Only Codebase Exploration',
        desc: 'Submit your Tech Design prompt to dispatch all members concurrently over the real repo. Click any member in the left folder tree for full-width reading, or use Split Compare All for side-by-side comparison.',
      },
      {
        num: '3',
        title: 'Broadcast & Targeted Multi-Round Follow-ups',
        desc: 'From any member reader, send a targeted follow-up to that single Agent or broadcast to all members. Each CLI preserves full context via native Session Resume.',
      },
      {
        num: '4',
        title: 'Single or Multi-Leader Blind Review & Design Diff',
        desc: 'Click Run New Leader Review and pick 1 or more Leader LLMs. Blind Review (on by default) shuffles proposals as Proposal A/B/C and outputs Consensus, Design Diff Matrix, Unique Risks & Kill Criteria, Synthesized Design, and Human Decision Questions. New Leader reviews automatically include all latest follow-up rounds.',
      },
      {
        num: '5',
        title: 'Refine with Leader & Export design.md',
        desc: 'Iterate directly with your preferred Leader until the design is locked in, then click Export Bundle to save a timestamped folder (design.md + per-member proposals/*.md) ready for implementation.',
      },
    ],
    guaranteesHeading: 'Safety & Persistence',
    guarantees: [
      {
        label: 'Read-Only Isolation + Git Guard',
        desc: 'Both council members and Leaders run in native read-only / plan modes with pre/post git status verification. Spec Council stops cleanly at design sign-off and never edits repo code.',
      },
      {
        label: 'Served-Model Check',
        desc: 'Displays the actual model reported by each CLI and warns if silent model fallback occurs.',
      },
      {
        label: 'Local Persistence',
        desc: 'All sessions are stored locally in ~/.spec-council/sessions/. Restarting localhost:3000 preserves every session, round, and Leader review.',
      },
    ],
    tipsHeading: 'Quick Tips',
    tips: [
      'Press ⌘ + Enter (or Ctrl + Enter) to submit prompts, follow-ups, or Leader refinements.',
      '⌘ + Click any member or Leader in the left folder tree to open it in a separate browser tab (each view has its own URL).',
      'Toggle Preview | Raw on any reader or export view, and switch Light / Dark theme from the top-left header.',
    ],
  },
};

export function HelpModal({ onClose }: HelpModalProps) {
  const [lang, setLang] = useState<Lang>(readInitialLang);

  useEffect(() => {
    try {
      window.localStorage.setItem(LANG_KEY, lang);
    } catch {
      /* ignore */
    }
  }, [lang]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const t = CONTENT[lang];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-zinc-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <HelpCircle className="h-4 w-4 text-indigo-400" />
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">{t.title}</h3>
              <p className="text-[11px] text-zinc-500">{t.subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-md border border-zinc-800 bg-zinc-900 p-0.5 text-[11px] font-medium">
              <button
                type="button"
                onClick={() => setLang('zh')}
                className={`rounded px-2 py-0.5 transition ${
                  lang === 'zh' ? 'bg-indigo-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                中文
              </button>
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`rounded px-2 py-0.5 transition ${
                  lang === 'en' ? 'bg-indigo-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                EN
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* Workflow steps */}
          <section className="space-y-2.5">
            <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
              {t.workflowHeading}
            </h4>
            <div className="space-y-2">
              {t.steps.map((s) => (
                <div
                  key={s.num}
                  className="flex items-start gap-3 rounded-xl border border-zinc-800/90 bg-zinc-900/40 px-3.5 py-2.5"
                >
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 font-mono text-[11px] font-bold text-indigo-300 ring-1 ring-indigo-500/40">
                    {s.num}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-zinc-100">{s.title}</div>
                    <p className="mt-0.5 text-xs leading-relaxed text-zinc-400">{s.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Safety & Persistence */}
          <section className="space-y-2">
            <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              {t.guaranteesHeading}
            </h4>
            <div className="grid gap-2 sm:grid-cols-3">
              {t.guarantees.map((g) => (
                <div key={g.label} className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-3">
                  <div className="text-xs font-semibold text-zinc-100">{g.label}</div>
                  <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">{g.desc}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Tips */}
          <section className="space-y-2">
            <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <Keyboard className="h-3.5 w-3.5 text-sky-400" />
              {t.tipsHeading}
            </h4>
            <ul className="space-y-1.5 rounded-xl border border-zinc-800/80 bg-zinc-900/30 px-4 py-3 text-xs text-zinc-300">
              {t.tips.map((tip, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-indigo-400" />
                  <span className="leading-relaxed">{tip}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
