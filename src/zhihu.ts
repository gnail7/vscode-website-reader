import * as vscode from "vscode";
import { htmlToMarkdown } from "./hupu";
const SECRET = "zhihuReader.cookie";
class ZhihuTree implements vscode.TreeDataProvider<vscode.TreeItem>, vscode.Disposable {
  private changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;
  constructor(private context: vscode.ExtensionContext) {}
  refresh(): void { this.changed.fire(); }
  getTreeItem(item: vscode.TreeItem): vscode.TreeItem { return item; }
  async getChildren(): Promise<vscode.TreeItem[]> {
    try {
      const data = await request(this.context, "https://www.zhihu.com/api/v3/feed/topstory/hot-lists/total?limit=30&desktop=true");
      if (!Array.isArray(data.data)) throw new Error("知乎没有返回热榜数据");
      const items = data.data.flatMap((entry: any) => {
        const target = entry.target;
        if (!target || !/^\d+$/.test(String(target.id)) || typeof target.title !== "string") return [];
        const item = new vscode.TreeItem(target.title);
        item.description = typeof entry.detail_text === "string" ? entry.detail_text : undefined;
        item.command = { command: "zhihuReader.open", title: "阅读问题", arguments: [String(target.id), target.title] };
        return [item];
      });
      if (!items.length) throw new Error("没有获取到热榜问题");
      return items;
    } catch (e) {
      const item = new vscode.TreeItem("加载失败，点击设置知乎会话");
      item.tooltip = e instanceof Error ? e.message : String(e);
      item.command = { command: "zhihuReader.setCookie", title: "设置会话" };
      return [item];
    }
  }
  dispose(): void { this.changed.dispose(); }
}
async function request(context: vscode.ExtensionContext, url: string): Promise<any> {
  const cookie = await context.secrets.get(SECRET);
  const headers: Record<string,string> = { "User-Agent": "Mozilla/5.0", "Referer": "https://www.zhihu.com/", "Accept": "application/json" };
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(url, { headers, redirect: "manual", signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error("知乎返回 HTTP " + response.status + "，可能需要登录或验证");
  return response.json();
}
export function registerZhihu(context: vscode.ExtensionContext): void {
  const tree = new ZhihuTree(context);
  context.subscriptions.push(tree, vscode.window.registerTreeDataProvider("zhihuReader.hot", tree),
    vscode.commands.registerCommand("zhihuReader.refresh", () => tree.refresh()),
    vscode.commands.registerCommand("zhihuReader.setCookie", async () => {
      const input = await vscode.window.showInputBox({ title: "设置知乎会话", prompt: "登录知乎后，从 www.zhihu.com 的网络请求复制 Cookie 值。仅存储于 VS Code 安全存储并发送给知乎。", password: true, ignoreFocusOut: true });
      if (input === undefined) return;
      const cookie = input.replace(/^Cookie:\s*/i, "").trim();
      if (!cookie.includes("=") || /[\r\n]/.test(cookie) || cookie.length > 8192) { void vscode.window.showWarningMessage("Cookie 格式无效"); return; }
      await context.secrets.store(SECRET, cookie); tree.refresh();
    }),
    vscode.commands.registerCommand("zhihuReader.clearCookie", async () => { await context.secrets.delete(SECRET); tree.refresh(); }),
    vscode.commands.registerCommand("zhihuReader.open", async (id: string, title: string) => {
      if (!/^\d+$/.test(id)) return;
      let body: string;
      try {
        const data = await request(context, "https://www.zhihu.com/api/v4/questions/" + id + "/answers?limit=10&sort_by=default&include=data%5B*%5D.content%2Cvoteup_count%2Cauthor");
        if (!Array.isArray(data.data)) throw new Error("知乎没有返回回答");
        body = data.data.map((answer: any, i: number) => "### " + (i + 1) + " · " + String(answer.author?.name || "知乎用户").replace(/[\r\n]/g, " ") + "\n\n" + htmlToMarkdown(typeof answer.content === "string" ? answer.content : "") + "\n\n赞同：" + (Number(answer.voteup_count) || 0)).join("\n\n---\n\n") || "暂无可显示的回答。";
      } catch (e) { body = "加载回答失败：" + (e instanceof Error ? e.message : String(e)); }
      const document = await vscode.workspace.openTextDocument({ language: "markdown", content: "# " + String(title).replace(/[\r\n]/g, " ") + "\n\n" + body });
      await vscode.window.showTextDocument(document, { preview: true });
    }));
}
