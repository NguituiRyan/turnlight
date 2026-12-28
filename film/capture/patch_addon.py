"""Adds two photographs to the add-on's own test (tests/e2e/addon.ts of the main branch), which runs on a stand-in meeting page with our stand-in API.
They show the add-on's form and its "You have the floor" panel, before any words are read, so no made-up reading gets into the film."""
import pathlib, sys
p = pathlib.Path(sys.argv[1]); out = sys.argv[2]; s = p.read_text(encoding="utf8")
def once(a, b):
    global s
    assert a in s, a; s = s.replace(a, b, 1)
once("viewport: { width: 1280, height: 800 },", "viewport: { width: 1280, height: 800 }, deviceScaleFactor: 3,")
once('  await page.getByRole("button", { name: "Start Turnlight" }).click();', f'  await page.locator("#turnlight .drawer").screenshot({{ path: "{out}/addon-form.png" }});\n  await page.getByRole("button", {{ name: "Start Turnlight" }}).click();')
once('  await panel.getByText("You have the floor").waitFor();', f'  await panel.getByText("You have the floor").waitFor();\n  await page.locator("#turnlight .drawer").screenshot({{ path: "{out}/addon-floor.png" }});')
p.write_text(s, encoding="utf8")
