import * as vscode from "vscode";
import { load } from "cheerio";

const SECRET = "doubanReader.movieCookie";
const GROUP_SECRET = "doubanReader.sessionCookie";
const SCHEME = "douban-movie";
const clean = (s: string) => s.replace(/\s+/g, " ").trim();

export function parseMovie(html: string): string {
  const $ = load(html);
  const title = clean($("#content h1").first().text());
  if (!title) throw new Error("豆瓣没有返回影视详情，可能需要登录或验证。");
  const rating = clean($(".rating_num").first().text()) || "暂无评分";
  const count = clean($(".rating_people span").first().text());
  const plot = $("#link-report span[property='v:summary']").first().text() || $("#link-report span.all.hidden").first().text();
  const reviews: string[] = [];
  $("#hot-comments .comment-item").each((_i, element) => {
    const node = $(element), text = clean(node.find(".short").text());
    if (!text) return;
    const author = clean(node.find(".comment-info a").first().text()) || "豆瓣用户";
    reviews.push("### " + author.replace(/[\r\n#]/g, " ") + "\n\n" + text);
  });
  const longReviews: string[] = [];
  $(".review-list .review-item").each((_i, element) => {
    const node = $(element), title = clean(node.find("h2").first().text()), body = clean(node.find(".short-content").first().text());
    if (title || body) longReviews.push("### " + title + "\n\n" + body);
  });
  return ["# " + title, "**豆瓣评分：** " + rating + (count ? "（" + count + " 人评价）" : ""), "## 剧情简介", clean(plot) || "暂无可显示的剧情简介。", "## 热门短评", reviews.join("\n\n---\n\n") || "暂无可显示的公开短评。", "## 热门影评摘要", longReviews.join("\n\n---\n\n") || "详情页未返回可显示的影评摘要。"].join("\n\n") + "\n";
}

export class MovieDocuments implements vscode.TextDocumentContentProvider, vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.emitter.event;
  constructor(private readonly context: vscode.ExtensionContext) {}
  async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    const id = uri.path.split("/").filter(Boolean)[0];
    if (!id || !/^\d+$/.test(id)) return "# 无效的作品地址\n";
    const url = "https://movie.douban.com/subject/" + id + "/";
    try {
      const cookie = await this.context.secrets.get(GROUP_SECRET) || await this.context.secrets.get(SECRET);
      const headers: Record<string,string> = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36", "Accept": "text/html", "Referer": "https://movie.douban.com/" };
      if (cookie) headers.Cookie = cookie;
      const response = await fetch(url, { headers, redirect: "manual", signal: AbortSignal.timeout(15000) });
      if ((response.status >= 300 && response.status < 400) || [401,403,429].includes(response.status)) throw new Error("豆瓣要求登录、验证或暂时限制访问。请在命令面板运行“豆瓣影视：设置浏览器会话”，再刷新详情。");
      if (!response.ok) throw new Error("豆瓣返回 HTTP " + response.status);
      return parseMovie(await response.text()) + "\n原始页面：" + url + "\n";
    } catch (error) { return "# 影视详情加载失败\n\n" + (error instanceof Error ? error.message : String(error)) + "\n\n请完成验证后刷新，或稍后重试。\n"; }
  }
  refresh(uri: vscode.Uri): void { if (uri.scheme === SCHEME) this.emitter.fire(uri); }
  dispose(): void { this.emitter.dispose(); }
}

export function registerMovieDocuments(context: vscode.ExtensionContext): void {
  const docs = new MovieDocuments(context);
  context.subscriptions.push(docs, vscode.workspace.registerTextDocumentContentProvider(SCHEME, docs),
    vscode.commands.registerCommand("doubanReader.refreshSubject", (uri?: vscode.Uri) => {
      const target = uri?.scheme === SCHEME ? uri : vscode.window.activeTextEditor?.document.uri;
      if (target) docs.refresh(target);
    }),
    vscode.commands.registerCommand("doubanReader.setMovieCookie", async () => {
      const input = await vscode.window.showInputBox({ title: "豆瓣影视：设置浏览器会话", prompt: "登录豆瓣并完成验证后，从 movie.douban.com 的请求中复制 Cookie 值。仅保存在 VS Code 安全存储，且只发送给 movie.douban.com。", password: true, ignoreFocusOut: true });
      if (input === undefined) return;
      const cookie = input.replace(/^Cookie:\s*/i, "").trim();
      if (!cookie || !cookie.includes("=") || /[\r\n]/.test(cookie) || cookie.length > 8192) { void vscode.window.showWarningMessage("Cookie 格式无效。"); return; }
      await context.secrets.store(SECRET, cookie);
      const uri = vscode.window.activeTextEditor?.document.uri;
      if (uri) docs.refresh(uri);
      void vscode.window.showInformationMessage("豆瓣影视会话已保存。");
    }),
    vscode.commands.registerCommand("doubanReader.clearMovieCookie", async () => { await context.secrets.delete(SECRET); void vscode.window.showInformationMessage("豆瓣影视会话已清除。"); })
  );
}
