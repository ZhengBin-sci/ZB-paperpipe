"""一个命令一个文件，都是「薄壳」：没有类、没有框架，从上往下读就能改。

    intake.py   调用技能脚本 intake.py 的唯一入口（其余命令都经过它）
    doctor.py   环境与产物自检
    meta.py     三批补元数据
    pdf.py      三批抓全文 + 认领手工 PDF
    build.py    ris -> verify -> report
    aggregate.py 三批汇总 + 合并待人工清单
    notes.py    待人工获取.xlsx 的 Note 列搬运（build 不会冲掉备注）
    check_pdfs.py PDF 体检
    audit.py    元数据完整性抽查
    patch_meta.py  一次性数据手术（逻辑）
    patch_data.py  上面那 5 条 crossref 兜底数据（纯数据）
    selftest.py    技能脚本自测（拷到工作区跑，避开只读安装目录）
"""
