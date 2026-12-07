#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Dependency-injected exporters for code-counting reports."""

import json
from html import escape
import statistics
import zipfile
from abc import ABC, abstractmethod
from dataclasses import asdict, dataclass
from datetime import datetime
from typing import Dict, List, Mapping, Optional
from xml.etree import ElementTree

from code_counter import FunctionStats


@dataclass
class LanguageResult:
    language: str
    source_files: int
    code_lines: int
    blank_lines: int
    comment_lines: int
    function_count: Optional[int]
    function_lines_max: Optional[int]
    function_lines_min: Optional[int]
    function_lines_mean: Optional[float]
    function_lines_median: Optional[float]
    function_analysis_failed_files: int = 0


@dataclass
class CountReport:
    source: str
    generated_at: str
    skipped_files: int
    languages: List[LanguageResult]
    total: LanguageResult


def _language_result(
    language: str,
    counts: List[int],
    function_stats: Optional[FunctionStats],
) -> LanguageResult:
    files, blank, comment, code = counts
    if function_stats is None:
        function_metrics = (None, None, None, None, None)
        failed_files = 0
    elif function_stats.analyzed_files == 0 and function_stats.failed_files:
        function_metrics = (None, None, None, None, None)
        failed_files = function_stats.failed_files
    else:
        sizes = function_stats.function_lines
        function_metrics = (
            len(sizes),
            max(sizes) if sizes else 0,
            min(sizes) if sizes else 0,
            statistics.mean(sizes) if sizes else 0,
            statistics.median(sizes) if sizes else 0,
        )
        failed_files = function_stats.failed_files

    return LanguageResult(
        language=language,
        source_files=files,
        code_lines=code,
        blank_lines=blank,
        comment_lines=comment,
        function_count=function_metrics[0],
        function_lines_max=function_metrics[1],
        function_lines_min=function_metrics[2],
        function_lines_mean=function_metrics[3],
        function_lines_median=function_metrics[4],
        function_analysis_failed_files=failed_files,
    )


def build_report(
    agg: Dict[str, List[int]],
    function_stats: Dict[str, FunctionStats],
    source: str,
    skipped_files: int,
) -> CountReport:
    """Build the immutable-format-neutral data passed to each exporter."""
    languages = [
        _language_result(language, agg[language], function_stats.get(language))
        for language in sorted(agg, key=lambda name: (-agg[name][3], name))
    ]
    totals = [sum(values[index] for values in agg.values()) for index in range(4)]
    all_functions = FunctionStats([])
    for stats in function_stats.values():
        all_functions.function_lines.extend(stats.function_lines)
        all_functions.analyzed_files += stats.analyzed_files
        all_functions.failed_files += stats.failed_files

    return CountReport(
        source=source,
        generated_at=datetime.now().astimezone().isoformat(timespec="seconds"),
        skipped_files=skipped_files,
        languages=languages,
        total=_language_result("合计", totals, all_functions if function_stats else None),
    )


class ReportExporter(ABC):
    """Abstract export strategy injected into ExportService."""

    format_name: str
    extension: str

    @abstractmethod
    def export(self, report: CountReport, path: str) -> None:
        """Write a report to the requested path."""


class JsonReportExporter(ReportExporter):
    format_name = "JSON"
    extension = ".json"

    def export(self, report: CountReport, path: str) -> None:
        with open(path, "w", encoding="utf-8", newline="\n") as output:
            json.dump(asdict(report), output, ensure_ascii=False, indent=2)
            output.write("\n")


