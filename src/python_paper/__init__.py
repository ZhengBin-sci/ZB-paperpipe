"""python-paper：把 PaperSpace 的三张筛选表跑成可导入 Zotero 的 RIS + PDF。

入口在 cli.py；每个命令的实现在 code/ 里，一个文件一个命令，约 50~80 行，
从上往下读一遍就能改参数 —— 不需要懂 Python 框架。
"""

from .cli import main

__version__ = "0.1.0"
__all__ = ["main"]
