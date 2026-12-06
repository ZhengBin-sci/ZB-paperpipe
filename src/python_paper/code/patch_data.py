"""patch-meta 用的纯数据：Crossref 里查不到的 5 条，人工核过的元数据。

这些不是猜的：标题取 OpenAlex display_name（去掉 bidi 控制符），
卷/期/页取 OpenAlex biblio，作者按原刊规范拆成 family/given，
期刊名按 ISSN 归一（OpenAlex 给的是波斯语转写 / 拼音 / 泰文原文）。
`note` 字段就是当时判断的依据，会原样写进审计 CSV。

新增/修改条目时只动这个文件，patch_meta.py 不用改。
key = 工作目录名（accept_part2 / no_stats），二级 key = OpenAlex W 号。
"""

FALLBACK: dict[str, dict] = {
    "accept_part2": {
        "W7116343105": dict(
            authors=[("Waziana", "Winia"), ("Andewi", "Widi"), ("Wibisono", "Damar"),
                     ("Hastomo", "Tommy"), ("Muslihudin", "Muhamad")],
            journal="Applied Research on English Language",
            volume="14", issue="4", page="77-114",
            publisher="University of Isfahan", issn=["2252-0198", "2322-5343"],
            date=[2025, 11, 1], doi="10.22108/are.2025.145896.2564",
            note="期刊名按 ISSN 2252-0198 / 10.22108 归一为英文刊名（OpenAlex 给的是波斯语转写 + 双语重复）",
        ),
        "W7219667075": dict(
            authors=[("Hussein", "Ziad Ahmed"), ("Abdul Karim", "Shler Hussein")],
            journal="Journal of Sport Science", volume="18", issue="69", page=None,
            publisher="University of Diyala", issn=["2074-6032", "2710-5016"],
            date=[2026, 9, 1], doi="10.26400/sep./69/2",
            note="OpenAlex 同时给了两条阿拉伯文重复作者，已去重，仅保留英文拉丁拼写",
        ),
    },
    "no_stats": {
        "W7219417616": dict(
            authors=[("Kudnok", "Nipapan"), ("Keeratichamroen", "Wasana")],
            journal="Journal of MCU Nakhondhat", volume="13", issue="10", page=None,
            publisher="Mahachulalongkornrajavidyalaya University", issn=["3027-8597"],
            date=[2026, 9, 6], doi=None,
            note="原表与 OpenAlex 均无 DOI",
        ),
        "W7223137596": dict(
            authors=[("Sun", "Xiaoyu"), ("Meng", "Wenjie"), ("Zhang", "Xuesong"),
                     ("Shi", "Jinhua"), ("Lu", "Husheng")],
            journal="Journal of Library and Information Sciences in Agriculture",
            volume="38", issue="8", page="131-141",
            publisher="Chinese Academy of Agricultural Sciences", issn=["1002-1248"],
            date=[2026, 8, 1], doi="10.13998/j.cnki.issn1002-1248.26-0062",
            note="OpenAlex 第一条 authorship 是逗号拼成一整串，作者按原串人工拆分",
        ),
        "W7225962518": dict(
            authors=[("Bian", "Lu"), ("Xia", "Dandan"), ("Kong", "Lizhen"), ("Xing", "Ling"),
                     ("Gao", "Haiyan"), ("Qian", "Yuan"), ("Shi", "Wentao"), ("Ni", "Jing")],
            journal="Huli Yanjiu", volume=None, issue=None, page="1178-1184",
            publisher="", issn=["1009-6493"],
            date=[2026, 4, 1], doi=None,
            note='原表与 OpenAlex 均无 DOI；"铃 邢" 按姓氏 邢=Xing、名 铃=Ling 规范化',
        ),
    },
}