class TextReportExporter(ReportExporter):
    format_name = "TXT"
    extension = ".txt"

    @staticmethod
    def _value(value: object) -> str:
        return "—" if value is None else str(value)

    def export(self, report: CountReport, path: str) -> None:
        headers = (
            "语言",
            "源文件数",
            "代码行数",
            "空行数",
            "注释行数",
            "函数个数",
            "最大值",
            "最小值",
            "均值",
            "中位数",
        )
        rows = [
            (
                row.language,
                row.source_files,
                row.code_lines,
                row.blank_lines,
                row.comment_lines,
                row.function_count,
                row.function_lines_max,
                row.function_lines_min,
                row.function_lines_mean,
                row.function_lines_median,
            )
            for row in report.languages
        ]
        total = report.total
        rows.append(
            (
                total.language,
                total.source_files,
                total.code_lines,
                total.blank_lines,
                total.comment_lines,
                total.function_count,
                total.function_lines_max,
                total.function_lines_min,
                total.function_lines_mean,
                total.function_lines_median,
            )
        )

        with open(path, "w", encoding="utf-8", newline="\n") as output:
            output.write(f"代码统计报告\n统计来源：{report.source}\n")
            output.write(f"生成时间：{report.generated_at}\n")
            output.write(f"跳过文件：{report.skipped_files}\n\n")
            output.write("\t".join(headers) + "\n")
            for row in rows:
                output.write(
                    "\t".join(self._value(value) for value in row) + "\n"
                )


class HtmlReportExporter(ReportExporter):
    format_name = "HTML"
    extension = ".html"

    @staticmethod
    def _value(value: object) -> str:
        if value is None:
            return "—"
        if isinstance(value, float):
            return f"{value:,.1f}".rstrip("0").rstrip(".")
        if isinstance(value, int):
            return f"{value:,}"
        return escape(str(value))

    @classmethod
    def _chart(cls, languages: List[LanguageResult]) -> str:
        if not languages:
            return '<p class="empty">没有可绘制的语言统计数据。</p>'

        chart_width = 650
        row_height = 42
        chart_height = 58 + len(languages) * row_height
        max_lines = max(
            item.code_lines + item.blank_lines + item.comment_lines
            for item in languages
        )
        scale = chart_width / max_lines if max_lines else 0
        rows = []
        for index, item in enumerate(languages):
            y = 42 + index * row_height
            code_width = item.code_lines * scale
            comment_width = item.comment_lines * scale
            blank_width = item.blank_lines * scale
            rows.append(
                f'<text class="chart-label" x="0" y="{y + 15}">{escape(item.language)}</text>'
                f'<rect class="bar-code" x="170" y="{y}" width="{code_width:.2f}" height="20" rx="5">'
                f'<title>代码行：{item.code_lines:,}</title></rect>'
                f'<rect class="bar-comment" x="{170 + code_width:.2f}" y="{y}" '
                f'width="{comment_width:.2f}" height="20">'
                f'<title>注释行：{item.comment_lines:,}</title></rect>'
                f'<rect class="bar-blank" x="{170 + code_width + comment_width:.2f}" y="{y}" '
                f'width="{blank_width:.2f}" height="20" rx="5">'
                f'<title>空行：{item.blank_lines:,}</title></rect>'
                f'<text class="chart-value" x="{min(835, 178 + code_width + comment_width + blank_width):.2f}" '
                f'y="{y + 15}">{item.code_lines:,} 代码行</text>'
            )
        return (
            f'<svg class="language-chart" viewBox="0 0 920 {chart_height}" role="img" '
            f'aria-labelledby="chart-title chart-desc" xmlns="http://www.w3.org/2000/svg">'
            '<title id="chart-title">各语言代码、注释和空行数量</title>'
            '<desc id="chart-desc">横向堆叠条形图按语言显示代码行、注释行和空行的数量。</desc>'
            + "".join(rows)
            + "</svg>"
        )

    @classmethod
    def _language_rows(cls, report: CountReport) -> str:
        rows = []
        for item in report.languages + [report.total]:
            total_class = ' class="total-row"' if item is report.total else ""
            values = (
                item.language,
                item.source_files,
                item.code_lines,
                item.blank_lines,
                item.comment_lines,
                item.function_count,
                item.function_lines_max,
                item.function_lines_min,
                item.function_lines_mean,
                item.function_lines_median,
                item.function_analysis_failed_files,
            )
            cells = "".join(f"<td>{cls._value(value)}</td>" for value in values)
            rows.append(f"<tr{total_class}>{cells}</tr>")
        return "".join(rows)

    def export(self, report: CountReport, path: str) -> None:
        total = report.total
        function_analysis = (
            "未统计"
            if total.function_count is None
            else self._value(total.function_count)
        )
        document = f"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';">
