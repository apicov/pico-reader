"""Interactive figures (docs/20-interactive-figures.md): a Markdown book's <figure class="widget"> runs its HTML file
in a sandboxed iframe once tapped: it can't reach the app (its storage, its page) or the network, and the chapter
around it stays ordinary text."""

from helpers import WEB, until

FIGURE = """<!doctype html><html><head><style>body{background:var(--pico-bg)}</style></head><body>
<p id="out">waiting</p><div style="height:500px"></div>
<script>
var r = { theme: document.documentElement.dataset.theme };
try { r.page = String(parent.document.title); } catch (e) { r.page = 'blocked'; }
try { localStorage.getItem('token'); r.storage = 'open'; } catch (e) { r.storage = 'blocked'; }
document.addEventListener('securitypolicyviolation', function () { r.csp = 'reported'; });
fetch('%s/index.html', { mode: 'no-cors' })
  .then(function () { r.net = 'open'; }, function () { r.net = 'blocked'; })
  .then(function () { document.getElementById('out').textContent = JSON.stringify(r); });
</script></body></html>"""

BOOK = """# Junction

The carriers spread out by diffusion, as the figure shows.

<figure class="widget" data-src="widgets/spread.html" data-height="300">
<figcaption>Diffusion of a crowd of carriers</figcaption>
</figure>

After the figure the text goes on.
"""


def test_an_interactive_figure_runs_sandboxed_without_network(page, tmp_path):
    book = tmp_path / "junction"
    (book / "widgets").mkdir(parents=True)
    (book / "junction.md").write_text(BOOK)
    (book / "widgets" / "spread.html").write_text(FIGURE % WEB)

    page.goto(f"{WEB}/#/upload")
    page.get_by_text("Open a Markdown folder").locator("input").set_input_files(book)
    reflow = page.locator(".reflow")
    reflow.get_by_text("After the figure the text goes on").wait_for(timeout=30_000)

    # nothing runs until it's tapped; the box keeps the figure's place
    box = reflow.locator(".widget-frame")
    assert reflow.locator("iframe").count() == 0
    assert round(box.bounding_box()["height"]) == 300
    reflow.get_by_role("button", name="Start the interactive figure").click()

    frame = until(lambda: next((f for f in page.frames if f.locator("#out").count()), None), what="the figure")
    until(lambda: frame.locator("#out").inner_text() != "waiting", what="the figure's checks")
    result = frame.evaluate("JSON.parse(document.getElementById('out').textContent)")
    assert result["page"] == "blocked"      # can't reach into the app's page
    assert result["storage"] == "blocked"   # opaque origin: no localStorage (the sign-in token lives there on the web)
    assert result["net"] == "blocked"       # the CSP allows no network
    until(lambda: frame.evaluate("window.r.csp") == "reported", what="the browser's CSP report")  # blocked by the CSP
    assert result["theme"] in ("light", "dark")
    assert reflow.locator("iframe").get_attribute("sandbox") == "allow-scripts"

    # it reported its height: the box grew to fit the 500 px figure
    until(lambda: box.bounding_box()["height"] > 500, what="the figure's height")

    # the chapter's text is still the app's: selecting it opens the panel as anywhere else
    page.evaluate("""() => {
        const p = [...document.querySelectorAll('.reflow p')].find((e) => e.textContent.includes('After the figure'));
        const range = document.createRange(); range.selectNodeContents(p);
        const sel = document.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    }""")
    page.get_by_label("Copy").wait_for()


def test_a_missing_figure_says_so(page, tmp_path):
    book = tmp_path / "gone"
    book.mkdir()
    (book / "gone.md").write_text(BOOK)
    page.goto(f"{WEB}/#/upload")
    page.get_by_text("Open a Markdown folder").locator("input").set_input_files(book)
    page.locator(".reflow").get_by_text("Interactive figure missing from the book: widgets/spread.html").wait_for(timeout=30_000)
    assert page.locator(".reflow iframe").count() == 0
