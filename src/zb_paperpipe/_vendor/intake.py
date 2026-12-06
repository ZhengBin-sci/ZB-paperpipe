#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""intake.py -- 把一张筛选表变成 Zotero 可导入的条目包，并尽力抓全文。

子命令
------
  inspect   读表、猜列、落 work/records.json（先跑这个，确认列没猜错）
  meta      OpenAlex + Crossref + Unpaywall 补全元数据（可续跑）
  pdf       多源级联抓 PDF（可续跑 / host 熔断 / 后台友好 / --dry-run 预演）
  adopt     认领手工下载的 PDF：按内容 DOI/标题判定归属，改名成 pdf/<W号>.pdf
  ris       生成 .ris + metadata_master.csv + 待人工获取.csv
  verify    三源一致性 + RIS 结构校验
  report    生成 Markdown 报告
  self-test 离线断言，不联网

设计约束
--------
* 只依赖标准库；读 .xlsx 需要 openpyxl（没有就先存成 CSV）。
* 所有网络步骤都可续跑：已完成的记录不会重打。
* 脚本从不写 Zotero 库，只产出 RIS；导入由人点。

Windows 下 python 常是 Store 占位符，用 DSH 自带解释器：
  C:\\Users\\Administrator\\.dsh\\dsh-runtimes\\dsh-primary-runtime\\dependencies\\python\\python.exe