<title>代码统计报告</title>
<style>
:root{{--ink:#172033;--muted:#667085;--line:#e4e9f1;--surface:#fff;--bg:#f4f7fb;--blue:#3977e8;--green:#32a879;--amber:#f2b84b;--gray:#cbd3df}}
*{{box-sizing:border-box}}
body{{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 system-ui,-apple-system,"Segoe UI","Microsoft YaHei",sans-serif}}
.report{{max-width:1180px;margin:0 auto;padding:36px 24px 56px}}
.hero{{padding:30px 32px;border-radius:20px;background:linear-gradient(120deg,#172d57,#315c9f);color:#fff;box-shadow:0 12px 30px #1c376326}}
.eyebrow{{margin:0 0 6px;color:#c7d8f6;font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase}}
h1{{margin:0;font-size:clamp(25px,4vw,36px);line-height:1.2}}
.source{{margin:12px 0 0;color:#e3ebfa;overflow-wrap:anywhere}}
.meta{{margin:5px 0 0;color:#c7d8f6;font-size:13px}}
.summary{{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin:18px 0}}
.metric,.card{{border:1px solid var(--line);border-radius:16px;background:var(--surface);box-shadow:0 4px 14px #25385808}}
.metric{{padding:18px 20px}}
.metric span{{display:block;color:var(--muted);font-size:13px}}
.metric strong{{display:block;margin-top:5px;font-size:clamp(20px,3vw,29px);font-variant-numeric:tabular-nums}}
.card{{margin-top:16px;padding:22px}}
h2{{margin:0 0 6px;font-size:19px}}
.subtitle{{margin:0 0 18px;color:var(--muted);font-size:13px}}
.legend{{display:flex;flex-wrap:wrap;gap:14px;margin:0 0 12px;color:var(--muted);font-size:12px}}
.legend span{{display:inline-flex;align-items:center;gap:6px}}
.swatch{{width:11px;height:11px;border-radius:3px}}
.swatch--code,.bar-code{{fill:var(--blue);background:var(--blue)}}
.swatch--comment,.bar-comment{{fill:var(--amber);background:var(--amber)}}
.swatch--blank,.bar-blank{{fill:var(--gray);background:var(--gray)}}
.chart-wrap{{overflow-x:auto}}
.language-chart{{display:block;width:100%;min-width:620px;height:auto;overflow:visible}}
.chart-label{{fill:var(--ink);font-size:13px}}
.chart-value{{fill:var(--muted);font-size:12px}}
.empty{{padding:24px;color:var(--muted);text-align:center}}
.table-wrap{{overflow-x:auto}}
table{{width:100%;border-collapse:collapse;white-space:nowrap;font-size:13px}}
th,td{{padding:11px 12px;border-bottom:1px solid var(--line);text-align:right;font-variant-numeric:tabular-nums}}
th{{color:var(--muted);background:#f8faff;font-size:12px;font-weight:650}}
th:first-child,td:first-child{{text-align:left}}
tbody tr:hover{{background:#f8faff}}
.total-row{{font-weight:700;background:#f2f6ff}}
.footnote{{margin:14px 0 0;color:var(--muted);font-size:12px}}
@media(max-width:720px){{.report{{padding:18px 12px 32px}}.hero{{padding:23px 20px}}.summary{{grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}}.metric{{padding:14px}}.card{{padding:16px}}}}
@media print{{body{{background:#fff}}.report{{max-width:none;padding:0}}.hero{{background:#fff;color:var(--ink);box-shadow:none;border:1px solid var(--line)}}.eyebrow,.source,.meta{{color:var(--muted)}}.card,.metric{{box-shadow:none;break-inside:avoid}}}}
</style>
</head>
<body>
<main class="report">
<header class="hero">
  <p class="eyebrow">Project analysis</p>
  <h1>代码统计报告</h1>
  <p class="source">统计来源：{escape(report.source)}</p>
  <p class="meta">生成时间：{escape(report.generated_at)} · 跳过文件：{self._value(report.skipped_files)}</p>
</header>
<section class="summary" aria-label="统计摘要">
  <article class="metric"><span>源文件</span><strong>{self._value(total.source_files)}</strong></article>
  <article class="metric"><span>有效代码行</span><strong>{self._value(total.code_lines)}</strong></article>
  <article class="metric"><span>识别语言</span><strong>{self._value(len(report.languages))}</strong></article>
  <article class="metric"><span>函数</span><strong>{function_analysis}</strong></article>
</section>
<section class="card" aria-labelledby="chart-heading">
  <h2 id="chart-heading">各语言代码构成</h2>
  <p class="subtitle">按语言比较代码、注释和空行数量。条形总长度表示该语言的总行数。</p>
  <div class="legend" aria-label="图例">
    <span><i class="swatch swatch--code"></i>代码行</span>
    <span><i class="swatch swatch--comment"></i>注释行</span>
    <span><i class="swatch swatch--blank"></i>空行</span>
  </div>
  <div class="chart-wrap">{self._chart(report.languages)}</div>
</section>
<section class="card" aria-labelledby="table-heading">
  <h2 id="table-heading">语言明细</h2>
  <p class="subtitle">函数行数为函数体有效代码行数统计；“—”表示此语言未进行函数分析。</p>
  <div class="table-wrap">
    <table>
      <thead><tr><th>语言</th><th>源文件</th><th>代码行</th><th>空行</th><th>注释行</th>
      <th>函数数</th><th>函数行最大</th><th>函数行最小</th><th>函数行均值</th><th>函数行中位数</th><th>分析失败文件</th></tr></thead>
      <tbody>{self._language_rows(report)}</tbody>
    </table>
  </div>
  <p class="footnote">报告为独立 HTML 文件，图表和样式均已内嵌，可离线查看或打印。</p>
</section>
</main>
</body>
</html>
"""
        with open(path, "w", encoding="utf-8", newline="\n") as output:
            output.write(document)


class DocxReportExporter(ReportExporter):
    format_name = "DOCX"
    extension = ".docx"

    @staticmethod
    def _append_text(parent, tag: str, text: object) -> None:
        paragraph = ElementTree.SubElement(parent, f"{{{_WORD_NS}}}{tag}")
        run = ElementTree.SubElement(paragraph, f"{{{_WORD_NS}}}r")
        value = ElementTree.SubElement(run, f"{{{_WORD_NS}}}t")
        value.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
        value.text = "—" if text is None else str(text)

    @classmethod
    def _table_cell(cls, row, value: object) -> None:
        cell = ElementTree.SubElement(row, f"{{{_WORD_NS}}}tc")
        properties = ElementTree.SubElement(cell, f"{{{_WORD_NS}}}tcPr")
        ElementTree.SubElement(
            properties,
            f"{{{_WORD_NS}}}tcW",
            {
                f"{{{_WORD_NS}}}w": "1200",
                f"{{{_WORD_NS}}}type": "dxa",
            },
        )
        paragraph = ElementTree.SubElement(cell, f"{{{_WORD_NS}}}p")
        run = ElementTree.SubElement(paragraph, f"{{{_WORD_NS}}}r")
        text = ElementTree.SubElement(run, f"{{{_WORD_NS}}}t")
        text.text = "—" if value is None else str(value)

    @classmethod
    def _document_xml(cls, report: CountReport) -> bytes:
        document = ElementTree.Element(f"{{{_WORD_NS}}}document")
        body = ElementTree.SubElement(document, f"{{{_WORD_NS}}}body")
        cls._append_text(body, "p", "代码统计报告")
        cls._append_text(body, "p", f"统计来源：{report.source}")
        cls._append_text(body, "p", f"生成时间：{report.generated_at}")
        cls._append_text(body, "p", f"跳过文件：{report.skipped_files}")

        table = ElementTree.SubElement(body, f"{{{_WORD_NS}}}tbl")
        properties = ElementTree.SubElement(table, f"{{{_WORD_NS}}}tblPr")
        borders = ElementTree.SubElement(properties, f"{{{_WORD_NS}}}tblBorders")
        for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
            ElementTree.SubElement(
                borders,
                f"{{{_WORD_NS}}}{edge}",
                {
                    f"{{{_WORD_NS}}}val": "single",
                    f"{{{_WORD_NS}}}sz": "4",
                    f"{{{_WORD_NS}}}space": "0",
                    f"{{{_WORD_NS}}}color": "808080",
                },
            )
        grid = ElementTree.SubElement(table, f"{{{_WORD_NS}}}tblGrid")
        for _ in range(10):
            ElementTree.SubElement(grid, f"{{{_WORD_NS}}}gridCol", {"{http://schemas.openxmlformats.org/wordprocessingml/2006/main}w": "1200"})

        headers = (
            "语言", "源文件数", "代码行数", "空行数", "注释行数",
            "函数个数", "最大值", "最小值", "均值", "中位数",
        )
        rows = [headers]
        for item in report.languages + [report.total]:
            rows.append(
                (
                    item.language,
                    item.source_files,
                    item.code_lines,
                    item.blank_lines,
                    item.comment_lines,
                    item.function_count,
                    item.function_lines_max,
                    item.function_lines_min,
                    item.function_lines_mean,
                    item.function_lines_median,
                )
            )

        for values in rows:
            row = ElementTree.SubElement(table, f"{{{_WORD_NS}}}tr")
            for value in values:
                cls._table_cell(row, value)

        section = ElementTree.SubElement(body, f"{{{_WORD_NS}}}sectPr")
        ElementTree.SubElement(
            section,
            f"{{{_WORD_NS}}}pgSz",
            {
                "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}w": "16838",
                "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}h": "11906",
                "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}orient": "landscape",
            },
        )
        return ElementTree.tostring(document, encoding="utf-8", xml_declaration=True)

    def export(self, report: CountReport, path: str) -> None:
        content_types = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
            "</Types>"
        )
        package_relationships = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
            "</Relationships>"
        )
        with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as document:
            document.writestr("[Content_Types].xml", content_types)
            document.writestr("_rels/.rels", package_relationships)
            document.writestr("word/document.xml", self._document_xml(report))


_WORD_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


class ExportService:
    """Selects an exporter from an injected format-to-strategy registry."""

    def __init__(self, exporters: Mapping[str, ReportExporter]):
        if not exporters:
            raise ValueError("至少需要注册一种报告导出器。")
        self._exporters = dict(exporters)

    @property
    def formats(self) -> Mapping[str, ReportExporter]:
        return self._exporters

    def export(self, report: CountReport, format_name: str, path: str) -> None:
        try:
            exporter = self._exporters[format_name.lower()]
        except KeyError as exc:
            raise ValueError(f"不支持的导出格式：{format_name}") from exc
        exporter.export(report, path)


DEFAULT_EXPORTERS: Mapping[str, ReportExporter] = {
    "json": JsonReportExporter(),
    "txt": TextReportExporter(),
    "docx": DocxReportExporter(),
    "html": HtmlReportExporter(),
}
