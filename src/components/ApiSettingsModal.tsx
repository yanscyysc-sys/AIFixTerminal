import React, { useState, useEffect } from 'react';
import { AiConfig, PasswordTemplate, TerminalAppearance } from '../types';
import {
  Eye,
  EyeOff,
  FolderOpen,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  X
} from 'lucide-react';

const KeyIcon: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="7.5" cy="15.5" r="5.5" />
    <path d="m21 2-9.6 9.6" />
    <path d="m15.5 7.5 3 3L22 7l-3-3" />
  </svg>
);

const EditIcon: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
  </svg>
);

export type SettingsTab = 'ai' | 'appearance' | 'templates';

interface Props {
  open: boolean;
  initialTab?: SettingsTab;
  config: AiConfig;
  terminalAppearance?: TerminalAppearance;
  passwordTemplates: PasswordTemplate[];
  configMeta?: { configPath: string; isPortable: boolean } | null;
  onClose: () => void;
  onSave: (cfg: AiConfig) => Promise<void>;
  onUpdateTerminalAppearance: (patch: Partial<TerminalAppearance>) => Promise<void>;
  onSavePasswordTemplates: (list: PasswordTemplate[]) => Promise<void>;
  onToast: (msg: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

const PRESETS = [
  { name: '自定义', url: 'https://api.example.com/v1', model: 'your-model-id' },
  { name: 'DeepSeek', url: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { name: 'OpenAI', url: 'https://api.openai.com/v1', model: 'gpt-4o' },
  { name: '通义千问', url: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-max' },
  { name: 'Ollama', url: 'http://127.0.0.1:11434/v1', model: 'qwen2.5-coder:14b' },
  { name: 'OpenRouter', url: 'https://openrouter.ai/api/v1', model: 'anthropic/claude-3.7-sonnet' }
];

const DEFAULT_TERMINAL_BG = '#1e1f24';
const DEFAULT_AI_CARD_BG = '#1f2229';

const TERMINAL_BG_PRESETS = [
  { name: '护眼灰黑（默认）', color: '#1e1f24' },
  { name: '柔和炭灰', color: '#242730' },
  { name: '纯正深黑', color: '#0c0d0f' },
  { name: '午夜蓝灰', color: '#161b26' },
  { name: '暗翠墨绿', color: '#141f1c' },
  { name: '暖调深棕', color: '#1f1c19' }
];

const AI_CARD_BG_PRESETS = [
  { name: '实体深灰（默认）', color: '#1f2229' },
  { name: '纯黑高对比', color: '#141519' },
  { name: '深蓝科技', color: '#1a2234' },
  { name: '夜幕深紫', color: '#211c2e' },
  { name: '墨绿护眼', color: '#182420' },
  { name: '深炭暖棕', color: '#26211d' }
];

export const ApiSettingsModal: React.FC<Props> = ({
  open,
  initialTab = 'ai',
  config,
  terminalAppearance,
  passwordTemplates,
  configMeta,
  onClose,
  onSave,
  onUpdateTerminalAppearance,
  onSavePasswordTemplates,
  onToast
}) => {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [form, setForm] = useState<AiConfig>(config);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Appearance local color inputs
  const currentBgColor = terminalAppearance?.backgroundColor || DEFAULT_TERMINAL_BG;
  const currentAiCardBg = terminalAppearance?.aiCardBg || DEFAULT_AI_CARD_BG;
  const currentBgImage = terminalAppearance?.backgroundImage || '';
  const currentBgOpacity =
    typeof terminalAppearance?.backgroundOpacity === 'number' ? terminalAppearance.backgroundOpacity : 0.22;
  const currentDefaultReconnect =
    typeof terminalAppearance?.defaultAutoReconnectSec === 'number'
      ? terminalAppearance.defaultAutoReconnectSec
      : 30;
  const [hexInput, setHexInput] = useState(currentBgColor);
  const [aiHexInput, setAiHexInput] = useState(currentAiCardBg);
  const [reconnectInput, setReconnectInput] = useState(String(currentDefaultReconnect));

  // Password Template editor state
  const [editingTplId, setEditingTplId] = useState<string | null>(null);
  const [tplName, setTplName] = useState('');
  const [tplUser, setTplUser] = useState('root');
  const [tplAuthType, setTplAuthType] = useState<'password' | 'privateKey'>('password');
  const [tplPassword, setTplPassword] = useState('');
  const [tplKeyPath, setTplKeyPath] = useState('');
  const [tplPassphrase, setTplPassphrase] = useState('');
  const [tplNote, setTplNote] = useState('');
  const [showTplPwd, setShowTplPwd] = useState(false);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setForm(config);
      setTestMsg(null);
      setHexInput(terminalAppearance?.backgroundColor || DEFAULT_TERMINAL_BG);
      setAiHexInput(terminalAppearance?.aiCardBg || DEFAULT_AI_CARD_BG);
      setReconnectInput(
        String(
          typeof terminalAppearance?.defaultAutoReconnectSec === 'number'
            ? terminalAppearance.defaultAutoReconnectSec
            : 30
        )
      );
    }
  }, [
    open,
    initialTab,
    config,
    terminalAppearance?.backgroundColor,
    terminalAppearance?.aiCardBg,
    terminalAppearance?.defaultAutoReconnectSec
  ]);

  if (!open) return null;

  const handleTest = async () => {
    setTesting(true);
    setTestMsg(null);
    try {
      const res = await window.aiterm.aiTest(form);
      setTestMsg({ ok: res.ok, text: res.message });
    } catch (e: any) {
      setTestMsg({ ok: false, text: e?.message || '测试失败' });
    } finally {
      setTesting(false);
    }
  };

  const handleSaveAi = async () => {
    await onSave(form);
    onClose();
  };

  const applyBgColor = async (color: string) => {
    setHexInput(color);
    if (/^#[0-9a-fA-F]{6}$/.test(color)) {
      await onUpdateTerminalAppearance({ backgroundColor: color });
    }
  };

  const applyAiCardBg = async (color: string) => {
    setAiHexInput(color);
    if (/^#[0-9a-fA-F]{6}$/.test(color)) {
      await onUpdateTerminalAppearance({ aiCardBg: color });
    }
  };

  const handlePickBgImage = async () => {
    try {
      const dataUrl = await window.aiterm.pickBackgroundImage();
      if (!dataUrl) return;
      await onUpdateTerminalAppearance({ backgroundImage: dataUrl });
      onToast('已更新终端背景图片', 'success');
    } catch (err: any) {
      onToast(`设置背景图片失败：${err?.message || err}`, 'error');
    }
  };

  const resetTplForm = () => {
    setEditingTplId(null);
    setTplName('');
    setTplUser('root');
    setTplAuthType('password');
    setTplPassword('');
    setTplKeyPath('');
    setTplPassphrase('');
    setTplNote('');
    setShowTplPwd(false);
  };

  const startEditTpl = (tpl: PasswordTemplate) => {
    setEditingTplId(tpl.id);
    setTplName(tpl.name);
    setTplUser(tpl.username || '');
    setTplAuthType(tpl.authType || 'password');
    setTplPassword(tpl.password || '');
    setTplKeyPath(tpl.privateKeyPath || '');
    setTplPassphrase(tpl.passphrase || '');
    setTplNote(tpl.note || '');
    setShowTplPwd(false);
  };

  const handleSaveTpl = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = tplName.trim();
    if (!cleanName) {
      onToast('请填写模板名称', 'warning');
      return;
    }
    const item: PasswordTemplate = {
      id: editingTplId || `tpl-${Date.now()}`,
      name: cleanName,
      username: tplUser.trim() || undefined,
      authType: tplAuthType,
      password: tplAuthType === 'password' ? tplPassword : '',
      privateKeyPath: tplAuthType === 'privateKey' ? tplKeyPath.trim() : '',
      passphrase: tplAuthType === 'privateKey' ? tplPassphrase : '',
      note: tplNote.trim() || undefined
    };
    const next = editingTplId
      ? passwordTemplates.map((t) => (t.id === editingTplId ? item : t))
      : [item, ...passwordTemplates];
    await onSavePasswordTemplates(next);
    onToast(editingTplId ? `已更新密码模板：${cleanName}` : `已添加密码模板：${cleanName}`, 'success');
    resetTplForm();
  };

