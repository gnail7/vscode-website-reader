import * as vscode from "vscode";

interface Topic { title: string; rank: number; heat?: number; label?: string }

export function parseHotSearch(value: unknown): Topic[] {
  const response = value as { ok?: number; data?: { realtime?: unknown } };
  if (response?.ok !== 1 || !Array.isArray(response.data?.realtime)) throw new Error("微博未返回热搜列表，可能需要验证或接口已变化。");
  const result: Topic[] = [];
  const seen = new Set<string>();
  for (const entry of response.data.realtime) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const title = typeof item.note === "string" ? item.note.trim() : typeof item.word === "string" ? item.word.trim() : "";
    if (!title || seen.has(title)) continue;
    seen.add(title);
    result.push({ title, rank: typeof item.realpos === "number" && item.realpos > 0 ? item.realpos : result.length + 1,
      heat: typeof item.num === "number" && Number.isFinite(item.num) ? item.num : undefined,
      label: typeof item.label_name === "string" ? item.label_name : undefined });
  }
  if (!result.length) throw new Error("微博没有返回可显示的热搜，请稍后重试。");
  return result;
}

class WeiboTree implements vscode.TreeDataProvider<vscode.TreeItem>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<vscode.TreeItem | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private topics?: Topic[];
  private generation = 0;
  getTreeItem(item: vscode.TreeItem): vscode.TreeItem { return item; }
  refresh(): void { this.topics = undefined; this.generation++; this.changed.fire(undefined); }
  async getChildren(): Promise<vscode.TreeItem[]> {
    try {
      if (!this.topics) {
        const generation = this.generation;
        const response = await fetch("https://weibo.com/ajax/side/hotSearch", {
          headers: { "User-Agent": "Mozilla/5.0", "Referer": "https://weibo.com/", "Accept": "application/json" },
          signal: AbortSignal.timeout(15000)
        });
        if (!response.ok) throw new Error("微博返回 HTTP " + response.status);
        const topics = parseHotSearch(await response.json());
        if (generation !== this.generation) return [];
        this.topics = topics;
      }
      return this.topics.map(topic => {
        const item = new vscode.TreeItem(topic.rank + ". " + topic.title, vscode.TreeItemCollapsibleState.None);
        item.description = [topic.label, topic.heat !== undefined ? topic.heat.toLocaleString("zh-CN") : undefined].filter(Boolean).join(" · ");
        item.tooltip = topic.title + "\n点击在浏览器打开微博话题搜索";
        item.iconPath = new vscode.ThemeIcon("flame");
        item.command = { command: "weiboReader.openTopic", title: "打开微博话题", arguments: [topic.title] };
        return item;
      });
    } catch (error) {
      const item = new vscode.TreeItem("加载微博热搜失败，点击重试", vscode.TreeItemCollapsibleState.None);
      item.iconPath = new vscode.ThemeIcon("warning");
      item.tooltip = error instanceof Error ? error.message : String(error);
      item.command = { command: "weiboReader.refresh", title: "刷新微博热搜" };
      return [item];
    }
  }
  dispose(): void { this.changed.dispose(); }
}

export function registerWeibo(context: vscode.ExtensionContext): void {
  const tree = new WeiboTree();
  context.subscriptions.push(tree, vscode.window.registerTreeDataProvider("weiboReader.hot", tree),
    vscode.commands.registerCommand("weiboReader.refresh", () => tree.refresh()),
    vscode.commands.registerCommand("weiboReader.openTopic", async (title: unknown) => {
      if (typeof title !== "string" || !title.trim() || title.length > 500) return;
      const url = "https://s.weibo.com/weibo?q=" + encodeURIComponent(title);
      await vscode.env.openExternal(vscode.Uri.parse(url));
    }));
}
