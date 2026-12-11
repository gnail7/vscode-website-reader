import * as vscode from "vscode";

class TaobaoTree implements vscode.TreeDataProvider<vscode.TreeItem>, vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.emitter.event;
  refresh(): void { this.emitter.fire(); }
  getTreeItem(item: vscode.TreeItem): vscode.TreeItem { return item; }
  async getChildren(): Promise<vscode.TreeItem[]> {
    try {
      const response = await fetch("https://www.taobao.com/", { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const html = await response.text();
      const items: vscode.TreeItem[] = [], seen = new Set<string>();
      for (const match of html.matchAll(/"shortTitle":("(?:\\.|[^"\\])*"),"benefit":("(?:\\.|[^"\\])*"),"itemId":"(\d+)"[^{}]{0,250}?"price":"([\d.]+)"/g)) {
        const title: string = JSON.parse(match[1]), benefit: string = JSON.parse(match[2]), id = match[3];
        if (seen.has(id)) continue;
        seen.add(id);
        const item = new vscode.TreeItem(title);
        item.description = "¥" + match[4];
        item.tooltip = benefit;
        item.command = { command: "taobaoReader.open", title: "查看商品", arguments: [{ title, price: match[4], benefit, id }] };
        items.push(item);
      }
      if (!items.length) throw new Error("没有找到推荐商品，页面可能已变化或需要登录。");
      return items;
    } catch (error) {
      const item = new vscode.TreeItem("加载失败，点击重试");
      item.tooltip = error instanceof Error ? error.message : String(error);
      item.command = { command: "taobaoReader.refresh", title: "刷新" };
      return [item];
    }
  }
  dispose(): void { this.emitter.dispose(); }
}
export function registerTaobao(context: vscode.ExtensionContext): void {
  const tree = new TaobaoTree();
  context.subscriptions.push(tree, vscode.window.registerTreeDataProvider("taobaoReader.recommend", tree),
    vscode.commands.registerCommand("taobaoReader.refresh", () => tree.refresh()),
    vscode.commands.registerCommand("taobaoReader.open", async (product: { title: string; price: string; benefit: string; id: string }) => {
      if (!product || !/^\d+$/.test(product.id)) return;
      const text = `# ${product.title.replace(/[\r\n]/g, " ")}\n\n价格：¥${product.price}\n\n${product.benefit}\n\n商品编号：${product.id}\n\n价格和库存以淘宝实际页面为准。\n`;
      const doc = await vscode.workspace.openTextDocument({ language: "markdown", content: text });
      await vscode.window.showTextDocument(doc, { preview: true });
    }));
}
