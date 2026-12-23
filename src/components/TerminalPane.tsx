import React, { useEffect, useRef, useState, useMemo, useCallback, forwardRef, useImperativeHandle } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { SearchAddon, ISearchOptions } from '@xterm/addon-search';
import {
  ActiveSession,
  AiConfig,
  AiInlineCard,
  CommandHistoryItem,
  QuickCommand,
  SftpEntry,
  TerminalAppearance
} from '../types';
import { BUILTIN_COMMANDS } from '../data/builtinCommands';
import { CommandToolFloat } from './CommandToolFloat';
import { isQuickCommandShortcut } from './QuickCommandPicker';
import { enhancePlainTerminalOutput } from '../utils/terminalColorizer';
import {
  Clock,
  Copy,
  Download,
  Folder,
  Loader2,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Terminal as TerminalIcon,
  Trash2,
  X,
  Zap
} from 'lucide-react';

export interface TerminalPaneHandle {
  saveOutput: (sessionId?: string) => Promise<void>;
  openSearch: (initialText?: string) => void;
  clearBuffer: (sessionId?: string) => void;
  writeLocal: (sessionId: string, data: string) => void;
  getBufferText: (sessionId?: string) => string;
  focus: () => void;
}

interface SuggestItem {
  cmd: string;
  label?: string;
  desc: string;
  source: 'history' | 'quick' | 'bin' | 'path';
}

interface CursorAnchor {
  x: number;
  y: number;
  cellH: number;
  hostW: number;
  hostH: number;
}

interface InlineComposeState {
  initialText: string;
  x: number;
  y: number;
  cellH: number;
  hostW: number;
}

const CJK_OR_FULLWIDTH_REGEX = /[\u4e00-\u9fa5\u3000-\u303f\uff00-\uffef\u2014\u2018\u2019\u201c\u201d]/;

/**
 * Encodes non-ASCII UTF-8 segments into pure-ASCII POSIX `$(printf '\x..')` expressions
 * so embedded Linux / Buildroot / BusyBox shells with `LANG=C` (which drop >= 0x80 PTY bytes)
 * still execute commands with Chinese filenames/arguments accurately!
 */
