"""第 ⓪ 步：按布尔检索式从 OpenAlex 拉候选文献。

输入是 WoS 风格的 `TS = ("a") AND ("b")`，输出是一张可直接送进筛选的候选表：

    <out>\\search_spec.json     检索式、翻译后的过滤器、漏斗计数（可复现用）
    <out>\\search_results.csv   全字段候选表（含摘要，给筛选/归档看）
    <out>\\records.json         与流水线同构的表（row/id/doi/title/.../extra）
    <out>\\search_summary.md    漏斗 + 年份分布 + 期刊榜 + 被引 Top20

两条语义约定，跟 WoS 不完全一样，看数字时要记住：
1. `TS=` 在 WoS 里覆盖 标题+摘要+作者关键词+Keywords Plus；这里只能覆盖
   **标题+摘要**（OpenAlex 没有 Keywords Plus，keywords 也不进搜）。
2. OpenAlex 的检索是**词干化**的（forest 命中 forests），但不是短语匹配，
   `"climate change"` 加引号才是短语。

预印本默认排除：`type:article|review` 出掉 preprint 类型，再把挂在
repository（arXiv/bioRxiv/机构库）上的记录剔掉。
"""

from __future__ import annotations

import csv
import json
import re
import time
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path

from .. import config
from ..config import UserError

BASE = "https://api.openalex.org/works"
PAGE = 200
UA = "zb-paperpipe/0.1 (mailto:%s)" % config.EMAIL


def page_url(filters: str, page: int, size: int = PAGE) -> str:
    """一页的请求 URL（offset 翻页；api_key 有则带上）。

    整个项目里唯一一处 reveal=True：别的调用点（打印、探针、报错）拿到的都是打码版。
    """
    return (f"{BASE}?filter={filters}&per-page={size}&page={page}"
            f"&mailto={config.EMAIL}{config.openalex_auth(reveal=True)}")


def mask_url(url: str) -> str:
    """日志/报错里不出现 api_key 原文。"""
    return re.sub(r"(api_key=)[^&]+", r"\1***", url)


# ---------------------------------------------------------------- 检索式

def parse_ts(query: str) -> list[list[str]]:
    """`TS = ("a") AND ("b" OR "c")` -> [['a'], ['b', 'c']]。

    只支持 AND / OR 与括号、引号；遇到 NOT 直接报错（OpenAlex 的检索
    filter 不支持取反，硬做会把语义改掉）。
    """
    q = query.strip().lstrip("\ufeff")  # PowerShell 存 txt 常带 BOM
    q = re.sub(r"^\s*TS\s*=\s*", "", q, flags=re.I)
    if re.search(r"\bNOT\b", q, flags=re.I):
        raise UserError("检索式里的 NOT 暂不支持（OpenAlex 的 search 过滤器不能取反）")

    groups: list[list[str]] = []
    for part in re.split(r"\s+AND\s+", q, flags=re.I):
        part = part.strip().strip("()").strip()
        terms = [t.strip().strip("()").strip('"“”').strip()
                 for t in re.split(r"\s+OR\s+", part, flags=re.I)]
        terms = [t for t in terms if t]
        if not terms:
            raise UserError(f"有空的检索组：{part!r}")
        groups.append(terms)
    return groups


def to_filters(groups: list[list[str]], types: str, since: str | None, until: str | None) -> str:
    """把 AND 组翻成 OpenAlex filter 串。同键多个 filter 是 AND，值里 `|` 是 OR。"""
    bits = []
    for terms in groups:
        vals = "|".join(
            urllib.parse.quote(f'"{t}"', safe="") if " " in t else urllib.parse.quote(t, safe="")
            for t in terms
        )
        bits.append(f"title_and_abstract.search:{vals}")
    bits.append(f"type:{types}")
    if since:
        bits.append(f"from_publication_date:{since}")
    if until:
        bits.append(f"to_publication_date:{until}")
    return ",".join(bits)


