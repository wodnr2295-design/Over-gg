# -*- coding: utf-8 -*-
"""오버.gg 장비 일반·축복 강화 시뮬레이터 QA (로컬 정적 서버 + Playwright)

    python3 tools/qa_equipment.py

확인 항목
  · 1280 / 360 너비에서 가로 오버플로 0건
  · 콘솔 에러·페이지 에러·404(실패 요청) 0건
  · 장비 종류·강화 방식·현재/목표 단계 선택과 1회 강화 동작
  · 파괴 배너(복구·새 장비)와 곡괭이 초기화
  · 통계 시뮬레이션 실행 결과 표시
  · 기존 오버기어드 슬롯 시뮬레이터·홈·패치 화면 회귀
"""
import functools
import http.server
import json
import socketserver
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = "work/deploy-overgeared-gg"
PORT = 8987
BASE = f"http://127.0.0.1:{PORT}/"


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve():
    socketserver.TCPServer.allow_reuse_address = True
    handler = functools.partial(Quiet, directory=ROOT)
    httpd = socketserver.TCPServer(("127.0.0.1", PORT), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def body_bad_text(page):
    text = page.inner_text("body")
    bad = [w for w in ("undefined", "NaN", "[object", "Infinity") if w in text]
    return bad


def wide_elements(page):
    return page.evaluate(
        """() => {
          const out = [];
          document.querySelectorAll('body *').forEach(el => {
            const r = el.getBoundingClientRect();
            if (r.width > 0 && r.right > window.innerWidth + 1) {
              const cs = getComputedStyle(el);
              if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') return;
              if (el.closest('.table-wrap') || el.closest('.log-body')) return;
              out.push(el.tagName + '.' + String(el.className).slice(0, 40) + ' right=' + Math.round(r.right));
            }
          });
          return out.slice(0, 8);
        }"""
    )


def run_width(browser, width, height, out):
    ctx = browser.new_context(viewport={"width": width, "height": height})
    page = ctx.new_page()
    errors = []
    failed = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    page.on("requestfailed", lambda r: failed.append(r.url))
    page.on("response", lambda r: failed.append(f"{r.status} {r.url}") if r.status >= 400 else None)

    res = {"width": width}

    # --- 기존 시뮬레이터 + 전환 탭
    page.goto(BASE + "#/simulator", wait_until="networkidle")
    page.wait_for_selector("#slotGrid .slot", timeout=15000)
    res["sim_slots"] = page.locator("#slotGrid .slot").count()
    res["tabs"] = page.locator(".eq-tabs a").count()
    res["tab_text"] = page.inner_text(".eq-tabs").replace("\n", " / ")

    # --- 장비 시뮬레이터로 이동
    page.click(".eq-tabs a[href='#/equipment']")
    page.wait_for_selector("#eqControlWrap", timeout=15000)
    page.wait_for_timeout(300)
    res["title"] = page.title()
    res["data_source"] = page.evaluate("() => OGG.dataSource")
    res["types"] = page.evaluate("() => document.querySelectorAll('#eqType option').length")
    res["mode_buttons"] = page.locator("[data-mode]").count()
    res["initial_level"] = page.evaluate("() => OGG.equip.load().level")
    res["has_table"] = page.locator("#eqTableWrap table").count()
    res["table_rows"] = page.locator("#eqTableWrap table").first.locator("tbody tr").count()

    # --- 장비 종류·방식·단계 선택
    page.select_option("#eqType", "pickaxe")
    page.wait_for_timeout(120)
    res["pickaxe_modes"] = page.locator("[data-mode][disabled]").count()
    page.select_option("#eqFrom", "1")
    page.wait_for_timeout(120)
    res["from_value"] = page.input_value("#eqFrom")

    # --- 곡괭이 초기화 확인 (일반 +2 성공 50% / 초기화 50%)
    reset_seen = False
    for _ in range(60):
        btn = page.locator("[data-act='one']")
        if btn.is_disabled():
            page.select_option("#eqFrom", "1")
            page.wait_for_timeout(60)
            continue
        btn.click()
        page.wait_for_timeout(30)
        if page.locator(".eq-result.is-fail").count() and "초기화" in page.inner_text(".eq-result.is-fail"):
            reset_seen = True
            break
        if page.input_value("#eqFrom") == "1" and page.evaluate("() => OGG.equip.load().level") == 0:
            reset_seen = True
            break
    res["pickaxe_reset"] = reset_seen

    # --- 무기 일반 강화로 파괴 배너 확인 (+6 구간)
    page.select_option("#eqType", "weapon")
    page.wait_for_timeout(120)
    page.select_option("#eqFrom", "6")
    page.wait_for_timeout(120)
    destroyed = False
    for _ in range(80):
        if page.locator(".eq-banner").count():
            destroyed = True
            break
        btn = page.locator("[data-act='one']")
        if btn.is_disabled():
            page.select_option("#eqFrom", "7")
            page.wait_for_timeout(60)
            continue
        btn.click()
        page.wait_for_timeout(20)
    if page.locator(".eq-banner").count():
        destroyed = True
    res["destroy_banner"] = destroyed
    if destroyed:
        res["banner_buttons"] = page.locator(".eq-banner button").count()
        res["banner_text"] = page.inner_text(".eq-banner")[:90].replace("\n", " / ")
        page.click(".eq-banner [data-act='restore']")
        page.wait_for_timeout(150)
        res["restore_cleared"] = page.locator(".eq-banner").count() == 0
        res["level_after_restore"] = page.evaluate("() => OGG.equip.load().level")

    # --- 통계 시뮬레이션: +0 → +5 (100% 구간)
    page.select_option("#eqType", "weapon")
    page.wait_for_timeout(100)
    page.select_option("#eqFrom", "0")
    page.wait_for_timeout(100)
    page.select_option("#eqTo", "5")
    page.wait_for_timeout(100)
    page.click("[data-runs='1000']")
    page.wait_for_timeout(600)
    sim_text = page.inner_text("#eqSimWrap")
    res["sim_summary"] = " / ".join(sim_text.split("\n")[:6])
    res["sim_sure_success"] = "100" in sim_text

    # --- 축복 강화 표
    page.click("[data-mode='blessing']")
    page.wait_for_timeout(200)
    res["blessing_columns"] = page.locator("#eqTableWrap table").first.locator("thead th").count()
    res["blessing_active"] = page.locator("[data-mode='blessing'].is-active").count()

    # --- 유물(축복 표 없음) 확인
    page.select_option("#eqType", "relicUnique")
    page.wait_for_timeout(200)
    res["relic_blessing_disabled"] = page.locator("[data-mode='blessing'][disabled]").count()
    res["relic_max"] = page.evaluate("() => OGG.equip.typeInfo('relicUnique').maxLevel")

    # --- 오버플로·에러
    page.goto(BASE + "#/equipment", wait_until="networkidle")
    page.wait_for_selector("#eqControlWrap", timeout=15000)
    page.wait_for_timeout(300)
    res["scroll_width"] = page.evaluate("() => document.documentElement.scrollWidth")
    res["inner_width"] = page.evaluate("() => window.innerWidth")
    res["wide"] = wide_elements(page)
    res["bad_text"] = body_bad_text(page)

    # --- 기존 화면 회귀
    page.goto(BASE + "#/home", wait_until="networkidle")
    page.wait_for_timeout(400)
    res["home_cards"] = page.locator(".tool-card").count()
    res["home_has_equip"] = page.locator("a.tool-card[href='#/equipment']").count()

    page.goto(BASE + "#/simulator", wait_until="networkidle")
    page.wait_for_selector("#slotGrid .slot", timeout=15000)
    before = page.evaluate("() => OGG.sim.load().stats.attempts")
    page.click("#slotControlWrap [data-act='enhance']")
    page.wait_for_timeout(250)
    after = page.evaluate("() => OGG.sim.load().stats.attempts")
    res["sim_attempt_delta"] = after - before
    res["sim_scroll"] = page.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth")

    page.goto(BASE + "#/patches", wait_until="networkidle")
    page.wait_for_timeout(400)
    res["patches_issues"] = page.locator("#known-issues .issue-card").count()

    # --- 검색 인덱스
    res["search_equip"] = page.evaluate(
        "() => { document.querySelector('[data-open-search]').click(); return document.querySelector('#globalResults') ? true : false; }"
    )
    page.wait_for_timeout(200)
    page.fill("#globalSearch", "축복")
    page.wait_for_timeout(300)
    res["search_hits"] = page.locator("#globalResults [data-search-hit]").count()

    res["errors"] = errors
    res["failed_requests"] = failed
    ctx.close()
    out.append(res)


def main():
    serve()
    out = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for w, h in [(1280, 900), (360, 800)]:
            run_width(browser, w, h, out)
        browser.close()

    ok = True
    for res in out:
        print(f"\n=== {res['width']}px ===")
        for k, v in res.items():
            print(f"  {k}: {v}")
        checks = {
            "no_console_errors": not res["errors"],
            "no_failed_requests": not res["failed_requests"],
            "no_horizontal_overflow": res["scroll_width"] <= res["inner_width"] and not res["wide"],
            "no_bad_text": not res["bad_text"],
            "tabs_present": res["tabs"] == 2,
            "types_11": res["types"] == 11,
            "table_visible": res["has_table"] >= 1,
            "pickaxe_reset": res["pickaxe_reset"],
            "destroy_banner": res.get("destroy_banner"),
            "restore_works": res.get("restore_cleared"),
            "sim_runs": res.get("sim_sure_success"),
            "blessing_table": res.get("blessing_columns") == 6,
            "relic_no_blessing": res.get("relic_blessing_disabled") == 1,
            "slot_sim_still_works": res.get("sim_attempt_delta") == 1,
            "search_finds_equipment": res.get("search_hits", 0) >= 1,
        }
        bad = [k for k, v in checks.items() if not v]
        print("  checks:", "ALL PASS" if not bad else f"FAIL {bad}")
        ok = ok and not bad

    print("\nRESULT:", "PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