"""

import argparse
import csv
import difflib
import html
import io
import json
import os
import re
import shutil
import ssl
import sys
import threading
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
MAX_BYTES = 40 * 1024 * 1024
DEFAULT_TIMEOUT = 25
OPENALEX = "https://api.openalex.org"
OPENALEX_KEY = os.environ.get("OPENALEX_API_KEY", "").strip()   # 有 key 就是独立日额度；没有则共享匿名额度
CROSSREF = "https://api.crossref.org"
UNPAYWALL = "https://api.unpaywall.org/v2"

DOI_RE = re.compile(r"10\.\d{4,9}/[^\s\"'<>]+", re.I)
DOI_RE_B = re.compile(rb"10\.\d{4,9}/[^\s\"'<>]+", re.I)   # 同一模式按字节匹配：pdf_fingerprint 读的是 bytes
WID_RE = re.compile(r"^W\d{6,}$", re.I)


def openalex_auth(url):
    """给 OpenAlex URL 追加 mailto 与 api_key。

    api_key 只从环境变量 OPENALEX_API_KEY 读，不落任何文件、不回显。
    """
    sep = "&" if "?" in url else "?"
    if MAILTO:
        url += f"{sep}mailto={MAILTO}"
        sep = "&"
    if OPENALEX_KEY:
        url += f"{sep}api_key={urllib.parse.quote(OPENALEX_KEY)}"
    return url


# ---------------------------------------------------------------- 小工具

def say(*a):
    print(*a, flush=True)


def slug(s, maxlen=120):
    s = re.sub(r"[^0-9A-Za-z._@+-]+", "_", str(s or "")).strip("_")
    return (s or "x")[:maxlen]


def norm_key(s):
    """列名归一：小写，去掉空格/点/下划线/冒号等。"""
    return re.sub(r"[^0-9a-z\u4e00-\u9fff]", "", str(s or "").lower())


def clean_text(s):
    if not s:
        return ""
    s = re.sub(r"<[^>]+>", " ", str(s))
    s = html.unescape(s)
    return re.sub(r"\s+", " ", s).strip()


def load_json(path, default):
    if not os.path.exists(path):
        return default
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception as e:
        say(f"[warn] 读不了 {path}: {e}")
        return default


def save_json(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


def clean_doi(s):
    if not s:
        return ""
    s = str(s).strip()
    m = DOI_RE.search(s)
    if m:
        return m.group(0).rstrip(".,;)]").lower()
    return ""


# ---------------------------------------------------------------- 读表

COLUMN_PATTERNS = {
    "id": ["id", "openalex", "openalexid", "workid", "wid", "编号", "文献id", "记录id", "条目id"],
    "doi": ["doi", "doi号", "doiurl", "链接", "link", "url", "文章链接", "文献链接"],
    "title": ["title", "标题", "题名", "文献标题", "篇名", "题目"],
    "year": ["year", "年份", "出版年", "年", "发表年"],
    "journal": ["journal", "journaltitle", "期刊", "期刊名", "期刊名称", "刊名",
                "来源出版物", "来源期刊", "sourcetitle", "publication", "publicationtitle"],
    "pages": ["pages", "page", "页码", "起始页", "startpage", "页"],
    "authors": ["author", "authors", "作者", "著者"],
}

# 包含匹配是"兜底"，很容易把 source read / publication status 这类筛选列吃进来
SKIP_HINT = re.compile(
    r"(read|status|code|note|flag|label|class|remark|level|是否|状态|编码|备注|已读|"
    r"审核|筛选|进度|评分|打分)")


def detect_columns(headers):
    """先按名字精确命中，再按包含关系，最后按取值形态兜底。返回 {field: header}。"""
    nmap = {h: norm_key(h) for h in headers}
    found, used = {}, set()

    for field, pats in COLUMN_PATTERNS.items():
        for want in pats:                      # 精确
            for h, n in nmap.items():
                if h in used:
                    continue
                if n == want:
                    found[field] = h
                    used.add(h)
                    break
            if field in found:
                break
        if field in found:
            continue
        for want in pats:                      # 包含（兜底，避开筛选类列名）
            for h, n in nmap.items():
                if h in used or len(want) < 4 or SKIP_HINT.search(n):
                    continue
                if want in n:
                    found[field] = h
                    used.add(h)
                    break
            if field in found:
                break
    return found


def sniff_values(rows, headers, found):
    """列名猜不出时，按取值形态认 DOI / OpenAlex ID。"""
    if "doi" not in found:
        for h in headers:
            vals = [str(r.get(h, "")) for r in rows[:20]]
            if sum(1 for v in vals if DOI_RE.search(v)) >= max(1, len(vals) // 2):
                found["doi"] = h
                break
    if "id" not in found and found.get("doi"):
        pass
    return found


def read_sheet(path, sheet_name=None):
    ext = os.path.splitext(path)[1].lower()
    if ext in (".xlsx", ".xlsm"):
        try:
            import openpyxl
        except ImportError:
            raise SystemExit("[fatal] 读 .xlsx 需要 openpyxl；先在 Excel 里另存为 CSV。")
        wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
        ws = wb[sheet_name] if sheet_name else wb[wb.sheetnames[0]]
        rows = list(ws.iter_rows(values_only=True))
        if not rows:
            raise SystemExit("[fatal] 表是空的")
        headers = [str(c).strip() if c is not None else f"col{i}" for i, c in enumerate(rows[0])]
        out = []
        for r in rows[1:]:
            if r is None or all(c in (None, "") for c in r):
                continue
            out.append({headers[i]: (r[i] if i < len(r) else None) for i in range(len(headers))})
        return headers, out
    with open(path, "r", encoding="utf-8-sig", newline="") as f:
        rd = csv.DictReader(f)
        headers = [h for h in (rd.fieldnames or []) if h is not None]
        return headers, [dict(r) for r in rd]


def build_records(headers, rows):
    found = sniff_values(rows, headers, detect_columns(headers))
    core_cols = set(found.values())
    recs = []
    for i, row in enumerate(rows, start=2):
        def g(field):
            h = found.get(field)
            return clean_text(row.get(h)) if h else ""
        rid = g("id")
        doi = clean_doi(g("doi"))
        if not rid:
            rid = doi or f"row{i}"
        extra = {}
        for h in headers:
            if h in core_cols:
                continue
            v = clean_text(row.get(h))
            if v:
                extra[h] = v
        recs.append({
            "row": i, "id": rid, "doi": doi, "title": g("title"),
            "year": g("year"), "journal": g("journal"),
            "pages": g("pages"), "authors": g("authors"), "extra": extra,
        })
    return recs, found


# ---------------------------------------------------------------- HTTP

class HostGate:
    """同一主机连续失败 2 次就跳过——SAGE/ScienceDirect 这类硬挡不该反复烧超时。"""

    def __init__(self, limit=2):
        self.limit = limit
        self.bad = {}
        self.lock = threading.Lock()

    def blocked(self, url):
        host = urllib.parse.urlparse(url).hostname or ""
        if host in GATE_EXEMPT:
            return False
        with self.lock:
            return self.bad.get(host, 0) >= self.limit

    def note(self, url, ok):
        host = urllib.parse.urlparse(url).hostname or ""
        with self.lock:
            self.bad[host] = 0 if ok else self.bad.get(host, 0) + 1


# 跳板与镜像不参与熔断：doi.org 只做 302，archive.org 本身就是最后兜底，
# 它们偶发失败不该让后面几十条直接放弃。
GATE_EXEMPT = {"doi.org", "dx.doi.org", "www.doi.org",
               "web.archive.org", "archive.org", "www.archive.org"}


def _read_resp(r, url):
    return {"ok": True, "status": r.status, "data": r.read(MAX_BYTES),
            "url": r.geturl(), "ctype": r.headers.get("Content-Type", "") or ""}


def fetch(url, timeout=DEFAULT_TIMEOUT, accept=None):
    if not isinstance(url, str) or not url.lower().startswith(("http://", "https://")):
        return {"ok": False, "status": 0, "data": b"", "url": str(url)[:80],
                "err": "bad url"}
    req = urllib.request.Request(url)
    req.add_header("User-Agent", UA)
    req.add_header("Accept", accept or
                   "text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.8")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return _read_resp(r, url)
    except urllib.error.HTTPError as e:
        try:
            body = e.read(4096)
        except Exception:
            body = b""
        return {"ok": False, "status": e.code, "data": body,
                "url": getattr(e, "url", None) or url,
                "err": f"HTTP {e.code}"}
    except Exception as e:
        # 小刊（尤其 OJS）常给自己签的证书，浏览器点了"继续"就能看，脚本直接死。
        # 只对证书错误降级重试一次，别的一律不动。
        if "CERTIFICATE_VERIFY_FAILED" in str(e) or "certificate verify failed" in str(e):
            try:
                ctx = ssl._create_unverified_context()
                with urllib.request.urlopen(req, timeout=timeout, context=ctx) as r:
                    out = _read_resp(r, url)
                    out["insecure"] = True
                    return out
            except urllib.error.HTTPError as e2:
                return {"ok": False, "status": e2.code, "data": b"",
                        "url": getattr(e2, "url", None) or url, "err": f"HTTP {e2.code}"}
            except Exception as e2:
                return {"ok": False, "status": 0, "data": b"", "url": url,
                        "err": f"SSL 降级后仍失败: {str(e2)[:80]}"}
        return {"ok": False, "status": 0, "data": b"", "url": url,
                "err": f"{type(e).__name__}: {str(e)[:100]}"}


def get_json(url, timeout=DEFAULT_TIMEOUT, retries=2):
    """429/5xx 退避重试——OpenAlex 与 Crossref 并发一高就 429，不重试等于白跑。"""
    last = "fail"
    for attempt in range(retries + 1):
        r = fetch(url, timeout=timeout, accept="application/json")
        if r["ok"]:
            try:
                return json.loads(r["data"].decode("utf-8", "replace")), ""
            except Exception as e:
                return None, f"json: {e}"
        last = r.get("err", "fail")
        if r.get("status") in (429, 500, 502, 503, 504) and attempt < retries:
            time.sleep(2 * (attempt + 1))
            continue
        break
    return None, last


def looks_pdf(b):
    if not b:
        return False
    return b.lstrip()[:5] == b"%PDF-"


# ---------------------------------------------------------------- inspect

def cmd_inspect(args):
    ws = args.work
    os.makedirs(ws, exist_ok=True)
    headers, rows = read_sheet(args.sheet, args.sheet_name)
    recs, found = build_records(headers, rows)
    save_json(os.path.join(ws, "records.json"), recs)

    say(f"表: {args.sheet}")
    say(f"行: {len(recs)}  列: {len(headers)}")
    say("")
    say("列映射:")
    for field in ("id", "doi", "title", "year", "journal", "pages", "authors"):
        hit = found.get(field)
        say(f"  {field:8s} <- {hit!r}" if hit else f"  {field:8s} <- (无)")
    say("")
    say("样例:")
    for r in recs[:5]:
        say(f"  [{r['id']}] doi={r['doi'] or '-'}  {r['title'][:60]}")
    say("")
    missing = [f for f in ("id", "title") if not found.get(f)]
    if missing:
        say(f"[warn] 缺列 {missing}；可用 --id-column / --title-column 手动指定")
    no_doi = sum(1 for r in recs if not r["doi"])
    if no_doi:
        say(f"[warn] {no_doi} 条没有 DOI，元数据只能靠 OpenAlex ID 或标题检索")
    say(f"\n已写 {os.path.join(ws, 'records.json')}")
    return 0


# ---------------------------------------------------------------- meta

def fetch_openalex(rec):
    rid = rec["id"] if WID_RE.match(rec["id"] or "") else ""
    if rid:
        url = f"{OPENALEX}/works/{rid}"
    elif rec["doi"]:
        url = f"{OPENALEX}/works/doi:{rec['doi']}"
    else:
        q = urllib.parse.quote(rec["title"][:160])
        url = f"{OPENALEX}/works?filter=title.search:{q}&per-page=3"
    url = openalex_auth(url)
    data, err = get_json(url)
    if data is None:
        return None, err
    if "results" in data:
        data = data["results"][0] if data["results"] else None
    return data, ("" if data else "not found")


def fetch_crossref(rec):
    if not rec["doi"]:
        return None, "no doi"
    url = f"{CROSSREF}/works/{urllib.parse.quote(rec['doi'])}"
    if MAILTO:
        url += f"?mailto={MAILTO}"
    data, err = get_json(url)
    if not data:
        return None, err
    return data.get("message"), ""


def fetch_unpaywall(rec):
    if not rec["doi"]:
        return None, "no doi"
    url = f"{UNPAYWALL}/{urllib.parse.quote(rec['doi'])}"
    if MAILTO:
        url += f"?email={MAILTO}"
    data, err = get_json(url)
    if not data:
        return None, err
    return data, ""


MAILTO = os.environ.get("INTAKE_MAILTO", "")


def cmd_meta(args):
    global MAILTO
    if args.email:
        MAILTO = args.email
    ws = args.work
    recs = load_json(os.path.join(ws, "records.json"), None)
    if not recs:
        raise SystemExit("[fatal] 先跑 inspect")
    raw = load_json(os.path.join(ws, "raw_metadata.json"), {})
    if args.only:
        want = set(args.only.split(","))
        recs = [r for r in recs if r["id"] in want]
    if args.retry_failed:
        for k, v in raw.items():
            if not (v.get("openalex") or v.get("crossref")):
                v["_done"] = False
        save_json(os.path.join(ws, "raw_metadata.json"), raw)
    if getattr(args, "retry_missing", False):
        n = 0
        for k, v in raw.items():
            # 只差一个源（典型：OpenAlex 被 429 打穿，Crossref 已经拿到）
            have = [bool(v.get("openalex")), bool(v.get("crossref")), bool(v.get("unpaywall"))]
            if any(have) and not all(have):
                v["_done"] = False
                v["_fails"] = 0
                n += 1
        save_json(os.path.join(ws, "raw_metadata.json"), raw)
        say(f"[retry-missing] 重置 {n} 条只差某个源的条目")

    todo = [r for r in recs if not raw.get(r["id"], {}).get("_done")]
    skip = len(recs) - len(todo)
    say(f"待补 {len(todo)} / {len(recs)} 条" + (f"（{skip} 条已完成）" if skip else ""))
    lock = threading.Lock()
    path = os.path.join(ws, "raw_metadata.json")

    def work(rec):
        key = rec["id"]
        oa, e1 = fetch_openalex(rec)
        time.sleep(args.sleep)
        cr, e2 = fetch_crossref(rec)
        time.sleep(args.sleep)
        up, e3 = fetch_unpaywall(rec)
        time.sleep(args.sleep)
        with lock:
            prev = raw.get(key, {})
            got_any = bool(oa or cr)
            fails = 0 if got_any else prev.get("_fails", 0) + 1
            raw[key] = {"openalex": oa, "crossref": cr, "unpaywall": up,
                        "errors": [x for x in (e1, e2, e3) if x],
                        "_fails": fails,
                        # 三源全灭多半是 429/网络抖动：留个尾巴，重跑时会再试（上限 3 次）
                        "_done": got_any or fails >= 3}
            save_json(path, raw)
            oa_status = ((up or {}).get("oa_status")
                         or (oa or {}).get("open_access", {}).get("oa_status") or "?")
            done = sum(1 for v in raw.values() if v.get("_done"))
        say(f"[{done}/{len(recs)}] {key}  oa={oa_status}  cr={'ok' if cr else 'no'}  "
            f"up={'ok' if up else 'no'}")

    if args.jobs > 1:
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(max_workers=args.jobs) as ex:
            list(ex.map(work, todo))
    else:
        for rec in todo:
            work(rec)

    done = sum(1 for v in raw.values() if v.get("_done"))
    say(f"\n完成 {done} 条 -> {path}")
    return 0


# ---------------------------------------------------------------- pdf

META_PDF = [
    re.compile(r'<meta[^>]+name=["\']citation_pdf_url["\'][^>]*?content=["\']([^"\']+)', re.I),
    re.compile(r'<meta[^>]+content=["\']([^"\']+)["\'][^>]*?name=["\']citation_pdf_url', re.I),
]
A_HREF = re.compile(r'href=["\']([^"\']+)["\']', re.I)
PDFISH = re.compile(r"(\.pdf($|[?#])|/pdf/|pdfft|/download/|bitstream|/fulltext)", re.I)
OJS_VIEW = re.compile(r"/article/view/([^/?#]+)/([^/?#]+)")


def scrape_pdf_links(page_url, body, base_url=None):
    txt = body.decode("utf-8", "replace") if isinstance(body, bytes) else body
    out = []
    for rx in META_PDF:
        out += [html.unescape(x) for x in rx.findall(txt)]
    for href in A_HREF.findall(txt):
        h = html.unescape(href)
        if PDFISH.search(h) and not h.lower().startswith(("javascript:", "#")):
            out.append(h)
    seen, urls = set(), []
    for u in out:
        u = urllib.parse.urljoin(base_url or page_url, u.strip())
        if u not in seen:
            seen.add(u)
            urls.append(u)
    return urls[:8]


def candidates_from_meta(rec, m):
    """从 OpenAlex / Crossref / Unpaywall 里收集候选：pdf 直链和落地页。"""
    pdfs, pages = [], []
    up = (m or {}).get("unpaywall") or {}
    oa = (m or {}).get("openalex") or {}
    cr = (m or {}).get("crossref") or {}

    for loc in (up.get("oa_locations") or [])[:6]:
        for u in (loc.get("url_for_pdf"), loc.get("url")):
            if u:
                (pdfs if PDFISH.search(u) or u.lower().endswith(".pdf") else pages).append(u)

    for loc in [oa.get("best_oa_location"), oa.get("primary_location")] + (oa.get("locations") or [])[:6]:
        if not loc:
            continue
        for u in (loc.get("pdf_url"), loc.get("landing_page_url")):
            if u:
                (pdfs if PDFISH.search(u) else pages).append(u)

    for link in (cr.get("link") or []):
        u = link.get("URL")
        if u and "pdf" in (link.get("content-type") or "").lower():
            pdfs.append(u)

    if rec["doi"]:
        pages.append(f"https://doi.org/{rec['doi']}")
    landing = (up.get("best_oa_location") or {}).get("url_for_landing_page")
    if isinstance(landing, str) and landing:
        pages.append(landing)

    def dedup(seq):
        seen, out = set(), []
        for u in seq:
            if u and u not in seen:
                seen.add(u)
                out.append(u)
        return out

    return dedup(pdfs), dedup(pages)


def arxiv_by_title(title, timeout=DEFAULT_TIMEOUT):
    if not title:
        return None
    q = urllib.parse.quote(f'ti:"{title[:180]}"')
    url = f"http://export.arxiv.org/api/query?search_query={q}&max_results=5"
    r = fetch(url, timeout=timeout, accept="application/atom+xml")
    if not r["ok"]:
        return None
    txt = r["data"].decode("utf-8", "replace")
    entries = re.findall(r"<entry>(.*?)</entry>", txt, re.S)
    if not entries:
        return None
    t_norm = re.sub(r"[^a-z0-9]+", "", title.lower())
    for e in entries:
        t = re.search(r"<title>(.*?)</title>", e, re.S)
        cid = re.search(r"<id>http://arxiv\.org/abs/([^<]+)</id>", e)
        if not (t and cid):
            continue
        cand = re.sub(r"[^a-z0-9]+", "", clean_text(t.group(1)).lower())
        if cand and (cand == t_norm or cand.startswith(t_norm[:40]) or t_norm.startswith(cand[:40])):
            return f"http://arxiv.org/pdf/{cid.group(1)}"
    return None


def s2_pdf(doi, timeout=DEFAULT_TIMEOUT):
    if not doi:
        return None
    url = (f"https://api.semanticscholar.org/graph/v1/paper/DOI:{urllib.parse.quote(doi)}"
           f"?fields=openAccessPdf,externalIds")
    d, _ = get_json(url, timeout=timeout)
    if not d:
        return None
    return ((d.get("openAccessPdf") or {}).get("url")) or None


def openaire_pdf(doi, timeout=DEFAULT_TIMEOUT):
    if not doi:
        return None
    url = (f"https://api.openaire.eu/search/publications?doi={urllib.parse.quote(doi)}"
           f"&format=json")
    r = fetch(url, timeout=timeout, accept="application/json")
    if not r["ok"]:
        return None
    txt = r["data"].decode("utf-8", "replace")
    m = re.findall(r'"(?:url|webresource)"?:\s*"([^"]+\.pdf)"', txt, re.I)
    return html.unescape(m[0]) if m else None


def doaj_pdf(doi, timeout=DEFAULT_TIMEOUT):
    if not doi:
        return None
    url = f"https://doaj.org/api/search/articles/doi:{urllib.parse.quote(doi)}"
    d, _ = get_json(url, timeout=timeout)
    if not d:
        return None
    for res in d.get("results") or []:
        for link in ((res.get("bibjson") or {}).get("link") or []):
            u = link.get("url")
            if u and "fulltext" in (link.get("type") or "").lower() and PDFISH.search(u):
                return u
    return None


def wayback(url):
    return "https://web.archive.org/web/2id_/" + url


def resolve_one(rec, m, gate, timeout, tries):
    """返回 (bytes, meta) 或 (None, reason)。tries 里记过程，便于报告。"""
    pdfs, pages = candidates_from_meta(rec, m)
    seen = set()

    def try_pdf(url):
        if url in seen or gate.blocked(url):
            return None
        seen.add(url)
        r = fetch(url, timeout=timeout, accept="application/pdf,*/*")
        # 按重定向后的真实主机记账：doi.org 只是跳板，403 该记在出版商头上
        gate.note(r["url"] or url, r["ok"] and looks_pdf(r["data"]))
        if r["ok"] and looks_pdf(r["data"]):
            return {"data": r["data"], "source": "直链", "url": r["url"]}
        tries.append(f"{url} -> {r.get('err') or 'not pdf'}")
        return None

    for url in pdfs:
        got = try_pdf(url)
        if got:
            return got, ""

    for url in pdfs[:6]:
        wb = wayback(url)
        if gate.blocked(wb):
            continue
        got = try_pdf(wb)
        if got:
            got["source"] = "Wayback"
            return got, ""

    page_pdf_candidates = []
    for url in pages[:8]:
        if gate.blocked(url):
            continue
        r = fetch(url, timeout=timeout)
        gate.note(r["url"] or url, r["ok"])
        if not r["ok"]:
            tries.append(f"{url} -> {r.get('err')}")
            continue
        if looks_pdf(r["data"]):
            return {"data": r["data"], "source": "直链", "url": r["url"]}, ""
        links = scrape_pdf_links(r["url"], r["data"])
        page_pdf_candidates += links
        for lk in links:
            if lk not in seen:
                seen.add(lk)          # 先试一次，失败再进候选池
                rr = fetch(lk, timeout=timeout, accept="application/pdf,*/*")
                gate.note(rr["url"] or lk, rr["ok"] and looks_pdf(rr["data"]))
                if rr["ok"] and looks_pdf(rr["data"]):
                    return {"data": rr["data"], "source": "落地页", "url": rr["url"]}, ""
                tries.append(f"{lk} -> {rr.get('err') or 'not pdf'}")
        for lk in links:
            dl = OJS_VIEW.sub(r"/article/download/\1/\2", lk)
            if dl != lk and dl not in seen:
                seen.add(dl)
                rr = fetch(dl, timeout=timeout, accept="application/pdf,*/*")
                gate.note(rr["url"] or dl, rr["ok"] and looks_pdf(rr["data"]))
                if rr["ok"] and looks_pdf(rr["data"]):
                    return {"data": rr["data"], "source": "落地页", "url": rr["url"]}, ""
                tries.append(f"{dl} -> {rr.get('err') or 'not pdf'}")

    for fn, label in ((lambda: s2_pdf(rec["doi"], timeout), "Semantic Scholar"),
                      (lambda: arxiv_by_title(rec["title"], timeout), "arXiv"),
                      (lambda: openaire_pdf(rec["doi"], timeout), "OpenAIRE"),
                      (lambda: doaj_pdf(rec["doi"], timeout), "DOAJ")):
        try:
            u = fn()
        except Exception as e:
            tries.append(f"{label} -> {e}")
            continue
        if not u or gate.blocked(u):
            continue
        got = try_pdf(u)
        if got:
            got["source"] = label
            return got, ""

    for lk in page_pdf_candidates[:8]:
        got = try_pdf(wayback(lk))
        if got:
            got["source"] = "Wayback"
            return got, ""

    return None, "no retrievable OA copy"


def classify_failure(tries):
    blob = " ".join(tries).lower()
    if "http 403" in blob:
        return "出版商拒脚本(403)"
    if "timeout" in blob or "timed out" in blob:
        return "站点连不上(超时)"
    if "http 401" in blob or "http 402" in blob:
        return "需订阅/付费"
    if "http 404" in blob:
        return "链接失效(404)"
    if "not pdf" in blob:
        return "落地页没给 PDF（疑似反爬）"
    if "ssl" in blob or "certificate" in blob:
        return "证书错误"
    return "无公开副本"


def cmd_pdf(args):
    ws = args.work
    recs = load_json(os.path.join(ws, "records.json"), None)
    if not recs:
        raise SystemExit("[fatal] 先跑 inspect")
    raw = load_json(os.path.join(ws, "raw_metadata.json"), {})
    log = load_json(os.path.join(ws, "pdf_log.json"), {})
    pdfdir = os.path.join(ws, "pdf")
    os.makedirs(pdfdir, exist_ok=True)
    if args.only:
        want = set(args.only.split(","))
        recs = [r for r in recs if r["id"] in want]

    gate, lock = HostGate(), threading.Lock()
    todo = []
    for rec in recs:
        dest = os.path.join(pdfdir, slug(rec["id"]) + ".pdf")
        if os.path.exists(dest) and os.path.getsize(dest) > 20000:
            log[rec["id"]] = dict(log.get(rec["id"], {}), status="ok",
                                  bytes=os.path.getsize(dest), source="已存在")
            continue
        if log.get(rec["id"], {}).get("status") == "ok" and not args.only:
            continue
        todo.append(rec)

    say(f"待抓 {len(todo)} / {len(recs)} 条（其余已就绪）")
    if args.dry_run:
        for rec in todo:
            pdfs, pages = candidates_from_meta(rec, raw.get(rec["id"], {}))
            say(f"\n[{rec['id']}] pdf候选={len(pdfs)} 落地页={len(pages)}")
            for u in (pdfs + pages)[:6]:
                say(f"   {u}")
        return 0

    def work(rec):
        rid = rec["id"]
        if args.delay and todo.index(rec):
            time.sleep(args.delay)
        tries = []
        got, reason = resolve_one(rec, raw.get(rid, {}), gate, args.timeout, tries)
        entry = {"tries": tries[-12:]}
        if got:
            dest = os.path.join(pdfdir, slug(rid) + ".pdf")
            with open(dest, "wb") as f:
                f.write(got["data"])
            entry.update(status="ok", bytes=len(got["data"]),
                         source=got["source"], url=got["url"])
            say(f"[ok]   {rid}  {len(got['data']):>9,} B  <- {got['source']}")
        else:
            entry.update(status="missing", reason=reason,
                         failure=classify_failure(tries))
            say(f"[miss] {rid}  {reason}  ({entry['failure']})")
        with lock:
            log[rid] = entry
            save_json(os.path.join(ws, "pdf_log.json"), log)

    if args.jobs > 1:
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(max_workers=args.jobs) as ex:
            list(ex.map(work, todo))
    else:
        for r in todo:
            work(r)

    ok = sum(1 for v in log.values() if v.get("status") == "ok")
    say(f"\nPDF: {ok}/{len(recs)}  -> {pdfdir}")
    missing = [r["id"] for r in recs if log.get(r["id"], {}).get("status") != "ok"]
    if missing:
        say("未拿到: " + ", ".join(missing))
        say("下一步: 看 work/待人工获取.csv（ris 子命令会生成），或用浏览器/机构账号手动补")
    return 0


# ---------------------------------------------------------------- adopt
# 手工下载的 PDF 认领：只信文件内容，不信文件名。
# 已经见过真实事故：文件叫 W4403561329.pdf，内容其实是 10.1016/j.caeai.2023.100199（W4390414972）。

XMP_DOI = [
    re.compile(rb"<prism:doi>\s*([^<]{6,80})</prism:doi>", re.I),
    re.compile(rb"<pdfx:doi>\s*([^<]{6,80})</pdfx:doi>", re.I),
    re.compile(rb"<crossmark:DOI>\s*([^<]{6,80})</crossmark:DOI>", re.I),
    re.compile(rb"<dc:identifier>\s*(10\.\d{4,9}/[^<\s]{3,60})</dc:identifier>", re.I),
    # 出版商水印：Downloaded from https://onlinelibrary.wiley.com/doi/10.1111/ijal.70186 by ...
    re.compile(rb"doi/(10\.\d{4,9}/[A-Za-z0-9._;()/:+-]{3,60})"),
]
XMP_TITLE = re.compile(rb"<dc:title>(.*?)</dc:title>", re.S | re.I)
JUNK_TITLE = re.compile(r"(?i)^(wiley_logo|print|untitled|microsoft word.*|document\d*|\s*)$")
DOI_SUFFIX = re.compile(r"^[a-z]{2,12}\.\d{3,8}$")


def pdf_fingerprint(path, maxread=4 * 1024 * 1024):
    """读 PDF 头部 + XMP，返回 (dois, title, encrypted)。不解析正文流，够用且快。"""
    with open(path, "rb") as f:
        b = f.read(maxread)
    dois, title = [], ""
    for pat in XMP_DOI:
        for m in pat.finditer(b):
            d = clean_doi(m.group(1).decode("latin-1", "replace"))
            if d and d not in dois:
                dois.append(d)
    if not dois:
        # 兜底：整个头部里出现次数最多的 10.x/y（避开参考文献里的几十个 DOI）
        hits = [clean_doi(x.decode("latin-1", "replace")) for x in DOI_RE_B.findall(b)]
        hits = [h for h in hits if h]
        if hits:
            dois = [max(set(hits), key=hits.count)]
    for m in XMP_TITLE.finditer(b):
        t = clean_text(m.group(1).decode("utf-8", "replace"))
        if t and not JUNK_TITLE.match(t):
            title = t
            break
    return dois, title, (b"/Encrypt" in b[:4000])


def filename_hints(name):
    """从文件名里能读到什么：W 号 / DOI / DOI 后缀（如 ijal.70186）。"""
    stem = os.path.splitext(os.path.basename(name))[0]
    out = {"id": "", "doi": "", "suffix": ""}
    m = re.search(r"\bW\d{6,}\b", stem)
    if m:
        out["id"] = m.group(0).upper()
    d = clean_doi(stem)
    if not d:
        # 有的下载器把 DOI 里的 / 换成 _：10.1016_j.caeai.2023.100199.pdf
        d = clean_doi(re.sub(r"(10\.\d{4,9})_+([A-Za-z0-9])", r"\1/\2", stem))
    if d:
        out["doi"] = d
    low = stem.lower()
    if DOI_SUFFIX.match(low):
        out["suffix"] = low
    return out


def has_publisher_watermark(path, maxread=2 * 1024 * 1024):
    """正式版 PDF 常带出版商水印（Wiley / T&F / SAGE 的 "Downloaded from"）。
    同一篇文章有两个文件时，优先留带水印的正式版，而不是体积大的那份。"""
    try:
        with open(path, "rb") as f:
            b = f.read(maxread)
    except Exception:
        return False
    return (b"Downloaded from" in b) or (b"onlinelibrary.wiley.com" in b) \
        or (b"tandfonline.com" in b) or (b"journals.sagepub.com" in b)


def build_index(recs, raw):
    """doi→id、DOI 后缀→id、规范化标题列表。"""
    by_doi, by_suffix, titles = {}, {}, []
    for rec in recs:
        rid = rec["id"]
        cands = [rec.get("doi") or ""]
        cr = (raw.get(rid) or {}).get("crossref") or {}
        cands.append(cr.get("DOI") or "")
        for d in cands:
            d = clean_doi(d)
            if d:
                by_doi.setdefault(d, rid)
                suf = d.split("/", 1)[1] if "/" in d else ""
                if suf:
                    by_suffix.setdefault(suf.lower(), rid)
        titles.append((rid, norm_title(rec.get("title") or "")))
    return by_doi, by_suffix, titles


def norm_title(s):
    s = unicodedata.normalize("NFKD", str(s or "").lower())
    s = s.replace("\u2010", "-").replace("\u2011", "-").replace("\u2013", "-")
    s = s.replace("\u2019", "'").replace("\u201c", " ").replace("\u201d", " ")
    return re.sub(r"[^a-z0-9\u4e00-\u9fff ]+", " ", s).strip()


def best_title_match(title, titles, floor=0.86):
    nt = norm_title(title)
    if len(nt) < 25:
        return "", 0.0
    best, score = "", 0.0
    for rid, t in titles:
        if not t:
            continue
        r = difflib.SequenceMatcher(None, nt, t).ratio()
        if r > score:
            best, score = rid, r
    return (best, round(score, 2)) if score >= floor else ("", round(score, 2))


def cmd_adopt(args):
    ws = args.work
    recs = load_json(os.path.join(ws, "records.json"), None)
    if not recs:
        raise SystemExit("[fatal] 先跑 inspect")
    raw = load_json(os.path.join(ws, "raw_metadata.json"), {})
    log = load_json(os.path.join(ws, "pdf_log.json"), {})
    pdfdir = os.path.join(ws, "pdf")
    os.makedirs(pdfdir, exist_ok=True)
    src = args.src or os.path.join(ws, "pdf-add")
    if not os.path.isdir(src):
        raise SystemExit(f"[fatal] 源目录不存在：{src}\n  用法：adopt --src <你放 PDF 的目录>")

    by_doi, by_suffix, titles = build_index(recs, raw)
    known = {r["id"] for r in recs}
    files = sorted(f for f in os.listdir(src) if f.lower().endswith(".pdf"))
    if not files:
        say(f"[warn] {src} 里没有 .pdf")
        return 0

    plan, unmatched = [], []
    for fn in files:
        path = os.path.join(src, fn)
        dois, title, enc = pdf_fingerprint(path)
        hints = filename_hints(fn)
        rid, how = "", ""
        for d in dois:                                  # ① 内容里的 DOI
            if d in by_doi:
                rid, how = by_doi[d], f"内容DOI {d}"
                break
        if not rid and hints["doi"] and hints["doi"] in by_doi:   # ② 文件名里的 DOI
            rid, how = by_doi[hints["doi"]], f"文件名DOI {hints['doi']}"
        if not rid and hints["suffix"] and hints["suffix"] in by_suffix:  # ③ DOI 后缀
            rid, how = by_suffix[hints["suffix"]], f"文件名后缀 {hints['suffix']}"
        if not rid and hints["id"] and hints["id"] in known:      # ④ W 号（最低置信）
            rid, how = hints["id"], f"文件名W号 {hints['id']}"
        if not rid and title:                            # ⑤ 标题模糊匹配
            rid, score = best_title_match(title, titles)
            if rid:
                how = f"内容标题 {score}"
        if not rid:
            unmatched.append((fn, dois[:2], title[:80]))
            continue
        # 文件名与内容打架时，以内容为准并喊出来
        clash = hints["id"] and hints["id"] != rid
        plan.append({"src": path, "name": fn, "id": rid, "how": how,
                     "bytes": os.path.getsize(path), "clash": clash,
                     "enc": enc, "title": title})

    # 同一 id 多个文件：优先带出版商水印的正式版，其次体积大的
    by_id = {}
    for p in plan:
        p["published"] = has_publisher_watermark(p["src"])
        cur = by_id.get(p["id"])
        if not cur:
            by_id[p["id"]] = p
            continue
        rank = lambda x: (1 if x["published"] else 0, x["bytes"])
        if rank(p) > rank(cur):
            p.setdefault("other", cur["name"])
            cur["dup_of"] = True
            by_id[p["id"]] = p
        else:
            p["dup_of"] = True
            cur.setdefault("other", p["name"])

    say(f"源目录 {src}\n识别 {len(plan)}/{len(files)} 个 PDF，涉及 {len(by_id)} 条记录")
    say("")
    say(f"{'原文件名':<56} {'目标':<13} {'依据':<26} 动作")
    say("-" * 122)
    moved = dup = 0
    for p in plan:
        dest = os.path.join(pdfdir, slug(p["id"]) + ".pdf")
        if p.get("dup_of"):
            act = f"重复，留 {by_id[p['id']]['name'][:30]}"
            dup += 1
        elif os.path.exists(dest) and os.path.getsize(dest) > 20000:
            if p["bytes"] > os.path.getsize(dest):
                act = "替换（新文件更大）"
            else:
                act = "已有，保留原文件"
        else:
            act = "改名入库"
        flag = " ⚠文件名不符" if p["clash"] else ""
        say(f"{p['name'][:54]:<56} {p['id']:<13} {p['how'][:24]:<26} {act}{flag}")
        if act in ("改名入库", "替换（新文件更大）"):
            if args.dry_run:
                continue
            if args.copy:
                shutil.copy2(p["src"], dest)
            else:
                os.replace(p["src"], dest)
            log[p["id"]] = {"status": "ok", "bytes": os.path.getsize(dest),
                            "source": "manual", "orig_name": p["name"],
                            "via": p["how"], "url": ""}
            moved += 1
    if unmatched:
        say("")
        say(f"未识别 {len(unmatched)} 个（保持原样，请人工改名成 pdf/<W号>.pdf 或放进待人工清单）：")
        for fn, dois, t in unmatched:
            say(f"  - {fn}")
            if dois:
                say(f"      内容 DOI: {', '.join(dois)}")
            if t:
                say(f"      内容标题: {t}")
    if not args.dry_run:
        save_json(os.path.join(ws, "pdf_log.json"), log)
    ok = sum(1 for v in log.values() if v.get("status") == "ok")
    say("")
    say(f"入库 {moved} 个，重复 {dup} 个；当前 pdf/ 覆盖 {ok}/{len(recs)}"
        + ("（dry-run 未落盘）" if args.dry_run else ""))
    if moved and not args.dry_run:
        say("下一步：ris 重新生成（会自动带上 L1 附件）→ verify → report")
    return 0


# ---------------------------------------------------------------- ris

TYPE_MAP = {"journal-article": "JOUR", "proceedings-article": "CPAPER",
            "book-chapter": "CHAP", "posted-content": "UNPB", "report": "RPRT",
            "dissertation": "THES"}


def inverted_to_text(inv):
    if not isinstance(inv, dict) or not inv:
        return ""
    pos = []
    for word, idxs in inv.items():
        for i in idxs:
            pos.append((i, word))
    pos.sort()
    return " ".join(w for _, w in pos)


def authors_of(m):
    cr = (m or {}).get("crossref") or {}
    out = []
    for a in cr.get("author") or []:
        fam, giv = (a.get("family") or "").strip(), (a.get("given") or "").strip()
        if fam:
            out.append(f"{fam}, {giv}" if giv else fam)
        elif a.get("name"):
            out.append(a["name"].strip())
    if out:
        return out
    oa = (m or {}).get("openalex") or {}
    for a in (oa.get("authorships") or []):
        n = ((a.get("author") or {}).get("display_name") or "").strip()
        if n:
            parts = n.split()
            out.append(f"{parts[-1]}, {' '.join(parts[:-1])}" if len(parts) > 1 else n)
    return out


def date_of(m):
    cr = (m or {}).get("crossref") or {}
    for key in ("issued", "published-print", "published-online", "created"):
        parts = ((cr.get(key) or {}).get("date-parts") or [[]])[0]
        if parts and parts[0]:
            y = int(parts[0])
            mo = int(parts[1]) if len(parts) > 1 and parts[1] else 0
            d = int(parts[2]) if len(parts) > 2 and parts[2] else 0
            return y, (f"{y:04d}-{mo:02d}-{d:02d}" if mo and d else
                       f"{y:04d}-{mo:02d}" if mo else f"{y:04d}")
    return 0, ""


def ris_line(tag, value):
    v = re.sub(r"\s+", " ", str(value or "")).strip()
    return f"{tag}  - {v}" if v else ""


# 出版商家族：特殊渠道/文献传递通常按"哪家出版社"分流，先归一到家族，再保留原文
PUBLISHER_FAMILIES = [
    ("elsevier", "Elsevier"),
    ("wiley", "Wiley"),
    ("blackwell", "Wiley"),
    ("springer", "Springer Nature"),
    ("nature portfolio", "Springer Nature"),
    ("bmc", "Springer Nature"),
    ("taylor & francis", "Taylor & Francis"),
    ("informa", "Taylor & Francis"),
    ("routledge", "Taylor & Francis"),
    ("sage", "SAGE"),
    ("ieee", "IEEE"),
    ("mdpi", "MDPI"),
    ("frontiers", "Frontiers"),
    ("emerald", "Emerald"),
    ("wolters kluwer", "Wolters Kluwer"),
    ("lippincott", "Wolters Kluwer"),
    ("ovid", "Wolters Kluwer"),
    ("oxford university press", "Oxford UP"),
    ("cambridge university press", "Cambridge UP"),
    ("association for computing machinery", "ACM"),
    ("public library of science", "PLOS"),
    ("plos", "PLOS"),
    ("american medical association", "AMA"),
    ("american chemical society", "ACS"),
    ("american psychological association", "APA"),
    ("bmj", "BMJ"),
    ("jstor", "JSTOR"),
    ("mit press", "MIT Press"),
    ("de gruyter", "De Gruyter"),
    ("brill", "Brill"),
    ("karger", "Karger"),
    ("thieme", "Thieme"),
]

# Crossref 没给 publisher 时按 DOI 前缀兜底（前缀是出版商注册的，基本可靠）
PREFIX_FAMILY = {
    "10.1016": "Elsevier", "10.1007": "Springer Nature", "10.1057": "Springer Nature",
    "10.1038": "Springer Nature", "10.1186": "Springer Nature", "10.1111": "Wiley",
    "10.1002": "Wiley", "10.1080": "Taylor & Francis", "10.1177": "SAGE",
    "10.1109": "IEEE", "10.3390": "MDPI", "10.3389": "Frontiers", "10.1108": "Emerald",
    "10.1097": "Wolters Kluwer", "10.1093": "Oxford UP", "10.1017": "Cambridge UP",
    "10.1145": "ACM", "10.1371": "PLOS", "10.1136": "BMJ", "10.1162": "MIT Press",
    "10.2307": "JSTOR", "10.1515": "De Gruyter", "10.1163": "Brill", "10.1159": "Karger",
    "10.1055": "Thieme",
}


def publisher_of(m, doi=""):
    """原文出版商名：Crossref publisher > OpenAlex host_organization_name。"""
    cr = (m or {}).get("crossref") or {}
    p = clean_text(cr.get("publisher"))
    if p:
        return p
    oa = (m or {}).get("openalex") or {}
    src = ((oa.get("primary_location") or {}).get("source") or {})
    p = clean_text(src.get("host_organization_name"))
    if p:
        return p
    return ""


def publisher_family(publisher, doi=""):
    """归一到家族（Elsevier / Wiley / Springer Nature / …），认不出就"其他"。"""
    low = (publisher or "").lower()
    for needle, fam in PUBLISHER_FAMILIES:
        if needle in low:
            return fam
    pre = (doi or "").split("/")[0].lower()
    if pre in PREFIX_FAMILY:
        return PREFIX_FAMILY[pre]
    return "其他" if publisher else "未标注"


def abstract_text(m):
    """摘要：OpenAlex 倒排索引优先，其次 Crossref 的 JATS 摘要。"""
    oa = (m or {}).get("openalex") or {}
    cr = (m or {}).get("crossref") or {}
    return inverted_to_text(oa.get("abstract_inverted_index")) or clean_text(cr.get("abstract"))


def oa_keywords(m, limit=8):
    oa = (m or {}).get("openalex") or {}
    out = []
    for kw in (oa.get("keywords") or [])[:limit]:
        k = clean_text((kw or {}).get("display_name"))
        if k:
            out.append(k)
    return out


def norm_pages(s):
    """'e89315-e89315' → 'e89315'（JMIR 这类单编号文章，Crossref 会给首尾相同）。"""
    s = str(s or "").strip()
    if "-" in s:
        a, _, z = s.partition("-")
        if a.strip() and a.strip().lower() == z.strip().lower():
            return a.strip()
    return s


def biblio_pages(m):
    """OpenAlex biblio 的 first_page/last_page，Crossref 没给 page 时兜底。"""
    b = ((m or {}).get("openalex") or {}).get("biblio") or {}
    a, z = str(b.get("first_page") or "").strip(), str(b.get("last_page") or "").strip()
    if a and z and a != z:
        return f"{a}-{z}"
    return a or z or ""


def build_entry(rec, m, pdf_ok, args):
    oa = (m or {}).get("openalex") or {}
    cr = (m or {}).get("crossref") or {}
    up = (m or {}).get("unpaywall") or {}

    t = cr.get("title")
    if isinstance(t, list):
        t = t[0] if t else ""
    title = clean_text(t) or rec["title"] or clean_text(oa.get("title"))
    year, datestr = date_of(m)
    year = year or (rec["year"] or "")

    containers = cr.get("container-title") or []
    journal = clean_text(containers[0]) if containers else (rec["journal"] or "")
    typ = TYPE_MAP.get(str(cr.get("type") or "").lower(), "JOUR")
    real_pages = norm_pages(cr.get("page") or rec.get("pages") or biblio_pages(m))
    if getattr(args, "id_extra", False):
        # 编号不占 Pages：SP 放真实页码，ID 另起一行进 Extra
        pages_val = real_pages or ""
    else:
        pages_val = rec["id"] if args.pages_field == "id" else rec.get(args.pages_field, "")

    tags = []
    if not getattr(args, "no_meta_tags", False):
        tags = ["openalex"] if oa else []
        status = up.get("oa_status") or (oa.get("open_access") or {}).get("oa_status")
        if status:
            tags.append(f"oa:{status}")
        if pdf_ok:
            tags.append("pdf:ok")
    for col in (args.tag_cols or []):
        v = rec.get("extra", {}).get(col) or ""
        # 标签要短：长值是备注（如 "no-stats: counterbalanced crossover; full text inaccessible"），
        # 截断后只会变成一串看不懂的字符，留在 Extra 里就好
        if v and len(v) <= 30:
            tags.append(f"{args.tag_prefix}:{slug(v, 40)}" if args.tag_prefix else slug(v, 40))
    for k in oa_keywords(m, getattr(args, "max_keywords", 0)):
        if len(k) < 60:
            tags.append(k)

    abstract = abstract_text(m)

    extra = []
    if getattr(args, "id_extra", False):
        extra.append(f"ID: {rec['id']}")
    elif real_pages and str(real_pages) != str(pages_val):
        extra.append(f"Original pages: {real_pages}")
    if up.get("oa_status"):
        extra.append(f"OA status: {up['oa_status']}")
    for k, v in rec.get("extra", {}).items():
        if v and len(v) < 300:
            extra.append(f"{k}: {v}")

    lines = [ris_line("TY", typ), ris_line("TI", title)]
    for a in authors_of(m):
        lines.append(ris_line("AU", a))
    lines += [
        ris_line("T2", journal),
        ris_line("VL", cr.get("volume")),
        ris_line("IS", cr.get("issue")),
        ris_line("SP", pages_val),
        ris_line("DO", rec["doi"] or cr.get("DOI")),
        ris_line("UR", f"https://doi.org/{rec['doi']}" if rec["doi"] else ""),
        ris_line("PY", year),
        ris_line("DA", datestr),
        ris_line("LA", "en"),
        ris_line("SN", (cr.get("ISSN") or [""])[0]),
        ris_line("CN", rec["id"]) if getattr(args, "id_extra", False) else "",
        ris_line("AB", abstract),
    ]
    for t in dict.fromkeys(tags):
        lines.append(ris_line("KW", t))
    if extra:
        lines.append(ris_line("M2", "; ".join(extra)))
    if pdf_ok:
        lines.append(ris_line("L1", f"pdf/{slug(rec['id'])}.pdf"))
    lines.append("ER  - ")
    return "\n".join(x for x in lines if x)


def cmd_ris(args):
    ws = args.work
    recs = load_json(os.path.join(ws, "records.json"), None)
    if not recs:
        raise SystemExit("[fatal] 先跑 inspect")
    raw = load_json(os.path.join(ws, "raw_metadata.json"), {})
    log = load_json(os.path.join(ws, "pdf_log.json"), {})
    pdfdir = os.path.join(ws, "pdf")

    out_path = args.out or os.path.join(ws, "zotero_import.ris")
    blocks, rows, missing = [], [], []
    for rec in recs:
        dest = os.path.join(pdfdir, slug(rec["id"]) + ".pdf")
        pdf_ok = os.path.exists(dest) and os.path.getsize(dest) > 20000
        block = build_entry(rec, raw.get(rec["id"], {}), pdf_ok, args)
        blocks.append(block)
        m = raw.get(rec["id"], {})
        up = m.get("unpaywall") or {}
        cr = m.get("crossref") or {}
        rows.append({
            "id": rec["id"], "doi": rec["doi"], "title": rec["title"],
            "year": date_of(m)[0] or rec["year"],
            "journal": clean_text((cr.get("container-title") or [""])[0]),
            "volume": cr.get("volume", ""), "issue": cr.get("issue", ""),
            "pages": norm_pages(cr.get("page", "") or rec.get("pages", "") or biblio_pages(m)),
            "authors": "; ".join(authors_of(m)),
            "oa_status": up.get("oa_status", ""),
            "pdf": "y" if pdf_ok else "n",
            "pdf_bytes": os.path.getsize(dest) if pdf_ok else 0,
            "abstract": abstract_text(m).replace("\n", " ")[:1500],
            "keywords": "; ".join(oa_keywords(m, 8))[:300],
            "publisher": publisher_of(m, rec["doi"]),
            "publisher_family": publisher_family(publisher_of(m, rec["doi"]), rec["doi"]),
        })
        if not pdf_ok:
            lg = log.get(rec["id"], {})
            pub = publisher_of(m, rec["doi"])
            missing.append({
                "id": rec["id"],
                "publisher_family": publisher_family(pub, rec["doi"]),
                "publisher": pub,
                "oa_status": up.get("oa_status", ""),
                "failure": lg.get("failure") or "未尝试",
                "doi_url": f"https://doi.org/{rec['doi']}" if rec["doi"] else "",
                "title": rec["title"],
            })

    with open(out_path, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n\n".join(blocks) + "\n")

    with open(os.path.join(ws, "metadata_master.csv"), "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()) if rows else ["id"])
        w.writeheader()
        w.writerows(rows)

    todo_cols = ["id", "publisher_family", "publisher", "oa_status", "failure", "doi_url", "title"]
    with open(os.path.join(ws, "待人工获取.csv"), "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=todo_cols)
        w.writeheader()
        w.writerows(missing)

    say(f"RIS      {out_path}  ({os.path.getsize(out_path):,} B, {len(blocks)} 条)")
    say(f"CSV      {os.path.join(ws, 'metadata_master.csv')}")
    say(f"待人工   {os.path.join(ws, '待人工获取.csv')}  ({len(missing)} 条)")
    say(f"带全文   {sum(1 for r in rows if r['pdf'] == 'y')}/{len(rows)}")

    # CSV 里存的是纯文本 URL，Excel 不会自动变超链接；另出一份 xlsx，DOI 一点就开。
    if missing:
        try:
            from openpyxl import Workbook
            from openpyxl.styles import Alignment, Font, PatternFill
            from openpyxl.utils import get_column_letter
            cols = todo_cols
            hl_col = cols.index("doi_url") + 1
            t_col = cols.index("title") + 1
            wb = Workbook()
            sheet = wb.active
            sheet.title = "待人工获取"
            sheet.append(cols)
            for c in sheet[1]:
                c.font = Font(bold=True)
                c.fill = PatternFill("solid", fgColor="DDEBF7")
            for r in missing:
                sheet.append([r.get(k, "") for k in cols])
                cell = sheet.cell(row=sheet.max_row, column=hl_col)
                if cell.value:
                    cell.hyperlink = cell.value
                    cell.font = Font(color="0563C1", underline="single")
                    cell.value = "打开 DOI 页面"
                for c in sheet[sheet.max_row]:
                    c.alignment = Alignment(vertical="top", wrap_text=(c.column == t_col))
            widths = {"id": 16, "publisher_family": 18, "publisher": 32, "oa_status": 10,
                      "failure": 26, "doi_url": 18, "title": 66}
            for i, k in enumerate(cols, start=1):
                sheet.column_dimensions[get_column_letter(i)].width = widths.get(k, 18)
            sheet.freeze_panes = "A2"
            sheet.auto_filter.ref = f"A1:{get_column_letter(len(cols))}{sheet.max_row}"

            # 第二张表：按出版商汇总 —— 特殊渠道/文献传递是按"哪家"分流的
            agg = {}
            for r in missing:
                key = (r["publisher_family"], r["publisher"] or "（未标注）")
                agg[key] = agg.get(key, 0) + 1
            sh2 = wb.create_sheet("按出版商")
            sh2.append(["publisher_family", "publisher", "条数"])
            for c in sh2[1]:
                c.font = Font(bold=True)
                c.fill = PatternFill("solid", fgColor="DDEBF7")
            for (fam, pub), n in sorted(agg.items(), key=lambda x: (x[0][0], -x[1])):
                sh2.append([fam, pub, n])
            sh2.column_dimensions["A"].width = 20
            sh2.column_dimensions["B"].width = 46
            sh2.column_dimensions["C"].width = 8
            sh2.freeze_panes = "A2"

            xls = os.path.join(ws, "待人工获取.xlsx")
            try:
                wb.save(xls)
                say(f"待人工   {xls}（DOI 可直接点开；第 2 张表按出版商汇总 {len(agg)} 组）")
            except PermissionError:
                alt = xls[:-5] + ".new.xlsx"
                wb.save(alt)
                say(f"[warn] {os.path.basename(xls)} 被占用（Excel 开着？）→ 本次写到 "
                    f"{os.path.basename(alt)}；关掉 Excel 再跑一次 ris 就会覆盖回原名")
        except ImportError:
            say("[warn] 没装 openpyxl，跳过 xlsx；CSV 里的 URL 在 Excel 里不会自动变超链接")
    return 0


# ---------------------------------------------------------------- verify

def cmd_verify(args):
    ws = args.work
    recs = load_json(os.path.join(ws, "records.json"), [])
    raw = load_json(os.path.join(ws, "raw_metadata.json"), {})
    log = load_json(os.path.join(ws, "pdf_log.json"), {})
    lines = ["# 一致性校验", "",
             "「冲突」= 两个源互相矛盾，要人工看；「缺数据」= 某个源没返回，重跑 meta 能补。", "",
             "| 编号 | 判定 | 说明 |", "|---|---|---|"]
    bad = gap = 0

    def nm(s):
        return re.sub(r"[^a-z0-9]+", "", clean_text(s).lower())

    for rec in recs:
        m = raw.get(rec["id"], {})
        oa, cr = m.get("openalex") or {}, m.get("crossref") or {}
        notes, gaps = [], []
        t_cr = clean_text((cr.get("title") or [""])[0]) if cr.get("title") else ""
        t_oa = clean_text(oa.get("title"))
        t_sh = clean_text(rec["title"])
        base = nm(t_sh) or nm(t_cr) or nm(t_oa)
        for label, t in (("Crossref", t_cr), ("OpenAlex", t_oa)):
            if t and base and nm(t) != base:
                notes.append(f"{label} 标题不一致：{t[:80]}")
        d_cr = (cr.get("DOI") or "").lower()
        if d_cr and rec["doi"] and d_cr != rec["doi"].lower():
            notes.append(f"DOI 不一致：表={rec['doi']} / Crossref={d_cr}")
        y_oa = oa.get("publication_year") or 0
        y_cr = date_of(m)[0]
        if y_oa and y_cr and int(y_oa) != int(y_cr):
            notes.append(f"年份不一致：OpenAlex={y_oa} / Crossref={y_cr}")
        if not oa:
            gaps.append("OpenAlex")
        if not cr:
            gaps.append("Crossref")
        if notes:
            bad += 1
            lines.append(f"| `{rec['id']}` | ⚠️ 冲突 | {'；'.join(notes)} |")
        elif gaps:
            gap += 1
            lines.append(f"| `{rec['id']}` | ○ 缺数据 | {'、'.join(gaps)} 没返回 |")
        else:
            lines.append(f"| `{rec['id']}` | ✅ | 三源一致 |")

    ris_path = args.ris or os.path.join(ws, "zotero_import.ris")
    if os.path.exists(ris_path):
        txt = open(ris_path, encoding="utf-8").read()
        n_ab = len(re.findall(r"^AB  - \S", txt, re.M))
        lines += ["", "## RIS 结构", "",
                  f"- 记录数（TY）: {txt.count('TY  - ')}",
                  f"- SP（Pages 位）: {len(re.findall(r'^SP  - W\d+', txt, re.M))} 条为 W 号",
                  f"- 附件（L1）: {txt.count('L1  - ')}",
                  f"- 有摘要（AB）: {n_ab}",
                  f"- JO 行（应为 0）: {txt.count('JO  - ')}",
                  f"- HTML 实体残留: {txt.count('&amp;')}",
                  f"- 以 ER 收尾: {txt.rstrip().endswith('ER  -')}"]
        for l1 in re.findall(r"^L1  - (.+)$", txt, re.M):
            if not os.path.exists(os.path.join(ws, l1.replace("/", os.sep))):
                lines.append(f"- ⚠️ 附件缺失: {l1}")

    ok = sum(1 for v in log.values() if v.get("status") == "ok")
    lines += ["", "## 全文", "", f"- 已获取: {ok}/{len(recs)}", ""]
    out = os.path.join(ws, "校验结果.md")
    open(out, "w", encoding="utf-8").write("\n".join(lines) + "\n")
    say(f"冲突 {bad} 条；缺数据 {gap} 条；写 {out}")
    return 0


# ---------------------------------------------------------------- report

def loc_label(r):
    """卷(期):页 —— 缺哪个就少哪个，不打印空括号。"""
    vol, issue, pages = r.get("volume", ""), r.get("issue", ""), r.get("pages", "")
    if vol and issue:
        base = f"{vol}({issue})"
    else:
        base = vol or ""
    if base and pages:
        return f"{base}:{pages}"
    return base or pages or "-"


def cmd_report(args):
    ws = args.work
    recs = load_json(os.path.join(ws, "records.json"), [])
    raw = load_json(os.path.join(ws, "raw_metadata.json"), {})
    log = load_json(os.path.join(ws, "pdf_log.json"), {})
    rows = list(csv.DictReader(open(os.path.join(ws, "metadata_master.csv"),
                                   encoding="utf-8-sig")))
    total, have = len(rows), sum(1 for r in rows if r["pdf"] == "y")
    by_status = {}
    for r in rows:
        by_status[r["oa_status"] or "?"] = by_status.get(r["oa_status"] or "?", 0) + 1

    meta_ok = sum(1 for r in rows
                  if ((raw.get(r["id"]) or {}).get("openalex")
                      or (raw.get(r["id"]) or {}).get("crossref")))
    n_closed = sum(1 for r in rows if r["pdf"] == "n" and r["oa_status"] == "closed")
    n_unknown = sum(1 for r in rows if r["pdf"] == "n" and r["oa_status"] in ("", "?"))
    n_blocked = total - have - n_closed - n_unknown

    L = [f"# {args.title or '文献入库与全文抓取报告'}", "",
         "## 0. 一句话结论", "",
         f"{total} 条记录里，元数据拿到 **{meta_ok}/{total}** 条，全文到手 "
         f"**{have}/{total}**（{have * 100 // max(total, 1)}%）。"
         f"剩下 {total - have} 条：{n_closed} 条 closed 要订阅，{n_blocked} 条免费但被"
         f"出版商挡了脚本"
         + (f"，{n_unknown} 条状态不明。" if n_unknown else "。"), "",
         "## 1. OA 分布", "", "| OA 状态 | 条数 |", "|---|---|"]
    for k, v in sorted(by_status.items(), key=lambda x: -x[1]):
        L.append(f"| {k} | {v} |")

    L += ["", "## 2. 逐条明细", "",
          "| # | ID | 年 | 期刊 | 卷(期):页 | OA | 全文 |", "|---|---|---|---|---|---|---|"]
    for i, r in enumerate(rows, 1):
        j = r["journal"]
        L.append(f"| {i} | {r['id']} | {r['year']} | "
                 f"{(j[:36] + '…') if len(j) > 36 else j} | "
                 f"{loc_label(r)} | {r['oa_status'] or '?'} | "
                 f"{'✅' if r['pdf'] == 'y' else '❌'} |")

    miss = [r for r in rows if r["pdf"] == "n"]
    if miss:
        L += ["", "## 3. 未获取全文", "",
              "| ID | 出版商 | OA | 原因 | 链接 |", "|---|---|---|---|---|"]
        for r in miss:
            lg = log.get(r["id"], {})
            pub = (r.get("publisher_family") or "").strip()
            raw = (r.get("publisher") or "").strip()
            p = f"{pub}" + (f"（{raw[:28]}）" if raw and raw != pub else "")
            L.append(f"| {r['id']} | {p} | {r['oa_status']} | "
                     f"{lg.get('failure') or '未尝试'} | "
                     f"{('[doi](' + 'https://doi.org/' + r['doi'] + ')') if r['doi'] else '-'} |")
        agg = {}
        for r in miss:
            k = (r.get("publisher_family") or "未知")
            agg[k] = agg.get(k, 0) + 1
        L += ["", "按出版商：", ""]
        L.append("、".join(f"{k} {v}" for k, v in sorted(agg.items(), key=lambda x: -x[1])))

    L += ["", "## 4. 字段映射（表 → Zotero）", "",
          "| 表里 | Zotero 字段 | 说明 |", "|---|---|---|",
          "| id | Pages (`SP`) | 用编号占位，便于 `{{pages}}` 批量重命名 |",
          "| title | Title | |", "| doi | DOI | 导入后触发 DOI 链接 |",
          "| 其余列 | Extra (`M2`) | 原样保留，一行一条 |",
          "| 真实页码 | Extra `Original pages:` | 需要引用时回查 |", "",
          "## 5. 下一步", "",
          "1. Zotero → 文件 → 导入 → 选 `.ris`，勾选「将导入的条目放入新分类」",
          "2. 全选附件 → 右键「从父条目元数据重命名文件」→ 模板 `{{ pages }}`",
          "3. 打开 `待人工获取.xlsx`（DOI 是可点的链接，第 2 张表按出版商汇总）："
          "403 用浏览器手动下一份、closed 走机构订阅；需要走特殊渠道的，直接按 `publisher_family` 分批"]
    out = os.path.join(ws, "报告.md")
    open(out, "w", encoding="utf-8").write("\n".join(L) + "\n")
    say(f"写 {out}")
    return 0


# ---------------------------------------------------------------- self-test

def cmd_self_test(args):
    ok = 0

    def check(cond, msg):
        nonlocal ok
        if not cond:
            raise AssertionError(msg)
        ok += 1

    hs = ["id", "Title", "DOI", "eligibility code", "final status", "source read"]
    found = detect_columns(hs)
    check(found["id"] == "id", "id 列")
    check(found["title"] == "Title", "title 列")
    check(found["doi"] == "DOI", "doi 列")
    check("eligibility code" not in found.values(), "非核心列不入映射")

    recs, _ = build_records(hs, [{"id": "W123456789", "Title": "T &amp; t", "DOI":
                                  "https://doi.org/10.1016/J.CAEAI.2023.100199",
                                  "eligibility code": "no-stats",
                                  "final status": "no-stats", "source read": "abstract"}])
    check(recs[0]["id"] == "W123456789", "id 保留")
    check(recs[0]["doi"] == "10.1016/j.caeai.2023.100199", "DOI 归一")
    check(recs[0]["extra"]["eligibility code"] == "no-stats", "额外列进 extra")

    ns = argparse.Namespace(pages_field="id", tag_cols=["eligibility code"],
                            tag_prefix="screening", max_keywords=3)
    m = {"crossref": {"title": ["A &amp; B"], "container-title": ["J &amp; K"],
                      "author": [{"family": "Li", "given": "Ming"}],
                      "issued": {"date-parts": [[2024, 6]]}, "page": "1-20",
                      "ISSN": ["1234-5678"], "DOI": "10.1/abc", "type": "journal-article"},
         "openalex": {"abstract_inverted_index": {"hello": [0], "world": [1]},
                      "keywords": [{"display_name": "LLM"}], "publication_year": 2024},
         "unpaywall": {"oa_status": "gold"}}
    e = build_entry(recs[0], m, True, ns)
    check("SP  - W123456789" in e, "SP 放 id")
    check("TI  - A & B" in e, "标题反转义")
    check("T2  - J & K" in e, "刊名反转义")
    check("L1  - pdf/W123456789.pdf" in e, "L1 相对路径")
    check("JO  - " not in e, "不发 JO")
    check("Original pages: 1-20" in e, "真实页码进 Extra")
    check("KW  - screening:no-stats" in e, "标签前缀")
    check("KW  - oa:gold" in e, "OA 标签")
    check("AB  - hello world" in e, "摘要还原")
    check("DA  - 2024-06" in e, "日期")
    check("ER  - " in e, "ER 结尾")

    check(looks_pdf(b"%PDF-1.4 x"), "PDF magic")
    check(not looks_pdf(b"<html>"), "HTML 不是 PDF")
    check(classify_failure(["x -> HTTP 403"]) == "出版商拒脚本(403)", "403 归类")
    check(classify_failure(["x -> TimeoutError"]) == "站点连不上(超时)", "超时归类")
    check(inverted_to_text({"a": [0], "b": [1]}) == "a b", "倒排还原")
    check(ojs_rewrite("/article/view/44/32") == "/article/download/44/32", "OJS 改写")

    # 回归：Unpaywall 的 url_for_landing_page 是字符串，曾把它当列表迭代 → 候选里混进 'h'
    _p, _g = candidates_from_meta(
        {"id": "W1", "doi": "", "title": "t"},
        {"unpaywall": {"best_oa_location": {"url_for_landing_page": "https://ok/x"}}})
    check(_g == ["https://ok/x"], "落地页字符串不被逐字符拆开")
    check(all(len(u) > 8 for u in _p + _g), "候选 URL 无残片")
    check(fetch("h")["err"] == "bad url", "非 http URL 不抛异常")
    check(loc_label({"volume": "6", "issue": "", "pages": "100199"}) == "6:100199",
          "卷期页缺 issue")
    check(loc_label({"volume": "", "issue": "", "pages": "19"}) == "19", "只有页码")
    check(loc_label({"volume": "", "issue": "", "pages": ""}) == "-", "全空给占位")
    _g = HostGate(limit=2)
    _g.note("https://www.sciencedirect.com/a", False)
    _g.note("https://www.sciencedirect.com/b", False)
    check(_g.blocked("https://www.sciencedirect.com/c"), "同主机熔断")
    check(not _g.blocked("https://doi.org/10.1/x"), "doi.org 跳板不被牵连")
    check(not _g.blocked("https://web.archive.org/web/2id_/https://x/y.pdf"),
          "archive.org 镜像不被熔断")
    check(classify_failure(["u -> not pdf"]) == "落地页没给 PDF（疑似反爬）",
          "反爬页归类")

    # 出版商家族：特殊渠道是按"哪家"分流的，这条不能错
    check(publisher_family("Elsevier BV") == "Elsevier", "出版商归一 Elsevier")
    check(publisher_family("John Wiley and Sons") == "Wiley", "出版商归一 Wiley")
    check(publisher_family("Springer Science and Business Media LLC") == "Springer Nature",
          "出版商归一 Springer Nature")
    check(publisher_family("Informa UK Limited") == "Taylor & Francis",
          "出版商归一 Taylor & Francis")
    check(publisher_family("", "10.1177/21582440241310644") == "SAGE", "DOI 前缀兜底 SAGE")
    check(publisher_family("Academy Publication") == "其他", "认不出归其他")
    check(publisher_of({"crossref": {"publisher": "MDPI AG"}}) == "MDPI AG", "publisher 原文")
    check(publisher_of({"openalex": {"primary_location": {"source": {
        "host_organization_name": "Gopsapp"}}}}) == "Gopsapp", "OpenAlex 兜底取出版商")

    # adopt：文件名只能当线索，内容才是证据
    check(filename_hints("W4403561329.pdf")["id"] == "W4403561329", "文件名认 W 号")
    check(filename_hints("ijal.70186.pdf")["suffix"] == "ijal.70186", "文件名认 DOI 后缀")
    check(filename_hints("Int J App Linguistics - 2026 - Wang - The Effects of X.pdf")["id"] == "",
          "描述性文件名不硬套 W 号")
    check(filename_hints("10.1016_j.caeai.2023.100199.pdf")["doi"] == "10.1016/j.caeai.2023.100199",
          "文件名认 DOI")
    _tmp = os.path.join(os.path.dirname(os.path.abspath(__file__)), "_adopt_probe.pdf")
    with open(_tmp, "wb") as f:
        f.write(b"%PDF-1.6\n<x:xmpmeta><prism:doi>10.1111/ijal.70268</prism:doi>"
                b"<dc:title>Real Article Title Here Not Junk</dc:title></x:xmpmeta>\n")
    _d, _t, _e = pdf_fingerprint(_tmp)
    os.remove(_tmp)
    check(_d == ["10.1111/ijal.70268"], "从 XMP 抠 DOI")
    check(_t.startswith("Real Article Title"), "从 XMP 抠标题")
    _recs = [{"id": "W1", "doi": "10.1111/ijal.70186", "title": "Alpha Beta Gamma Delta Epsilon"}
             for _ in range(1)]
    _by, _suf, _ti = build_index(_recs, {})
    check(_by.get("10.1111/ijal.70186") == "W1", "DOI 索引")
    check(_suf.get("ijal.70186") == "W1", "DOI 后缀索引")
    check(best_title_match("Alpha Beta Gamma Delta Epsilon", _ti)[0] == "W1", "标题模糊匹配")
    check(best_title_match("Totally Unrelated Title About Quantum", _ti)[0] == "", "不硬凑标题")

    say(f"self-test: {ok} 项通过")
    return 0


def ojs_rewrite(u):
    return OJS_VIEW.sub(r"/article/download/\1/\2", u)


# ---------------------------------------------------------------- main

def build_parser():
    p = argparse.ArgumentParser(description="筛选表 -> Zotero 条目包 + 全文")
    sub = p.add_subparsers(dest="cmd", required=True)

    def common(sp, sheet_required=False):
        sp.add_argument("--work", default="intake_work", help="工作目录（默认 intake_work）")
        if sheet_required:
            sp.add_argument("--sheet", required=True, help="xlsx / csv")
            sp.add_argument("--sheet-name", default=None, help="工作表名")

    sp = sub.add_parser("inspect", help="读表、猜列")
    common(sp, True)
    sp.set_defaults(func=cmd_inspect)

    sp = sub.add_parser("meta", help="补全元数据")
    common(sp)
    sp.add_argument("--email", default="", help="Unpaywall/Crossref 联系邮箱（礼貌池）")
    sp.add_argument("--sleep", type=float, default=0.15, help="请求间隔秒")
    sp.add_argument("--jobs", type=int, default=1, help="并发数（75 条以上建议 4，太高会 429）")
    sp.add_argument("--retry-failed", action="store_true",
                    help="重试三源全灭的条目（多半是 429/网络抖动）")
    sp.add_argument("--retry-missing", action="store_true",
                    help="重试只差某一个源的条目（如 Crossref 有、OpenAlex 429 没回来）")
    sp.add_argument("--only", default="", help="逗号分隔的 id")
    sp.set_defaults(func=cmd_meta)

    sp = sub.add_parser("pdf", help="级联抓 PDF")
    common(sp)
    sp.add_argument("--jobs", type=int, default=1, help="并发数（默认 1，稳妥起见）")
    sp.add_argument("--timeout", type=int, default=DEFAULT_TIMEOUT)
    sp.add_argument("--delay", type=float, default=0.0)
    sp.add_argument("--only", default="")
    sp.add_argument("--dry-run", action="store_true", help="只列候选，不下载")
    sp.set_defaults(func=cmd_pdf)

    sp = sub.add_parser("adopt", help="认领手工下载的 PDF（按内容判定归属）")
    common(sp)
    sp.add_argument("--src", default="", help="放手工 PDF 的目录（默认 <work>/pdf-add）")
    sp.add_argument("--copy", action="store_true", help="复制而不是移动（保留源目录原文件）")
    sp.add_argument("--dry-run", action="store_true", help="只打印判定，不改文件")
    sp.set_defaults(func=cmd_adopt)

    sp = sub.add_parser("ris", help="生成 RIS + CSV")
    common(sp)
    sp.add_argument("--out", default="")
    sp.add_argument("--pages-field", default="id",
                    help="放进 Zotero Pages 的字段：id 或列名")
    sp.add_argument("--id-extra", action="store_true",
                    help="不占用 Pages：SP 放真实页码，编号写进 Extra 的 ID 行")
    sp.add_argument("--tag-cols", default="", help="逗号分隔：这些列的值变成标签")
    sp.add_argument("--tag-prefix", default="", help="标签前缀，如 screening")
    sp.add_argument("--max-keywords", type=int, default=0,
                    help="每篇写进 Tags 的 OpenAlex 关键词数（默认 0=不写；想要回填 6）")
    sp.add_argument("--no-meta-tags", action="store_true",
                    help="不写 openalex / oa:<status> / pdf:ok 这类记账标签，只留 --tag-cols 的筛选标签")
    sp.set_defaults(func=cmd_ris)

    sp = sub.add_parser("verify", help="一致性 + RIS 校验")
    common(sp)
    sp.add_argument("--ris", default="")
    sp.set_defaults(func=cmd_verify)

    sp = sub.add_parser("report", help="Markdown 报告")
    common(sp)
    sp.add_argument("--title", default="")
    sp.set_defaults(func=cmd_report)

    sp = sub.add_parser("self-test", help="离线断言")
    sp.set_defaults(func=cmd_self_test)
    return p


def main(argv=None):
    args = build_parser().parse_args(argv)
    if getattr(args, "tag_cols", ""):
        args.tag_cols = [c.strip() for c in args.tag_cols.split(",") if c.strip()]
    else:
        if hasattr(args, "tag_cols"):
            args.tag_cols = []
    os.makedirs(getattr(args, "work", None) or ".", exist_ok=True)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