def slugify(groups: list[list[str]]) -> str:
    raw = "_".join("-".join(t.lower() for t in g) for g in groups)
    raw = re.sub(r"[^a-z0-9]+", "-", raw).strip("-")
    return raw[:60] or "query"


# ---------------------------------------------------------------- 取数

def get_json(url: str, tries: int = 4):
    for i in range(tries):
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except Exception as exc:  # 429/5xx/超时都退避重试
            if i == tries - 1:
                hint = ""
                if "401" in str(exc) and config.api_key()[0]:
                    hint = ("\n    api_key 被拒：确认 key 有效（环境变量 OPENALEX_API_KEY "
                            "或 openalex.key 文件），或先删掉它走匿名额度")
                raise UserError(f"请求失败：{mask_url(url)}{hint}\n    {exc}")
            time.sleep(2 * (i + 1))
    return None


def abstract_of(work: dict) -> str:
    """OpenAlex 的倒排索引 → 正常顺序的摘要。"""
    idx = work.get("abstract_inverted_index") or {}
    if not idx:
        return ""
    pos: dict[int, str] = {}
    for word, places in idx.items():
        for p in places:
            pos[p] = word
    return " ".join(pos[i] for i in sorted(pos))


def authors_of(work: dict) -> str:
    names = []
    for a in work.get("authorships") or []:
        name = ((a.get("author") or {}).get("display_name") or "").strip()
        if name:
            names.append(name)
    if not names:
        return ""
    return "; ".join(names[:3]) + (" et al." if len(names) > 3 else "")


def short_id(work: dict) -> str:
    return (work.get("id") or "").rsplit("/", 1)[-1]


def fetch(filters: str, limit: int):
    """按 offset 翻页（无 key 时 cursor 不可用：meta 无 next_cursor，带 cursor 会 401）。

    OpenAlex 匿名 offset 上限 10000 条，够本阶段用。
    返回 (works, 请求数, 命中总数)。
    """
    works, reqs, page, total = [], 0, 1, None
    while len(works) < limit:
        url = page_url(filters, page, min(PAGE, limit - len(works)))
        data = get_json(url)
        reqs += 1
        total = data["meta"]["count"]
        batch = data.get("results") or []
        works.extend(batch)
        print(f"  第 {page} 页  +{len(batch)}  累计 {len(works)}/{min(total, limit)}")
        if not batch or len(works) >= total:
            break
        page += 1
        time.sleep(0.3)
    return works, reqs, total or len(works)


# ---------------------------------------------------------------- 严格复核
#
# OpenAlex 的 search 除了标题和摘要，还吃全文索引，所以会出现「词不在摘要里却命中」。
# --strict 就是本地再问一遍：这些词到底在不在我能看见的标题/摘要里。

def _term_hit(term: str, text: str) -> bool:
    """一个词（可能是短语）是否出现在文本里。

    判据：每个词都作为子串出现（所以 changes / changed 这类词尾变化也能命中），
    但不要求相邻 —— OpenAlex 本身按词元匹配，本地复核只能回答
    「标题和摘要里到底有没有这些词」。
    """
    words = [w for w in re.split(r"[^\w\u4e00-\u9fff]+", term.lower()) if w]
    return bool(words) and all(w in text for w in words)


def strict_rows(rows: list[dict], groups: list[list[str]]):
    """按检索式逐组复核，每组至少一个词命中才算过。

    返回 (留下的行, [(被剔的行, 原因)])；原因只有两种，都能给人看。
    """
    kept, dropped = [], []
    for r in rows:
        text = f'{r["title"]} {r["abstract"]}'.lower()
        if all(any(_term_hit(t, text) for t in g) for g in groups):
            kept.append(r)
        elif not r["abstract"]:
            dropped.append((r, "无摘要，无法自证"))
        else:
            dropped.append((r, "词不在标题/摘要里（疑似仅命中全文）"))
    return kept, dropped


# ---------------------------------------------------------------- 主流程

