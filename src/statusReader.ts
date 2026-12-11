import * as vscode from "vscode";

export function registerStatusReader(context: vscode.ExtensionContext): void {
  const previous = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 102);
  const text = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 101);
  const next = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  const nextChapter = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 99);
  const close = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 99);
  let lines: string[] = [], index = 0, bookId = 0, chapterId = 0, generation = 0;
  let loading = false;
  nextChapter.text = "$(chevron-right)章"; nextChapter.tooltip = "下一章"; nextChapter.command = "novelReader.lineNextChapter";
  previous.text = "$(chevron-left)"; previous.tooltip = "上一行"; previous.command = "novelReader.linePrevious";
  next.text = "$(chevron-right)"; next.tooltip = "下一行"; next.command = "novelReader.lineNext";
  close.text = "$(close)"; close.tooltip = "关闭底部阅读"; close.command = "novelReader.lineClose";
  const render = () => { if (!lines.length) return; text.text = lines[index].replace(/\$\(/g, "＄("); text.tooltip = `第 ${index + 1} / ${lines.length} 行`; [previous,text,next,nextChapter,close].forEach(item => item.show()); };
  const loadContent = (content: string): boolean => {
    if (content.startsWith("# 加载失败")) { void vscode.window.showWarningMessage("章节加载失败，请稍后重试。"); return false; }
    const parsed = content.split(/\r?\n/).map(s => s.replace(/^#\s*/, "").trim()).filter(Boolean).flatMap(line => Array.from(line).reduce<string[]>((parts, char) => { if (!parts.length || Array.from(parts[parts.length - 1]).length >= 32) parts.push(""); parts[parts.length - 1] += char; return parts; }, []));
    if (!parsed.length) return false;
    lines = parsed; index = 0; render(); return true;
  };
  const start = () => {
    const doc = vscode.window.activeTextEditor?.document;
    if (!doc || doc.uri.scheme !== "novel-reader") { void vscode.window.showInformationMessage("请先打开一个 reading 章节，再开启底部阅读。"); return; }
    const parts = doc.uri.path.split("/");
    const id = Number(parts[1]), chapter = Number(parts[2]);
    if (!Number.isSafeInteger(id) || id < 1 || !Number.isSafeInteger(chapter) || chapter < 1) return;
    if (!loadContent(doc.getText())) return;
    bookId = id; chapterId = chapter; generation++;
    void vscode.commands.executeCommand("setContext", "novelReader.lineActive", true);
  };
  context.subscriptions.push(previous, text, next, nextChapter, close,
    vscode.commands.registerCommand("novelReader.lineNextChapter", async () => {
      if (!lines.length || loading) return;
      loading = true; const current = generation, target = chapterId + 1, selectedBook = bookId;
      nextChapter.text = "$(sync~spin)";
      try {
        const uri = vscode.Uri.from({ scheme: "novel-reader", path: "/" + selectedBook + "/" + target + "/chapter.md" });
        const doc = await vscode.workspace.openTextDocument(uri);
        if (generation === current && loadContent(doc.getText())) chapterId = target;
      } catch (error) { void vscode.window.showErrorMessage("下一章加载失败：" + (error instanceof Error ? error.message : String(error))); }
      finally { loading = false; nextChapter.text = "$(chevron-right)章"; }
    }),
    vscode.commands.registerCommand("novelReader.lineStart", start),
    vscode.commands.registerCommand("novelReader.linePrevious", () => { if (index > 0) { index--; render(); } }),
    vscode.commands.registerCommand("novelReader.lineNext", () => { if (index < lines.length - 1) { index++; render(); } else if (lines.length) void vscode.window.showInformationMessage("已到当前章节末尾。"); }),
    vscode.commands.registerCommand("novelReader.lineClose", () => { generation++; lines = []; void vscode.commands.executeCommand("setContext", "novelReader.lineActive", false); [previous,text,next,nextChapter,close].forEach(item => item.hide()); }));
}
