# 软件工程课程设计

本仓库包含小组主页、代码量统计工具、四则运算出题工作台和掷骰子小游戏。以下命令均以 **Windows PowerShell** 为例。

## 环境要求

- Python 3：运行代码量统计工具
- 现代浏览器：运行主页、四则运算工作台和掷骰子游戏
- Node.js：仅在需要重新构建或检查四则运算工作台时需要

## 启动简单后端

后端使用 Python 标准库，无需安装第三方依赖；启动后会同时托管网页和提供主页数据 API。先在 PowerShell 切换到仓库根目录：

```powershell
Set-Location "D:\DSH_TEST\软件工程\Software_Engineering_Course_Design"
python .\backend\server.py --host 0.0.0.0 --port: 8000
```

然后在浏览器打开 <http://127.0.0.1:8000/>。主页从 API 读取成员和项目数据；若直接打开 HTML 文件或 API 暂不可用，则显示页面内置内容。

| 接口                | 说明                   |
| ------------------- | ---------------------- |
| `GET /api/health`   | 服务健康检查           |
| `GET /api/members`  | 小组成员信息           |
| `GET /api/projects` | 课程项目及主页展示信息 |

服务默认只监听本机。可通过 `python .\backend\server.py --port 8080` 更改端口；停止服务时按 `Ctrl+C`。运行后端测试：

```powershell
python -m unittest discover -s backend -p "test_*.py"
```

## 启动小组主页和网页项目

### 方法一：直接用浏览器打开

在 PowerShell 执行以下命令（将路径替换为仓库实际所在位置）：

```powershell
Start-Process "D:\DSH_TEST\软件工程\Software_Engineering_Course_Design\personal_homepage\index.html"
```

主页中的“四则运算出题工作台”和“掷出幸运 7”链接会打开对应页面。也可以单独启动：

```powershell
Start-Process "D:\DSH_TEST\软件工程\Software_Engineering_Course_Design\four_fundamental_oprations\index.html"
Start-Process "D:\DSH_TEST\软件工程\Software_Engineering_Course_Design\throw_dice\index.html"
```

### 方法二：启动本地 HTTP 服务

适用于希望通过本地网址访问主页和项目的情况。先在 PowerShell 切换到仓库根目录并启动静态服务器：

```powershell
Set-Location "D:\DSH_TEST\软件工程\Software_Engineering_Course_Design"
python -m http.server 8765 --bind 127.0.0.1
```

保持该窗口运行，然后在浏览器打开：

| 项目               | 地址                                                |
| ------------------ | --------------------------------------------------- |
| 小组主页           | <http://127.0.0.1:8765/personal_homepage/>          |
| 四则运算出题工作台 | <http://127.0.0.1:8765/four_fundamental_oprations/> |
| 掷骰子小游戏       | <http://127.0.0.1:8765/throw_dice/>                 |

停止服务时，在运行服务器的 PowerShell 窗口按 `Ctrl+C`。

## 启动代码量统计工具

先进入工具目录：

```powershell
Set-Location "D:\DSH_TEST\软件工程\Software_Engineering_Course_Design\code_count"
```

### 图形界面

```powershell
python .\code_counter_ui.py
```

也可以在文件资源管理器中双击 `code_count\run_gui.bat`。

### 命令行

统计指定目录：

```powershell
python .\code_counter.py "D:\要统计的项目目录"
```

显示文件明细：

```powershell
python .\code_counter.py "D:\要统计的项目目录" --detail
```

统计时包含 `.git`、`node_modules` 等默认跳过的目录：

```powershell
python .\code_counter.py "D:\要统计的项目目录" --all
```

查看所有命令参数：

```powershell
python .\code_counter.py --help
```

统计 GitHub 仓库示例（需要安装 Git 并能访问 GitHub）：

```powershell
python .\code_counter.py "https://github.com/用户名/仓库名"
```

## 检查或重新构建四则运算工作台

通常直接打开 `four_fundamental_oprations\index.html` 即可，无需安装依赖。修改源码后，可在 PowerShell 执行：

```powershell
Set-Location "D:\DSH_TEST\软件工程\Software_Engineering_Course_Design\four_fundamental_oprations"
npm run check
```

此命令会验证出题引擎、小对手竞速规则和页面接线，并重新生成 `index.html`。点击“开始自测”后可先选择在线自测或小对手挑战；在线自测再设置时长，对抗模式可选择做题龟、做题龙、做题神。仅重新构建时运行：

```powershell
npm run build
```
