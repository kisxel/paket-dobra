"""Render a self-contained HTML card from aggregate usage."""

from datetime import datetime, timedelta
from html import escape

from grechka import MSK, PER_PACK, counted, format_int


def render(title, daily, sessions, limit, start, end, refresh):
    today = counted(daily.get(datetime.now(MSK).date(), (0, 0, 0, 0)))
    total = sum(map(counted, daily.values()))
    packs = total // PER_PACK
    packets = '<span class="packet"></span>' * min(packs, 5)
    extra = f'<span class="extra">+{format_int(packs - 5)}</span>' if packs > 5 else ""
    if not packets:
        packets = '<span class="packet empty"></span>'
    if limit:
        rate = round(max(0, min(100, limit[1])))
        limit_html = f"""<div class="limits">
          <span>Использовано лимита</span>
          <div class="limit-value"><meter min="0" max="100" value="{rate}"
               aria-label="Использовано лимита"></meter><b>{rate}%</b></div>
        </div>"""
    else:
        limit_html = ""
    if sessions == 0:
        note = '<p class="notice">За выбранный период в этой папке пока нет учтённого расхода.</p>'
    else:
        note = ""
    rows = "".join(
        f"<tr><th scope='row'>{day:%d.%m.%Y}</th>"
        f"<td>{format_int(max(0, values[0] - values[1]))}</td>"
        f"<td>{format_int(values[1])}</td><td>{format_int(values[2])}</td>"
        f"<td>{format_int(values[3])}</td><td><strong>{format_int(counted(values))}</strong></td></tr>"
        for day, values in sorted(daily.items(), reverse=True)
    )
    audit = f"""<details>
      <summary>Расход по дням <span>{format_int(sessions)} сесс.</span></summary>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Дата, МСК</th><th>Вход</th><th>Чтение кэша</th>
          <th>Запись кэша</th><th>Выход</th><th>Учтено</th></tr></thead>
          <tbody>{rows}</tbody>
        </table>
      </div>
      <p>Вход показан за вычетом чтения кэша. В итог входят вход, запись кэша и выход.</p>
    </details>""" if rows else ""
    auto_refresh = """<script>
      setInterval(async () => {
        if (document.querySelector("details[open]") || document.hidden) return;
        try {
          const response = await fetch("/", {cache: "no-store"});
          if (!response.ok) return;
          const page = new DOMParser().parseFromString(await response.text(), "text/html");
          if (!document.querySelector("details[open]")) {
            document.querySelector("main").replaceWith(page.querySelector("main"));
          }
        } catch {}
      }, 5000);
    </script>""" if refresh else ""
    last_day = end - timedelta(microseconds=1)
    return f"""<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Гречка · Codex</title>
<style>
{CSS}
</style>
</head>
<body>
<main>
  <div class="widget">
    <header>
      <span class="brand">Codex</span>
      <h1>Гречка за код</h1>
      <p>{escape(title)}</p>
    </header>
    <div class="tally">
      <div class="stats">
        <div class="stat"><span>За проект</span><strong>{format_int(total)}</strong><small>токенов</small></div>
        <div class="stat"><span>Сегодня</span><strong>{format_int(today)}</strong><small>токенов</small></div>
      </div>
      <div class="harvest">
        <div class="stat"><span>Это как</span><strong>{format_int(packs)}</strong><small>пачек гречки</small></div>
        <div class="packets" aria-hidden="true">{packets}{extra}</div>
      </div>
    </div>
  </div>
  <footer>
    <p>{start:%d.%m.%Y} — {last_day:%d.%m.%Y} · МСК<br>1 000 токенов = 1 условная пачка</p>
    {limit_html}
  </footer>
  {note}
  {audit}
</main>
{auto_refresh}
</body>
</html>
"""


CSS = """
:root {
  color-scheme: dark;
  font: 16px/1.45 system-ui, sans-serif;
  color: #e8eee8;
  background: #19201c;
}
* { box-sizing: border-box; }
body { margin: 0; padding: clamp(16px, 5vw, 56px); }
main { max-width: 880px; margin: auto; }
.widget {
  display: grid;
  grid-template-columns: minmax(180px, 1fr) 3.25fr;
  background: #faf6ea;
  color: #222b23;
  border-radius: 22px;
  overflow: hidden;
  box-shadow: 0 12px 40px #0e180e65;
}
header {
  background: #265838;
  color: #fbfff1;
  padding: 21px 24px;
  border-bottom: 5px solid #a9cc6a;
}
.brand { font-size: .76rem; font-weight: 750; color: #d7edae; }
h1 { margin: 3px 0 5px; font-size: 1.43rem; line-height: 1.16; letter-spacing: -.04em; }
header p { margin: 0; color: #e2eddd; font-size: .82rem; overflow-wrap: anywhere; }
.tally, .stats, .harvest { display: flex; align-items: center; }
.tally { gap: 20px; padding: 18px 22px; flex-wrap: wrap; }
.stats, .harvest { gap: 18px; }
.stat { display: grid; align-content: center; }
.stat span, .stat small { color: #505d51; font-size: .75rem; }
.stat strong {
  font-variant-numeric: tabular-nums;
  font-size: clamp(1.3rem, 3vw, 1.85rem);
  line-height: 1.17;
  letter-spacing: -.05em;
  white-space: nowrap;
}
.harvest { border-left: 1px solid #d5dacd; padding-left: 19px; }
.packets { display: flex; align-items: center; gap: 4px; position: relative; margin-top: 6px; }
.packet {
  display: block;
  width: 23px;
  height: 34px;
  border: 1px solid #ad8b59;
  border-bottom: 3px double #b6986c;
  border-radius: 3px 3px 5px 5px;
  position: relative;
  background: linear-gradient(110deg, #f8eac0, #ddbd7e 65%, #cbab72);
}
.packet::before {
  content: "";
  position: absolute;
  inset: 3px 0 auto;
  border-top: 1px dashed #aa8b5a;
}
.packet::after {
  content: "";
  position: absolute;
  inset: 9px 4px 5px;
  border-radius: 3px;
  background: radial-gradient(ellipse at center, #d49952 25%, #88532b 67%, transparent 76%) 0 0 / 4px 5px, #85552f;
}
.empty { opacity: .35; }
.extra {
  position: absolute;
  top: -15px;
  right: -7px;
  background: #963b13;
  color: white;
  padding: 2px 6px;
  border-radius: 8px;
  white-space: nowrap;
  font-size: .72rem;
  font-weight: 800;
}
footer { display: flex; align-items: center; justify-content: space-between; gap: 10px 24px; flex-wrap: wrap; }
footer p, .limits, .notice, details p { font-size: .79rem; color: #bfcfc1; }
.limit-value { display: flex; align-items: center; gap: 8px; }
meter { width: 90px; accent-color: #a9cc6a; }
details { border-top: 1px solid #414f42; padding-top: 11px; }
summary { cursor: pointer; font-size: .87rem; }
summary span { color: #bfcfc1; margin-left: .5em; }
.table-wrap { overflow-x: auto; }
table { margin-top: 10px; border-collapse: collapse; width: 100%; font-size: .81rem; }
td, th { padding: .5em .7em; text-align: right; white-space: nowrap; border-bottom: 1px solid #414f42; }
th:first-child { text-align: left; }
@media (max-width: 640px) {
  .widget { grid-template-columns: 1fr; }
  header { padding: 14px 18px; }
  .tally { padding: 16px 18px; }
}
@media (max-width: 460px) {
  .harvest { border-left: 0; padding-left: 0; width: 100%; }
}
"""
