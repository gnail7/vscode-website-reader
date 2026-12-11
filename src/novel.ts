import * as vscode from "vscode";
import { chromium } from "playwright-core";

const SCHEME = "novel-reader";
class NovelDocuments implements vscode.TextDocumentContentProvider {
  async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    const parts = uri.path.split("/");
    const book = Number(parts[1]), chapter = Number(parts[2]);
    if (!Number.isSafeInteger(book) || book < 1 || !Number.isSafeInteger(chapter) || chapter < 1 || chapter > 100000) return "无效章节。";
    let browser;
    try {
      browser = await chromium.launch({ channel: "msedge", headless: true });
      const page = await browser.newPage();
      await page.goto("https://www.bqg693.cc/#/book/" + book + "/" + chapter + ".html", { waitUntil: "domcontentloaded", timeout: 25000 });
      await page.waitForFunction(() => (document.querySelector("#chaptercontent")?.textContent?.trim().length || 0) > 100, { timeout: 20000 });
      const result = await page.evaluate(() => {
        const el = document.querySelector("#chaptercontent") as HTMLElement | null;
        el?.querySelectorAll(".readinline,script,style").forEach(e => e.remove());
        return { title: document.querySelector("#title")?.textContent?.trim() || "第 " + location.hash.match(/\/(\d+)\.html/)?.[1] + " 章", body: el?.innerText?.trim() || "" };
      });
      const body = result.body.replace(/\u3000/g, " ").replace(/\u00a0/g, " ");
      return "# " + result.title + "\n\n" + body + "\n";
    } catch (error) { return "# 加载失败\n\n" + (error instanceof Error ? error.message : String(error)) + "\n\n请检查 Edge 和网络后重试。\n"; }
    finally { await browser?.close(); }
  }
}
export function registerNovel(context: vscode.ExtensionContext): void {
  let book = context.globalState.get<number>("novelReader.bookId", 163362);
  const open = async (chapter: number, bookId = book) => {
    if (chapter < 1) return;
    const uri = vscode.Uri.from({ scheme: SCHEME, path: "/" + bookId + "/" + chapter + "/chapter.md" });
    let doc = await vscode.workspace.openTextDocument(uri);
    if (doc.languageId !== "novel-reading") doc = await vscode.languages.setTextDocumentLanguage(doc, "novel-reading");
    await vscode.window.showTextDocument(doc, { preview: true });
  };
  const changed = new vscode.EventEmitter<void>();
  let chapters: { number: number; title: string }[] | undefined;
  let generation = 0;
  const provider: vscode.TreeDataProvider<vscode.TreeItem> = {
    onDidChangeTreeData: changed.event,
    getTreeItem: item => item,
    getChildren: async () => {
      try {
        if (!chapters) {
          const current = generation, selectedBook = book;
          const browser = await chromium.launch({ channel: "msedge", headless: true });
          try {
            const page = await browser.newPage();
            await page.goto("https://www.bqg693.cc/#/book/" + selectedBook + "/", { waitUntil: "domcontentloaded", timeout: 25000 });
            await page.waitForFunction((id: number) => document.querySelectorAll('a[href*="/book/' + id + '/"]').length > 2, selectedBook, { timeout: 20000 });
            const links = await page.locator('a[href*="/book/' + selectedBook + '/"]').evaluateAll(elements => elements.map(element => ({ title: element.textContent?.trim() || "", href: element.getAttribute("href") || "" })));
            const seen = new Set<number>();
            const parsed: { number: number; title: string }[] = [];
            for (const link of links) {
              const match = new RegExp("^/#/book/" + selectedBook + "/(\\d+)\\.html$").exec(link.href);
              if (!match || !/^第\s*\d+\s*章/.test(link.title)) continue;
              const number = Number(match[1]);
              if (!seen.has(number)) { seen.add(number); parsed.push({ number, title: link.title }); }
            }
            parsed.sort((a, b) => a.number - b.number);
            if (!parsed.length) throw new Error("未找到章节目录，网站可能更改了页面。");
            if (current !== generation) return [];
            chapters = parsed;
          } finally { await browser.close(); }
        }
        return chapters.map(chapter => {
          const item = new vscode.TreeItem(chapter.title);
          item.iconPath = new vscode.ThemeIcon("book");
          item.command = { command: "novelReader.openChapter", title: "阅读章节", arguments: [chapter.number] };
          return item;
        });
      } catch (error) {
        const item = new vscode.TreeItem("加载章节目录失败，点击重试");
        item.tooltip = error instanceof Error ? error.message : String(error);
        item.command = { command: "novelReader.refresh", title: "刷新章节目录" };
        return [item];
      }
    }
  };
  const chapterOf = (uri?: vscode.Uri) => { const u = uri?.scheme === SCHEME ? uri : vscode.window.activeTextEditor?.document.uri; return u?.scheme === SCHEME ? Number(u.path.split("/")[2]) : 0; };
  context.subscriptions.push(vscode.commands.registerCommand("novelReader.search", async () => {
    const query = await vscode.window.showInputBox({ prompt: "搜索小说名称或作者", placeHolder: "输入书名或作者" });
    if (!query?.trim()) return;
    try {
      const response = await fetch("https://www.bqg693.cc/api/search?q=" + encodeURIComponent(query.trim()), { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error("搜索请求失败：HTTP " + response.status);
      const data: unknown = await response.json();
      const entries = (data as {data?: unknown})?.data;
      if (!Array.isArray(entries)) throw new Error("搜索结果格式异常");
      const options = entries.filter((x: any) => Number.isSafeInteger(Number(x.id)) && Number(x.id) > 0 && typeof x.title === "string").map((x: any) => ({ label: x.title, description: typeof x.author === "string" ? x.author : "", detail: typeof x.intro === "string" ? x.intro : "", bookId: Number(x.id) }));
      if (!options.length) { void vscode.window.showInformationMessage("没有找到匹配的小说。"); return; }
      const choice = await vscode.window.showQuickPick(options, { placeHolder: "选择要阅读的小说" });
      if (!choice) return;
      book = choice.bookId;
      await context.globalState.update("novelReader.bookId", book);
      generation++; chapters = undefined; changed.fire();
    } catch (error) { void vscode.window.showErrorMessage("小说搜索失败：" + (error instanceof Error ? error.message : String(error))); }
  }), changed, vscode.commands.registerCommand("novelReader.refresh", () => { generation++; chapters = undefined; changed.fire(); }), vscode.commands.registerCommand("novelReader.openChapter", (n: number) => Number.isSafeInteger(n) ? open(n) : undefined), vscode.window.registerTreeDataProvider("novelReader.book", provider), vscode.workspace.registerTextDocumentContentProvider(SCHEME, new NovelDocuments()),
    vscode.commands.registerCommand("novelReader.open", () => open(1)),
    vscode.commands.registerCommand("novelReader.next", (uri?: vscode.Uri) => { const n = chapterOf(uri); if (n) return open(n + 1, Number((uri?.scheme === SCHEME ? uri : vscode.window.activeTextEditor?.document.uri)?.path.split("/")[1])); }),
    vscode.commands.registerCommand("novelReader.previous", (uri?: vscode.Uri) => { const n = chapterOf(uri); if (n > 1) return open(n - 1, Number((uri?.scheme === SCHEME ? uri : vscode.window.activeTextEditor?.document.uri)?.path.split("/")[1])); }));
}
