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
    subtitle: '本地优先的多 Agent 并行会诊、深度调研与匿名评审工作台',
    workflowHeading: '核心工作流（5 步闭环）',
    steps: [
      {
        num: '1',
        title: '可选绑定目录 & 组建 Agent × Model 阵容',
        desc: '点击左侧 + New Council：做代码库或文档目录评审时可手输路径（支持 ~/）或点 Browse… 选目录；做通用问答、Deep Research 或创意发散时直接留空进入 General 模式。勾选任意已安装的本地 CLI（Claude / Codex / OpenCode / Agy / Cursor / Pi），支持同一 CLI 同时勾选多个不同 Model，零额外 API Key。',
      },
      {
        num: '2',
        title: '输入问题（支持 ⌘V 贴图 / 导入文件 / 全屏编辑）',
        desc: '直接输入问题或套用场景模板；可点击 Import File / 拖拽导入参考文档（自动折叠显示），也可直接按 ⌘ + V 粘贴剪贴板截图，由 6 家 CLI 原生读图分析。点击右上角 Expand 可切入全屏编辑器。',
      },
      {
        num: '3',
        title: '精读与并排对比 + 广播 / 定向多轮追问',
        desc: '在左侧目录树点击任意成员全宽精读，或点 Split Compare All 左右并排对比各成员的连续多轮对话。底部追问框均支持 ⌘V 贴图与全屏放大，系统自动复用各 CLI 原生 Session Resume 延续上下文。',
      },
      {
        num: '4',
        title: '单 / 多 Leader 匿名盲审与综合裁决',
        desc: '点击左侧 Run New Leader Review，选择 1 个或多个 Leader LLM。默认开启匿名盲审（Proposal A/B/C 随机打乱），Leader Review Prompt 留空即自动提炼共识、分歧矩阵、独有盲点与综合推荐答案，也可自由输入任意定制评判标准。',
      },
      {
        num: '5',
        title: '与 Leader 继续对话并导出 Bundle',
        desc: '在 Leader 视图顶部可随时回看原始 Prompt 与 Leader 评判指令，在底部继续 Send 追问（同样支持 ⌘V 贴图与全屏放大）；满意后点击 Export Bundle 导出到独立时间戳目录（design.md + proposals/*.md）。',
      },
    ],
    guaranteesHeading: '安全与数据说明',
    guarantees: [
      {
        label: '只读隔离 + 空白 General 沙箱',
        desc: '所有 Member 与 Leader 均以原生只读模式运行；绑定仓库时自动校验 git status；无目录模式运行在独立空白目录 ~/.spec-council/_general-workspace/，零上下文泄漏。',
      },
      {
        label: 'servedModel 核验',
        desc: '自动展示 CLI 实际服务的 Model；若出现静默模型替换，卡片顶部会弹出预警徽章。',
      },
      {
        label: '纯本地持久化',
        desc: '所有会话与粘贴图片均仅保存在本机 ~/.spec-council/，不经任何第三方云端；重启服务后历史记录完整保留。',
      },
    ],
    tipsHeading: '效率小贴士',
    tips: [
      '所有输入框均支持 ⌘ + Enter 发送、⌘ + V 直接粘贴截屏图片，以及右上角/左侧一键全屏放大编辑（Esc 收起）。',
      '按住 ⌘ 点击左侧目录树中的任意 Member 或 Leader，可在新标签页并行打开对照（后台标签页自动释放 SSE，不会卡顿）。',
      '阅读区、并排对比与导出弹窗均支持 Preview | Raw 切换 Markdown 渲染与源码；左侧顶部可切换 Light / Dark 主题。',
    ],
  },
  en: {
    title: 'Spec Council Guide',
    subtitle: 'Local-first multi-agent deliberation, deep research & blind synthesis workbench',
    workflowHeading: 'Core Workflow (5 Steps)',
    steps: [
      {
        num: '1',
        title: 'Optional Directory & Agent × Model Roster',
        desc: 'Click + New Council. Leave the target directory empty for General Q&A / Deep Research / Brainstorming, or type a path (~/ supported) / click Browse… to ground agents in a local repo or docs folder. Toggle any models across Claude, Codex, OpenCode, Agy, Cursor & Pi — zero extra API keys.',
      },
      {
        num: '2',
        title: 'Compose Prompt (⌘V Screenshots · Import File · Expand)',
        desc: 'Write your prompt or pick a template. Drag & drop or click Import File to attach collapsed text documents, press ⌘V to paste screenshots directly from clipboard (forwarded natively to all 6 CLIs), and click Expand for a full-screen editor.',
      },
      {
        num: '3',
        title: 'Full-Width Reading, Split Compare & Multi-Round Follow-ups',
        desc: 'Click any member in the left folder tree for full-width reading, or use Split Compare All to compare every member’s continuous multi-round thread side-by-side. Follow-up composers support ⌘V screenshots, full-screen Expand, and native CLI Session Resume.',
      },
      {
        num: '4',
        title: 'Single or Multi-Leader Blind Review & Synthesis',
        desc: 'Click Run New Leader Review and select 1 or more Leader LLMs. Blind Peer Review (on by default) shuffles proposals as Proposal A/B/C. Leave the Leader Prompt empty for universal consensus/diff/blind-spot synthesis, or write custom review instructions.',
      },
      {
        num: '5',
        title: 'Follow Up with Leader & Export Bundle',
        desc: 'Inspect the original prompt and Leader instructions right at the top of each Leader view, send follow-ups (with ⌘V screenshot support & Expand), then click Export Bundle to save design.md + proposals/*.md to a clean folder.',
      },
    ],
    guaranteesHeading: 'Safety & Persistence',
    guarantees: [
      {
        label: 'Read-Only Isolation + Empty General Sandbox',
        desc: 'All members and Leaders run in native read-only modes with pre/post git status verification for repos. No-Repo sessions run in an isolated empty directory (~/.spec-council/_general-workspace/) with zero context leakage.',
      },
      {
        label: 'Served-Model Check',
        desc: 'Displays the actual model reported by each CLI and warns if silent model fallback occurs.',
      },
      {
        label: 'Local-Only Persistence',
        desc: 'All sessions and pasted images stay strictly on your machine under ~/.spec-council/ — zero cloud relay, preserved across restarts.',
      },
    ],
    tipsHeading: 'Quick Tips',
    tips: [
      'Every composer supports ⌘ + Enter to send, ⌘ + V to paste screenshots, and full-screen Expand (Esc to minimize).',
      '⌘ + Click any member or Leader in the left folder tree to open it in a separate browser tab (background tabs auto-release SSE so multi-tab browsing stays instant).',
      'Toggle Preview | Raw on any reader, split view, or export modal, and switch Light / Dark theme from the top-left header.',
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