  const handleDeleteTpl = async (id: string) => {
    const target = passwordTemplates.find((t) => t.id === id);
    const next = passwordTemplates.filter((t) => t.id !== id);
    await onSavePasswordTemplates(next);
    if (editingTplId === id) resetTplForm();
    if (target) onToast(`已删除密码模板：${target.name}`);
  };

  const handlePickTplKey = async () => {
    const p = await window.aiterm.pickPrivateKey();
    if (p) setTplKeyPath(p);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-xl bg-[#18191d] border border-[#2a2c34] shadow-2xl overflow-hidden flex flex-col">
        {/* Header + Tabs */}
        <div className="px-5 pt-3.5 pb-0 border-b border-[#26282e] bg-[#15161a]">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-[13px] font-semibold text-[#eceef1]">系统设置</h2>
              <p className="text-[11px] text-[#7a808c] mt-0.5">
                AI 模型接口、终端护眼配色主题与 SSH 密码模板（均自动保存到本地配置文件）
              </p>
            </div>
            <button
              onClick={onClose}
              className="w-7 h-7 rounded-md hover:bg-[#22242a] flex items-center justify-center text-[#8e939e] hover:text-[#eceef1]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center gap-1 text-xs">
            <button
              type="button"
              onClick={() => setTab('ai')}
              className={`px-3 py-2 border-b-2 flex items-center gap-1.5 transition-colors ${
                tab === 'ai'
                  ? 'border-[#3b82f6] text-[#eceef1] font-medium'
                  : 'border-transparent text-[#8e939e] hover:text-[#eceef1]'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI 模型配置</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('appearance')}
              className={`px-3 py-2 border-b-2 flex items-center gap-1.5 transition-colors ${
                tab === 'appearance'
                  ? 'border-[#3b82f6] text-[#eceef1] font-medium'
                  : 'border-transparent text-[#8e939e] hover:text-[#eceef1]'
              }`}
            >
              <Terminal className="w-3.5 h-3.5" />
              <span>终端主题与背景</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('templates')}
              className={`px-3 py-2 border-b-2 flex items-center gap-1.5 transition-colors ${
                tab === 'templates'
                  ? 'border-[#3b82f6] text-[#eceef1] font-medium'
                  : 'border-transparent text-[#8e939e] hover:text-[#eceef1]'
              }`}
            >
              <KeyIcon className="w-3.5 h-3.5" />
              <span>密码模板</span>
              {passwordTemplates.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-[#22242a] text-[10px] text-[#9a9fa8] font-mono">
                  {passwordTemplates.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto max-h-[70vh] text-xs">
          {tab === 'ai' && (
            <div className="space-y-4">
              {/* Provider Presets */}
              <div>
                <label className="block text-[#9a9fa8] mb-1.5 font-medium">快速预设</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {PRESETS.map((p) => {
                    const active = form.provider === p.name;
                    return (
                      <button
                        key={p.name}
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            provider: p.name,
                            baseUrl: p.url,
                            model: p.model
                          }))
                        }
                        className={`px-2 py-1.5 rounded-lg border text-xs transition-colors ${
                          active
                            ? 'border-[#3b82f6] bg-[#3b82f6]/12 text-[#eceef1] font-medium'
                            : 'border-[#26282e] bg-[#101114] text-[#9a9fa8] hover:text-[#eceef1]'
                        }`}
                      >
                        {p.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Base URL */}
              <div>
                <label className="block text-[#9a9fa8] mb-1.5 font-medium">模型 API URL (OpenAI 兼容)</label>
                <input
                  type="text"
                  value={form.baseUrl}
                  onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
                  placeholder="https://api.openai.com/v1"
                  className="w-full px-3 py-2 rounded-lg bg-[#101114] border border-[#26282e] focus:border-[#3b82f6] outline-none font-mono text-xs text-[#eceef1]"
                />
              </div>

              {/* Key & Model */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#9a9fa8] mb-1.5 font-medium">API Key (密钥)</label>
                  <div className="relative">
                    <input
                      type={showKey ? 'text' : 'password'}
                      value={form.apiKey}
                      onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
                      className="w-full pl-3 pr-8 py-2 rounded-lg bg-[#101114] border border-[#26282e] focus:border-[#3b82f6] outline-none font-mono text-xs text-[#eceef1]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((v) => !v)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[#7a808c] hover:text-[#eceef1]"
                    >
                      {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-[#9a9fa8] mb-1.5 font-medium">模型名称 (Model ID)</label>
                  <input
                    type="text"
                    value={form.model}
                    onChange={(e) => setForm({ ...form, model: e.target.value })}
                    placeholder="gpt-4o-mini"
                    className="w-full px-3 py-2 rounded-lg bg-[#101114] border border-[#26282e] focus:border-[#3b82f6] outline-none font-mono text-xs text-[#eceef1]"
                  />
                </div>
              </div>

              {/* Trigger Mode */}
              <div className="pt-3 border-t border-[#26282e] space-y-2">
                <label className="block text-[#9a9fa8] font-medium">终端内联自然语言触发方式</label>
                <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-[#26282e] bg-[#101114] cursor-pointer">
                  <input
                    type="radio"
                    checked={form.triggerMode === 'auto'}
                    onChange={() => setForm({ ...form, triggerMode: 'auto' })}
                    className="mt-0.5 accent-[#3b82f6]"
                  />
                  <div>
                    <div className="font-medium text-[#eceef1]">智能自动识别（同一终端直接输入）</div>
                    <div className="text-[#7a808c] mt-0.5">标准命令直通 SSH；输入中文或自然语言句子自动弹出确认卡片</div>
                  </div>
                </label>
                <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-[#26282e] bg-[#101114] cursor-pointer">
                  <input
                    type="radio"
                    checked={form.triggerMode === 'prefix'}
                    onChange={() => setForm({ ...form, triggerMode: 'prefix' })}
                    className="mt-0.5 accent-[#3b82f6]"
                  />
                  <div>
                    <div className="font-medium text-[#eceef1]">前缀触发模式（输入 # 或 ? 开头）</div>
                    <div className="text-[#7a808c] mt-0.5">仅以 # 或 ? 开头时触发 AI，其余全部原样发送给终端</div>
                  </div>
                </label>
              </div>

              {/* Safety */}
              <div className="flex flex-col gap-2 pt-1 text-[#d4d7de]">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.requireConfirm}
                    onChange={(e) => setForm({ ...form, requireConfirm: e.target.checked })}
                    className="accent-[#3b82f6]"
                  />
                  <span>所有 AI 生成命令均需人工确认执行（执行 / 修改 / 拒绝）</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.highlightDanger}
                    onChange={(e) => setForm({ ...form, highlightDanger: e.target.checked })}
                    className="accent-[#3b82f6]"
                  />
                  <span>高危命令（rm -rf / mkfs / reboot 等）红色风险警告</span>
                </label>
              </div>
            </div>
          )}

          {tab === 'appearance' && (
            <div className="space-y-4">
              {/* Background Color Presets */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-[#9a9fa8] font-medium">终端背景颜色（护眼预设）</label>
                  <button
                    type="button"
                    onClick={() => applyBgColor(DEFAULT_TERMINAL_BG)}
                    className="text-[11px] text-[#60a5fa] hover:underline flex items-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>恢复默认灰黑</span>
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {TERMINAL_BG_PRESETS.map((p) => {
                    const active = currentBgColor.toLowerCase() === p.color.toLowerCase();
                    return (
                      <button
                        key={p.color}
                        type="button"
                        onClick={() => applyBgColor(p.color)}
                        className={`p-2 rounded-lg border text-left flex items-center gap-2.5 transition-colors ${
                          active
                            ? 'border-[#3b82f6] bg-[#3b82f6]/12 text-[#eceef1]'
                            : 'border-[#26282e] bg-[#101114] text-[#9a9fa8] hover:border-[#353842] hover:text-[#eceef1]'
                        }`}
                      >
                        <span
                          className="w-6 h-6 rounded-md border border-white/15 shrink-0 shadow-inner"
                          style={{ backgroundColor: p.color }}
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate">{p.name}</div>
                          <div className="text-[10px] font-mono text-[#7a808c]">{p.color}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom Color Picker */}
              <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[#101114] border border-[#26282e]">
                <div>
                  <div className="font-medium text-[#eceef1]">自定义终端背景色</div>
                  <div className="text-[11px] text-[#7a808c] mt-0.5">实时生效于所有已打开终端窗口并自动保存</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="color"
                    value={/^#[0-9a-fA-F]{6}$/.test(hexInput) ? hexInput : DEFAULT_TERMINAL_BG}
                    onChange={(e) => applyBgColor(e.target.value)}
                    className="w-9 h-8 rounded cursor-pointer bg-transparent border border-[#2e313a]"
                  />
                  <input
                    type="text"
                    value={hexInput}
                    onChange={(e) => applyBgColor(e.target.value)}
                    placeholder="#1e1f24"
                    className="w-24 px-2.5 py-1.5 rounded-md bg-[#18191d] border border-[#26282e] focus:border-[#3b82f6] outline-none font-mono text-xs text-[#eceef1]"
                  />
                </div>
              </div>

              {/* AI Card Background Color (100% Solid Opaque) */}
              <div className="pt-3 border-t border-[#26282e] space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-[#9a9fa8] font-medium">AI 浮窗卡片背景色（不透明实体）</label>
                  <button
                    type="button"
                    onClick={() => applyAiCardBg(DEFAULT_AI_CARD_BG)}
                    className="text-[11px] text-[#60a5fa] hover:underline flex items-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>恢复默认实体深灰</span>
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {AI_CARD_BG_PRESETS.map((p) => {
                    const active = currentAiCardBg.toLowerCase() === p.color.toLowerCase();
                    return (
                      <button
                        key={p.color}
                        type="button"
                        onClick={() => applyAiCardBg(p.color)}
                        className={`p-2 rounded-lg border text-left flex items-center gap-2.5 transition-colors ${
                          active
                            ? 'border-[#3b82f6] bg-[#3b82f6]/12 text-[#eceef1]'
                            : 'border-[#26282e] bg-[#101114] text-[#9a9fa8] hover:border-[#353842] hover:text-[#eceef1]'
                        }`}
                      >
                        <span
                          className="w-6 h-6 rounded-md border border-white/15 shrink-0 shadow-inner"
                          style={{ backgroundColor: p.color }}
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate">{p.name}</div>
                          <div className="text-[10px] font-mono text-[#7a808c]">{p.color}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-[#101114] border border-[#26282e]">
                  <span className="text-[#9a9fa8]">自定义 AI 卡片背景色（完全不透明，不遮挡穿透终端文字）</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      type="color"
                      value={/^#[0-9a-fA-F]{6}$/.test(aiHexInput) ? aiHexInput : DEFAULT_AI_CARD_BG}
                      onChange={(e) => applyAiCardBg(e.target.value)}
                      className="w-8 h-7 rounded cursor-pointer bg-transparent border border-[#2e313a]"
                    />
                    <input
                      type="text"
                      value={aiHexInput}
                      onChange={(e) => applyAiCardBg(e.target.value)}
                      placeholder="#1f2229"
                      className="w-24 px-2 py-1 rounded-md bg-[#18191d] border border-[#26282e] focus:border-[#3b82f6] outline-none font-mono text-xs text-[#eceef1]"
                    />
                  </div>
                </div>
              </div>

              {/* Live Terminal + Solid AI Card Preview */}
              <div>
                <label className="block text-[#9a9fa8] mb-1.5 font-medium">实时终端与 AI 实体卡片效果预览</label>
                <div
                  className="rounded-lg border border-[#2a2c34] p-3 font-mono text-[12px] leading-relaxed select-none space-y-2"
                  style={{ backgroundColor: currentBgColor }}
                >
                  <div>
                    <div>
                      <span className="text-[#4ade80] font-semibold">root@rk3568</span>
                      <span className="text-[#6e7681]">:</span>
                      <span className="text-[#60a5fa] font-semibold">~/project</span>
                      <span className="text-[#fbbf24]">$</span>{' '}
                      <span className="text-[#e6edf3]">git status</span>
                    </div>
                    <div className="pl-6 text-[#34d399]">new file:   docs/readme.md</div>
                    <div className="pl-6 text-[#fbbf24]">modified:   build.sh</div>
                    <div className="pl-6 text-[#f87171]">deleted:    config/old_service.conf</div>
                  </div>
                  <div
                    className="rounded-lg border border-[#383c4a] px-3 py-2 font-sans text-[11px] shadow-lg"
                    style={{ backgroundColor: currentAiCardBg }}
                  >
                    <div className="text-[#60a5fa] font-mono">✦ 删除刚刚的文件夹</div>
                    <div className="text-[#eceef1] mt-0.5">实体不透明卡片背景，完全遮挡下方文字、清晰易读</div>
                  </div>
                </div>
              </div>

              {/* Background Image */}
              <div className="pt-3 border-t border-[#26282e] space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-[#9a9fa8] font-medium">终端背景图片（可选）</label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handlePickBgImage}
                      className="px-2.5 py-1 rounded-md border border-[#26282e] bg-[#1b1c20] hover:bg-[#22242a] text-[#eceef1] flex items-center gap-1.5 transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#60a5fa]" />
                      <span>{currentBgImage ? '更换图片' : '选择背景图片'}</span>
                    </button>
                    {currentBgImage && (
                      <button
                        type="button"
                        onClick={() => onUpdateTerminalAppearance({ backgroundImage: '' })}
                        className="px-2.5 py-1 rounded-md border border-[#ef4444]/35 bg-[#ef4444]/10 hover:bg-[#ef4444]/20 text-[#f87171] transition-colors"
                      >
                        清除图片
                      </button>
                    )}
                  </div>
                </div>
                {currentBgImage && (
                  <div className="flex items-center gap-3 text-[11px] text-[#9a9fa8]">
                    <span>图片不透明度</span>
                    <input
                      type="range"
                      min={0.08}
                      max={0.6}
                      step={0.02}
                      value={currentBgOpacity}
                      onChange={(e) => onUpdateTerminalAppearance({ backgroundOpacity: Number(e.target.value) })}
                      className="flex-1 accent-[#3b82f6]"
                    />
                    <span className="font-mono w-10 text-right">{Math.round(currentBgOpacity * 100)}%</span>
                  </div>
                )}
              </div>

              {/* Connection & Auto-Reconnect Default */}
              <div className="pt-3 border-t border-[#26282e]">
                <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[#101114] border border-[#26282e]">
                  <div className="min-w-0">
                    <div className="font-medium text-[#eceef1]">连接与断线自动重连（全局默认）</div>
                    <div className="text-[11px] text-[#7a808c] mt-0.5">
                      网络抖动或设备重启断线后，后台静默无缝重连的超时上限（0~300 秒，填 0 关闭；超时后自动进入停止提示）
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      type="number"
                      min={0}
                      max={300}
                      value={reconnectInput}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setReconnectInput(raw);
                        const num = parseInt(raw, 10);
                        if (Number.isFinite(num)) {
                          const clamped = Math.max(0, Math.min(300, num));
                          onUpdateTerminalAppearance({ defaultAutoReconnectSec: clamped });
                        }
                      }}
                      className="w-20 px-2.5 py-1.5 rounded-md bg-[#18191d] border border-[#26282e] focus:border-[#3b82f6] outline-none font-mono text-xs text-[#eceef1] text-center"
                    />
                    <span className="text-[11px] text-[#7a808c]">秒</span>
                  </div>
                </div>
              </div>

              {/* Config storage path info */}
              {configMeta && (
                <div className="pt-3 border-t border-[#26282e] text-[11px] text-[#7a808c] flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-[#9a9fa8]">配置文件存储位置</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] ${
                        configMeta.isPortable
                          ? 'bg-[#22c55e]/15 text-[#4ade80]'
                          : 'bg-[#22242a] text-[#9a9fa8]'
                      }`}
                    >
                      {configMeta.isPortable ? '便携模式 · 与可执行文件同目录' : '标准安装目录'}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-[#9a9fa8] bg-[#101114] border border-[#26282e] rounded px-2.5 py-1.5 break-all select-text">
                    {configMeta.configPath}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'templates' && (
            <div className="space-y-4">
              {/* Add / Edit Password Template Form */}
              <form
                onSubmit={handleSaveTpl}
                className="p-3.5 rounded-lg bg-[#121317] border border-[#26282e] space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[#eceef1]">
                    {editingTplId ? '编辑密码模板' : '新建密码模板'}
                  </span>
                  {editingTplId && (
                    <button
                      type="button"
                      onClick={resetTplForm}
                      className="text-[11px] text-[#9a9fa8] hover:text-[#eceef1]"
                    >
                      取消编辑
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[#9a9fa8] mb-1">模板名称 *</label>
                    <input
                      type="text"
                      value={tplName}
                      onChange={(e) => setTplName(e.target.value)}
                      placeholder="例如：RK3568 通用 Root"
                      className="w-full px-2.5 py-1.5 rounded-md bg-[#101114] border border-[#26282e] focus:border-[#3b82f6] outline-none text-[#eceef1]"
                    />
                  </div>
                  <div>
                    <label className="block text-[#9a9fa8] mb-1">默认用户名（可选）</label>
                    <input
                      type="text"
                      value={tplUser}
                      onChange={(e) => setTplUser(e.target.value)}
                      placeholder="root"
                      className="w-full px-2.5 py-1.5 rounded-md bg-[#101114] border border-[#26282e] focus:border-[#3b82f6] outline-none font-mono text-[#eceef1]"
                    />
                  </div>
                  <div>
                    <label className="block text-[#9a9fa8] mb-1">认证方式</label>
                    <select
                      value={tplAuthType}
                      onChange={(e) => setTplAuthType(e.target.value as 'password' | 'privateKey')}
                      className="w-full px-2.5 py-1.5 rounded-md bg-[#101114] border border-[#26282e] focus:border-[#3b82f6] outline-none text-[#eceef1]"
                    >
                      <option value="password">密码认证</option>
                      <option value="privateKey">SSH 私钥</option>
                    </select>
                  </div>
                </div>

                {tplAuthType === 'password' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[#9a9fa8] mb-1">密码</label>
                      <div className="relative">
                        <input
                          type={showTplPwd ? 'text' : 'password'}
                          value={tplPassword}
                          onChange={(e) => setTplPassword(e.target.value)}
                          placeholder="输入复用密码"
                          className="w-full pl-2.5 pr-8 py-1.5 rounded-md bg-[#101114] border border-[#26282e] focus:border-[#3b82f6] outline-none font-mono text-[#eceef1]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowTplPwd((v) => !v)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-[#7a808c] hover:text-[#eceef1]"
                        >
                          {showTplPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[#9a9fa8] mb-1">备注（可选）</label>
                      <input
                        type="text"
                        value={tplNote}
                        onChange={(e) => setTplNote(e.target.value)}
                        placeholder="例如：实验室板卡统一密码"
                        className="w-full px-2.5 py-1.5 rounded-md bg-[#101114] border border-[#26282e] focus:border-[#3b82f6] outline-none text-[#eceef1]"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[#9a9fa8] mb-1">私钥文件路径</label>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={tplKeyPath}
                          onChange={(e) => setTplKeyPath(e.target.value)}
                          placeholder="C:\Users\...\id_ed25519"
                          className="flex-1 px-2.5 py-1.5 rounded-md bg-[#101114] border border-[#26282e] focus:border-[#3b82f6] outline-none font-mono text-[#eceef1]"
                        />
                        <button
                          type="button"
                          onClick={handlePickTplKey}
                          className="px-2 rounded-md border border-[#26282e] bg-[#22242a] text-[#9a9fa8] hover:text-[#eceef1]"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[#9a9fa8] mb-1">私钥密码（可选）</label>
                      <input
                        type="password"
                        value={tplPassphrase}
                        onChange={(e) => setTplPassphrase(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-md bg-[#101114] border border-[#26282e] focus:border-[#3b82f6] outline-none font-mono text-[#eceef1]"
                      />
                    </div>
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded-md bg-[#3b82f6] hover:bg-[#2563eb] text-white font-medium flex items-center gap-1.5 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{editingTplId ? '保存修改' : '添加到密码模板'}</span>
                  </button>
                </div>
              </form>

              {/* Saved Password Templates List */}
              <div className="space-y-1.5">
                <div className="text-[#9a9fa8] font-medium">
                  已保存的密码模板（新建连接时可直接下拉选用）
                </div>
                {passwordTemplates.length === 0 ? (
                  <div className="text-center py-6 rounded-lg border border-dashed border-[#26282e] text-[#636873]">
                    暂无密码模板，可在上方添加，或在“新建连接”界面输入密码后点击“存为模板”
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {passwordTemplates.map((tpl) => (
                      <div
                        key={tpl.id}
                        className="px-3 py-2 rounded-lg bg-[#101114] border border-[#26282e] flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <KeyIcon className="w-3.5 h-3.5 text-[#fbbf24] shrink-0" />
                            <span className="font-medium text-[#eceef1] truncate">{tpl.name}</span>
                            {tpl.username && (
                              <span className="px-1.5 py-0.5 rounded bg-[#1b1c20] font-mono text-[10px] text-[#93c5fd]">
                                {tpl.username}
                              </span>
                            )}
                            <span className="px-1.5 py-0.5 rounded bg-[#1b1c20] text-[10px] text-[#7a808c]">
                              {tpl.authType === 'privateKey' ? 'SSH 私钥' : '密码'}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#7a808c] mt-0.5 truncate font-mono">
                            {tpl.authType === 'privateKey'
                              ? tpl.privateKeyPath || '未设置私钥路径'
                              : tpl.password
                                ? '••••••••'
                                : '空密码'}
                            {tpl.note ? ` · ${tpl.note}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => startEditTpl(tpl)}
                            title="编辑模板"
                            className="p-1.5 rounded hover:bg-[#22242a] text-[#9a9fa8] hover:text-[#eceef1]"
                          >
                            <EditIcon className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTpl(tpl.id)}
                            title="删除模板"
                            className="p-1.5 rounded hover:bg-[#ef4444]/15 text-[#9a9fa8] hover:text-[#f87171]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[#26282e] bg-[#141518] flex items-center justify-between gap-2">
          {tab === 'ai' ? (
            <>
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={handleTest}
                  disabled={testing}
                  className="px-3 py-1.5 rounded-lg border border-[#26282e] bg-[#1b1c20] hover:bg-[#22242a] text-xs text-[#eceef1] flex items-center gap-1.5 shrink-0 transition-colors"
                >
                  {testing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>测试连通性</span>
                </button>
                {testMsg && (
                  <span
                    className={`text-xs truncate ${testMsg.ok ? 'text-[#4ade80]' : 'text-[#f87171]'}`}
                    title={testMsg.text}
                  >
                    {testMsg.text}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={handleSaveAi}
                className="px-4 py-1.5 rounded-lg bg-[#3b82f6] hover:bg-[#2563eb] text-white text-xs font-medium shrink-0 transition-colors"
              >
                保存配置
              </button>
            </>
          ) : (
            <>
              <span className="text-[11px] text-[#7a808c]">
                {tab === 'appearance' ? '外观更改即时生效并已自动保存' : '密码模板已自动保存，新建连接时可直接选用'}
              </span>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-1.5 rounded-lg bg-[#22242a] hover:bg-[#2b2e37] text-[#eceef1] text-xs font-medium shrink-0 transition-colors"
              >
                完成
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
