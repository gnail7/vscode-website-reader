import * as vscode from "vscode";

const SCHEME = "typing-demo";
const SAMPLE = `type TaskStatus = "pending" | "running" | "done";

interface Task {
  id: string;
  title: string;
  status: TaskStatus;
  createdAt: Date;
}

class TaskStore {
  private readonly tasks = new Map<string, Task>();

  add(title: string): Task {
    const task: Task = {
      id: crypto.randomUUID(),
      title: title.trim(),
      status: "pending",
      createdAt: new Date(),
    };

    this.tasks.set(task.id, task);
    return task;
  }

  updateStatus(id: string, status: TaskStatus): boolean {
    const task = this.tasks.get(id);
    if (!task) return false;

    this.tasks.set(id, { ...task, status });
    return true;
  }

  list(status?: TaskStatus): Task[] {
    return [...this.tasks.values()]
      .filter(task => !status || task.status === status)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  remove(id: string): boolean {
    return this.tasks.delete(id);
  }
}

async function processTasks(store: TaskStore): Promise<void> {
  for (const task of store.list("pending")) {
    store.updateStatus(task.id, "running");
    await Promise.resolve();
    store.updateStatus(task.id, "done");
  }
}

export { TaskStore, processTasks };
`;
class TypingProvider implements vscode.TextDocumentContentProvider, vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.emitter.event;
  readonly uri = vscode.Uri.from({ scheme: SCHEME, path: "/task-service.ts" });
  private position = 0;
  private timer?: ReturnType<typeof setInterval>;
  provideTextDocumentContent(): string { return SAMPLE.slice(0, this.position); }
  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      if (this.position >= SAMPLE.length) this.position = 0;
      this.position = Math.min(SAMPLE.length, this.position + 1 + Math.floor(Math.random() * 3));
      this.emitter.fire(this.uri);
    }, 95);
  }
  pause(): void { if (this.timer) clearInterval(this.timer); this.timer = undefined; }
  dispose(): void { this.pause(); this.emitter.dispose(); }
}
export function registerTyping(context: vscode.ExtensionContext): void {
  const provider = new TypingProvider();
  const tree: vscode.TreeDataProvider<vscode.TreeItem> = {
    getTreeItem: item => item,
    getChildren: () => {
      const item = new vscode.TreeItem("打开自动输入页面");
      item.iconPath = new vscode.ThemeIcon("code");
      item.command = { command: "typingDemo.open", title: "打开" };
      return [item];
    }
  };
  context.subscriptions.push(provider, vscode.window.registerTreeDataProvider("typingDemo.view", tree), vscode.workspace.registerTextDocumentContentProvider(SCHEME, provider),
    vscode.commands.registerCommand("typingDemo.open", async () => {
      let document = await vscode.workspace.openTextDocument(provider.uri);
      if (document.languageId !== "typescript") document = await vscode.languages.setTextDocumentLanguage(document, "typescript");
      await vscode.window.showTextDocument(document, { viewColumn: vscode.ViewColumn.Beside, preview: false });
      provider.start();
    }),
    vscode.commands.registerCommand("typingDemo.pause", () => provider.pause()),
    vscode.commands.registerCommand("typingDemo.resume", () => provider.start()),
    vscode.workspace.onDidChangeTextDocument(event => {
      if (event.document.uri.toString() !== provider.uri.toString()) return;
      const end = event.document.positionAt(event.document.getText().length);
      for (const editor of vscode.window.visibleTextEditors) {
        if (editor.document.uri.toString() === provider.uri.toString()) editor.revealRange(new vscode.Range(end, end));
      }
    }),
    vscode.workspace.onDidCloseTextDocument(document => { if (document.uri.toString() === provider.uri.toString()) provider.pause(); }));
}