function encodeNonAsciiForAsciiPty(cmd: string): string {
  // eslint-disable-next-line no-control-regex
  if (!/[^\x00-\x7f]/.test(cmd)) return cmd;
  const encoder = new TextEncoder();
  let inSingle = false;
  let inDouble = false;
  let out = '';
  let i = 0;

  while (i < cmd.length) {
    const ch = cmd[i];
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      out += ch;
      i++;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      out += ch;
      i++;
      continue;
    }
    if (cmd.charCodeAt(i) > 127) {
      let j = i;
      while (j < cmd.length && cmd.charCodeAt(j) > 127) j++;
      const bytes = encoder.encode(cmd.slice(i, j));
      const esc = Array.from(bytes)
        .map((b) => `\\x${b.toString(16).padStart(2, '0')}`)
        .join('');
      const expr = `$(printf '${esc}')`;
      out += inSingle ? `'"${expr}"'` : expr;
      i = j;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

interface Props {
  session: ActiveSession | null;
  openSessionIds: string[];
  aiConfig: AiConfig;
  terminalAppearance?: TerminalAppearance;
  quickCommands: QuickCommand[];
  cmdHistory: CommandHistoryItem[];
  currentDirEntries: SftpEntry[];
  editorVisible: boolean;
  hasOpenFiles: boolean;
  cmdToolOpen: boolean;
  cmdToolTab: 'input' | 'saved';
  onToggleCmdTool: (open: boolean, tab?: 'input' | 'saved') => void;
  onToggleEditorVisible: () => void;
  onOpenNewSsh: () => void;
  onRecordHistory: (cmd: string, desc?: string) => void;
  onSaveQuickCommands: (list: QuickCommand[]) => Promise<void>;
  onUpdateTerminalAppearance: (patch: Partial<TerminalAppearance>) => Promise<void>;
  onOpenAppearanceSettings: () => void;
  onAfterCommandExecuted: () => void;
  onStopConnect: (sessionId: string) => void;
  onRetryReconnectNow: (sessionId: string) => void;
  onRestartSession: (sessionId: string) => void;
  onCloseSession: (sessionId: string) => void;
  onEditSessionConfig: (sessionId: string) => void;
  hasOpenModal?: boolean;
  onToast: (msg: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
  externalFillText: { text: string; seq: number } | null;
}

const SEARCH_DECORATIONS: NonNullable<ISearchOptions['decorations']> = {
  matchBackground: '#ca8a0466',
  matchBorder: '#facc15aa',
  matchOverviewRuler: '#eab308',
  activeMatchBackground: '#f59e0b',
  activeMatchBorder: '#fef08a',
  activeMatchColorOverviewRuler: '#f97316'
};

const DEFAULT_TERMINAL_BG = '#1e1f24';
const DEFAULT_AI_CARD_BG = '#1f2229';

function buildXtermTheme(bgColor: string, hasBgImage: boolean) {
  const safeBg = bgColor || DEFAULT_TERMINAL_BG;
  return {
    background: hasBgImage ? '#00000000' : safeBg,
    foreground: '#e6edf3',
    cursor: '#60a5fa',
    cursorAccent: safeBg,
    selectionBackground: 'rgba(59, 130, 246, 0.38)',
    black: '#262932',
    red: '#f87171',
    green: '#34d399',
    yellow: '#fbbf24',
    blue: '#60a5fa',
    magenta: '#c084fc',
    cyan: '#22d3ee',
    white: '#e6edf3',
    brightBlack: '#6e7681',
    brightRed: '#fb7185',
    brightGreen: '#4ade80',
    brightYellow: '#fde047',
    brightBlue: '#7dd3fc',
    brightMagenta: '#e879f9',
    brightCyan: '#67e8f9',
    brightWhite: '#ffffff'
  };
}

function extractTerminalFullText(term: Terminal): string {
  const buf = term.buffer.active;
  const lines: string[] = [];
  for (let i = 0; i < buf.length; i++) {
    const line = buf.getLine(i);
    if (!line) continue;
    const text = line.translateToString(true);
    if (line.isWrapped && lines.length > 0) {
      lines[lines.length - 1] += text;
    } else {
      lines.push(text);
    }
  }
  while (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines.join('\r\n');
}

const SHELL_CMD_REGEX =
  /^(ls|ll|la|cd|pwd|cat|echo|mkdir|rmdir|rm|cp|mv|touch|chmod|chown|ps|top|htop|df|du|free|grep|egrep|fgrep|find|tail|head|clear|whoami|id|uname|hostname|ip|ifconfig|ss|netstat|ping|traceroute|curl|wget|git|docker|docker-compose|kubectl|systemctl|journalctl|vim|vi|nano|less|more|python|python3|pip|pip3|node|npm|npx|tar|gzip|gunzip|zip|unzip|kill|killall|pkill|service|apt|apt-get|yum|dnf|pacman|apk|opkg|rsync|scp|ssh|sftp|ftp|sudo|su|env|export|unset|set|alias|history|man|which|whereis|type|date|uptime|dmesg|lsof|lsblk|lscpu|lsmod|lspci|lsusb|mount|umount|fdisk|parted|cmake|make|gcc|g\+\+|ld|nm|objdump|readelf|strace|gdb|go|cargo|java|javac|reboot|shutdown|poweroff|exit|logout|source|sh|bash|ash|zsh|awk|sed|cut|sort|uniq|wc|tr|xargs|tee|ln|stat|file|md5sum|sha256sum|watch|nohup|screen|tmux|crontab|\.|\/|~)/i;

function isNaturalLanguage(input: string, triggerMode: 'auto' | 'prefix', remoteBinsSet?: Set<string>): boolean {
  const trimmed = input.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('#') || trimmed.startsWith('?')) return true;
  if (triggerMode === 'prefix') return false;

  // Variable assignment like FOO=bar or PATH=...
  if (/^[a-zA-Z_][\w]*=/.test(trimmed)) return false;

  // Check first token against known shell commands & remote $PATH binaries
  const firstToken = trimmed.split(/\s+/)[0] || '';
  if (SHELL_CMD_REGEX.test(firstToken)) return false;
  if (remoteBinsSet && remoteBinsSet.has(firstToken)) return false;

  // Chinese / CJK natural language
  if (/[\u4e00-\u9fa5]/.test(trimmed)) return true;

  // Multi-word English sentence that isn't a known command
  if (trimmed.split(/\s+/).length >= 3 && /^[a-zA-Z]/.test(trimmed)) return true;

  return false;
}

function getClearLineSeq(session: ActiveSession | null | undefined): string {
  if (
    session?.connectionType === 'local' &&
    (session.localConfig?.shellKind === 'powershell' || session.localConfig?.shellKind === 'cmd')
  ) {
    return '\x1b';
  }
  return '\x15';
}

function isWindowsShellSession(session: ActiveSession | null | undefined): boolean {
  return (
    session?.connectionType === 'local' &&
    (session.localConfig?.shellKind === 'powershell' || session.localConfig?.shellKind === 'cmd')
  );
}

/**
 * Resolve a typed path token (POSIX `/`, `~/`, `./`, `../`, or Windows `C:\`, `C:/`, `.\`, `..\`)
 * into `{ listDir, typedDir, namePrefix, sep }` for multi-level `sftpList` completion.
 */
function parsePathToken(
  token: string,
  cwd: string,
  isWinLocal: boolean
): { listDir: string; typedDir: string; namePrefix: string; sep: string } | null {
  if (!token) return null;
  const unquoted = token.replace(/^["']/, '');
  if (!unquoted) return null;

  const hasBackslash = unquoted.includes('\\');
  const hasSlash = unquoted.includes('/');
  const isDrive = /^[a-zA-Z]:/.test(unquoted);
  const isTilde = unquoted === '~' || unquoted.startsWith('~/') || (isWinLocal && unquoted.startsWith('~\\'));
  if (!hasSlash && !hasBackslash && !isDrive && !isTilde) return null;

  const sep = isWinLocal && (hasBackslash || isDrive || !hasSlash) ? '\\' : '/';
  const norm = unquoted.replace(/\\/g, '/');

  // Split at last '/'
  const lastSlash = norm.lastIndexOf('/');
  let typedDir = '';
  let namePrefix = '';
  if (lastSlash === -1) {
    // e.g. "C:" or "~"
    if (/^[a-zA-Z]:$/.test(norm)) {
      return {
        listDir: `${norm.toUpperCase()}/`,
        typedDir: `${norm}${sep}`,
        namePrefix: '',
        sep
      };
    }
    return null;
  } else {
    typedDir = unquoted.slice(0, lastSlash + 1);
    namePrefix = unquoted.slice(lastSlash + 1);
  }

  const dirPart = norm.slice(0, lastSlash + 1);
  const baseCwd = (cwd || (isWinLocal ? 'C:/' : '/')).replace(/\\/g, '/').replace(/\/+$/, '') || (isWinLocal ? 'C:/' : '/');

  let listDir = '';
  if (/^[a-zA-Z]:\//.test(dirPart)) {
    listDir = dirPart.replace(/^([a-zA-Z]):/, (_, d) => `${d.toUpperCase()}:`);
    if (!/^[A-Z]:\/$/.test(listDir)) listDir = listDir.replace(/\/+$/, '');
  } else if (dirPart.startsWith('/')) {
    listDir = dirPart === '/' ? '/' : dirPart.replace(/\/+$/, '');
  } else if (dirPart.startsWith('~/')) {
    if (isWinLocal) {
      // Only expand ~ on Windows if cwd looks like C:/Users/<name>/...
      const hm = baseCwd.match(/^([a-zA-Z]:\/Users\/[^/]+)/i);
      if (!hm) return null;
      listDir = (hm[1] + dirPart.slice(1)).replace(/\/+$/, '');
    } else {
      const hm = baseCwd.match(/^(\/(?:Users|home)\/[^/]+|\/root)/);
      if (!hm) return null;
      listDir = (hm[1] + dirPart.slice(1)).replace(/\/+$/, '');
    }
  } else {
    // Relative path: ./foo/, ../bar/, sub/dir/
    const parts = (baseCwd + '/' + dirPart).split('/');
    const stack: string[] = [];
    for (const part of parts) {
      if (!part || part === '.') continue;
      if (part === '..') {
        if (stack.length > 1 || (stack.length === 1 && !/^[a-zA-Z]:$/.test(stack[0]))) {
          stack.pop();
        }
      } else {
        stack.push(part);
      }
    }
    if (isWinLocal && stack.length > 0 && /^[a-zA-Z]:$/.test(stack[0])) {
      listDir = stack.length === 1 ? `${stack[0].toUpperCase()}/` : stack.join('/');
    } else {
      listDir = '/' + stack.join('/');
    }
  }

  return { listDir, typedDir, namePrefix, sep };
}

/**
 * Reads the active shell prompt line directly from xterm.js buffer (including wrapped lines)
 * up to the current cursor column, preserving trailing spaces for path autocomplete.
 */
function readActivePromptInput(term: Terminal): { prompt: string; input: string } | null {
  const buf = term.buffer.active;
  // Never interfere with fullscreen interactive TUI apps (vim, top, htop, less, tmux...)
  if (buf.type === 'alternate') return null;

  const absY = buf.baseY + buf.cursorY;
  let startY = absY;
  while (startY > 0 && buf.getLine(startY)?.isWrapped) {
    startY--;
  }

  let raw = '';
  for (let y = startY; y <= absY; y++) {
    const line = buf.getLine(y);
    if (!line) continue;
    if (y === absY) {
      raw += line.translateToString(false, 0, buf.cursorX);
    } else {
      raw += line.translateToString(false);
    }
  }

  if (!raw) return null;

  // Skip interactive password/confirmation prompts
  if (/(password|passphrase|enter pin|continue connecting|\(yes\/no\)|\[[yY]\/[nN]\])\s*:?\s*$/i.test(raw)) {
    return null;
  }

  // 1) Windows PowerShell / CMD prompts: "PS C:\Users\me> ..." or "C:\Users\me>..."
  const winM = raw.match(/^((?:PS\s+)?[a-zA-Z]:\\[^\r\n>]*>\s*)(.*)$/);
  if (winM) return { prompt: winM[1], input: winM[2] };

  // 2) Match common Linux/macOS/Unix prompts:
  //    [root@host dir]#  |  (venv) user@host:/path$  |  user@MacBook dir %  |  /home/root #  |  bare # $ > % ❯ ➜
  const m = raw.match(
    /^((?:\([^)]+\)\s*)?\[[^\]]+\]\s*[#$%>]\s+|(?:\([^)]+\)\s*)?[a-zA-Z0-9_.-]+@[^\s#$%>:]+(?::[^\s#$%>]*|\s+[^\s#$%>]+)?\s*[#$%>❯➜]\s+|(?:~|\/[^\s#$%>]*)\s*[#$%>]\s+|➜\s+[^\s]+\s+|[#$%>❯➜]\s+)(.*)$/
  );
  if (!m) return null;
  return { prompt: m[1], input: m[2] };
}

function measureCursorAnchor(term: Terminal, container: HTMLElement, host: HTMLElement): CursorAnchor | null {
  const screenEl = container.querySelector('.xterm-screen') as HTMLElement | null;
  if (!screenEl) return null;
  const screenRect = screenEl.getBoundingClientRect();
  const hostRect = host.getBoundingClientRect();
  const cols = Math.max(1, term.cols);
  const rows = Math.max(1, term.rows);
  const cellW = screenRect.width / cols;
  const cellH = screenRect.height / rows;
  const x = screenRect.left - hostRect.left + term.buffer.active.cursorX * cellW;
  const y = screenRect.top - hostRect.top + term.buffer.active.cursorY * cellH;
  return {
    x,
    y,
    cellH,
    hostW: hostRect.width,
    hostH: hostRect.height
  };
}

export const TerminalPane = forwardRef<TerminalPaneHandle, Props>(({
  session,
  openSessionIds,
  aiConfig,
  terminalAppearance,
  quickCommands,
  cmdHistory,
  currentDirEntries,
  editorVisible,
  hasOpenFiles,
  cmdToolOpen,
  cmdToolTab,
  onToggleCmdTool,
  onToggleEditorVisible,
  onOpenNewSsh,
  onRecordHistory,
  onSaveQuickCommands,
  onUpdateTerminalAppearance,
  onOpenAppearanceSettings,
  onAfterCommandExecuted,
  onStopConnect,
  onRetryReconnectNow,
  onRestartSession,
  onCloseSession,
  onEditSessionConfig,
  hasOpenModal = false,
  onToast,
  externalFillText
}, ref) => {
  const xtermHostRef = useRef<HTMLDivElement | null>(null);
  const terminalsRef = useRef<
    Map<string, { term: Terminal; fit: FitAddon; search: SearchAddon; container: HTMLDivElement }>
  >(new Map());
  const pendingWritesRef = useRef<Map<string, Array<{ kind: 'ssh' | 'local'; data: string }>>>(new Map());
  const suggestListRef = useRef<HTMLDivElement | null>(null);
  const inlineInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const syncTimerRef = useRef<number | null>(null);

  const [liveInput, setLiveInput] = useState('');
  const [cursorAnchor, setCursorAnchor] = useState<CursorAnchor | null>(null);
  const [inlineCompose, setInlineCompose] = useState<InlineComposeState | null>(null);
  const [inlinePreviewText, setInlinePreviewText] = useState('');
  const [aiThinking, setAiThinking] = useState(false);
  const [aiThinkingPrompt, setAiThinkingPrompt] = useState('');
  const [aiCard, setAiCard] = useState<AiInlineCard | null>(null);
  const [aiCardAnchor, setAiCardAnchor] = useState<CursorAnchor | null>(null);
  const [editCmdVal, setEditCmdVal] = useState('');
  const [suggestOpen, setSuggestOpen] = useState(false);
  // -1 means popup is shown passively; user must press ↑/↓ to enter selection before Tab completes
  const [suggestIdx, setSuggestIdx] = useState(-1);

  // Search bar state (with live full-window highlight via @xterm/addon-search)
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCaseSensitive, setSearchCaseSensitive] = useState(false);
  const [searchRegex, setSearchRegex] = useState(false);
  const [searchMatchInfo, setSearchMatchInfo] = useState<{ index: number; count: number }>({ index: -1, count: 0 });

  // Terminal right-click context menu state
  const [termCtxMenu, setTermCtxMenu] = useState<{ x: number; y: number; selectedText: string } | null>(null);
  // Live clock for non-blocking connecting elapsed / reconnecting countdown
  const [statusNowTs, setStatusNowTs] = useState(() => Date.now());

  const bgColor = terminalAppearance?.backgroundColor || DEFAULT_TERMINAL_BG;
  const aiCardBg = terminalAppearance?.aiCardBg || DEFAULT_AI_CARD_BG;
  const bgImage = terminalAppearance?.backgroundImage || '';
  const bgOpacity = typeof terminalAppearance?.backgroundOpacity === 'number' ? terminalAppearance.backgroundOpacity : 0.22;
  const bgColorRef = useRef(bgColor);
  bgColorRef.current = bgColor;
  const bgImageRef = useRef(bgImage);
  bgImageRef.current = bgImage;

  // Refs for fresh state inside xterm key/data callbacks (prevents useEffect re-runs & focus-stealing!)
  const sessionRef = useRef(session);
  const aiConfigRef = useRef(aiConfig);
  const suggestOpenRef = useRef(suggestOpen);
  const suggestIdxRef = useRef(suggestIdx);
  const suggestionsRef = useRef<SuggestItem[]>([]);
  const liveInputRef = useRef(liveInput);
  const aiCardRef = useRef(aiCard);
  const aiThinkingRef = useRef(aiThinking);
  const inlineComposeRef = useRef(inlineCompose);
  const inlineComposingRef = useRef(false);
  // True while user is scrolling shell history with ↑/↓ so recalled history lines NEVER trigger autocomplete popup
  const historyBrowseModeRef = useRef(false);
  const onRecordHistoryRef = useRef(onRecordHistory);
  const onAfterCommandExecutedRef = useRef(onAfterCommandExecuted);
  const onRestartSessionRef = useRef(onRestartSession);
  const onCloseSessionRef = useRef(onCloseSession);
  const onToastRef = useRef(onToast);
  const lastRestartAtRef = useRef<Map<string, number>>(new Map());

  const remoteBinsSet = useMemo(() => new Set(session?.remoteBins || []), [session?.remoteBins]);
  const remoteBinsSetRef = useRef(remoteBinsSet);

  sessionRef.current = session;
  aiConfigRef.current = aiConfig;
  suggestOpenRef.current = suggestOpen;
  suggestIdxRef.current = suggestIdx;
  liveInputRef.current = liveInput;
  aiCardRef.current = aiCard;
  aiThinkingRef.current = aiThinking;
  inlineComposeRef.current = inlineCompose;
  onRecordHistoryRef.current = onRecordHistory;
  onAfterCommandExecutedRef.current = onAfterCommandExecuted;
  onRestartSessionRef.current = onRestartSession;
  onCloseSessionRef.current = onCloseSession;
  onToastRef.current = onToast;
  remoteBinsSetRef.current = remoteBinsSet;

  const focusActiveTerminal = useCallback(() => {
    const sid = sessionRef.current?.id;
    if (!sid) return;
    terminalsRef.current.get(sid)?.term.focus();
  }, []);

  // Fill command directly into live xterm.js PTY (from SnippetsPanel or CommandToolFloat)
  const fillIntoTerminal = useCallback(
    (cmd: string) => {
      const s = sessionRef.current;
      if (!s || !s.connected) {
        onToast('请先连接 SSH 服务器', 'warning');
        return;
      }
      window.aiterm.sshWrite(s.id, cmd);
      focusActiveTerminal();
    },
    [focusActiveTerminal, onToast]
  );

  useEffect(() => {
    if (externalFillText && externalFillText.text) {
      fillIntoTerminal(externalFillText.text);
    }
  }, [externalFillText, fillIntoTerminal]);

  const sendRawCommand = useCallback(
    (cmd: string, desc?: string) => {
      const s = sessionRef.current;
      if (!s || !s.connected) {
        onToast('请先连接一台 SSH 服务器', 'warning');
        return;
      }
      const clean = cmd.trim();
      if (!clean) return;
      const wireCmd = s.utf8Pty === false ? encodeNonAsciiForAsciiPty(clean) : clean;
      window.aiterm.sshWrite(s.id, wireCmd + '\r');
      onRecordHistory(clean, desc);
      setTimeout(() => onAfterCommandExecuted(), 650);
    },
    [onAfterCommandExecuted, onRecordHistory, onToast]
  );

  const triggerAiPlan = useCallback(
    async (rawInput: string, anchor: CursorAnchor | null) => {
      const s = sessionRef.current;
      const cfg = aiConfigRef.current;
      if (!s || !s.connected) return;
      const cleanPrompt = rawInput.replace(/^[#?]\s*/, '').trim();
      if (!cleanPrompt) return;

      setSuggestOpen(false);
      setLiveInput('');
      setAiCard(null);
      setAiCardAnchor(anchor);
      setAiThinkingPrompt(cleanPrompt);
      setAiThinking(true);

      try {
        const plan = await window.aiterm.aiPlan(s.id, cleanPrompt);
        const card: AiInlineCard = {
          id: `card-${Date.now()}`,
          prompt: cleanPrompt,
          explanation: plan.explanation,
          command: plan.command,
          risk: plan.risk,
          latencyMs: plan.latencyMs,
          model: plan.model,
          status: plan.command ? (cfg.requireConfirm ? 'pending' : 'executed') : 'executed',
          editing: false
        };
        setAiCard(card);
        setEditCmdVal(plan.command);
        if (plan.command && !cfg.requireConfirm && plan.risk === 'safe') {
          sendRawCommand(plan.command, `AI: ${cleanPrompt}`);
          setTimeout(() => focusActiveTerminal(), 50);
        }
      } catch (err: any) {
        onToast(`AI 调用失败：${err?.message || err}`, 'error');
        focusActiveTerminal();
      } finally {
        setAiThinking(false);
      }
    },
    [focusActiveTerminal, onToast, sendRawCommand]
  );

  // Multi-level path completion cache (for local & ssh sessions)
  const pathCacheRef = useRef<Map<string, { ts: number; entries: SftpEntry[] }>>(new Map());
  const [nestedPathState, setNestedPathState] = useState<{
    sessionId: string;
    listDir: string;
    entries: SftpEntry[];
  } | null>(null);

  // Fetch nested directory entries when the user types a path containing '/', '\', '~/', or 'C:'
  useEffect(() => {
    if (!session || !session.connected || session.connectionType === 'serial') {
      setNestedPathState(null);
      return;
    }
    const trimmed = liveInput.trimStart();
    const spaceIdx = trimmed.lastIndexOf(' ');
    const token = spaceIdx >= 0 ? trimmed.slice(spaceIdx + 1) : trimmed;
    const isWinLocal = isWindowsShellSession(session);
    const parsed = parsePathToken(token, session.cwd, isWinLocal);
    if (!parsed) {
      if (nestedPathState) setNestedPathState(null);
      return;
    }
    const cacheKey = `${session.id}|${parsed.listDir}`;
    const cached = pathCacheRef.current.get(cacheKey);
    if (cached && Date.now() - cached.ts < 3000) {
      setNestedPathState({ sessionId: session.id, listDir: parsed.listDir, entries: cached.entries });
      return;
    }
    let cancelled = false;
    window.aiterm
      .sftpList(session.id, parsed.listDir)
      .then((entries) => {
        if (cancelled) return;
        pathCacheRef.current.set(cacheKey, { ts: Date.now(), entries });
        setNestedPathState({ sessionId: session.id, listDir: parsed.listDir, entries });
      })
      .catch(() => {
        if (!cancelled) setNestedPathState(null);
      });
    return () => {
      cancelled = true;
    };
  }, [liveInput, session?.id, session?.connected, session?.connectionType, session?.cwd, session?.localConfig?.shellKind]);

  // Compute 4-source Autocomplete from live xterm buffer input
  const suggestions = useMemo<SuggestItem[]>(() => {
    const trimmed = liveInput.trimStart();
    if (!trimmed || isNaturalLanguage(liveInput, aiConfig.triggerMode, remoteBinsSet)) return [];
    const q = trimmed.toLowerCase();
    const seen = new Set<string>();
    const pool: SuggestItem[] = [];
    const isLocal = session?.connectionType === 'local';
    const isWinLocal = isWindowsShellSession(session);

    // 1. File/dir completion (supports multi-level POSIX & Windows paths + current dir)
    const spaceIdx = trimmed.lastIndexOf(' ');
    const activeToken = spaceIdx >= 0 ? trimmed.slice(spaceIdx + 1) : trimmed;
    const parsedPath = parsePathToken(activeToken, session?.cwd || '', isWinLocal);
    if (parsedPath && nestedPathState && nestedPathState.sessionId === session?.id && nestedPathState.listDir === parsedPath.listDir) {
      const cmdPrefix = spaceIdx >= 0 ? trimmed.slice(0, spaceIdx + 1) : '';
      const rawPrefix = isWinLocal ? parsedPath.namePrefix.toLowerCase() : parsedPath.namePrefix;
      const quoteChar = activeToken.startsWith('"') ? '"' : activeToken.startsWith("'") ? "'" : '';
      nestedPathState.entries.forEach((entry) => {
        const cmpName = isWinLocal ? entry.name.toLowerCase() : entry.name;
        if (!rawPrefix || cmpName.startsWith(rawPrefix) || cmpName.includes(rawPrefix)) {
          const rawCandidate = `${parsedPath.typedDir}${entry.name}${entry.type === 'dir' ? parsedPath.sep : ''}`;
          const needsQuote = !quoteChar && /\s/.test(rawCandidate);
          const formatted = quoteChar
            ? `${quoteChar}${rawCandidate}`
            : needsQuote
              ? isWinLocal
                ? `"${rawCandidate}"`
                : rawCandidate.replace(/ /g, '\\ ')
              : rawCandidate;
          const full = `${cmdPrefix}${formatted}`;
          if (!seen.has(full)) {
            seen.add(full);
            pool.push({
              cmd: full,
              label: `${entry.name}${entry.type === 'dir' ? parsedPath.sep : ''}`,
              desc: `${entry.type === 'dir' ? (isLocal ? '本地目录' : '远程目录') : isLocal ? '本地文件' : '远程文件'} · ${entry.perm} · ${entry.path}`,
              source: 'path'
            });
          }
        }
      });
    } else if (spaceIdx > 0 && currentDirEntries.length > 0) {
      const cmdPrefix = trimmed.slice(0, spaceIdx + 1);
      const argPart = trimmed.slice(spaceIdx + 1).toLowerCase();
      const sep = isWinLocal ? '\\' : '/';
      currentDirEntries.forEach((entry) => {
        const match = isWinLocal
          ? !argPart || entry.name.toLowerCase().startsWith(argPart) || entry.name.toLowerCase().includes(argPart)
          : !argPart || entry.name.toLowerCase().startsWith(argPart) || entry.name.toLowerCase().includes(argPart);
        if (match) {
          const needsQuote = /\s/.test(entry.name);
          const formatted = needsQuote
            ? isWinLocal
              ? `"${entry.name}${entry.type === 'dir' ? sep : ''}"`
              : `${entry.name.replace(/ /g, '\\ ')}${entry.type === 'dir' ? sep : ''}`
            : `${entry.name}${entry.type === 'dir' ? sep : ''}`;
          const full = `${cmdPrefix}${formatted}`;
          if (!seen.has(full)) {
            seen.add(full);
            pool.push({
              cmd: full,
              label: `${entry.name}${entry.type === 'dir' ? sep : ''}`,
              desc: `${entry.type === 'dir' ? (isLocal ? '本地目录' : '远程目录') : isLocal ? '本地文件' : '远程文件'} · ${entry.perm} · ${entry.path}`,
              source: 'path'
            });
          }
        }
      });
    }

    // 2. Local & Remote History
    cmdHistory.forEach((h) => {
      if (!seen.has(h.cmd)) {
        seen.add(h.cmd);
        pool.push({ cmd: h.cmd, desc: h.desc || '历史命令', source: 'history' });
      }
    });
    (session?.remoteHistory || []).forEach((hCmd) => {
      if (!seen.has(hCmd)) {
        seen.add(hCmd);
        pool.push({ cmd: hCmd, desc: isLocal ? '本地 Shell 历史命令' : '服务器历史命令', source: 'history' });
      }
    });

    // 3. Saved Quick Commands
    quickCommands.forEach((qc) => {
      if (!seen.has(qc.cmd)) {
        seen.add(qc.cmd);
        pool.push({ cmd: qc.cmd, desc: `${qc.name}：${qc.desc || '快捷命令'}`, source: 'quick' });
      }
    });

    // 4. Builtin High-frequency CLI
    BUILTIN_COMMANDS.forEach((b) => {
      if (!seen.has(b.cmd)) {
        seen.add(b.cmd);
        pool.push({ cmd: b.cmd, desc: b.desc, source: b.source });
      }
    });

    // 5. Real Remote/Local $PATH Binaries
    (session?.remoteBins || []).forEach((bin) => {
      if (!seen.has(bin)) {
        seen.add(bin);
        pool.push({ cmd: bin, desc: isLocal ? '本机系统可执行命令 ($PATH)' : '远端系统可执行命令 ($PATH)', source: 'bin' });
      }
    });

    const prefixMatches: SuggestItem[] = [];
    const subMatches: SuggestItem[] = [];
    for (const item of pool) {
      const lower = item.cmd.toLowerCase();
      if (lower.startsWith(q)) prefixMatches.push(item);
      else if (lower.includes(q)) subMatches.push(item);
      if (prefixMatches.length + subMatches.length >= 60) break;
    }

    const combined = [...prefixMatches, ...subMatches].slice(0, 40);
    if (combined.length === 1 && combined[0].cmd.toLowerCase() === q) return [];
    return combined;
  }, [
    liveInput,
    aiConfig.triggerMode,
    remoteBinsSet,
    cmdHistory,
    quickCommands,
    session?.id,
    session?.connectionType,
    session?.cwd,
    session?.localConfig?.shellKind,
    session?.remoteHistory,
    session?.remoteBins,
    currentDirEntries,
    nestedPathState
  ]);

  suggestionsRef.current = suggestions;

  useEffect(() => {
    setSuggestOpen(!historyBrowseModeRef.current && suggestions.length > 0 && !aiCard && !aiThinking);
    setSuggestIdx(-1);
  }, [suggestions.length, liveInput, aiCard, aiThinking]);

  useEffect(() => {
    if (!suggestOpen || suggestIdx < 0 || !suggestListRef.current) return;
    const row = suggestListRef.current.querySelector(`[data-sidx="${suggestIdx}"]`) as HTMLElement | null;
    row?.scrollIntoView({ block: 'nearest' });
  }, [suggestIdx, suggestOpen]);

  const acceptSuggestion = useCallback(
    (idx?: number) => {
      const s = sessionRef.current;
      const list = suggestionsRef.current;
      const targetIdx = idx ?? suggestIdxRef.current;
      const item = list[targetIdx];
      if (!s || !s.connected || !item) return;

      const cur = liveInputRef.current;
      const trimmedCur = cur.trimStart();
      if (item.cmd.startsWith(trimmedCur) && cur.length === trimmedCur.length) {
        const suffix = item.cmd.slice(trimmedCur.length);
        if (suffix) window.aiterm.sshWrite(s.id, suffix);
      } else {
        // Clear line via Ctrl+U (POSIX) or Escape (Windows PSReadLine/CMD) then write selected command cleanly
        window.aiterm.sshWrite(s.id, getClearLineSeq(s) + item.cmd);
      }
      setSuggestOpen(false);
      focusActiveTerminal();
    },
    [focusActiveTerminal]
  );

  const acceptSuggestionRef = useRef(acceptSuggestion);
  acceptSuggestionRef.current = acceptSuggestion;
  const triggerAiPlanRef = useRef(triggerAiPlan);
  triggerAiPlanRef.current = triggerAiPlan;

  const scheduleSyncFromTerm = useCallback((sid: string) => {
    if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    syncTimerRef.current = window.setTimeout(() => {
      if (sessionRef.current?.id !== sid) return;
      if (inlineComposeRef.current) return;
      if (historyBrowseModeRef.current) {
        setSuggestOpen(false);
        setSuggestIdx(-1);
        return;
      }
      const inst = terminalsRef.current.get(sid);
      const host = xtermHostRef.current;
      if (!inst || !host) return;
      const parsed = readActivePromptInput(inst.term);
      if (!parsed) {
        setLiveInput('');
        setSuggestOpen(false);
        return;
      }
      setLiveInput(parsed.input);
      const anchor = measureCursorAnchor(inst.term, inst.container, host);
      if (anchor) setCursorAnchor(anchor);
    }, 30);
  }, []);

  // Subscribe to SSH data globally for all sessions (with rich semantic ANSI colorization for plain servers)
  useEffect(() => {
    const off = window.aiterm.onSshData(({ sessionId, data }) => {
      const entry = terminalsRef.current.get(sessionId);
      if (entry) {
        const isAlt = entry.term.buffer.active.type === 'alternate';
        const colored = enhancePlainTerminalOutput(data, isAlt);
        entry.term.write(colored, () => {
          if (sessionRef.current?.id === sessionId) {
            scheduleSyncFromTerm(sessionId);
          }
        });
      } else {
        const queue = pendingWritesRef.current.get(sessionId) || [];
        queue.push({ kind: 'ssh', data });
        pendingWritesRef.current.set(sessionId, queue);
      }
    });
    return () => off();
  }, [scheduleSyncFromTerm]);

  // Focus inline Chinese compose input ONCE when it opens (never steal focus during ongoing IME composition!)
  const isInlineComposeOpen = Boolean(inlineCompose);
  useEffect(() => {
    if (!isInlineComposeOpen) {
      inlineComposingRef.current = false;
      return;
    }
    const raf = requestAnimationFrame(() => {
      const el = inlineInputRef.current;
      if (el && document.activeElement !== el) {
        el.focus();
        try {
          const len = el.value.length;
          el.setSelectionRange(len, len);
        } catch {
          // ignore
        }
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [isInlineComposeOpen]);

  // Dispose & remove xterm instances cleanly for any closed sessions (zero DOM residue / memory leaks)
  useEffect(() => {
    const alive = new Set(openSessionIds);
    for (const [sid, inst] of Array.from(terminalsRef.current.entries())) {
      if (!alive.has(sid)) {
        try {
          inst.term.dispose();
        } catch {
          // ignore
        }
        try {
          inst.container.remove();
        } catch {
          // ignore
        }
        terminalsRef.current.delete(sid);
      }
    }
    for (const sid of Array.from(pendingWritesRef.current.keys())) {
      if (!alive.has(sid)) {
        pendingWritesRef.current.delete(sid);
      }
    }
  }, [openSessionIds]);

  // Live 300ms ticker while active tab is connecting or reconnecting
  const activeStatus = session?.status;
  useEffect(() => {
    if (activeStatus !== 'connecting' && activeStatus !== 'reconnecting') return;
    setStatusNowTs(Date.now());
    const t = window.setInterval(() => setStatusNowTs(Date.now()), 300);
    return () => window.clearInterval(t);
  }, [activeStatus, session?.id]);

  // Close terminal right-click menu on outside click
  useEffect(() => {
    const close = () => setTermCtxMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('blur', close);
    };
  }, []);

  // Sync terminal background color & transparency theme live across all sessions
  useEffect(() => {
    const nextTheme = buildXtermTheme(bgColor, Boolean(bgImage));
    for (const inst of terminalsRef.current.values()) {
      inst.term.options.theme = nextTheme;
    }
  }, [bgColor, bgImage]);

  const runSearch = useCallback(
    (query: string, direction: 'next' | 'prev' = 'next', incremental = false) => {
      const sid = sessionRef.current?.id;
      if (!sid) return;
      const inst = terminalsRef.current.get(sid);
      if (!inst) return;
      if (!query) {
        inst.search.clearDecorations();
        setSearchMatchInfo({ index: -1, count: 0 });
        return;
      }
      const opts: ISearchOptions = {
        caseSensitive: searchCaseSensitive,
        regex: searchRegex,
        incremental,
        decorations: SEARCH_DECORATIONS
      };
      if (direction === 'prev') inst.search.findPrevious(query, opts);
      else inst.search.findNext(query, opts);
    },
    [searchCaseSensitive, searchRegex]
  );

  // Re-run highlight search whenever query or search options change while open
  useEffect(() => {
    if (!searchOpen) return;
    runSearch(searchQuery, 'next', true);
  }, [searchOpen, searchQuery, searchCaseSensitive, searchRegex, runSearch]);

  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    const sid = sessionRef.current?.id;
    if (sid) {
      terminalsRef.current.get(sid)?.search.clearDecorations();
    }
    setSearchMatchInfo({ index: -1, count: 0 });
    requestAnimationFrame(() => focusActiveTerminal());
  }, [focusActiveTerminal]);

  const openSearchBar = useCallback((initialText?: string) => {
    const sid = sessionRef.current?.id;
    if (!sid) return;
    const inst = terminalsRef.current.get(sid);
    const seed = initialText !== undefined ? initialText : inst?.term.getSelection()?.trim() || '';
    if (seed) setSearchQuery(seed);
    setSearchOpen(true);
    requestAnimationFrame(() => {
      const el = searchInputRef.current;
      if (el) {
        el.focus();
        el.select();
      }
    });
  }, []);

  const openSearchBarRef = useRef(openSearchBar);
  openSearchBarRef.current = openSearchBar;

  const handleSaveTerminalOutput = useCallback(async (targetSid?: string) => {
    const sid = targetSid || sessionRef.current?.id;
    if (!sid) {
      onToastRef.current('暂无可保存的终端会话', 'warning');
      return;
    }
    const inst = terminalsRef.current.get(sid);
    if (!inst) {
      onToastRef.current('该终端尚未产生输出内容', 'warning');
      return;
    }
    const content = extractTerminalFullText(inst.term);
    const now = new Date();
    const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
    const safeName = (sessionRef.current?.name || 'terminal').replace(/[\\/:*?"<>|]/g, '_');
    try {
      const res = await window.aiterm.saveTextFile(`AITerminal-${safeName}-${stamp}.log`, content);
      if (res.saved) {
        onToastRef.current(`已保存终端输出：${res.filePath}`, 'success');
      }
    } catch (err: any) {
      onToastRef.current(`保存终端输出失败：${err?.message || err}`, 'error');
    }
  }, []);

  const handleSaveTerminalOutputRef = useRef(handleSaveTerminalOutput);
  handleSaveTerminalOutputRef.current = handleSaveTerminalOutput;

  const writeLocalToTerminal = useCallback((targetSid: string, data: string) => {
    const inst = terminalsRef.current.get(targetSid);
    if (inst) {
      inst.term.write(data);
    } else {
      const queue = pendingWritesRef.current.get(targetSid) || [];
      queue.push({ kind: 'local', data });
      pendingWritesRef.current.set(targetSid, queue);
    }
  }, []);

  const getTerminalBufferText = useCallback((targetSid?: string): string => {
    const sid = targetSid || sessionRef.current?.id;
    if (!sid) return '';
    const inst = terminalsRef.current.get(sid);
    return inst ? extractTerminalFullText(inst.term) : '';
  }, []);

  const handleClearTerminalBuffer = useCallback(
    (targetSid?: string) => {
      const sid = targetSid || sessionRef.current?.id;
      if (!sid) return;
      const inst = terminalsRef.current.get(sid);
      if (!inst) return;
      inst.search.clearDecorations();
      inst.term.clear();
      // Clear screen + scrollback and ask remote shell to redraw prompt cleanly
      inst.term.write('\x1b[2J\x1b[3J\x1b[H');
      window.aiterm.sshWrite(sid, '\x0c');
      onToastRef.current('已清空终端缓存');
      requestAnimationFrame(() => focusActiveTerminal());
    },
    [focusActiveTerminal]
  );

  const pasteTextToTerminal = useCallback(
    (rawText: string) => {
      const s = sessionRef.current;
      if (!s || !s.connected || !rawText) return;
      const clean = rawText.replace(/\r\n/g, '\r');
      const wire = s.utf8Pty === false ? encodeNonAsciiForAsciiPty(clean) : clean;
      window.aiterm.sshWrite(s.id, wire);
      requestAnimationFrame(() => focusActiveTerminal());
    },
    [focusActiveTerminal]
  );

  const pasteTextToTerminalRef = useRef(pasteTextToTerminal);
  pasteTextToTerminalRef.current = pasteTextToTerminal;

  const handleCopySelection = useCallback(() => {
    const sid = sessionRef.current?.id;
    if (!sid) return;
    const sel = terminalsRef.current.get(sid)?.term.getSelection();
    if (!sel) {
      onToastRef.current('当前未选中文本', 'warning');
      return;
    }
    window.aiterm.clipboardWriteText(sel).catch(() => navigator.clipboard?.writeText(sel));
    onToastRef.current('已复制选中文本', 'success');
    requestAnimationFrame(() => focusActiveTerminal());
  }, [focusActiveTerminal]);

  const handlePasteClipboard = useCallback(async () => {
    try {
      let text = '';
      try {
        text = await window.aiterm.clipboardReadText();
      } catch {
        text = await navigator.clipboard.readText();
      }
      if (text) pasteTextToTerminal(text);
    } catch {
      onToastRef.current('读取剪贴板失败', 'error');
    }
  }, [pasteTextToTerminal]);

  const handlePickBackgroundImage = useCallback(async () => {
    try {
      const dataUrl = await window.aiterm.pickBackgroundImage();
      if (!dataUrl) return;
      await onUpdateTerminalAppearance({ backgroundImage: dataUrl });
      onToastRef.current('已更新终端背景图片', 'success');
    } catch (err: any) {
      onToastRef.current(`设置背景图片失败：${err?.message || err}`, 'error');
    }
  }, [onUpdateTerminalAppearance]);

  useImperativeHandle(
    ref,
    () => ({
      saveOutput: handleSaveTerminalOutput,
      openSearch: openSearchBar,
      clearBuffer: handleClearTerminalBuffer,
      writeLocal: writeLocalToTerminal,
      getBufferText: getTerminalBufferText,
      focus: focusActiveTerminal
    }),
    [
      handleSaveTerminalOutput,
      openSearchBar,
      handleClearTerminalBuffer,
      writeLocalToTerminal,
      getTerminalBufferText,
      focusActiveTerminal
    ]
  );

  // Reset transient overlays when switching or closing active session
  useEffect(() => {
    historyBrowseModeRef.current = false;
    setInlineCompose(null);
    setInlinePreviewText('');
    setSuggestOpen(false);
    setSuggestIdx(-1);
    setLiveInput('');
    setAiCard(null);
    setAiThinking(false);
    setSearchOpen(false);
    setTermCtxMenu(null);
  }, [session?.id]);

  // Mount/switch xterm instance per active session (ONLY depends on session?.id — never steals focus on telemetry polls!)
  useEffect(() => {
    const host = xtermHostRef.current;
    if (!host || !session) return;

    Array.from(host.children).forEach((child) => {
      (child as HTMLElement).style.display = 'none';
    });

    let inst = terminalsRef.current.get(session.id);
    if (!inst) {
      const container = document.createElement('div');
      container.dataset.sid = session.id;
      container.style.width = '100%';
      container.style.height = '100%';
      host.appendChild(container);

      const term = new Terminal({
        allowProposedApi: true,
        allowTransparency: true,
        cursorBlink: true,
        cursorStyle: 'bar',
        drawBoldTextInBrightColors: true,
        fontSize: 13,
        lineHeight: 1.4,
        fontFamily: "'Cascadia Code', 'JetBrains Mono', Consolas, monospace",
        theme: buildXtermTheme(bgColorRef.current, Boolean(bgImageRef.current)),
        scrollback: 10000
      });

      const fit = new FitAddon();
      const search = new SearchAddon();
      term.loadAddon(fit);
      term.loadAddon(search);
      term.loadAddon(new WebLinksAddon());
      term.open(container);
      fit.fit();

      const sid = session.id;

      search.onDidChangeResults((ev) => {
        if (sessionRef.current?.id === sid) {
          setSearchMatchInfo({ index: ev.resultIndex, count: ev.resultCount });
        }
      });

      // Intercept keys inside xterm.js for Smart Ctrl+C/V, Ctrl+Shift+F Search, Autocomplete & Inline AI!
      let suppressCtrlCKeyUntil = 0;
      let suppressCtrlVKeyUntil = 0;

      term.attachCustomKeyEventHandler((e: KeyboardEvent) => {
        // Never interfere during IME composition (Chinese Pinyin candidate window)
        if (e.isComposing || e.keyCode === 229) return true;

        // Global quick command picker shortcut (handled by window capture listener in App.tsx)
        // Return false here so xterm never sends stray Esc+Space / Space to the remote PTY.
        if (isQuickCommandShortcut(e, window.aiterm?.platform || '')) {
          return false;
        }

        const isCtrl = (e.ctrlKey || e.metaKey) && !e.altKey;
        const lowerKey = (e.key || '').toLowerCase();
        const isKeyC = lowerKey === 'c' || e.code === 'KeyC' || e.keyCode === 67;
        const isKeyV = lowerKey === 'v' || e.code === 'KeyV' || e.keyCode === 86;

        // Smart Ctrl+C (when text is selected) / Ctrl+Shift+C: Copy cleanly, NEVER send ^C / newline to PTY!
        if (isCtrl && isKeyC) {
          if (e.type === 'keydown') {
            const sel = term.getSelection() || window.getSelection()?.toString() || '';
            if (sel) {
              e.preventDefault();
              e.stopPropagation();
              suppressCtrlCKeyUntil = Date.now() + 120;
              window.aiterm.clipboardWriteText(sel).catch(() => navigator.clipboard?.writeText(sel));
              term.clearSelection();
              onToastRef.current('已复制选中文本', 'success');
              return false;
            }
            if (e.shiftKey) {
              e.preventDefault();
              return false;
            }
            // No text selected -> normal Ctrl+C interrupt signal (^C)
            historyBrowseModeRef.current = false;
            setSuggestOpen(false);
            setSuggestIdx(-1);
            setLiveInput('');
            return true;
          }
          // Block subsequent keypress/keyup immediately following a selection copy so xterm never emits \x03
          if (Date.now() < suppressCtrlCKeyUntil || e.shiftKey) {
            e.preventDefault();
            return false;
          }
          return true;
        }

        // Smart Ctrl+V / Ctrl+Shift+V: Paste directly to terminal once cleanly
        if (isCtrl && isKeyV) {
          if (e.type === 'keydown') {
            e.preventDefault();
            e.stopPropagation();
            suppressCtrlVKeyUntil = Date.now() + 120;
            window.aiterm
              .clipboardReadText()
              .catch(() => navigator.clipboard?.readText() || '')
              .then((txt) => {
                if (txt) pasteTextToTerminalRef.current(txt);
              })
              .catch(() => {});
            return false;
          }
          if (Date.now() < suppressCtrlVKeyUntil) {
            e.preventDefault();
            return false;
          }
          return false;
        }

        if (e.type !== 'keydown') return true;

        // Global terminal search shortcut (Ctrl+Shift+F)
        if (isCtrl && e.shiftKey && lowerKey === 'f') {
          e.preventDefault();
          openSearchBarRef.current();
          return false;
        }

        // MobaXterm-style stopped session hotkeys: R = restart, Enter = close tab, S = save output
        const curStatus = sessionRef.current?.status;
        if (curStatus === 'stopped') {
          if (e.repeat) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation?.();
            return false;
          }
          if (!e.ctrlKey && !e.altKey && !e.metaKey) {
            if (lowerKey === 'r') {
              e.preventDefault();
              e.stopPropagation();
              e.stopImmediatePropagation?.();
              const now = Date.now();
              const prevAt = lastRestartAtRef.current.get(sid) || 0;
              if (now - prevAt >= 500) {
                lastRestartAtRef.current.set(sid, now);
                onRestartSessionRef.current(sid);
              }
              return false;
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              e.stopImmediatePropagation?.();
              onCloseSessionRef.current(sid);
              return false;
            }
            if (lowerKey === 's') {
              e.preventDefault();
              e.stopPropagation();
              e.stopImmediatePropagation?.();
              handleSaveTerminalOutputRef.current(sid);
              return false;
            }
          }
          return false;
        }

        // While connecting or reconnecting, block regular typing to dead/unready PTY
        if (curStatus === 'connecting' || curStatus === 'reconnecting') {
          return false;
        }

        // Never interfere with autocomplete/AI inside fullscreen TUI apps (vim, top, htop, less...)
        if (term.buffer.active.type === 'alternate') return true;

        // 1. Autocomplete navigation ONLY when popup is actively open and NOT in shell history browse mode
        if (!historyBrowseModeRef.current && suggestOpenRef.current && suggestionsRef.current.length > 0) {
          const len = suggestionsRef.current.length;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setSuggestIdx((i) => (i < 0 ? 0 : (i + 1) % len));
            return false;
          }
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            setSuggestIdx((i) => (i < 0 ? len - 1 : (i - 1 + len) % len));
            return false;
          }
          if (e.key === 'PageDown' && suggestIdxRef.current >= 0) {
            e.preventDefault();
            setSuggestIdx((i) => Math.min(len - 1, Math.max(0, i) + 7));
            return false;
          }
          if (e.key === 'PageUp' && suggestIdxRef.current >= 0) {
            e.preventDefault();
            setSuggestIdx((i) => Math.max(0, i - 7));
            return false;
          }
          if (e.key === 'Tab') {
            if (suggestIdxRef.current >= 0 && suggestIdxRef.current < len) {
              e.preventDefault();
              acceptSuggestionRef.current(suggestIdxRef.current);
              return false;
            }
            // No candidate selected via ↑/↓ -> dismiss popup and pass Tab to remote shell native completion
            setSuggestOpen(false);
            return true;
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            setSuggestOpen(false);
            setSuggestIdx(-1);
            return false;
          }
        } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          // Pure shell history navigation via ↑/↓: lock history-browse mode so recalled commands NEVER pop up autocomplete
          historyBrowseModeRef.current = true;
          setSuggestOpen(false);
          setSuggestIdx(-1);
          return true;
        }

        // Exit history-browse mode as soon as user actively types or edits characters
        if (
          historyBrowseModeRef.current &&
          ((e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) ||
            e.key === 'Backspace' ||
            e.key === 'Delete')
        ) {
          historyBrowseModeRef.current = false;
        }

        // 2. Unified Enter: decide between Natural Language AI vs Direct Shell Execution
        if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
          historyBrowseModeRef.current = false;
          const parsed = readActivePromptInput(term);
          const curText = (parsed?.input || '').trim();
          setSuggestOpen(false);
          setSuggestIdx(-1);

          if (curText && isNaturalLanguage(curText, aiConfigRef.current.triggerMode, remoteBinsSetRef.current)) {
            e.preventDefault();
            e.stopPropagation();
            const anchor = host ? measureCursorAnchor(term, container, host) : null;
            // Silently clear shell line buffer (Ctrl+U on POSIX, Escape on Windows PS/CMD) so prose isn't executed!
            window.aiterm.sshWrite(sid, getClearLineSeq(sessionRef.current));
            triggerAiPlanRef.current(curText, anchor);
            return false;
          }

          // Standard shell command: let xterm pass Enter to SSH, record history & refresh tree
          if (curText) {
            onRecordHistoryRef.current(curText);
            setTimeout(() => onAfterCommandExecutedRef.current(), 650);
          }
          setLiveInput('');
          return true;
        }

        return true;
      });

      term.onData((data) => {
        // Double-lock: never leak ^C (\x03) to remote PTY right after a Ctrl+C selection copy!
        if (data === '\x03' && Date.now() < suppressCtrlCKeyUntil) return;
        // Never write to PTY when session is not actively connected
        if (!sessionRef.current || sessionRef.current.id !== sid || sessionRef.current.status !== 'connected') {
          return;
        }

        // Seamless Chinese / CJK inline input right at the terminal cursor!
        // Ensures 100% native Windows Pinyin/Wubi/Sogou IME support even on embedded Buildroot/BusyBox
        // servers running LANG=C whose PTY readline silently drops non-ASCII UTF-8 bytes (>= 0x80).
        if (
          term.buffer.active.type !== 'alternate' &&
          !aiCardRef.current &&
          !aiThinkingRef.current &&
          CJK_OR_FULLWIDTH_REGEX.test(data)
        ) {
          // If inline compose is already open, append directly to DOM input without disturbing React state
          if (inlineComposeRef.current) {
            const el = inlineInputRef.current;
            if (el) {
              el.value = el.value + data;
              setInlinePreviewText(el.value);
              requestAnimationFrame(() => el.focus());
            }
            return;
          }

          const parsed = readActivePromptInput(term);
          const existingPrefix = parsed ? parsed.input : '';
          const anchor = host ? measureCursorAnchor(term, container, host) : null;
          if (existingPrefix) {
            // Clear partial ASCII prefix on shell so it isn't duplicated
            window.aiterm.sshWrite(sid, getClearLineSeq(sessionRef.current));
          }
          const screenRect = container.querySelector('.xterm-screen')?.getBoundingClientRect();
          const cellW = screenRect ? screenRect.width / Math.max(1, term.cols) : 8;
          const startX = anchor ? Math.max(12, anchor.x - existingPrefix.length * cellW) : 24;
          const initialText = existingPrefix + data;
          setSuggestOpen(false);
          setLiveInput('');
          setInlinePreviewText(initialText);
          setInlineCompose({
            initialText,
            x: startX,
            y: anchor ? anchor.y : 12,
            cellH: anchor ? anchor.cellH : 18,
            hostW: anchor ? anchor.hostW : 600
          });
          return;
        }

        window.aiterm.sshWrite(sid, data);
        if (data === '\r' || data === '\n' || data === '\x03') {
          historyBrowseModeRef.current = false;
          setSuggestOpen(false);
          setSuggestIdx(-1);
          setLiveInput('');
        } else if (data !== '\x1b[A' && data !== '\x1b[B' && data !== '\x1bOA' && data !== '\x1bOB') {
          scheduleSyncFromTerm(sid);
        }
      });

      term.onResize(({ cols, rows }) => {
        window.aiterm.sshResize(sid, cols, rows);
      });

      inst = { term, fit, search, container };
      terminalsRef.current.set(session.id, inst);
      // Flush any buffered SSH output or local ANSI prompts received before xterm mounted
      const queued = pendingWritesRef.current.get(session.id);
      if (queued && queued.length > 0) {
        pendingWritesRef.current.delete(session.id);
        for (const chunk of queued) {
          if (chunk.kind === 'ssh') {
            const isAlt = term.buffer.active.type === 'alternate';
            term.write(enhancePlainTerminalOutput(chunk.data, isAlt));
          } else {
            term.write(chunk.data);
          }
        }
      }
      setTimeout(() => {
        if (!inlineComposeRef.current) term.focus();
      }, 80);
    } else {
      inst.container.style.display = 'block';
      setTimeout(() => {
        if (!inlineComposeRef.current) inst?.term.focus();
      }, 50);
    }

    const doFit = () => {
      try {
        inst?.fit.fit();
        if (inst) window.aiterm.sshResize(session.id, inst.term.cols, inst.term.rows);
      } catch {
        // ignore layout race
      }
    };
    const ro = new ResizeObserver(doFit);
    ro.observe(host);
    setTimeout(doFit, 60);

    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id]);

  // Sync PTY window size & focus whenever an existing tab finishes connecting/reconnecting
  useEffect(() => {
    if (!session || session.status !== 'connected') return;
    const inst = terminalsRef.current.get(session.id);
    if (!inst) return;
    const t = window.setTimeout(() => {
      try {
        inst.fit.fit();
        window.aiterm.sshResize(session.id, inst.term.cols, inst.term.rows);
        if (!inlineComposeRef.current) inst.term.focus();
      } catch {
        // ignore
      }
    }, 60);
    return () => window.clearTimeout(t);
  }, [session?.id, session?.status]);

  const handleExecuteAiCard = useCallback(() => {
    const card = aiCardRef.current;
    const s = sessionRef.current;
    if (!card || !s) return;
    const finalCmd = (card.editing ? editCmdVal : card.command).trim();
    setAiCard((c) => (c ? { ...c, command: finalCmd, status: 'executed', editing: false } : null));
    if (finalCmd) {
      sendRawCommand(finalCmd, `AI: ${card.prompt}`);
    }
    setTimeout(() => {
      setAiCard(null);
      focusActiveTerminal();
    }, 650);
  }, [editCmdVal, focusActiveTerminal, sendRawCommand]);

  // Fallback window keydown listener for stopped session (works even when focus is outside xterm textarea)
  useEffect(() => {
    if (!session || session.status !== 'stopped' || hasOpenModal || searchOpen || cmdToolOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
      const target = e.target as HTMLElement | null;
      if (target) {
        // xterm's own helper textarea is already handled by attachCustomKeyEventHandler
        if (target.classList?.contains('xterm-helper-textarea')) return;
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return;
      }
      const lower = (e.key || '').toLowerCase();
      if (lower === 'r') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation?.();
        const now = Date.now();
        const prevAt = lastRestartAtRef.current.get(session.id) || 0;
        if (now - prevAt >= 500) {
          lastRestartAtRef.current.set(session.id, now);
          onRestartSessionRef.current(session.id);
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation?.();
        onCloseSessionRef.current(session.id);
      } else if (lower === 's') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation?.();
        handleSaveTerminalOutputRef.current(session.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [session?.id, session?.status, hasOpenModal, searchOpen, cmdToolOpen]);

  // Global hotkeys for active pending AI card (Ctrl+Enter / Ctrl+E / Ctrl+Backspace / Esc)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const card = aiCardRef.current;
      if (!card || card.status !== 'pending') return;
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleExecuteAiCard();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        setEditCmdVal(card.command);
        setAiCard((c) => (c ? { ...c, editing: true } : null));
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Backspace') {
        e.preventDefault();
        setAiCard(null);
        focusActiveTerminal();
      } else if (e.key === 'Escape' && !card.editing) {
        e.preventDefault();
        setAiCard(null);
        focusActiveTerminal();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focusActiveTerminal, handleExecuteAiCard]);

  const handleSubmitInlineCompose = useCallback(() => {
    const cur = inlineComposeRef.current;
    if (!cur) return;
    const raw = (inlineInputRef.current?.value ?? inlinePreviewText).trim();
    const anchor: CursorAnchor = {
      x: cur.x,
      y: cur.y,
      cellH: cur.cellH,
      hostW: cur.hostW,
      hostH: xtermHostRef.current?.getBoundingClientRect().height || 400
    };
    setInlineCompose(null);
    setInlinePreviewText('');
    if (!raw) {
      requestAnimationFrame(() => focusActiveTerminal());
      return;
    }
    if (isNaturalLanguage(raw, aiConfigRef.current.triggerMode, remoteBinsSetRef.current)) {
      triggerAiPlan(raw, anchor);
    } else {
      sendRawCommand(raw);
      requestAnimationFrame(() => focusActiveTerminal());
    }
  }, [focusActiveTerminal, inlinePreviewText, sendRawCommand, triggerAiPlan]);

  const activeInputForDetect = inlineCompose ? inlinePreviewText : liveInput;
  const nlDetected = isNaturalLanguage(activeInputForDetect, aiConfig.triggerMode, remoteBinsSet);

  // Calculate cursor-anchored popup coordinates
  const suggestPos = useMemo(() => {
    if (!cursorAnchor) return { left: 24, bottom: 28 };
    const popupW = Math.min(430, Math.max(280, cursorAnchor.hostW - 32));
    const left = Math.max(12, Math.min(cursorAnchor.x, cursorAnchor.hostW - popupW - 12));
    const spaceBelow = cursorAnchor.hostH - (cursorAnchor.y + cursorAnchor.cellH);
    if (spaceBelow >= 245) {
      return { left, top: cursorAnchor.y + cursorAnchor.cellH + 6, width: popupW };
    }
    return { left, bottom: Math.max(12, cursorAnchor.hostH - cursorAnchor.y + 6), width: popupW };
  }, [cursorAnchor]);

  // Calculate inline AI card position right below the cursor line inside the terminal canvas
  const aiOverlayStyle = useMemo<React.CSSProperties>(() => {
    const anchor = aiCardAnchor || cursorAnchor;
    if (!anchor) return { left: 16, right: 16, bottom: 16 };
    const spaceBelow = anchor.hostH - (anchor.y + anchor.cellH);
    if (spaceBelow >= 210) {
      return { left: 16, right: 16, top: Math.max(12, anchor.y + anchor.cellH + 8) };
    }
    return { left: 16, right: 16, bottom: 14 };
  }, [aiCardAnchor, cursorAnchor]);

  const renderSuggestSourceIcon = (source: SuggestItem['source']) => {
    if (source === 'history') return <Clock className="w-3.5 h-3.5 text-[#9a9fa8] shrink-0" />;
    if (source === 'quick') return <Zap className="w-3.5 h-3.5 text-[#eab308] shrink-0" />;
    if (source === 'path') return <Folder className="w-3.5 h-3.5 text-[#dcb054] shrink-0" />;
    return <TerminalIcon className="w-3.5 h-3.5 text-[#60a5fa] shrink-0" />;
  };

  return (
    <section className="flex-1 flex flex-col min-w-0 min-h-0 relative" style={{ backgroundColor: bgColor }}>
      {/* Terminal Header Bar (Clean VS Code Dark Modern hairline styling) */}
      <div className="h-[34px] shrink-0 bg-[#141518] border-b border-[#26282e] flex items-center justify-between px-2.5 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5 text-xs text-[#eceef1] font-medium">
            <TerminalIcon className="w-3.5 h-3.5 text-[#3b82f6]" />
            <span className="truncate">{session ? `终端 · ${session.name}` : '终端'}</span>
          </div>

          {session?.connected && (
            <span className="hidden md:inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#1b1c20] border border-[#26282e] text-[11px] text-[#7a808c]">
              {nlDetected ? (
                <>
                  <Sparkles className="w-3 h-3 text-[#60a5fa]" />
                  <span className="text-[#93c5fd]">已识别自然语言 · 按 Enter 生成 AI 命令</span>
                </>
              ) : (
                <span>直接在此输入 Shell 命令或自然语言</span>
              )}
            </span>
          )}

          {aiThinking && (
            <span className="flex items-center gap-1.5 text-xs text-[#60a5fa]">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>AI 正在生成命令...</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0 text-xs">
          {session && (
            <>
              <button
                onClick={() => openSearchBar()}
                title="在终端中搜索并高亮 (Ctrl+Shift+F)"
                className={`w-7 h-6 rounded-md border flex items-center justify-center transition-colors ${
                  searchOpen
                    ? 'border-[#3b82f6]/50 bg-[#3b82f6]/12 text-[#eceef1]'
                    : 'border-[#26282e] bg-[#1b1c20] hover:bg-[#22242a] text-[#9a9fa8] hover:text-[#eceef1]'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => handleSaveTerminalOutput()}
                title="保存当前终端输出为日志文件"
                className="w-7 h-6 rounded-md border border-[#26282e] bg-[#1b1c20] hover:bg-[#22242a] text-[#9a9fa8] hover:text-[#eceef1] flex items-center justify-center transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          <button
            onClick={() => onToggleCmdTool(!cmdToolOpen, 'input')}
            title="打开悬浮命令工具（快捷输入 / 快捷命令管理）"
            className={`px-2 py-1 rounded-md border text-[11px] flex items-center gap-1.5 transition-colors ${
              cmdToolOpen
                ? 'border-[#3b82f6]/50 bg-[#3b82f6]/12 text-[#eceef1]'
                : 'border-[#26282e] bg-[#1b1c20] hover:bg-[#22242a] text-[#9a9fa8] hover:text-[#eceef1]'
            }`}
          >
            <Zap className="w-3 h-3 text-[#eab308]" />
            <span>命令工具</span>
          </button>
          {hasOpenFiles && (
            <button
              onClick={onToggleEditorVisible}
              className="px-2 py-1 rounded-md border border-[#26282e] bg-[#1b1c20] hover:bg-[#22242a] text-[11px] text-[#9a9fa8] hover:text-[#eceef1] transition-colors"
            >
              {editorVisible ? '隐藏编辑器' : '显示编辑器'}
            </button>
          )}
        </div>
      </div>

      {/* Floating Draggable Command Tool */}
      <CommandToolFloat
        open={cmdToolOpen}
        initialTab={cmdToolTab}
        quickCommands={quickCommands}
        cmdHistory={cmdHistory}
        onClose={() => onToggleCmdTool(false)}
        onSendBatch={(text) => {
          text
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean)
            .forEach((line) => sendRawCommand(line));
          onToast('已发送命令到当前终端', 'success');
          focusActiveTerminal();
        }}
        onRunQuickCommand={(qc) => {
          sendRawCommand(qc.cmd, `${qc.name}：${qc.desc}`);
          onToast(`已执行快捷命令：${qc.name}`, 'success');
          focusActiveTerminal();
        }}
        onFillCommand={(cmd) => fillIntoTerminal(cmd)}
        onSaveQuickCommands={onSaveQuickCommands}
        onToast={onToast}
      />

      {/* Unified xterm.js Canvas + Optional Background Image + Floating Search Bar + Context Menu + Inline AI */}
      <div className="flex-1 min-h-0 relative overflow-hidden" style={{ backgroundColor: bgColor }}>
        {/* Optional User Terminal Background Image + Dark Readability Veil */}
        {session && bgImage && (
          <div className="absolute inset-0 pointer-events-none z-0 overflow-hidden">
            <img
              src={bgImage}
              alt=""
              style={{ opacity: bgOpacity }}
              className="w-full h-full object-cover select-none"
            />
            <div className="absolute inset-0 opacity-35" style={{ backgroundColor: bgColor }} />
          </div>
        )}

        {/* Dedicated persistent xterm host (kept completely separate from welcome screen DOM!) */}
        <div
          key="xterm-host"
          ref={xtermHostRef}
          onClick={() => {
            setTermCtxMenu(null);
            if (inlineCompose) inlineInputRef.current?.focus();
            else focusActiveTerminal();
          }}
          onContextMenu={(e) => {
            if (!session) return;
            e.preventDefault();
            e.stopPropagation();
            const sel = terminalsRef.current.get(session.id)?.term.getSelection() || '';
            setTermCtxMenu({
              x: Math.min(window.innerWidth - 230, e.clientX),
              y: Math.min(window.innerHeight - 310, e.clientY),
              selectedText: sel
            });
          }}
          className={session ? 'relative z-10 w-full h-full' : 'hidden'}
        />

        {/* In-Tab Non-Blocking Connection Status UI (NEVER covers TitleBar or other tabs!) */}
        {session && session.status === 'connecting' && (() => {
          const timeoutSec = Math.max(1, session.connectTimeoutSec || 60);
          const elapsedSec = Math.max(0, Math.floor((statusNowTs - (session.connectStartedAt || statusNowTs)) / 1000));
          const pct = Math.min(100, Math.max(8, (elapsedSec / timeoutSec) * 100));
          const protoLabel =
            session.connectionType === 'serial'
              ? 'SERIAL'
              : session.connectionType === 'local'
                ? 'LOCAL'
                : (session.fileProtocol || 'sftp').toUpperCase();
          const targetLabel =
            session.connectionType === 'serial'
              ? `${session.serialConfig?.serialPort || session.host} @ ${session.serialConfig?.baudRate || session.port} bps`
              : session.connectionType === 'local'
                ? `${session.localConfig?.shell || '默认 Shell'} · ${session.localConfig?.cwd || session.cwd || '~'}`
                : `${session.username}@${session.host}:${session.port}`;
          return (
            <div
              data-testid="tab-connecting-card"
              className="absolute inset-0 z-20 flex items-center justify-center p-4 pointer-events-none"
            >
              <div className="pointer-events-auto w-full max-w-sm rounded-xl bg-[#1b1d23] border border-[#323642] shadow-[0_18px_50px_rgba(0,0,0,0.75)] p-5 space-y-4">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-lg bg-[#3b82f6]/15 border border-[#3b82f6]/40 flex items-center justify-center shrink-0">
                    <Loader2 className="w-4 h-4 text-[#60a5fa] animate-spin" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold text-[#eceef1] truncate">
                      正在连接 · {session.name}
                    </div>
                    <div className="text-[11px] font-mono text-[#9a9fa8] mt-0.5 truncate">{targetLabel}</div>
                    <div className="flex items-center gap-2 mt-1.5 text-[11px] text-[#7a808c]">
                      <span className="px-1.5 py-0.5 rounded bg-[#141518] border border-[#26282e] font-mono text-[10px] text-[#93c5fd]">
                        {protoLabel}
                      </span>
                      <span className="font-mono tabular-nums">
                        已耗时 {elapsedSec}s / 超时上限 {timeoutSec}s
                      </span>
                    </div>
                  </div>
                </div>

                <div className="h-1.5 w-full rounded-full bg-[#121317] overflow-hidden border border-[#26282e]">
                  <div
                    className="h-full bg-[#3b82f6] transition-all duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-[#7a808c]">后台连接中，可随时切换其他页签</span>
                  <button
                    type="button"
                    onClick={() => onStopConnect(session.id)}
                    className="px-3.5 py-1.5 rounded-lg border border-[#ef4444]/60 bg-[#ef4444]/15 hover:bg-[#ef4444]/25 text-[#fca5a5] hover:text-white text-xs font-medium transition-colors shrink-0"
                  >
                    停止连接
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {session && session.status === 'reconnecting' && (() => {
          const remainingSec = Math.max(
            0,
            Math.ceil(((session.reconnectDeadlineAt || statusNowTs) - statusNowTs) / 1000)
          );
          const attempt = session.reconnectAttempt || 1;
          return (
            <div
              data-testid="tab-reconnecting-bar"
              className="absolute top-2.5 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2.5 px-3 py-2 rounded-lg bg-[#1d1f27]/95 border border-[#f59e0b]/45 shadow-[0_10px_28px_rgba(0,0,0,0.65)] text-xs"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Loader2 className="w-3.5 h-3.5 text-[#f59e0b] animate-spin shrink-0" />
                <span className="text-[#fde68a] font-medium truncate">
                  连接已中断，正在后台自动重连（第 {attempt} 次 · 剩余 {remainingSec}s）
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onRetryReconnectNow(session.id)}
                  className="px-2.5 py-1 rounded-md border border-[#f59e0b]/45 bg-[#f59e0b]/15 hover:bg-[#f59e0b]/25 text-[#fde68a] hover:text-white text-[11px] font-medium flex items-center gap-1 transition-colors"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>立即重试</span>
                </button>
                <button
                  type="button"
                  onClick={() => onStopConnect(session.id)}
                  className="px-2.5 py-1 rounded-md border border-[#ef4444]/50 bg-[#ef4444]/15 hover:bg-[#ef4444]/25 text-[#fca5a5] hover:text-white text-[11px] font-medium transition-colors"
                >
                  停止重连
                </button>
              </div>
            </div>
          );
        })()}

        {session && session.status === 'stopped' && (
          <div
            data-testid="tab-stopped-bar"
            className="absolute top-2.5 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#1b1d24]/95 border border-[#ef4444]/40 shadow-[0_10px_28px_rgba(0,0,0,0.65)] text-xs"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2 h-2 rounded-full bg-[#ef4444] shrink-0" />
              <span className="text-[#fca5a5] font-medium shrink-0">连接已停止</span>
              {session.statusMessage && (
                <span className="text-[11px] text-[#9a9fa8] font-mono truncate" title={session.statusMessage}>
                  · {session.statusMessage}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => onRestartSession(session.id)}
                className="px-2.5 py-1 rounded-md bg-[#2ea043] hover:bg-[#3fb950] text-white text-[11px] font-medium flex items-center gap-1 transition-colors"
              >
                <RefreshCw className="w-3 h-3" />
                <span>按 R 重新连接</span>
              </button>
              <button
                type="button"
                onClick={() => onEditSessionConfig(session.id)}
                className="px-2.5 py-1 rounded-md border border-[#323642] bg-[#22252f] hover:bg-[#2a2e3a] text-[#d8dce3] hover:text-white text-[11px] transition-colors"
              >
                修改配置
              </button>
              <button
                type="button"
                onClick={() => handleSaveTerminalOutput(session.id)}
                className="px-2.5 py-1 rounded-md border border-[#323642] bg-[#22252f] hover:bg-[#2a2e3a] text-[#d8dce3] hover:text-white text-[11px] transition-colors"
              >
                保存输出 (S)
              </button>
              <button
                type="button"
                onClick={() => onCloseSession(session.id)}
                className="px-2.5 py-1 rounded-md border border-[#ef4444]/40 bg-[#ef4444]/12 hover:bg-[#ef4444]/25 text-[#fca5a5] hover:text-white text-[11px] transition-colors"
              >
                关闭页签 (Enter)
              </button>
            </div>
          </div>
        )}

        {/* Floating Top-Right Search Bar with Full-Window Match Highlight (Ctrl+Shift+F) */}
        {session && searchOpen && (
          <div className="absolute top-2.5 right-4 z-40 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#1b1d23] border border-[#2e313a] shadow-[0_10px_30px_rgba(0,0,0,0.75)] text-xs">
            <Search className="w-3.5 h-3.5 text-[#7a808c] shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  runSearch(searchQuery, e.shiftKey ? 'prev' : 'next', false);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  closeSearch();
                }
              }}
              placeholder="搜索终端输出..."
              className="w-44 sm:w-52 bg-transparent border-0 outline-none text-xs text-[#eceef1] placeholder:text-[#636873] font-mono"
            />
            {searchQuery && (
              <span
                className={`text-[11px] font-mono tabular-nums px-1 shrink-0 ${
                  searchMatchInfo.count > 0 ? 'text-[#fbbf24]' : 'text-[#f87171]'
                }`}
              >
                {searchMatchInfo.count > 0 ? `${searchMatchInfo.index + 1}/${searchMatchInfo.count}` : '0/0'}
              </span>
            )}
            <button
              onClick={() => setSearchCaseSensitive((v) => !v)}
              title="区分大小写"
              className={`px-1.5 py-0.5 rounded font-mono text-[11px] transition-colors ${
                searchCaseSensitive ? 'bg-[#3b82f6]/25 text-[#93c5fd]' : 'text-[#7a808c] hover:bg-[#22242a] hover:text-[#eceef1]'
              }`}
            >
              Aa
            </button>
            <button
              onClick={() => setSearchRegex((v) => !v)}
              title="正则表达式"
              className={`px-1.5 py-0.5 rounded font-mono text-[11px] transition-colors ${
                searchRegex ? 'bg-[#3b82f6]/25 text-[#93c5fd]' : 'text-[#7a808c] hover:bg-[#22242a] hover:text-[#eceef1]'
              }`}
            >
              .*
            </button>
            <div className="w-px h-3.5 bg-[#26282e]" />
            <button
              onClick={() => runSearch(searchQuery, 'prev', false)}
              title="上一个匹配 (Shift+Enter)"
              className="w-6 h-6 rounded hover:bg-[#22242a] text-[#9a9fa8] hover:text-[#eceef1] flex items-center justify-center"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <polyline points="18 15 12 9 6 15" />
              </svg>
            </button>
            <button
              onClick={() => runSearch(searchQuery, 'next', false)}
              title="下一个匹配 (Enter)"
              className="w-6 h-6 rounded hover:bg-[#22242a] text-[#9a9fa8] hover:text-[#eceef1] flex items-center justify-center"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>
            <button
              onClick={closeSearch}
              title="关闭搜索 (Esc)"
              className="w-6 h-6 rounded hover:bg-[#22242a] text-[#9a9fa8] hover:text-[#eceef1] flex items-center justify-center"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Terminal Right-Click Context Menu (Copy / Paste / Paste Selection / Find / Save / Clear / Background) */}
        {session && termCtxMenu && (
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ left: termCtxMenu.x, top: termCtxMenu.y }}
            className="fixed z-50 w-56 rounded-lg bg-[#18191d] border border-[#2e313a] shadow-[0_14px_40px_rgba(0,0,0,0.75)] py-1 text-xs text-[#eceef1]"
          >
            <button
              disabled={!termCtxMenu.selectedText}
              onClick={() => {
                setTermCtxMenu(null);
                handleCopySelection();
              }}
              className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-[#22242a] disabled:opacity-40 disabled:pointer-events-none"
            >
              <span className="flex items-center gap-2">
                <Copy className="w-3.5 h-3.5 text-[#9a9fa8]" />
                <span>复制</span>
              </span>
              <span className="text-[10px] font-mono text-[#636873]">Ctrl+C</span>
            </button>
            <button
              onClick={() => {
                setTermCtxMenu(null);
                handlePasteClipboard();
              }}
              className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-[#22242a]"
            >
              <span className="flex items-center gap-2">
                <svg className="w-3.5 h-3.5 text-[#9a9fa8]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="8" y="2" width="8" height="4" rx="1" />
                  <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
                </svg>
                <span>粘贴</span>
              </span>
              <span className="text-[10px] font-mono text-[#636873]">Ctrl+V</span>
            </button>
            <button
              disabled={!termCtxMenu.selectedText}
              onClick={() => {
                const txt = termCtxMenu.selectedText;
                setTermCtxMenu(null);
                pasteTextToTerminal(txt);
              }}
              className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-[#3b82f6]/25 text-[#93c5fd] disabled:opacity-40 disabled:pointer-events-none"
            >
              <span className="flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-[#60a5fa]" />
                <span>粘贴选中</span>
              </span>
            </button>

            <div className="my-1 border-t border-[#26282e]" />

            <button
              onClick={() => {
                const sel = termCtxMenu.selectedText;
                setTermCtxMenu(null);
                openSearchBar(sel || undefined);
              }}
              className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-[#22242a]"
            >
              <span className="flex items-center gap-2">
                <Search className="w-3.5 h-3.5 text-[#9a9fa8]" />
                <span>查找</span>
              </span>
              <span className="text-[10px] font-mono text-[#636873]">Ctrl+Shift+F</span>
            </button>
            <button
              onClick={() => {
                setTermCtxMenu(null);
                handleSaveTerminalOutput();
              }}
              className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[#22242a]"
            >
              <Download className="w-3.5 h-3.5 text-[#4ade80]" />
              <span>保存终端输出</span>
            </button>
            <button
              onClick={() => {
                setTermCtxMenu(null);
                handleClearTerminalBuffer();
              }}
              className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[#22242a]"
            >
              <Trash2 className="w-3.5 h-3.5 text-[#9a9fa8]" />
              <span>清空缓存</span>
            </button>

            <div className="my-1 border-t border-[#26282e]" />

            <button
              onClick={() => {
                setTermCtxMenu(null);
                onOpenAppearanceSettings();
              }}
              className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[#22242a]"
            >
              <Settings className="w-3.5 h-3.5 text-[#60a5fa]" />
              <span>终端背景颜色与主题</span>
            </button>
            <button
              onClick={() => {
                setTermCtxMenu(null);
                handlePickBackgroundImage();
              }}
              className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[#22242a]"
            >
              <svg className="w-3.5 h-3.5 text-[#9a9fa8]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <circle cx="8.5" cy="8.5" r="1.5" />
                <polyline points="21 15 16 10 5 21" />
              </svg>
              <span>设置背景图片</span>
            </button>
            {bgImage && (
              <>
                <div className="px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] text-[#7a808c]">
                  <span>背景亮度</span>
                  <div className="flex items-center gap-1">
                    {[
                      { label: '低', val: 0.14 },
                      { label: '中', val: 0.24 },
                      { label: '高', val: 0.4 }
                    ].map((opt) => (
                      <button
                        key={opt.label}
                        onClick={() => onUpdateTerminalAppearance({ backgroundOpacity: opt.val })}
                        className={`px-1.5 py-0.5 rounded text-[10px] ${
                          Math.abs(bgOpacity - opt.val) < 0.04
                            ? 'bg-[#3b82f6] text-white'
                            : 'bg-[#101114] text-[#9a9fa8] hover:text-[#eceef1]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  onClick={async () => {
                    setTermCtxMenu(null);
                    await onUpdateTerminalAppearance({ backgroundImage: '' });
                    onToastRef.current('已恢复默认纯黑背景');
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#ef4444]/15 text-[#f87171]"
                >
                  清除背景图片
                </button>
              </>
            )}
          </div>
        )}

        {!session && (
          <div
            key="welcome-screen"
            className="h-full flex flex-col items-center justify-center gap-4 text-center px-6"
          >
            <div className="w-12 h-12 rounded-xl bg-[#18191d] border border-[#26282e] flex items-center justify-center text-[#3b82f6] font-mono text-lg font-bold">
              &gt;_
            </div>
            <div className="space-y-1.5">
              <div className="text-sm font-semibold text-[#eceef1]">AITerminal</div>
              <div className="text-xs text-[#7a808c] max-w-md leading-relaxed">
                在终端同一处直接输入 Shell 命令或自然语言，配合左侧 SFTP / SCP / FTP 文件树、内置 VS Code 语法高亮编辑器与右侧实时服务器监控
              </div>
            </div>
            <button
              onClick={onOpenNewSsh}
              className="px-4 py-2 rounded-lg bg-[#3b82f6] hover:bg-[#2563eb] text-white text-xs font-medium transition-colors"
            >
              新建服务器连接
            </button>
          </div>
        )}

        {/* Seamless Cursor-Pinned Inline Chinese / Natural Language Input (zero-chrome, IME/TSF crash-safe) */}
        {session?.connected && inlineCompose && (
          <div
            style={{
              left: inlineCompose.x,
              top: Math.max(4, inlineCompose.y - 2),
              right: 14,
              minHeight: Math.max(20, inlineCompose.cellH + 4),
              backgroundColor: bgColor
            }}
            className="absolute z-30 flex items-center gap-2 pr-1"
          >
            <input
              ref={inlineInputRef}
              type="text"
              defaultValue={inlineCompose.initialText}
              onCompositionStart={() => {
                inlineComposingRef.current = true;
              }}
              onCompositionEnd={(e) => {
                inlineComposingRef.current = false;
                setInlinePreviewText((e.target as HTMLInputElement).value);
              }}
              onChange={(e) => {
                if (!inlineComposingRef.current) {
                  setInlinePreviewText(e.target.value);
                }
              }}
              onKeyDown={(e) => {
                if (inlineComposingRef.current || e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  requestAnimationFrame(() => handleSubmitInlineCompose());
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  requestAnimationFrame(() => {
                    setInlineCompose(null);
                    setInlinePreviewText('');
                    requestAnimationFrame(() => focusActiveTerminal());
                  });
                } else if (e.key === 'Backspace' && (e.currentTarget.value || '').length === 0) {
                  e.preventDefault();
                  requestAnimationFrame(() => {
                    setInlineCompose(null);
                    setInlinePreviewText('');
                    requestAnimationFrame(() => focusActiveTerminal());
                  });
                }
              }}
              spellCheck={false}
              className={`flex-1 min-w-0 bg-transparent border-0 outline-none font-mono text-[13px] leading-snug ${
                nlDetected ? 'text-[#60a5fa]' : 'text-[#e6edf3]'
              }`}
            />
            <span
              className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-sans border ${
                nlDetected
                  ? 'bg-[#3b82f6]/15 border-[#3b82f6]/40 text-[#93c5fd]'
                  : 'bg-[#1b1c20] border-[#26282e] text-[#9a9fa8]'
              }`}
            >
              {nlDetected ? 'AI · Enter 生成' : 'Shell · Enter 执行'}
            </span>
          </div>
        )}

        {/* Cursor-Anchored 4-Source Autocomplete Popup (Solid Opaque Card inside xterm.js!) */}
        {session?.connected && suggestOpen && suggestions.length > 0 && !aiCard && !aiThinking && (
          <div
            style={suggestPos}
            className="absolute z-40 rounded-lg bg-[#1b1d23] border border-[#323642] shadow-[0_14px_40px_rgba(0,0,0,0.82)] overflow-hidden"
          >
            <div ref={suggestListRef} className="max-h-52 overflow-y-auto py-1">
              {suggestions.map((item, idx) => {
                const active = idx === suggestIdx;
                return (
                  <div
                    key={`${item.source}-${item.cmd}-${idx}`}
                    data-sidx={idx}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      acceptSuggestion(idx);
                    }}
                    className={`px-3 py-1.5 flex items-center justify-between gap-2 cursor-pointer text-xs font-mono transition-colors ${
                      active ? 'bg-[#252832] text-[#eceef1] font-medium' : 'text-[#9a9fa8] hover:bg-[#20222a]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {renderSuggestSourceIcon(item.source)}
                      <span className="truncate">{item.label || item.cmd}</span>
                    </div>
                    {active && (
                      <span className="px-1.5 py-0.5 rounded bg-[#141518] border border-[#2e313a] text-[10px] text-[#9a9fa8] shrink-0 font-sans">
                        Tab
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="px-3 py-1.5 border-t border-[#26282e] bg-[#141518] text-[11px] truncate">
              {suggestIdx >= 0 ? (
                <span className="text-[#4ade80]">{suggestions[suggestIdx]?.desc || '暂无说明'}</span>
              ) : (
                <span className="text-[#9a9fa8]">按 ↑ / ↓ 进入选择后按 Tab 补齐；直接按 Tab 走终端原生补全</span>
              )}
            </div>
            <div className="px-3 py-1.5 border-t border-[#26282e] bg-[#121316] flex items-center justify-between text-[11px] text-[#7a808c]">
              <span>↑/↓ 选择 · Tab 补齐 · 直接 Tab 原生补全 · Esc 关闭</span>
              <button
                onMouseDown={(e) => {
                  e.preventDefault();
                  setSuggestOpen(false);
                  onToggleCmdTool(true, 'saved');
                }}
                title="管理快捷命令"
                className="hover:text-[#eceef1] transition-colors"
              >
                <Settings className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Cursor-Anchored Inline AI Thinking Card (100% Solid Opaque Background!) */}
        {session?.connected && aiThinking && (
          <div
            style={{ ...aiOverlayStyle, backgroundColor: aiCardBg }}
            className="absolute z-30 max-w-2xl rounded-lg border border-[#3b82f6]/70 shadow-[0_14px_40px_rgba(0,0,0,0.85)] px-3.5 py-2.5 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 min-w-0 text-xs">
              <Loader2 className="w-4 h-4 text-[#60a5fa] animate-spin shrink-0" />
              <div className="min-w-0">
                <div className="text-[#93c5fd] font-mono truncate">{aiThinkingPrompt}</div>
                <div className="text-[11px] text-[#9a9fa8] mt-0.5">
                  正在调用 {aiConfig.model} 分析当前终端上下文并生成命令...
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Cursor-Anchored Inline AI Confirmation Card (100% Solid Opaque Background!) */}
        {session?.connected && aiCard && !aiThinking && (
          <div
            style={{ ...aiOverlayStyle, backgroundColor: aiCardBg }}
            className="absolute z-30 max-w-3xl rounded-xl border border-[#383c4a] shadow-[0_18px_52px_rgba(0,0,0,0.88)] p-3.5 space-y-2.5"
          >
            {/* Natural language echo + Explanation + Risk Badge */}
            <div className="flex items-start justify-between gap-2 text-xs">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-1.5 font-mono text-[#60a5fa] truncate">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{aiCard.prompt}</span>
                </div>
                <div className="flex items-start gap-2 text-[#eceef1] leading-relaxed">
                  <span
                    className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${
                      aiCard.risk === 'danger' ? 'bg-[#ef4444]' : aiCard.risk === 'warning' ? 'bg-[#f59e0b]' : 'bg-[#3b82f6]'
                    }`}
                  />
                  <span>{aiCard.explanation}</span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {aiCard.command && (
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                      aiCard.risk === 'danger'
                        ? 'bg-[#ef4444]/15 text-[#f87171] border border-[#ef4444]/35'
                        : aiCard.risk === 'warning'
                          ? 'bg-[#f59e0b]/15 text-[#fbbf24]'
                          : 'bg-[#22c55e]/15 text-[#4ade80]'
                    }`}
                  >
                    {aiCard.risk === 'danger' ? '高危命令警告' : aiCard.risk === 'warning' ? '注意核对' : '安全命令'}
                  </span>
                )}
                <button
                  onClick={() => {
                    setAiCard(null);
                    focusActiveTerminal();
                  }}
                  className="w-6 h-6 rounded hover:bg-[#22242a] text-[#7a808c] hover:text-[#eceef1] flex items-center justify-center"
                  title="收起 (Esc)"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Command Approval Box */}
            {aiCard.command && (
              <div
                className={`rounded-lg border p-2.5 space-y-2 bg-[#101114] ${
                  aiCard.risk === 'danger' && aiConfig.highlightDanger
                    ? 'border-[#ef4444]/60'
                    : 'border-[#3b82f6]/55'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-[#9a9fa8]">是否同意执行以下命令并查看输出？</span>
                  {aiCard.status === 'pending' ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={handleExecuteAiCard}
                        className="px-2.5 py-1 rounded-md bg-[#3b82f6] hover:bg-[#2563eb] text-white text-xs font-medium flex items-center gap-1.5 transition-colors"
                      >
                        <span>执行</span>
                        <span className="text-[10px] font-mono px-1 py-0.5 rounded bg-white/15">Ctrl+↵</span>
                      </button>
                      <button
                        onClick={() => {
                          setEditCmdVal(aiCard.command);
                          setAiCard((c) => (c ? { ...c, editing: true } : null));
                        }}
                        className="px-2 py-1 rounded-md border border-[#2a2c34] bg-[#1b1c20] hover:bg-[#22242a] text-xs text-[#eceef1] flex items-center gap-1 transition-colors"
                      >
                        <span>修改</span>
                        <span className="text-[10px] font-mono px-1 py-0.5 rounded bg-white/10 text-[#9a9fa8]">Ctrl+E</span>
                      </button>
                      <button
                        onClick={() => {
                          setAiCard(null);
                          focusActiveTerminal();
                        }}
                        className="px-2 py-1 rounded-md border border-[#2a2c34] bg-[#1b1c20] hover:border-[#ef4444]/60 hover:text-[#f87171] text-xs text-[#eceef1] flex items-center gap-1 transition-colors"
                      >
                        <span>拒绝</span>
                        <span className="text-[10px] font-mono px-1 py-0.5 rounded bg-white/10 text-[#9a9fa8]">Ctrl+⌫</span>
                      </button>
                    </div>
                  ) : (
                    <span className="flex items-center gap-1 text-xs font-medium text-[#4ade80]">
                      <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                      <span>已发送到终端执行</span>
                    </span>
                  )}
                </div>

                {aiCard.editing ? (
                  <input
                    type="text"
                    autoFocus
                    value={editCmdVal}
                    onChange={(e) => setEditCmdVal(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleExecuteAiCard();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setAiCard((c) => (c ? { ...c, editing: false } : null));
                      }
                    }}
                    className="w-full font-mono text-xs px-3 py-2 rounded-md bg-[#16181d] border border-[#3b82f6] text-[#eceef1] outline-none"
                  />
                ) : (
                  <div className="font-mono text-xs px-3 py-2 rounded-md bg-[#16181d] border border-[#26282e] text-[#eceef1] overflow-x-auto whitespace-pre-wrap select-text">
                    {aiCard.command}
                  </div>
                )}
              </div>
            )}

            {/* Footer */}
            <div className="flex items-center justify-between text-[11px] text-[#7a808c]">
              <button
                onClick={async () => {
                  if (session) await window.aiterm.aiReset(session.id);
                  setAiCard(null);
                  onToast('已开启新的 AI 对话上下文');
                  focusActiveTerminal();
                }}
                className="px-2 py-0.5 rounded border border-[#2a2c34] hover:bg-[#22242a] text-[#9a9fa8] hover:text-[#eceef1] transition-colors"
              >
                开启新会话
              </button>
              <span className="font-mono tabular-nums">
                {aiCard.model} · {(aiCard.latencyMs / 1000).toFixed(2)}s
              </span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
});

TerminalPane.displayName = 'TerminalPane';
