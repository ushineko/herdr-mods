import { test } from "node:test";
import assert from "node:assert/strict";
import { markdownToHtml, inlineHtml, escapeHtml } from "../lib/md-html.js";

test("md-html: headings, paragraphs and rules", () => {
  assert.equal(markdownToHtml("# Title\n\nOne line\nand the next.\n\n---\n\n### Small ###"),
    "<h1>Title</h1>\n<p>One line\nand the next.</p>\n<hr>\n<h3>Small</h3>");
});

test("md-html: emphasis, inline code, strike and links", () => {
  assert.equal(inlineHtml("**bold** and *it* and _it_ and ~~gone~~"), "<strong>bold</strong> and <em>it</em> and <em>it</em> and <del>gone</del>");
  assert.equal(inlineHtml("run `a <b> **c**` now"), "run <code>a &lt;b&gt; **c**</code> now");
  assert.equal(inlineHtml("see [the docs](https://x.y/a_b_c) or <https://x.y>"), 'see <a href="https://x.y/a_b_c">the docs</a> or <a href="https://x.y">https://x.y</a>');
  assert.equal(inlineHtml("snake_case_name stays"), "snake_case_name stays");
});

test("md-html: pictures, and no script URLs", () => {
  assert.equal(inlineHtml("![a diagram](files/d_1.png)"), '<img alt="a diagram" src="files/d_1.png">');
  assert.equal(inlineHtml("[x](javascript:alert)"), '<a href="#">x</a>');
});

test("md-html: raw HTML is text", () => {
  assert.equal(markdownToHtml("<script>alert(1)</script>"), "<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>");
  assert.equal(escapeHtml(`a"b'&`), "a&quot;b'&amp;");
});

test("md-html: fenced code keeps its text and language", () => {
  assert.equal(markdownToHtml("```js\nif (a < b) { *x* }\n```"), '<pre><code class="language-js">if (a &lt; b) { *x* }</code></pre>');
  assert.equal(markdownToHtml("~~~~\n```\ninner\n```\n~~~~"), "<pre><code>```\ninner\n```</code></pre>");
});

test("md-html: lists, nested, ordered and tasks", () => {
  assert.equal(markdownToHtml("- one\n- two\n  - inner\n- three"),
    "<ul>\n<li>one</li>\n<li>two\n<ul>\n<li>inner</li>\n</ul></li>\n<li>three</li>\n</ul>");
  assert.equal(markdownToHtml("3. c\n4. d"), '<ol start="3">\n<li>c</li>\n<li>d</li>\n</ol>');
  assert.equal(markdownToHtml("- [x] done\n- [ ] not yet"),
    '<ul>\n<li class="task"><input type="checkbox" disabled checked> done</li>\n<li class="task"><input type="checkbox" disabled> not yet</li>\n</ul>');
});

test("md-html: a paragraph then a list, and a list item's code block", () => {
  assert.equal(markdownToHtml("Steps:\n- a\n- b"), "<p>Steps:</p>\n<ul>\n<li>a</li>\n<li>b</li>\n</ul>");
  assert.equal(markdownToHtml("1. run\n   ```sh\n   ls\n   ```\n2. done"),
    '<ol>\n<li>run\n<pre><code class="language-sh">ls</code></pre></li>\n<li>done</li>\n</ol>');
});

test("md-html: quotes and tables", () => {
  assert.equal(markdownToHtml("> quoted **text**\n> more"), "<blockquote>\n<p>quoted <strong>text</strong>\nmore</p>\n</blockquote>");
  assert.equal(markdownToHtml("| a | b |\n|---|--:|\n| 1 | `x` |\n| 2 |"),
    '<table>\n<thead><tr><th>a</th><th style="text-align:right">b</th></tr></thead>\n<tbody>\n'
    + '<tr><td>1</td><td style="text-align:right"><code>x</code></td></tr>\n<tr><td>2</td><td style="text-align:right"></td></tr>\n</tbody>\n</table>');
});
