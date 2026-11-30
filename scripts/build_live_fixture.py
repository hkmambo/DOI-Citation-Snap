#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""从真实期刊页 HTML 生成结构化快照夹具（仅用 Python 标准库）。

用途：线上某个页面提取失败时，把 curl 保存的原始 HTML 转成与
src/content/30-readers.js 的 snapshot() 同形状的 JSON，供 Node 端
tests/repro-*.js 逐层复现，无需 jsdom、无需联网、无需真实浏览器。

用法：
  python scripts/build_live_fixture.py <input.html> <output.json> [--url URL]

说明：
  - metaList 保留全部 <meta>（含 citation_reference，生产代码会自行排除）。
  - anchors 保留全部含 doi.org 的链接 + 前 40 个其他链接。
  - domValues 按内置 nature 规则的「第一个命中的选择器」语义近似模拟；
    CSS 用正则近似，仅用于复现，不等价于完整 CSS 引擎。
"""
import argparse
import html as html_lib
import json
import re

META_RE = re.compile(r"<meta\b([^>]*)>", re.I)
ANCHOR_RE = re.compile(r"<a\b([^>]*)>([\s\S]*?)</a>", re.I)
SCRIPT_RE = re.compile(r"<script\b([^>]*)>([\s\S]*?)</script>", re.I | re.S)
ATTR_RE = re.compile(
    r"([A-Za-z_:][-A-Za-z0-9_:.]*)\s*=\s*(?:\"([^\"]*)\"|'([^']*)'|([^\s\"'>]+))"
)
TITLE_RE = re.compile(r"<title\b[^>]*>([\s\S]*?)</title>", re.I)


def attrs(fragment):
    out = {}
    for m in ATTR_RE.finditer(fragment):
        out[m.group(1).lower()] = next(
            (g for g in m.groups()[1:] if g is not None), ""
        )
    return out


def unescape(s):
    return html_lib.unescape(s)


def collapse(s):
    return re.sub(r"\s+", " ", s or "").strip()


def strip_tags(fragment):
    s = re.sub(r"<script\b[\s\S]*?</script>", " ", fragment, flags=re.I)
    s = re.sub(r"<style\b[\s\S]*?</style>", " ", s, flags=re.I)
    s = re.sub(r"<[^>]+>", " ", s)
    return collapse(unescape(s))


def flatten_ld(value, out):
    if value is None:
        return out
    if isinstance(value, list):
        for v in value:
            flatten_ld(v, out)
        return out
    if not isinstance(value, dict):
        return out
    graph = value.get("@graph")
    if isinstance(graph, list):
        for v in graph:
            flatten_ld(v, out)
    out.append(value)
    return out


def first_attr(a, *keys):
    for k in keys:
        v = a.get(k)
        if v:
            return unescape(v)
    return ""


def find_by_attr(source, attr_name, value):
    """近似模拟 CSS 属性选择器，返回匹配元素的 (attrs, innerHTML)。"""
    pat = re.compile(
        r"<([a-zA-Z][\w-]*)\b([^>]*\b" + re.escape(attr_name)
        + r"\s*=\s*[\"']" + re.escape(value) + r"[\"'][^>]*)>([\s\S]*?)</\1>",
        re.I,
    )
    return [(attrs(m.group(2)), m.group(3)) for m in pat.finditer(source)]


def find_by_class(source, tag, cls):
    pat = re.compile(
        r"<" + tag + r"\b([^>]*\bclass\s*=\s*[\"'][^\"']*\b"
        + re.escape(cls) + r"\b[^\"']*[\"'][^>]*)>([\s\S]*?)</" + tag + r">",
        re.I,
    )
    return [(attrs(m.group(1)), m.group(2)) for m in pat.finditer(source)]


def value_of(a, inner):
    """复刻 30-readers.js 的 valueOf()：content 属性 → 可见文本 → href。"""
    c = a.get("content")
    if c:
        return unescape(c)
    t = strip_tags(inner)
    if t:
        return t
    return unescape(a.get("href", ""))


def build_dom_values(source):
    """按内置 nature 规则的选择器顺序近似求值（聚焦 DOI 字段）。"""
    dv = {}

    # doi 选择器：a[data-track-action='view doi'] → a[href*='doi.org'] → meta[...]
    view_doi = find_by_attr(source, "data-track-action", "view doi")
    if view_doi:
        dv["doi"] = [value_of(a, inner) for a, inner in view_doi]
    else:
        hits = []
        for m in ANCHOR_RE.finditer(source):
            a = attrs(m.group(1))
            if "doi.org" in (a.get("href") or "").lower():
                hits.append(value_of(a, m.group(2)))
        dv["doi"] = hits  # 生产代码取 [0]；此处保留全部便于诊断
    # 其余字段留空数组：真实页面上它们多由 citation_* meta 补齐，
    # 置空可隔离变量，确保复现结果只由 DOI 链路决定。
    for k in ("title", "authors", "journal", "year", "volume", "issue", "pages", "url", "pmid"):
        dv.setdefault(k, [])
    return dv


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("input_html")
    ap.add_argument("output_json")
    ap.add_argument("--url", default="")
    args = ap.parse_args()

    with open(args.input_html, "r", encoding="utf-8", errors="replace") as f:
        source = f.read()

    meta_list = []
    for m in META_RE.finditer(source):
        a = attrs(m.group(1))
        meta_list.append({
            "key": first_attr(a, "name", "property", "itemprop").lower(),
            "name": a.get("name", ""),
            "property": a.get("property", ""),
            "itemprop": a.get("itemprop", ""),
            "content": unescape(a.get("content", "")),
            "scheme": a.get("scheme", "").lower(),
        })

    json_ld = []
    for m in SCRIPT_RE.finditer(source):
        a = attrs(m.group(1))
        typ = (a.get("type") or "").lower()
        ident = (a.get("id") or "").lower()
        if typ != "application/ld+json" and "next_data" not in ident:
            continue
        try:
            flatten_ld(json.loads(m.group(2)), json_ld)
        except Exception:
            pass

    anchors, other_count = [], 0
    for m in ANCHOR_RE.finditer(source):
        a = attrs(m.group(1))
        href = unescape(a.get("href", ""))
        item = {"href": href, "text": strip_tags(m.group(2))}
        if "doi.org" in href.lower():
            anchors.append(item)
        elif other_count < 40:
            anchors.append(item)
            other_count += 1

    tm = TITLE_RE.search(source)
    doc_title = strip_tags(tm.group(1)) if tm else ""

    url = args.url or ""
    if not url:
        pm = re.search(
            r"<meta\b[^>]*name=[\"']prism\.url[\"'][^>]*content=[\"']([^\"']+)[\"']",
            source, re.I,
        )
        if not pm:
            pm = re.search(
                r"<meta\b[^>]*content=[\"']([^\"']+)[\"'][^>]*name=[\"']prism\.url[\"']",
                source, re.I,
            )
        url = unescape(pm.group(1)) if pm else ""

    body = source
    body = re.sub(r"<head\b[\s\S]*?</head>", " ", body, flags=re.I)
    text = strip_tags(body)[:60000]

    fixture = {
        "_source": {
            "note": "由真实页面 HTML 生成的结构化快照；domValues 按 nature 内置规则近似模拟，text 截断至 60000 字符。",
            "generator": "scripts/build_live_fixture.py",
            "textTruncated": len(strip_tags(body)) > 60000,
        },
        "url": url,
        "documentTitle": doc_title,
        "metaList": meta_list,
        "jsonLd": json_ld,
        "itemprops": {},
        "anchors": anchors,
        "text": text,
        "domValues": build_dom_values(source),
    }

    with open(args.output_json, "w", encoding="utf-8") as f:
        json.dump(fixture, f, ensure_ascii=False, indent=1)

    print("已生成:", args.output_json)
    print("  meta:", len(meta_list), " anchors:", len(anchors),
          " jsonLd 节点:", len(json_ld))
    print("  domValues.doi 命中数:", len(fixture["domValues"]["doi"]),
          " 首个值:", repr(fixture["domValues"]["doi"][0]
                         if fixture["domValues"]["doi"] else None))
    print("  citation_doi:",
          next((m["content"] for m in meta_list if m["key"] == "citation_doi"), "(无)"))


if __name__ == "__main__":
    main()
