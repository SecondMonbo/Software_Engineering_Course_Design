#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Tests for standalone visual report export."""

import os
import tempfile
import unittest

from code_counter import FunctionStats
from code_counter_export import (
    DEFAULT_EXPORTERS,
    ExportService,
    build_report,
)


class HtmlReportExporterTests(unittest.TestCase):
    def test_html_report_contains_visual_chart_and_summary(self):
        report = build_report(
            {
                "Python": [3, 2, 4, 10],
                "JavaScript": [1, 1, 2, 5],
            },
            {"Python": FunctionStats([4, 6], analyzed_files=2)},
            "D:/sample-project",
            2,
        )
        with tempfile.TemporaryDirectory() as directory:
            path = os.path.join(directory, "report.html")
            ExportService(DEFAULT_EXPORTERS).export(report, "html", path)
            with open(path, encoding="utf-8") as source:
                document = source.read()

        self.assertIn('<svg class="language-chart"', document)
        self.assertIn("aria-labelledby=", document)
        self.assertIn("Python", document)
        self.assertIn("10 代码行", document)
        self.assertIn("有效代码行</span><strong>15</strong>", document)
        self.assertIn("<th>函数行中位数</th>", document)
        self.assertIn("分析失败文件", document)
        self.assertIn("独立 HTML 文件", document)
        self.assertNotIn("<script", document)
        self.assertNotIn("https://", document)

    def test_html_report_escapes_untrusted_text(self):
        report = build_report(
            {'<script>alert("x")</script>': [1, 0, 0, 1]},
            {},
            '<img src=x onerror="alert(1)">',
            0,
        )
        with tempfile.TemporaryDirectory() as directory:
            path = os.path.join(directory, "report.html")
            DEFAULT_EXPORTERS["html"].export(report, path)
            with open(path, encoding="utf-8") as source:
                document = source.read()

        self.assertIn("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;", document)
        self.assertIn("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;", document)
        self.assertNotIn("<script>alert", document)
        self.assertNotIn('<img src=x onerror=', document)

    def test_html_report_handles_empty_projects(self):
        report = build_report({}, {}, "empty-project", 0)
        with tempfile.TemporaryDirectory() as directory:
            path = os.path.join(directory, "report.html")
            DEFAULT_EXPORTERS["html"].export(report, path)
            with open(path, encoding="utf-8") as source:
                document = source.read()

        self.assertIn("没有可绘制的语言统计数据", document)
        self.assertIn("识别语言</span><strong>0</strong>", document)

    def test_html_is_registered_as_an_export_format(self):
        exporter = DEFAULT_EXPORTERS["html"]
        self.assertEqual(exporter.format_name, "HTML")
        self.assertEqual(exporter.extension, ".html")


if __name__ == "__main__":
    unittest.main()
