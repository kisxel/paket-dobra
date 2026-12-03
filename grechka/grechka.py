#!/usr/bin/env python3
"""Read Codex usage journals and show a local contest widget."""

import argparse
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import ntpath
import os
from pathlib import Path
import tempfile

MSK = timezone(timedelta(hours=3), "МСК")
START = datetime(2026, 11, 23, tzinfo=MSK)
END = datetime(2026, 12, 8, tzinfo=MSK)
PER_PACK = 1000


def timestamp(value):
    instant = datetime.fromisoformat(value)
    if instant.tzinfo is None:
        raise ValueError("Укажите часовой пояс, например +03:00")
    return instant.astimezone(MSK)


def project_path(value):
    drive, tail = ntpath.splitdrive(value)
    if os.name != "nt" and len(drive) == 2 and drive.endswith(":"):
        tail = tail.replace("\\", "/")
        return f"/mnt/{drive[0].lower()}{tail}"
    return value


def inside(cwd, project):
    if not cwd:
        return False
    current = Path(project_path(cwd)).resolve()
    if project.is_relative_to("/mnt"):
        return Path(str(current).casefold()).is_relative_to(str(project).casefold())
    return current.is_relative_to(project)


def usage(data):
    return tuple(data.get(key, 0) for key in (
        "input_tokens", "cached_input_tokens", "cache_write_input_tokens", "output_tokens",
    ))


@lru_cache(maxsize=256)
def read_session(path, modified, size, project):
    """Cache completed reads by file version. Return only usage and limit data."""
    events = []
    previous = (0, 0, 0, 0)
    session_id = None
    started = None
    limit = None
    project_turn = False
    with path.open(encoding="utf-8-sig") as journal:
        for line in journal:
            try:
                entry = json.loads(line)
            except json.JSONDecodeError:
                # The writer may still be appending the final line.
                if not line.endswith("\n"):
                    break
                raise
            payload = entry["payload"]
            if entry["type"] == "session_meta" and session_id is None:
                if not inside(payload.get("cwd"), project):
                    return None
                session_id = payload["id"]
                started = timestamp(payload.get("timestamp") or entry["timestamp"])
                project_turn = True
                continue
            if session_id is None:
                continue
            if entry["type"] == "turn_context":
                project_turn = inside(payload.get("cwd"), project)
            if entry["type"] != "event_msg" or payload.get("type") != "token_count":
                continue
            instant = timestamp(entry["timestamp"])
            limits = payload.get("rate_limits") or {}
            windows = (limits.get("primary"), limits.get("secondary"))
            percentages = [window["used_percent"] for window in windows
                           if window and window.get("used_percent") is not None]
            if percentages and project_turn and instant >= started:
                limit = (instant, max(percentages))
            info = payload.get("info")
            if not info or not info.get("total_token_usage"):
                continue
            total = usage(info["total_token_usage"])
            delta = tuple(new - old for new, old in zip(total, previous))
            if any(value < 0 for value in delta):
                # Resuming can restart cumulative counters in the same journal.
                delta = total
            previous = total
            if project_turn and instant >= started and any(delta):
                events.append((instant, total, delta))
    return (session_id, events, limit) if session_id else None


def collect(home, project, start, end):
    daily = defaultdict(lambda: [0, 0, 0, 0])
    seen_events = set()
    sessions = set()
    latest_limit = None
    for directory in ("sessions", "archived_sessions"):
        for path in sorted((home / directory).rglob("*.jsonl")):
            try:
                status = path.stat()
                session = read_session(path, status.st_mtime_ns, status.st_size, project)
            except FileNotFoundError:
                # A session may move to the archive between discovery and read.
                continue
            if session is None:
                continue
            session_id, events, limit = session
            if limit and start <= limit[0] < end and (latest_limit is None or limit > latest_limit):
                latest_limit = limit
            for instant, total, delta in events:
                key = (session_id, instant, total)
                if not start <= instant < end or key in seen_events:
                    continue
                seen_events.add(key)
                sessions.add(session_id)
                for index, value in enumerate(delta):
                    daily[instant.date()][index] += value
    return daily, len(sessions), latest_limit


def counted(values):
    input_tokens, cache_read, cache_write, output_tokens = values
    return max(0, input_tokens - cache_read) + cache_write + output_tokens


def format_int(value):
    return f"{value:,}".replace(",", " ")


def print_summary(daily, sessions):
    total = sum(map(counted, daily.values()))
    print(f"Гречка · Codex  |  {format_int(total)} токенов  |  {format_int(total // PER_PACK)} пачек")
    print(f"Сессий с расходом: {sessions}")
    for day, values in sorted(daily.items()):
        print(f"{day:%d.%m.%Y}   {format_int(counted(values))} токенов")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", default=".", help="Папка конкурсного проекта")
    parser.add_argument("--codex-home", type=Path,
                        default=Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex"))
    parser.add_argument("--since", type=timestamp, default=START,
                        help="Начало учёта, ISO 8601 с часовым поясом")
    parser.add_argument("--until", type=timestamp, default=END,
                        help="Конец учёта (не включительно), ISO 8601 с часовым поясом")
    parser.add_argument("--title", help="Название проекта на карточке")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--serve", type=int, metavar="PORT", help="Карточка на localhost с автообновлением")
    mode.add_argument("--html", type=Path, metavar="FILE", help="Сохранить автономную HTML-карточку")
    args = parser.parse_args()
    home = args.codex_home.expanduser()
    if not any((home / name).is_dir() for name in ("sessions", "archived_sessions")):
        parser.error(f"В {home} не найдены каталоги журналов Codex")
    if args.since >= args.until:
        parser.error("--since должен быть раньше --until")
    project = Path(project_path(args.project)).expanduser().resolve()
    if not project.is_dir():
        parser.error(f"Папка проекта не найдена: {project}")

    def report():
        return collect(home, project, args.since, args.until)

    if args.serve is not None or args.html:
        from widget import render

        def page(refresh=False):
            return render(args.title or project.name, *report(), args.since, args.until, refresh)

        if args.html:
            result = page()
            with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=args.html.parent,
                                             delete=False) as file:
                file.write(result)
            Path(file.name).replace(args.html)
            print(args.html.resolve())
            return

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                if self.path != "/":
                    self.send_error(404)
                    return
                try:
                    body = page(refresh=True).encode("utf-8")
                except (OSError, ValueError, KeyError) as error:
                    self.log_error("%s", error)
                    self.send_error(500, "Could not read the Codex journal")
                    return
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

        with HTTPServer(("127.0.0.1", args.serve), Handler) as server:
            print(f"http://localhost:{server.server_port}", flush=True)
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                pass
    else:
        daily, sessions, _ = report()
        print_summary(daily, sessions)


if __name__ == "__main__":
    main()
