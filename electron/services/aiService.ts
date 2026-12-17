import { AiConfig, normalizeBaseUrl } from './store';

export interface AiCommandPlan {
  explanation: string;
  command: string;
  risk: 'safe' | 'warning' | 'danger';
  latencyMs: number;
  model: string;
}

interface ChatMsg {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

const DANGER_PATTERNS = [
  /\brm\s+(-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r|-rf|-fr|--no-preserve-root)/i,
  /\bmkfs(\.\w+)?\b/i,
  /\bdd\s+if=/i,
  /\b(reboot|shutdown|poweroff|halt|init\s+0|init\s+6)\b/i,
  /\bchmod\s+(-R\s+)?777\s+\//i,
  /\bkill\s+-9\s+1\b/i,
  />\s*\/dev\/sd[a-z]/i
];

const WARNING_PATTERNS = [
  /\brm\s+/i,
  /\bkill\b/i,
  /\bsystemctl\s+(stop|restart|disable)\b/i,
  /\bdocker\s+(rm|rmi|stop|prune)\b/i,
  /\bchmod\b/i,
  /\bchown\b/i,
  /\bdrop\s+(table|database)\b/i
];

export function evaluateCommandRisk(cmd: string): 'safe' | 'warning' | 'danger' {
  if (DANGER_PATTERNS.some((re) => re.test(cmd))) return 'danger';
  if (WARNING_PATTERNS.some((re) => re.test(cmd))) return 'warning';
  return 'safe';
}

class AiService {
  private conversations = new Map<string, ChatMsg[]>();

  resetSession(sessionId: string): void {
    this.conversations.delete(sessionId);
  }

  async testConnection(cfg: AiConfig): Promise<{ ok: boolean; latencyMs: number; message: string }> {
    const start = Date.now();
    const baseUrl = normalizeBaseUrl(cfg.baseUrl);
    const endpoint = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {})
        },
        body: JSON.stringify({
          model: cfg.model,
          messages: [{ role: 'user', content: 'Reply OK' }],
          max_tokens: 64
        }),
        signal: controller.signal
      });
      const latencyMs = Date.now() - start;
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        return { ok: false, latencyMs, message: `HTTP ${res.status}: ${text.slice(0, 160)}` };
      }
      const data: any = await res.json();
      const reply = data?.choices?.[0]?.message?.content || data?.choices?.[0]?.message?.reasoning_content || 'OK';
      return { ok: true, latencyMs, message: `连接成功 (${latencyMs}ms) · 响应: ${String(reply).trim().slice(0, 30)}` };
    } catch (err: any) {
      return { ok: false, latencyMs: Date.now() - start, message: err?.message || '连接失败' };
    } finally {
      clearTimeout(timer);
    }
  }

  async generateCommandPlan(
    sessionId: string,
    userPrompt: string,
    context: { cwd: string; os: string; recentOutput: string; user: string },
    cfg: AiConfig
  ): Promise<AiCommandPlan> {
    const start = Date.now();
    const baseUrl = normalizeBaseUrl(cfg.baseUrl);
    const endpoint = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`;

    const systemPrompt = [
      '你是嵌入式 Linux SSH 终端内联 AI 助手（类似阿里云 ECS Workbench 助手）。',
      '用户会在终端命令行中直接输入自然语言需求。你需要将其转化为准确、简洁、可直接执行的单行 Linux Shell 命令。',
      `当前环境：用户=${context.user || 'root'}，目录=${context.cwd || '~'}，系统=${context.os || 'Linux'}。`,
      '请严格只返回一个 JSON 对象（不要输出多余 Markdown 文本），字段如下：',
      '{"explanation": "用一句话简洁中文说明将要做什么", "command": "可直接执行的单行 Shell 命令（如果纯聊天/问答不需要执行命令，command 留空字符串）", "risk": "safe | warning | danger"}',
      '规则：',
      '1. 如果涉及删除文件、重启服务、杀进程、改权限，必须把 risk 设为 warning 或 danger，并在 explanation 里提醒。',
      '2. 命令优先适配当前目录，尽量包含结果验证（例如创建文件夹后 ls -ld 验证）。',
      '3. 绝对只输出合法 JSON。'
    ].join('\n');

    const history = this.conversations.get(sessionId) || [];
    const recentTail = (context.recentOutput || '').slice(-1500);
    const userMessage = recentTail
      ? `当前终端最近输出参考：\n\`\`\`\n${recentTail}\n\`\`\`\n\n用户指令：${userPrompt}`
      : `用户指令：${userPrompt}`;

    const messages: ChatMsg[] = [
      { role: 'system', content: systemPrompt },
      ...history.slice(-8),
      { role: 'user', content: userMessage }
    ];

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 35000);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {})
        },
        body: JSON.stringify({
          model: cfg.model,
          messages,
          temperature: 0.2,
          max_tokens: 1024
        }),
        signal: controller.signal
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`模型接口报错 HTTP ${res.status}: ${errText.slice(0, 200)}`);
      }

      const data: any = await res.json();
      const rawContent: string = data?.choices?.[0]?.message?.content || '';
      const parsed = this.extractJsonPlan(rawContent);
      const command = (parsed.command || '').trim();
      const explanation = (parsed.explanation || rawContent.trim() || '已生成建议命令').trim();

      // Upgrade risk conservatively using static guard
      const staticRisk = evaluateCommandRisk(command);
      const modelRisk = parsed.risk === 'danger' || parsed.risk === 'warning' ? parsed.risk : 'safe';
      const finalRisk =
        staticRisk === 'danger' || modelRisk === 'danger'
          ? 'danger'
          : staticRisk === 'warning' || modelRisk === 'warning'
            ? 'warning'
            : 'safe';

      // Save compact turn history
      history.push({ role: 'user', content: userPrompt });
      history.push({ role: 'assistant', content: JSON.stringify({ explanation, command, risk: finalRisk }) });
      this.conversations.set(sessionId, history.slice(-10));

      return {
        explanation,
        command,
        risk: finalRisk,
        latencyMs: Date.now() - start,
        model: cfg.model
      };
    } finally {
      clearTimeout(timer);
    }
  }

  private extractJsonPlan(raw: string): { explanation?: string; command?: string; risk?: string } {
    const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    try {
      return JSON.parse(cleaned);
    } catch {
      const start = cleaned.indexOf('{');
      const end = cleaned.lastIndexOf('}');
      if (start >= 0 && end > start) {
        try {
          return JSON.parse(cleaned.slice(start, end + 1));
        } catch {
          // fall through
        }
      }
      // Fallback: extract shell code block if model replied in markdown
      const codeMatch = raw.match(/```(?:bash|sh|shell)?\s*([\s\S]*?)```/i);
      if (codeMatch) {
        return {
          explanation: raw.replace(codeMatch[0], '').trim() || 'AI 生成的建议命令：',
          command: codeMatch[1].trim(),
          risk: 'safe'
        };
      }
      return { explanation: raw.trim(), command: '', risk: 'safe' };
    }
  }
}

export const aiService = new AiService();