def run(args) -> int:
    raw = args.query
    if getattr(args, "file", None):
        raw = Path(args.file).read_text(encoding="utf-8-sig")
    if not raw or not raw.strip():
        raise UserError(
            "没给检索式。两种写法：\n"
            '    1) 引号包住整串：zb-paperpipe search \'TS = ("a") AND ("b")\'\n'
            "    2) 写进 txt 再用 --file（PowerShell 下更稳）"
        )
    groups = parse_ts(raw)
    query = raw.strip()
    filters = to_filters(groups, args.types, args.since, args.until)
    out = Path(args.out or (config.WORK_ROOT / ("search-" + slugify(groups))))
    out.mkdir(parents=True, exist_ok=True)

    print(f"检索式 : {query}")
    print(f"分组   : {groups}")
    print(f"过滤器 : {filters}")
    print(f"密钥   : {config.key_status()}")
    print(f"输出   : {out}\n")
    if args.dry_run:
        return 0

    works, reqs, total = fetch(filters, args.limit)

    # OpenAlex 侧已按 type 过滤，这里再兜一层：类型是 preprint、或来源是仓储的，不要
    kept, dropped_repo, seen = [], 0, {}
    for w in works:
        src = (w.get("primary_location") or {}).get("source") or {}
        if w.get("type") == "preprint":
            dropped_repo += 1
            continue
        if src.get("type") == "repository" and not args.keep_repository:
            dropped_repo += 1
            continue
        doi = (w.get("doi") or "").replace("https://doi.org/", "").lower()
        key = doi or short_id(w)
        if key in seen:
            continue
        seen[key] = True
        kept.append(w)

    old = 0
    spec_old = out / "search_spec.json"
    if spec_old.exists():
        try:
            old = int(json.loads(spec_old.read_text(encoding="utf-8")).get("kept") or 0)
        except Exception:
            old = 0
    if old and old != len(kept):
        print(f"注意：{out.name} 里原有 {old} 条结果，本次 {len(kept)} 条，即将覆盖。")
        print("      想两种结果并存，用 --out 指到另一个目录。")

    rows = []
    for i, w in enumerate(kept, 1):
        src = (w.get("primary_location") or {}).get("source") or {}
        rows.append(dict(
            row=i,
            id=short_id(w),
            doi=(w.get("doi") or "").replace("https://doi.org/", ""),
            title=(w.get("title") or w.get("display_name") or "").strip(),
            year=w.get("publication_year") or "",
            journal=src.get("display_name") or "",
            authors=authors_of(w),
            type=w.get("type") or "",
            is_oa=(w.get("open_access") or {}).get("oa_status") or "",
            cited_by=w.get("cited_by_count") or 0,
            language=w.get("language") or "",
            source_type=src.get("type") or "",
            abstract=abstract_of(w)[:1500],
        ))

    # ① 全字段表
    cols = ["row", "id", "doi", "title", "year", "journal", "authors", "type",
            "is_oa", "cited_by", "language", "source_type", "abstract"]
    with (out / "search_results.csv").open("w", encoding="utf-8-sig", newline="") as fh:
        wtr = csv.DictWriter(fh, fieldnames=cols)
        wtr.writeheader()
        wtr.writerows(rows)

    # ② 流水线同构的 records.json（要不要继续跑 meta 由人决定）
    recs = []
    for r in rows:
        recs.append(dict(
            row=r["row"], id=r["id"], doi=r["doi"], title=r["title"], year=str(r["year"]),
            journal=r["journal"], pages="", authors=r["authors"],
            extra={"openalex type": r["type"], "oa status": r["is_oa"],
                   "cited by": r["cited_by"], "source type": r["source_type"]},
        ))
    (out / "records.json").write_text(json.dumps(recs, ensure_ascii=False, indent=1), encoding="utf-8")

    # ③ --strict：本地复核，只留标题/摘要里真能看到检索词的
    strict_kept, strict_dropped = [], []
    if getattr(args, "strict", False):
        strict_kept, strict_dropped = strict_rows(rows, groups)
        with (out / "search_results_strict.csv").open(
                "w", encoding="utf-8-sig", newline="") as fh:
            wtr = csv.DictWriter(fh, fieldnames=cols)
            wtr.writeheader()
            wtr.writerows(strict_kept)

    funnel = dict(
        query=query, groups=groups, filters=filters, types=args.types,
        since=args.since, until=args.until, keep_repository=bool(args.keep_repository),
        hits_total=total, fetched=len(works), requests=reqs,
        dropped_repository_or_preprint=dropped_repo,
        kept=len(kept), duplicates=len(works) - dropped_repo - len(kept),
        strict=bool(getattr(args, "strict", False)),
        strict_kept=len(strict_kept), strict_dropped=len(strict_dropped),
        ran_at=datetime.now().strftime("%Y-%m-%d %H:%M:%S"), out=str(out),
    )
    (out / "search_spec.json").write_text(
        json.dumps(funnel, ensure_ascii=False, indent=2), encoding="utf-8")

    # ③ 摘要报告
    years: dict[str, int] = {}
    for r in rows:
        years[str(r["year"])] = years.get(str(r["year"]), 0) + 1
    journals: dict[str, int] = {}
    for r in rows:
        if r["journal"]:
            journals[r["journal"]] = journals.get(r["journal"], 0) + 1
    top_cited = sorted(rows, key=lambda r: -int(r["cited_by"]))[:20]

    lines = [f"# 检索报告：{query}", "",
             f"- 跑于：{funnel['ran_at']}", f"- 过滤器：`{filters}`",
             f"- 类型：`{args.types}`（预印本已排除）", ""]
    lines += ["## 漏斗", "",
              "| 阶段 | 条数 |", "|---|---|",
              f"| OpenAlex 命中（含预印本） | {total} |",
              f"| 类型 = {args.types} 抓取 | {len(works)} |",
              f"| 去掉仓储/预印本、去重后 | **{len(kept)}** |",
              f"| 其中被剔（仓储/预印本） | {dropped_repo} |",
              f"| 其中重复 | {funnel['duplicates']} |",
              f"| 请求数 | {reqs} |", ""]
    if getattr(args, "strict", False):
        reasons: dict[str, int] = {}
        for _r, why in strict_dropped:
            reasons[why] = reasons.get(why, 0) + 1
        lines += ["## 严格复核（--strict）", "",
                  f"只留标题/摘要里能看到检索词的：**{len(strict_kept)} / {len(rows)}**，"
                  f"剔除 {len(strict_dropped)}。", "",
                  "| 剔除原因 | 条数 |", "|---|---|"]
        lines += [f"| {k} | {v} |" for k, v in sorted(reasons.items(), key=lambda kv: -kv[1])]
        lines += ["", "被剔的条目（最多列 20）：", "", "| id | 标题 | 原因 |", "|---|---|---|"]
        lines += [f'| {r["id"]} | {r["title"][:70]} | {why} |' for r, why in strict_dropped[:20]]
        lines += [""]
    lines += ["## 年份分布", "", "| 年份 | 条数 |", "|---|---|"]
    lines += [f"| {y} | {years[y]} |" for y in sorted(years, reverse=True) if y.isdigit()]
    lines += ["", "## 期刊 Top 15", "", "| 期刊 | 条数 |", "|---|---|"]
    lines += [f"| {j} | {n} |" for j, n in sorted(journals.items(), key=lambda kv: -kv[1])[:15]]
    lines += ["", "## 被引 Top 20", "", "| 被引 | 年份 | 标题 |", "|---|---|---|"]
    lines += [f"| {r['cited_by']} | {r['year']} | {r['title'][:90]} |" for r in top_cited]
    (out / "search_summary.md").write_text("\n".join(lines) + "\n", encoding="utf-8")

    print(f"\n命中 {total}，抓 {len(works)}，去仓储/预印本 {dropped_repo}，"
          f"去重 {funnel['duplicates']}，保留 {len(kept)}")
    if getattr(args, "strict", False):
        print(f"严格复核 {len(strict_kept)} 条（剔除 {len(strict_dropped)}）"
              f" → search_results_strict.csv")
    print(f"→ {out}")
    return 0
