/// <reference types="vite/client" />

declare module 'monaco-editor/esm/vs/editor/edcore.main.js' {
  export * from 'monaco-editor';
}
declare module 'monaco-editor/esm/vs/basic-languages/*' {}
declare module 'monaco-editor/esm/vs/language/*/monaco.contribution.js' {}

declare module 'lucide-react' {
  import type { ForwardRefExoticComponent, SVGProps, RefAttributes } from 'react';
  type LucideIcon = ForwardRefExoticComponent<SVGProps<SVGSVGElement> & { size?: string | number; strokeWidth?: string | number } & RefAttributes<SVGSVGElement>>;
  const icon: LucideIcon;
  export const Activity: LucideIcon;
  export const ArrowDownUp: LucideIcon;
  export const ChevronRight: LucideIcon;
  export const Clock: LucideIcon;
  export const Code2: LucideIcon;
  export const Copy: LucideIcon;
  export const Cpu: LucideIcon;
  export const Download: LucideIcon;
  export const Eye: LucideIcon;
  export const EyeOff: LucideIcon;
  export const FilePlus: LucideIcon;
  export const Folder: LucideIcon;
  export const FolderOpen: LucideIcon;
  export const FolderPlus: LucideIcon;
  export const FolderTree: LucideIcon;
  export const Globe: LucideIcon;
  export const HardDrive: LucideIcon;
  export const Heart: LucideIcon;
  export const Keyboard: LucideIcon;
  export const Link2: LucideIcon;
  export const List: LucideIcon;
  export const Loader2: LucideIcon;
  export const Maximize2: LucideIcon;
  export const MemoryStick: LucideIcon;
  export const Minimize2: LucideIcon;
  export const Minus: LucideIcon;
  export const Monitor: LucideIcon;
  export const MoreHorizontal: LucideIcon;
  export const Network: LucideIcon;
  export const PanelLeft: LucideIcon;
  export const Play: LucideIcon;
  export const Plus: LucideIcon;
  export const Redo2: LucideIcon;
  export const RefreshCw: LucideIcon;
  export const Save: LucideIcon;
  export const Search: LucideIcon;
  export const Server: LucideIcon;
  export const Settings: LucideIcon;
  export const Sparkles: LucideIcon;
  export const Square: LucideIcon;
  export const Terminal: LucideIcon;
  export const Trash2: LucideIcon;
  export const Undo2: LucideIcon;
  export const Upload: LucideIcon;
  export const WrapText: LucideIcon;
  export const X: LucideIcon;
  export const Zap: LucideIcon;
  export default icon;
}
