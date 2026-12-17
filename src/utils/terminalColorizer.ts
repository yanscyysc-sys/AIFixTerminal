const RESET = '\x1b[0m';
const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const BOLD_GREEN = '\x1b[1;32m';
const BOLD_BLUE = '\x1b[1;34m';
const BOLD_YELLOW = '\x1b[1;33m';
const BOLD_CYAN = '\x1b[1;36m';
const BOLD_RED = '\x1b[1;31m';
const BOLD_MAGENTA = '\x1b[1;35m';
const CYAN = '\x1b[36m';
const YELLOW = '\x1b[33m';
const GRAY = '\x1b[90m';
const UNDERLINE_CYAN = '\x1b[4;36m';

// Matches indented `git status` entries even when git wrapped them in ANSI green/red
// e.g. "\t\x1b[32mdeleted:    config/foo.conf\x1b[m" or "        deleted:    foo.txt"
// eslint-disable-next-line no-control-regex
const GIT_STATUS_LINE_RE = /^([ \t]+)(\x1b\[[0-9;]*m)?(both deleted:|deleted by us:|deleted by them:|deleted:|both modified:|both added:|modified:|new file:|renamed:|copied:|typechange:)([ \t]+)(.+?)(\x1b\[[0-9;]*m)?$/;

function normalizeGitStatusLine(line: string): string | null {
  const m = line.match(GIT_STATUS_LINE_RE);
  if (!m) return null;
  const [, indent, leadingAnsi = '', label, space, rest] = m;
  // Strip any trailing reset inside rest so we re-wrap cleanly
  // eslint-disable-next-line no-control-regex
  const cleanRest = rest.replace(/\x1b\[[0-9;]*m/g, '');
  const lower = label.toLowerCase();

  let color = GREEN;
  if (lower.includes('deleted')) {
    // Always display deleted files in vivid red (even when staged under "Changes to be committed")
    color = lower.startsWith('both') ? BOLD_RED : RED;
  } else if (lower === 'both modified:' || lower === 'both added:') {
    color = BOLD_RED;
  } else if (lower === 'modified:' || lower === 'typechange:') {
    // Keep unstaged red if git explicitly sent red (31); otherwise highlight modified in clear yellow/amber
    color = /\x1b\[(?:0;|1;)?31m/.test(leadingAnsi) ? RED : YELLOW;
  } else if (lower === 'new file:') {
    color = GREEN;
  } else if (lower === 'renamed:' || lower === 'copied:') {
    color = CYAN;
  }

  return `${indent}${color}${label}${space}${cleanRest}${RESET}`;
}

/**
 * Safely enhances plain (uncolored) terminal output with rich semantic ANSI colors
 * and normalizes git status semantic colors (e.g. `deleted:` in red),
 * while leaving interactive TUI apps (vim/top/htop) and single-keystroke echo untouched.
 */
export function enhancePlainTerminalOutput(data: string, isAlternateBuffer: boolean): string {
  if (!data || isAlternateBuffer) return data;
  // Never interfere with single-character typing echo or tiny control chunks
  if (data.length <= 2) return data;
  // Never touch CSI cursor/screen control sequences (TUI apps, progress bars)
  // eslint-disable-next-line no-control-regex
  if (/\x1b\[[0-9;?]*[A-HJKSTf]/.test(data)) {
    return data;
  }

  // If remote server already sent ANSI color codes, ONLY normalize git status lines (e.g. green `deleted:` -> red)
  // eslint-disable-next-line no-control-regex
  if (/\x1b\[[0-9;]*m/.test(data)) {
    if (/(?:deleted|modified|new file|renamed|copied|typechange):/i.test(data)) {
      return data.replace(/([^\r\n]+)/g, (line) => normalizeGitStatusLine(line) ?? line);
    }
    return data;
  }

  // Process line-by-line preserving exact \r\n / \n separators
  return data.replace(/([^\r\n]+)/g, (line) => {
    const gitNormalized = normalizeGitStatusLine(line);
    if (gitNormalized !== null) return gitNormalized;
    return colorizeLine(line);
  });
}

function colorizeLine(line: string): string {
  if (!line || line.length < 3) return line;

  // 1. Plain shell prompt: user@host:path# (or $) + optional command after it
  const promptMatch = line.match(
    /^([a-zA-Z0-9_.-]+@[a-zA-Z0-9_.-]+)(:)([/~][^\s#$>]*|[^\s#$>]*)([#$>])(\s*)(.*)$/
  );
  if (promptMatch) {
    const [, userHost, colon, dirPath, sigil, space, rest] = promptMatch;
    const sigilColor = sigil === '#' ? BOLD_YELLOW : BOLD_CYAN;
    const coloredRest = rest ? colorizeInlineCommand(rest) : '';
    return `${BOLD_GREEN}${userHost}${RESET}${GRAY}${colon}${RESET}${BOLD_BLUE}${dirPath}${RESET}${sigilColor}${sigil}${RESET}${space}${coloredRest}`;
  }

  // Bracketed prompt: [root@host dir]#
  const bracketPrompt = line.match(/^(\[)([a-zA-Z0-9_.-]+@[a-zA-Z0-9_.-]+)(\s+)([^\]]+)(\])([#$>])(\s*)(.*)$/);
  if (bracketPrompt) {
    const [, lb, userHost, sp1, dirPath, rb, sigil, sp2, rest] = bracketPrompt;
    const sigilColor = sigil === '#' ? BOLD_YELLOW : BOLD_CYAN;
    const coloredRest = rest ? colorizeInlineCommand(rest) : '';
    return `${GRAY}${lb}${RESET}${BOLD_GREEN}${userHost}${RESET}${sp1}${BOLD_BLUE}${dirPath}${RESET}${GRAY}${rb}${RESET}${sigilColor}${sigil}${RESET}${sp2}${coloredRest}`;
  }

  // 2. Plain `ls -l` / `ls -la` output lines
  const lsMatch = line.match(
    /^([ldrwxstSTbcps-]{10}\S*)(\s+\d+\s+)(\S+\s+\S+)(\s+\d+\s+)([A-Za-z]{3}\s+\d+\s+[\d:]+|\d{4}-\d{2}-\d{2}\s+[\d:.]+(?:\s+[+-]\d{4})?)(\s+)(.+)$/
  );
  if (lsMatch) {
    const [, perm, links, ownerGroup, sizePart, datePart, sp, namePart] = lsMatch;
    const typeChar = perm[0];
    let coloredName = namePart;

    if (typeChar === 'd') {
      coloredName = `${BOLD_BLUE}${namePart}${RESET}`;
    } else if (typeChar === 'l' && namePart.includes(' -> ')) {
      const idx = namePart.indexOf(' -> ');
      const src = namePart.slice(0, idx);
      const dst = namePart.slice(idx + 4);
      coloredName = `${BOLD_MAGENTA}${src}${RESET} ${GRAY}->${RESET} ${CYAN}${dst}${RESET}`;
    } else if (/\.(tar|gz|tgz|zip|bz2|xz|7z|rar|ipk|deb|rpm)$/i.test(namePart)) {
      coloredName = `${BOLD_RED}${namePart}${RESET}`;
    } else if (perm.includes('x')) {
      coloredName = `${BOLD_GREEN}${namePart}${RESET}`;
    } else if (/\.(sh|bash|py|pl|lua)$/i.test(namePart)) {
      coloredName = `${YELLOW}${namePart}${RESET}`;
    } else if (/\.(json|ya?ml|conf|ini|cfg|xml|service)$/i.test(namePart)) {
      coloredName = `${CYAN}${namePart}${RESET}`;
    }

    const permColor = typeChar === 'd' ? CYAN : typeChar === 'l' ? BOLD_MAGENTA : GRAY;
    return `${permColor}${perm}${RESET}${GRAY}${links}${RESET}${YELLOW}${ownerGroup}${RESET}${CYAN}${sizePart}${RESET}${GRAY}${datePart}${RESET}${sp}${coloredName}`;
  }

  // 3. General log / error / URL / IP highlights on plain server output
  let out = line;

  // URLs
  out = out.replace(/(https?:\/\/[^\s"'<>]+)/g, `${UNDERLINE_CYAN}$1${RESET}`);

  // Status / Error keywords
  out = out.replace(
    /(\[\s*OK\s*\]|\bSUCCESS\b|\bPASSED\b|active \(running\))/g,
    `${BOLD_GREEN}$1${RESET}`
  );
  out = out.replace(
    /(\[\s*WARN(?:ING)?\s*\]|\bWARNING\b|\bDEPRECATED\b)/g,
    `${BOLD_YELLOW}$1${RESET}`
  );
  out = out.replace(
    /(\[\s*ERR(?:OR)?\s*\]|\bERROR\b|\bFAILED\b|\bFATAL\b|No such file or directory|Permission denied|command not found|not found)/gi,
    `${BOLD_RED}$1${RESET}`
  );

  // IPv4 addresses (skip if already inside an ANSI sequence)
  out = out.replace(/(?<!\x1b\[[0-9;]*)(\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b)/g, `${CYAN}$1${RESET}`);

  return out;
}

function colorizeInlineCommand(cmd: string): string {
  // Highlight command flags (--flag / -f) and quoted strings gently
  return cmd
    .replace(/("[^"]*"|'[^']*')/g, `${YELLOW}$1${RESET}`)
    .replace(/(^|\s)(--?[a-zA-Z0-9_-]+)/g, `$1${CYAN}$2${RESET}`);
}
