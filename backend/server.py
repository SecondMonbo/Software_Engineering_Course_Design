import argparse
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


ROOT = Path(__file__).resolve().parents[1]

MEMBERS = [
    {
        "name": "翟尚泽",
        "student_id": "2024141460578",
        "major": "计算机科学与技术",
    },
    {
        "name": "邱禾勋",
        "student_id": "2024141460530",
        "major": "计算机科学与技术",
    },
]

PROJECTS = [
    {
        "icon": "#",
        "icon_class": "p-icon-1",
        "title": "代码量统计工具",
        "tags": ["Python", "命令行 + 图形界面", "统计报表导出"],
        "description": "输入本地文件夹或 GitHub 仓库链接，递归统计 35+ 种语言的代码行 / 注释行 / 空行，并支持函数级统计与 JSON、TXT、DOCX 结果导出。",
        "actions": [
            {
                "type": "link",
                "label": "获取启动器",
                "href": "../code_count/run_gui.bat",
                "download": True,
            },
            {
                "type": "copy",
                "label": "复制运行命令",
                "command": "python code_counter_ui.py",
            },
        ],
        "note": [
            {"text": "该程序为桌面应用（需本机安装 Python 3）：点击“获取启动器”下载 "},
            {"code": "run_gui.bat"},
            {"text": " 后，将其放入 "},
            {"code": "code_count"},
            {"text": " 文件夹双击即可打开图形界面；或在命令行中运行 "},
            {"code": "python code_counter_ui.py"},
            {"text": "。"},
        ],
    },
    {
        "icon": "±",
        "icon_class": "p-icon-2",
        "title": "四则运算出题工作台",
        "tags": ["HTML / JS", "单文件零依赖", "种子可复现"],
        "description": "面向小学二年级的出题工具：口算填空、脱式混合运算、求未知数三种题型，参数面板可调题量、数值上限与括号，同参数同种子可复现同一套题。",
        "actions": [
            {
                "type": "link",
                "label": "打开运行 →",
                "href": "../four_fundamental_oprations/index.html",
            }
        ],
    },
    {
        "icon": "⚄",
        "icon_class": "p-icon-3",
        "title": "掷出幸运 7 · 骰子游戏",
        "tags": ["HTML / CSS / JS", "动画交互", "战绩统计"],
        "description": "同时掷出两颗骰子，点数之和正好等于 7 即为获胜。页面实时统计已掷次数、命中次数与命中率，配有流畅的掷骰动画。",
        "actions": [
            {
                "type": "link",
                "label": "打开运行 →",
                "href": "../throw_dice/index.html",
            }
        ],
    },
]


class RequestHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/":
            self.send_response(302)
            self.send_header("Location", "/personal_homepage/")
            self.end_headers()
            return

        endpoints = {
            "/api/health": {"status": "ok"},
            "/api/members": MEMBERS,
            "/api/projects": PROJECTS,
        }
        if path in endpoints:
            self._send_json(200, endpoints[path])
            return
        if path.startswith("/api/"):
            self._send_json(404, {"error": "API endpoint not found"})
            return

        super().do_GET()

    def _send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def main():
    parser = argparse.ArgumentParser(description="Run the course project website and API.")
    parser.add_argument("--host", default="127.0.0.1", help="Host interface to bind (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8000, help="Port to listen on (default: 8000)")
    args = parser.parse_args()

    server = ThreadingHTTPServer((args.host, args.port), RequestHandler)
    print("Website: http://{}:{}/".format(args.host, args.port))
    print("API health: http://{}:{}/api/health".format(args.host, args.port))
    print("Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping server.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
