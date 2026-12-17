import type * as MonacoNS from 'monaco-editor';

let monacoPromise: Promise<typeof MonacoNS> | null = null;
let themeRegistered = false;

export const AITERM_DARK_PLUS_THEME = 'aiterm-dark-plus';

function registerDarkPlusThemeAndTokenizers(monaco: typeof MonacoNS): void {
  if (themeRegistered) return;
  themeRegistered = true;

  // VS Code Dark+ accurate color theme tuned to our neutral obsidian IDE stack
  monaco.editor.defineTheme(AITERM_DARK_PLUS_THEME, {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: '', foreground: 'd4d4d4', background: '111215' },
      { token: 'comment', foreground: '6a9955' },
      { token: 'comment.doc', foreground: '6a9955' },
      { token: 'keyword', foreground: '569cd6' },
      { token: 'keyword.control', foreground: 'c586c0' },
      { token: 'keyword.flow', foreground: 'c586c0' },
      { token: 'keyword.if', foreground: 'c586c0' },
      { token: 'keyword.else', foreground: 'c586c0' },
      { token: 'keyword.for', foreground: 'c586c0' },
      { token: 'keyword.while', foreground: 'c586c0' },
      { token: 'keyword.do', foreground: 'c586c0' },
      { token: 'keyword.return', foreground: 'c586c0' },
      { token: 'keyword.switch', foreground: 'c586c0' },
      { token: 'keyword.case', foreground: 'c586c0' },
      { token: 'keyword.break', foreground: 'c586c0' },
      { token: 'keyword.continue', foreground: 'c586c0' },
      { token: 'keyword.goto', foreground: 'c586c0' },
      { token: 'keyword.import', foreground: 'c586c0' },
      { token: 'keyword.from', foreground: 'c586c0' },
      { token: 'keyword.export', foreground: 'c586c0' },
      { token: 'keyword.try', foreground: 'c586c0' },
      { token: 'keyword.catch', foreground: 'c586c0' },
      { token: 'keyword.except', foreground: 'c586c0' },
      { token: 'keyword.finally', foreground: 'c586c0' },
      { token: 'keyword.throw', foreground: 'c586c0' },
      { token: 'keyword.raise', foreground: 'c586c0' },
      { token: 'keyword.await', foreground: 'c586c0' },
      { token: 'keyword.yield', foreground: 'c586c0' },
      { token: 'keyword.directive', foreground: 'c586c0' },
      { token: 'keyword.operator', foreground: 'd4d4d4' },
      { token: 'keyword.preprocessor', foreground: 'c586c0' },
      { token: 'directive', foreground: 'c586c0' },
      { token: 'metatag', foreground: 'c586c0' },
      { token: 'storage', foreground: '569cd6' },
      { token: 'storage.type', foreground: '569cd6' },
      { token: 'type', foreground: '4ec9b0' },
      { token: 'type.identifier', foreground: '4ec9b0' },
      { token: 'class', foreground: '4ec9b0' },
      { token: 'interface', foreground: '4ec9b0' },
      { token: 'entity.name.function', foreground: 'dcdcaa' },
      { token: 'function', foreground: 'dcdcaa' },
      { token: 'support.function', foreground: 'dcdcaa' },
      { token: 'variable', foreground: '9cdcfe' },
      { token: 'variable.predefined', foreground: '9cdcfe' },
      { token: 'variable.parameter', foreground: '9cdcfe' },
      { token: 'identifier', foreground: 'd4d4d4' },
      { token: 'string', foreground: 'ce9178' },
      { token: 'string.escape', foreground: 'd7ba7d' },
      { token: 'string.key.json', foreground: '9cdcfe' },
      { token: 'string.value.json', foreground: 'ce9178' },
      { token: 'number', foreground: 'b5cea8' },
      { token: 'number.hex', foreground: 'b5cea8' },
      { token: 'number.float', foreground: 'b5cea8' },
      { token: 'constant', foreground: '569cd6' },
      { token: 'constant.language', foreground: '569cd6' },
      { token: 'regexp', foreground: 'd16969' },
      { token: 'operator', foreground: 'd4d4d4' },
      { token: 'delimiter', foreground: 'd4d4d4' },
      { token: 'delimiter.bracket', foreground: 'ffd700' },
      { token: 'tag', foreground: '569cd6' },
      { token: 'attribute.name', foreground: '9cdcfe' },
      { token: 'attribute.value', foreground: 'ce9178' },
      { token: 'key', foreground: '9cdcfe' },
      { token: 'annotation', foreground: 'dcdcaa' },
      { token: 'invalid', foreground: 'f44747' }
    ],
    colors: {
      'editor.background': '#111215',
      'editor.foreground': '#d4d4d4',
      'editor.lineHighlightBackground': '#1a1c22',
      'editor.lineHighlightBorder': '#23262e',
      'editor.selectionBackground': '#264f78',
      'editor.inactiveSelectionBackground': '#264f7870',
      'editor.findMatchBackground': '#515c6a',
      'editor.findMatchHighlightBackground': '#ea5c0055',
      'editorCursor.foreground': '#aeafad',
      'editorLineNumber.foreground': '#555a66',
      'editorLineNumber.activeForeground': '#c6cbd4',
      'editorWhitespace.foreground': '#353944',
      'editorIndentGuide.background1': '#252830',
      'editorIndentGuide.activeBackground1': '#454a56',
      'editorBracketHighlight.foreground1': '#ffd700',
      'editorBracketHighlight.foreground2': '#da70d6',
      'editorBracketHighlight.foreground3': '#179fff',
      'editorBracketHighlight.foreground4': '#ffd700',
      'editorBracketHighlight.unexpectedBracket.foreground': '#f44747',
      'editorWidget.background': '#18191d',
      'editorWidget.border': '#2a2c34',
      'input.background': '#101114',
      'input.border': '#2a2c34',
      'minimap.background': '#111215',
      'scrollbarSlider.background': '#63687330',
      'scrollbarSlider.hoverBackground': '#63687355',
      'scrollbarSlider.activeBackground': '#63687380'
    }
  });

  // Enhanced VS Code Dark+ Shell / Bash Monarch tokenizer so control keywords are magenta (#c586c0),
  // function/local are blue (#569cd6), comments green (#6a9955), strings orange (#ce9178),
  // interpolated $1/$var inside quotes are sky-blue (#9cdcfe), and braces use bracket pair colors!
  const registerShell = () => {
    const hasShell = monaco.languages.getLanguages().some((l) => l.id === 'shell');
    if (!hasShell) {
      monaco.languages.register({
        id: 'shell',
        extensions: ['.sh', '.bash', '.zsh', '.ksh', '.ash'],
        aliases: ['Shell', 'Bash', 'sh']
      });
    }
    monaco.languages.setLanguageConfiguration('shell', {
      comments: { lineComment: '#' },
      brackets: [
        ['{', '}'],
        ['[', ']'],
        ['(', ')']
      ],
      autoClosingPairs: [
        { open: '{', close: '}' },
        { open: '[', close: ']' },
        { open: '(', close: ')' },
        { open: '"', close: '"' },
        { open: "'", close: "'" }
      ],
      surroundingPairs: [
        { open: '{', close: '}' },
        { open: '[', close: ']' },
        { open: '(', close: ')' },
        { open: '"', close: '"' },
        { open: "'", close: "'" }
      ]
    });
    monaco.languages.setMonarchTokensProvider('shell', {
      defaultToken: '',
      ignoreCase: false,
      tokenPostfix: '.shell',
      brackets: [
        { token: 'delimiter.bracket', open: '{', close: '}' },
        { token: 'delimiter.parenthesis', open: '(', close: ')' },
        { token: 'delimiter.square', open: '[', close: ']' }
      ],
      controlKeywords: [
        'if', 'then', 'elif', 'else', 'fi', 'for', 'in', 'do', 'done',
        'while', 'until', 'case', 'esac', 'select', 'return', 'break', 'continue', 'exit'
      ],
      declKeywords: [
        'function', 'local', 'export', 'readonly', 'declare', 'typeset', 'unset', 'alias', 'unalias', 'source'
      ],
      builtins: [
        'echo', 'printf', 'cd', 'pwd', 'test', 'read', 'shift', 'eval', 'exec', 'trap', 'set',
        'true', 'false', 'kill', 'killall', 'sleep', 'mkdir', 'rm', 'cp', 'mv', 'chmod', 'chown',
        'grep', 'egrep', 'fgrep', 'sed', 'awk', 'find', 'cat', 'ls', 'head', 'tail', 'sort', 'uniq',
        'wc', 'cut', 'tr', 'xargs', 'tee', 'touch', 'ln', 'tar', 'gzip', 'unzip', 'curl', 'wget',
        'systemctl', 'service', 'docker', 'git', 'make', 'cmake', 'sudo', 'su', 'env', 'which', 'date'
      ],
      tokenizer: {
        root: [
          { include: '@whitespace' },
          // Function definition: foo()
          [/([a-zA-Z_][\w-]*)(\s*)(\(\s*\))/, ['entity.name.function', '', 'delimiter.parenthesis']],
          // Positional & special variables: $1, $@, $?, $#, $$, $*, $!
          [/\$[0-9@?*#$!-]/, 'variable.predefined'],
          // Braced variable: ${VAR:-default}
          [/\$\{[^}]+\}/, 'variable'],
          // Named variable: $varName
          [/\$[a-zA-Z_][\w]*/, 'variable'],
          // Variable assignment: VAR=
          [/([a-zA-Z_][\w]*)(=)/, ['variable', 'operator']],
          // Double-quoted string with variable interpolation
          [/"/, 'string', '@dstring'],
          // Single-quoted literal string
          [/'[^']*'/, 'string'],
          // Backticks
          [/`[^`]*`/, 'string'],
          // Flags like -f, -z, --max-depth
          [/--?[a-zA-Z0-9_-]+/, 'variable.parameter'],
          // Brackets for bracket pair colorization
          [/[{}()\[\]]/, '@brackets'],
          // Numbers
          [/\b\d+(\.\d+)?\b/, 'number'],
          // Operators & redirections
          [/(&&|\|\||;;|<<|>>|2>&1|>&|[|&;<>!=])/, 'operator'],
          // Identifiers & keywords
          [
            /[a-zA-Z_][\w.-]*/,
            {
              cases: {
                '@controlKeywords': 'keyword.control',
                '@declKeywords': 'keyword',
                '@builtins': 'entity.name.function',
                '@default': 'identifier'
              }
            }
          ]
        ],
        whitespace: [
          [/[ \t\r\n]+/, 'white'],
          [/#.*$/, 'comment']
        ],
        dstring: [
          [/\\./, 'string.escape'],
          [/\$[0-9@?*#$!-]/, 'variable.predefined'],
          [/\$\{[^}]+\}/, 'variable'],
          [/\$[a-zA-Z_][\w]*/, 'variable'],
          [/[^\\"$]+/, 'string'],
          [/"/, 'string', '@pop']
        ]
      }
    });
  };

  registerShell();
}

function ensureMonacoCss(baseHref: string): void {
  const cssUrl = `${baseHref}/editor/editor.main.css`;
  const existing = document.querySelector(`link[data-monaco-css="true"]`) as HTMLLinkElement | null;
  if (existing) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = cssUrl;
  link.dataset.monacoCss = 'true';
  document.head.appendChild(link);
}

/**
 * Loads the complete offline VS Code Monaco Editor from ./monaco/vs/loader.js
 * Works 100% offline inside packaged Electron file:// asar bundles with all languages & Dark+ theme.
 */
export function loadMonaco(): Promise<typeof MonacoNS> {
  if ((window as any).monaco) {
    const m = (window as any).monaco as typeof MonacoNS;
    registerDarkPlusThemeAndTokenizers(m);
    return Promise.resolve(m);
  }
  if (monacoPromise) return monacoPromise;

  monacoPromise = new Promise((resolve, reject) => {
    const rawBaseHref = new URL('./monaco/vs', window.location.href).href;
    // In packaged Electron, dist/monaco is asarUnpacked -> app.asar.unpacked works reliably for BOTH DOM & Workers!
    const baseHref = rawBaseHref.replace(/\/app\.asar\//i, '/app.asar.unpacked/');

    ensureMonacoCss(baseHref);

    const initAmd = () => {
      const amdRequire = (window as any).require;
      if (!amdRequire || !amdRequire.config) {
        monacoPromise = null;
        reject(new Error('Monaco AMD loader 未加载'));
        return;
      }
      amdRequire.config({
        paths: { vs: baseHref }
      });
      (window as any).MonacoEnvironment = {
        getWorkerUrl: () => {
          const code = `
            self.MonacoEnvironment = { baseUrl: '${baseHref.replace(/\/vs$/, '')}/' };
            importScripts('${baseHref}/base/worker/workerMain.js');
          `;
          return URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
        }
      };
      amdRequire(
        ['vs/editor/editor.main'],
        () => {
          const monaco = (window as any).monaco as typeof MonacoNS;
          registerDarkPlusThemeAndTokenizers(monaco);
          resolve(monaco);
        },
        (err: any) => {
          monacoPromise = null;
          reject(err instanceof Error ? err : new Error(String(err || 'Monaco 核心加载失败')));
        }
      );
    };

    if ((window as any).require?.config) {
      initAmd();
      return;
    }

    const script = document.createElement('script');
    script.src = `${baseHref}/loader.js`;
    script.async = true;
    script.onload = initAmd;
    script.onerror = () => {
      monacoPromise = null;
      reject(new Error(`无法加载本地 Monaco 编辑器内核 (${baseHref}/loader.js)`));
    };
    document.head.appendChild(script);
  });

  return monacoPromise;
}

/**
 * Ensures the requested Monaco language tokenizer is eagerly loaded before switching model language.
 */
export async function ensureMonacoLanguage(monaco: typeof MonacoNS, langId: string): Promise<void> {
  if (!langId || langId === 'plaintext') return;
  const amdRequire = (window as any).require;
  if (langId === 'shell') {
    // Let Monaco's lazy shell contribution settle first, then override with our vivid Dark+ shell tokenizer!
    if (amdRequire) {
      await new Promise<void>((resolve) => {
        try {
          amdRequire(['vs/basic-languages/shell/shell'], () => resolve(), () => resolve());
        } catch {
          resolve();
        }
      });
    }
    themeRegistered = false;
    registerDarkPlusThemeAndTokenizers(monaco);
    return;
  }
  if (!amdRequire) return;
  const map: Record<string, string> = {
    c: 'vs/basic-languages/cpp/cpp',
    cpp: 'vs/basic-languages/cpp/cpp',
    python: 'vs/basic-languages/python/python',
    javascript: 'vs/basic-languages/javascript/javascript',
    typescript: 'vs/basic-languages/typescript/typescript',
    yaml: 'vs/basic-languages/yaml/yaml',
    markdown: 'vs/basic-languages/markdown/markdown',
    xml: 'vs/basic-languages/xml/xml',
    html: 'vs/basic-languages/html/html',
    css: 'vs/basic-languages/css/css',
    sql: 'vs/basic-languages/sql/sql',
    go: 'vs/basic-languages/go/go',
    rust: 'vs/basic-languages/rust/rust',
    java: 'vs/basic-languages/java/java',
    ini: 'vs/basic-languages/ini/ini',
    dockerfile: 'vs/basic-languages/dockerfile/dockerfile',
    lua: 'vs/basic-languages/lua/lua',
    perl: 'vs/basic-languages/perl/perl',
    php: 'vs/basic-languages/php/php',
    ruby: 'vs/basic-languages/ruby/ruby',
    powershell: 'vs/basic-languages/powershell/powershell',
    bat: 'vs/basic-languages/bat/bat'
  };
  const mod = map[langId];
  if (!mod) return;
  await new Promise<void>((resolve) => {
    try {
      amdRequire(
        [mod],
        (loaded: any) => {
          if (loaded?.language) {
            try {
              monaco.languages.setMonarchTokensProvider(langId, loaded.language);
            } catch {
              // ignore if already set
            }
          }
          if (loaded?.conf) {
            try {
              monaco.languages.setLanguageConfiguration(langId, loaded.conf);
            } catch {
              // ignore
            }
          }
          resolve();
        },
        () => resolve()
      );
    } catch {
      resolve();
    }
  });
}

export const EDITOR_LANGUAGE_OPTIONS = [
  'shell',
  'c',
  'cpp',
  'python',
  'javascript',
  'typescript',
  'json',
  'yaml',
  'ini',
  'xml',
  'html',
  'css',
  'markdown',
  'sql',
  'go',
  'rust',
  'java',
  'dockerfile',
  'lua',
  'plaintext'
];

export function detectMonacoLanguage(filename: string, content = ''): string {
  const base = (filename.split('/').pop() || filename).toLowerCase();

  // Exact filename matches
  if (base === 'dockerfile' || base.startsWith('dockerfile.')) return 'dockerfile';
  if (
    base === 'makefile' ||
    base === 'gnumakefile' ||
    base === 'cmakelists.txt' ||
    base.endsWith('.mk') ||
    base.endsWith('.cmake')
  ) {
    return 'shell';
  }
  if (
    base === '.bashrc' ||
    base === '.bash_profile' ||
    base === '.bash_logout' ||
    base === '.profile' ||
    base === '.zshrc' ||
    base === 'rc.local' ||
    base === 'inittab' ||
    base.includes('startshell')
  ) {
    return 'shell';
  }
  if (
    base === '.gitignore' ||
    base === '.gitmodules' ||
    base === '.gitattributes' ||
    base === '.env' ||
    base.startsWith('.env.') ||
    base === 'fstab' ||
    base === 'hosts'
  ) {
    return 'ini';
  }

  // Extension matches
  if (base.endsWith('.sh') || base.endsWith('.bash') || base.endsWith('.zsh') || base.endsWith('.ksh')) return 'shell';
  if (base.endsWith('.c') || base.endsWith('.h')) return 'c';
  if (base.endsWith('.cpp') || base.endsWith('.cc') || base.endsWith('.cxx') || base.endsWith('.hpp') || base.endsWith('.hh'))
    return 'cpp';
  if (base.endsWith('.py') || base.endsWith('.pyw')) return 'python';
  if (base.endsWith('.js') || base.endsWith('.mjs') || base.endsWith('.cjs') || base.endsWith('.jsx')) return 'javascript';
  if (base.endsWith('.ts') || base.endsWith('.tsx')) return 'typescript';
  if (base.endsWith('.json') || base.endsWith('.jsonc')) return 'json';
  if (base.endsWith('.yml') || base.endsWith('.yaml')) return 'yaml';
  if (base.endsWith('.md') || base.endsWith('.markdown')) return 'markdown';
  if (base.endsWith('.xml') || base.endsWith('.svg') || base.endsWith('.ui') || base.endsWith('.plist')) return 'xml';
  if (base.endsWith('.html') || base.endsWith('.htm')) return 'html';
  if (base.endsWith('.css') || base.endsWith('.scss') || base.endsWith('.less')) return 'css';
  if (base.endsWith('.sql')) return 'sql';
  if (base.endsWith('.go')) return 'go';
  if (base.endsWith('.rs')) return 'rust';
  if (base.endsWith('.java')) return 'java';
  if (base.endsWith('.lua')) return 'lua';
  if (base.endsWith('.pl') || base.endsWith('.pm')) return 'perl';
  if (base.endsWith('.php')) return 'php';
  if (base.endsWith('.rb')) return 'ruby';
  if (base.endsWith('.ps1')) return 'powershell';
  if (base.endsWith('.bat') || base.endsWith('.cmd')) return 'bat';
  if (
    base.endsWith('.ini') ||
    base.endsWith('.conf') ||
    base.endsWith('.cfg') ||
    base.endsWith('.cnf') ||
    base.endsWith('.service') ||
    base.endsWith('.socket') ||
    base.endsWith('.timer') ||
    base.endsWith('.properties') ||
    base.endsWith('.toml')
  ) {
    return 'ini';
  }

  // Content & Shebang detection for extensionless Linux scripts/configs (e.g. StartShell, /etc/init.d/*)
  if (content) {
    const head = content.slice(0, 600);
    const firstLine = head.split(/\r?\n/, 1)[0]?.trim() || '';
    if (/^#!.*\b(bash|sh|ash|dash|zsh|ksh)\b/i.test(firstLine)) return 'shell';
    if (/^#!.*\bpython/i.test(firstLine)) return 'python';
    if (/^#!.*\bnode\b/i.test(firstLine)) return 'javascript';
    if (/^#!.*\bperl\b/i.test(firstLine)) return 'perl';
    if (/^#!.*\blua\b/i.test(firstLine)) return 'lua';
    if (/^<\?xml\b/i.test(firstLine)) return 'xml';
    if (/^<!doctype\s+html/i.test(firstLine) || /^<html\b/i.test(firstLine)) return 'html';
    if (/^\s*[\[{]/.test(head) && /"\w+"\s*:/.test(head)) return 'json';
    // Shell heuristics for extensionless scripts without shebang
    if (/\b(function\s+\w+\s*\(\)|if\s+\[\s+|\bfor\s+\w+\s+in\s+|\bfi\b|\bdone\b|\becho\s+")/.test(head)) {
      return 'shell';
    }
    if (/^#include\s+[<"]/.test(head)) return 'c';
    if (/^\[[a-zA-Z0-9_.-]+\]\s*$/m.test(head) && /^[a-zA-Z0-9_.-]+\s*=/m.test(head)) return 'ini';
  }

  return 'plaintext';
}
