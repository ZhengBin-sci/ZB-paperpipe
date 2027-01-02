#!/usr/bin/env python3
"""Render WebPlotDigitizer/docs/manual.md into the local user manual page."""
from pathlib import Path

import markdown

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "WebPlotDigitizer" / "docs"
SOURCE = DOCS / "manual.md"
TARGET = DOCS / "index.html"


def main():
    body = markdown.markdown(
        SOURCE.read_text(encoding="utf-8"),
        extensions=["extra", "sane_lists", "toc"],
        output_format="html5",
    )
    html = f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>DSHPlot LTS v0.3.0 用户手册</title>
<link rel="stylesheet" href="style.css">
</head>
<body>
<main>
<nav class="manual-nav"><a href="/index.zh_CN.html">← 返回 DSHPlot LTS</a></nav>
{body}
</main>
</body>
</html>
"""
    TARGET.write_text(html, encoding="utf-8")
    print(f"wrote {TARGET}")


if __name__ == "__main__":
    main()
