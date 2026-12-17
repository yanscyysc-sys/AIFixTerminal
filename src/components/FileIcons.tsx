import React from 'react';

interface Props {
  name: string;
  type: 'dir' | 'file';
  open?: boolean;
  size?: number;
}

/**
 * VS Code Material Icon Theme-inspired crisp inline SVG icons for folders & files.
 */
export const FileIcon: React.FC<Props> = ({ name, type, open = false, size = 16 }) => {
  const lower = name.toLowerCase();

  if (type === 'dir') {
    // 1. lib / libs / third-lib -> Folder with colorful library books
    if (lower === 'lib' || lower === 'libs' || lower === 'lib32' || lower === 'third-lib' || lower === 'library') {
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0">
          <path
            d={
              open
                ? 'M2 6a2 2 0 0 1 2-2h5.2l1.8 2H20a2 2 0 0 1 2 2v1H3.6L2 18V6Z'
                : 'M2 6a2 2 0 0 1 2-2h5.2l1.8 2H20a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6Z'
            }
            fill="#b88450"
          />
          {open && <path d="M3.4 9.5H22l-1.8 9.2a1.8 1.8 0 0 1-1.8 1.3H3.5a1.5 1.5 0 0 1-1.5-1.8l1.4-8.7Z" fill="#c99560" />}
          <rect x="10.5" y="10.5" width="2.6" height="9.5" rx="0.6" fill="#42a5f5" />
          <rect x="13.8" y="9.2" width="2.6" height="10.8" rx="0.6" fill="#66bb6a" />
          <rect x="17.1" y="10.8" width="2.6" height="9.2" rx="0.6" fill="#ab47bc" />
          <rect x="10.5" y="12.2" width="2.6" height="1.2" fill="#bbdefb" />
          <rect x="13.8" y="11" width="2.6" height="1.2" fill="#c8e6c9" />
          <rect x="17.1" y="12.5" width="2.6" height="1.2" fill="#e1bee7" />
        </svg>
      );
    }

    // 2. tmp / temp / cache -> Teal folder with clock badge
    if (lower === 'tmp' || lower === 'temp' || lower === 'cache' || lower === '.cache') {
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0">
          <path
            d="M2 6a2 2 0 0 1 2-2h5.2l1.8 2H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6Z"
            fill={open ? '#4db6ac' : '#3d8f88'}
          />
          <circle cx="16.5" cy="15.5" r="5.3" fill="#141518" stroke="#4db6ac" strokeWidth="1.6" />
          <path d="M16.5 12.6v3.1l2.2 1.2" stroke="#80cbc4" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    }

    // 3. config / etc / conf / .config -> Sky-blue folder with gear
    if (lower === 'config' || lower === 'conf' || lower === 'etc' || lower === '.config' || lower === 'settings') {
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0">
          <path
            d="M2 6a2 2 0 0 1 2-2h5.2l1.8 2H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6Z"
            fill={open ? '#4fc3f7' : '#3a9fd1'}
          />
          <circle cx="16.5" cy="15.5" r="4.6" fill="#141518" />
          <circle cx="16.5" cy="15.5" r="2.2" stroke="#81d4fa" strokeWidth="1.8" />
          <path d="M16.5 11.4v1.4M16.5 18.2v1.4M12.4 15.5h1.4M19.2 15.5h1.4" stroke="#81d4fa" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    }

    // 4. scripts / bin / sbin -> Slate folder with terminal badge
    if (lower === 'scripts' || lower === 'script' || lower === 'bin') {
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0">
          <path
            d="M2 6a2 2 0 0 1 2-2h5.2l1.8 2H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6Z"
            fill={open ? '#78909c' : '#607d8b'}
          />
          <rect x="10.8" y="10.5" width="10.4" height="8.8" rx="1.6" fill="#141518" stroke="#90a4ae" strokeWidth="1.3" />
          <path d="M13 13.5l2 1.7-2 1.7M16.3 16.9h2.6" stroke="#b0bec5" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    }

    // 5. tools / build -> Amber-gold folder with wrench badge
    if (lower === 'tools' || lower === 'tool' || lower === 'build' || lower === 'cmake') {
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0">
          <path
            d="M2 6a2 2 0 0 1 2-2h5.2l1.8 2H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6Z"
            fill={open ? '#d4a64a' : '#c0933c'}
          />
          <circle cx="16.5" cy="15.5" r="4.8" fill="#141518" />
          <path d="M14.3 17.7l4.4-4.4M14.2 13.3l4.6 4.6" stroke="#ffd54f" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
    }

    // 6. include / headers -> Cool blue-slate folder
    if (lower === 'include' || lower === 'inc' || lower === 'headers') {
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0">
          <path
            d="M2 6a2 2 0 0 1 2-2h5.2l1.8 2H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6Z"
            fill={open ? '#9575cd' : '#7e57c2'}
          />
          <rect x="11" y="11" width="9.5" height="8" rx="1.5" fill="#141518" />
          <text x="15.7" y="17.2" textAnchor="middle" fill="#d1c4e9" fontSize="8" fontWeight="700" fontFamily="monospace">
            h
          </text>
        </svg>
      );
    }

    // 7. Default warm golden-yellow Material folder (matches user screenshot!)
    if (open) {
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0">
          <path d="M2 6.2A2.2 2.2 0 0 1 4.2 4h5.1l1.9 2.2H19a2 2 0 0 1 2 2V10H3.6L2 18.2V6.2Z" fill="#c99a3e" />
          <path d="M3.4 9.5H22l-1.9 9a2 2 0 0 1-1.95 1.5H3.5A1.5 1.5 0 0 1 2 18.2l1.4-8.7Z" fill="#e6b856" />
        </svg>
      );
    }
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0">
        <path
          d="M2 6.2A2.2 2.2 0 0 1 4.2 4h5.1l1.9 2.2H19.8A2.2 2.2 0 0 1 22 8.4v9.4a2.2 2.2 0 0 1-2.2 2.2H4.2A2.2 2.2 0 0 1 2 17.8V6.2Z"
          fill="#dcb054"
        />
        <path d="M2 8.4h20v1H2v-1Z" fill="#c79b3e" fillOpacity="0.45" />
      </svg>
    );
  }

  // ===== FILE ICONS =====

  // Git files (.gitkeep, .gitignore, .gitmodules, .gitattributes) -> Red Git diamond
  if (lower.startsWith('.git')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0">
        <rect x="4.5" y="4.5" width="15" height="15" rx="2.4" transform="rotate(45 12 12)" fill="#e44c30" />
        <circle cx="12" cy="8.5" r="1.4" fill="#fff" />
        <circle cx="12" cy="15.5" r="1.4" fill="#fff" />
        <circle cx="15.4" cy="12" r="1.4" fill="#fff" />
        <path d="M12 9.8v4.4M12.8 9.4l2 2" stroke="#fff" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }

  // Shell scripts (.sh, .bash, .zsh, StartShell, .bashrc, .profile) -> Terminal >_ icon
  if (
    lower.endsWith('.sh') ||
    lower.endsWith('.bash') ||
    lower.endsWith('.zsh') ||
    lower.includes('startshell') ||
    lower === '.bashrc' ||
    lower === '.bash_logout' ||
    lower === '.profile'
  ) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0">
        <rect x="2.5" y="4" width="19" height="16" rx="2.2" fill="#1e2228" stroke="#b5a356" strokeWidth="1.5" />
        <path d="M6.8 9.5L10.5 12l-3.7 2.5M12.3 15.2h4.8" stroke="#d4c068" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // C source (.c)
  if (lower.endsWith('.c')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0">
        <path
          d="M17.2 8.2a6.4 6.4 0 1 0 0 7.6"
          stroke="#42a5f5"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // C/C++ headers (.h, .hpp, .hh)
  if (lower.endsWith('.h') || lower.endsWith('.hpp') || lower.endsWith('.hh')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0">
        <path
          d="M7.5 4.5v15M7.5 12.2c1.2-1.8 3.2-2.4 5.2-1.8 1.6.5 2.5 1.8 2.5 3.8v5.3"
          stroke="#ab7df6"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  // C++ (.cpp, .cc, .cxx)
  if (lower.endsWith('.cpp') || lower.endsWith('.cc') || lower.endsWith('.cxx')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0">
        <path d="M13 8.2a5.5 5.5 0 1 0 0 7.6" stroke="#38bdf8" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M15.5 12h4M17.5 10v4" stroke="#60a5fa" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }

  // Python (.py)
  if (lower.endsWith('.py') || lower.endsWith('.pyw')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0">
        <path d="M12 3.5c-3.5 0-4.2 1.5-4.2 3.4v2h4.4v1H6.5C4.5 9.9 3.5 11.4 3.5 13.8c0 2.3 1 3.7 2.8 3.7h1.5v-2.2c0-2 1.4-3.3 3.4-3.3h4.2c1.4 0 2.3-1 2.3-2.5V6.8c0-1.9-1.5-3.3-5.7-3.3Z" fill="#4b8bbe" />
        <path d="M12 20.5c3.5 0 4.2-1.5 4.2-3.4v-2h-4.4v-1h5.7c2 0 3-1.5 3-3.9 0-2.3-1-3.7-2.8-3.7h-1.5v2.2c0 2-1.4 3.3-3.4 3.3H8.6c-1.4 0-2.3 1-2.3 2.5v2.7c0 1.9 1.5 3.3 5.7 3.3Z" fill="#ffd43b" />
        <circle cx="10" cy="6.4" r="0.9" fill="#141518" />
        <circle cx="14" cy="17.6" r="0.9" fill="#141518" />
      </svg>
    );
  }

  // JSON (.json)
  if (lower.endsWith('.json') || lower.endsWith('.jsonc')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0">
        <path
          d="M8.5 5C6.8 5 6 6 6 7.8v2.1c0 1.1-.6 1.8-1.8 2.1 1.2.3 1.8 1 1.8 2.1v2.1C6 18 6.8 19 8.5 19M15.5 5c1.7 0 2.5 1 2.5 2.8v2.1c0 1.1.6 1.8 1.8 2.1-1.2.3-1.8 1-1.8 2.1v2.1c0 1.8-.8 2.8-2.5 2.8"
          stroke="#f5c542"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // Markdown (.md)
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0">
        <rect x="2.5" y="5" width="19" height="14" rx="2" fill="#1b1c20" stroke="#7ea7c9" strokeWidth="1.5" />
        <path d="M5.8 15V9.2l2.6 3.2 2.6-3.2V15M16 9.4v5.2m0 0l-2-2m2 2l2-2" stroke="#8dc2ec" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // JS / TS
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs') || lower.endsWith('.jsx')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0">
        <rect x="3" y="3" width="18" height="18" rx="2.5" fill="#f0db4f" />
        <text x="12.5" y="16.8" textAnchor="middle" fill="#141518" fontSize="10" fontWeight="800" fontFamily="sans-serif">
          JS
        </text>
      </svg>
    );
  }
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0">
        <rect x="3" y="3" width="18" height="18" rx="2.5" fill="#3178c6" />
        <text x="12" y="16.8" textAnchor="middle" fill="#ffffff" fontSize="10" fontWeight="800" fontFamily="sans-serif">
          TS
        </text>
      </svg>
    );
  }

  // YAML / YML / TOML / INI / CONF / CFG / SERVICE
  if (lower.endsWith('.yml') || lower.endsWith('.yaml')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0">
        <path d="M6 5l6 7v7M18 5l-6 7" stroke="#f06292" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (
    lower.endsWith('.conf') ||
    lower.endsWith('.ini') ||
    lower.endsWith('.cfg') ||
    lower.endsWith('.toml') ||
    lower.endsWith('.service') ||
    lower.endsWith('.env') ||
    lower.startsWith('.env.')
  ) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0">
        <circle cx="12" cy="12" r="3.4" stroke="#90a4ae" strokeWidth="2" />
        <path
          d="M12 3.5v2.4M12 18.1v2.4M3.5 12h2.4M18.1 12h2.4M6 6l1.7 1.7M16.3 16.3L18 18M18 6l-1.7 1.7M7.7 16.3L6 18"
          stroke="#90a4ae"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // Archives (.tar, .gz, .zip, .tgz, .bz2, .xz, .ipk, .deb, .rpm)
  if (/\.(tar|gz|tgz|zip|bz2|xz|7z|rar|ipk|deb|rpm)$/.test(lower)) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0">
        <rect x="4" y="4" width="16" height="16" rx="2.2" fill="#2c241b" stroke="#d99043" strokeWidth="1.6" />
        <path d="M12 4v16M10 8h4M10 12h4M10 16h4" stroke="#eab066" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }

  // XML / HTML
  if (lower.endsWith('.xml') || lower.endsWith('.html') || lower.endsWith('.htm') || lower.endsWith('.svg')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0">
        <path d="M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5M13.2 6.5l-2.4 11" stroke="#e57350" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // Logs & Text (.txt, .log)
  if (lower.endsWith('.txt') || lower.endsWith('.log') || lower === 'cmakelists.txt' || lower === 'makefile') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0">
        <path d="M6 3.5h8.2L18.5 8v12.5H6V3.5Z" fill="#23262e" stroke="#8e97a8" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M14 3.5V8h4.5M8.8 11.5h6.4M8.8 14.5h6.4M8.8 17.5h4.2" stroke="#9aa3b4" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }

  // Default crisp document icon
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0">
      <path d="M6 3.5h8.2L18.5 8v12.5H6V3.5Z" fill="#1b1d23" stroke="#7c8494" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M14 3.5V8h4.5" stroke="#7c8494" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
};
