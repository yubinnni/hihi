"""[과제 목적] 새 폴더에서 파일을 열고 실제 포인터·다운로드를 검증한다."""
import argparse
import csv
import hashlib
import json
import math
from pathlib import Path
import platform
import shutil
from urllib.parse import unquote, urlparse
import wave

from playwright.sync_api import Error, expect, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--root", default=Path(__file__).resolve().parents[1], type=Path)
parser.add_argument("--out", type=Path)
parser.add_argument("--browser", default=shutil.which("chromium"))
args = parser.parse_args()
root = args.root.resolve()
out = (args.out or root / "results").resolve()
out.mkdir(parents=True, exist_ok=True)
origin = "http://localhost/index.html"
evidence = []


def record(test, expected, actual):
    evidence.append({"test": test, "expected": expected, "actual": actual, "pass": True})
    print(test, flush=True)


def wait_status(text):
    expect(page.locator("#status")).to_contain_text(text, timeout=15000)


def wait_result(text):
    expect(page.locator("#resultTitle")).to_have_text(text, timeout=15000)


def aim(angle, speed):
    box = page.locator("#world").bounding_box()
    scale = box["width"] / 1080
    x = box["x"] + 140.8 * scale
    y = box["y"] + 313.2 * scale
    pull = 98 * speed / 23 * scale
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x - math.cos(math.radians(angle)) * pull,
                    y + math.sin(math.radians(angle)) * pull, steps=9)
    page.evaluate("() => new Promise(requestAnimationFrame)")


def shoot(angle, speed):
    aim(angle, speed)
    page.mouse.up()


def select(stage):
    page.locator("[data-nav=map]").click()
    page.locator(".route").nth(stage - 1).click()


def local_assets(route):
    path = root / unquote(urlparse(route.request.url).path.lstrip("/"))
    if path.is_file() and path.is_relative_to(root):
        route.fulfill(path=path)
    else:
        route.abort()


def csv_difference(expected, downloaded):
    with expected.open(newline="", encoding="utf-8") as left, downloaded.open(newline="", encoding="utf-8") as right:
        expected_rows = csv.DictReader(left)
        actual_rows = csv.DictReader(right)
        assert expected_rows.fieldnames == actual_rows.fieldnames
        max_difference = 0.0
        for want, got in zip(expected_rows, actual_rows, strict=True):
            for field in want:
                if field == "method":
                    assert want[field] == got[field]
                else:
                    max_difference = max(max_difference, abs(float(want[field]) - float(got[field])))
        assert max_difference <= 1e-12, max_difference
        return max_difference


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=args.browser)
    ctx = browser.new_context(viewport={"width": 1280, "height": 820}, accept_downloads=True)
    page = ctx.new_page()
    error = None
    try:
        page.goto((root / "index.html").as_uri())
        expect(page.locator("#startBtn")).to_be_visible()
        mode = "file://"
    except Error as exc:
        if "ERR_BLOCKED_BY_ADMINISTRATOR" not in str(exc):
            raise
        error = "ERR_BLOCKED_BY_ADMINISTRATOR"
        ctx.close()
        ctx = browser.new_context(viewport={"width": 1280, "height": 820}, accept_downloads=True, offline=True)
        ctx.route("http://localhost/**", local_assets)
        page = ctx.new_page()
        page.goto(origin)
        mode = "Playwright 오프라인 URL: 압축 해제본 파일 직접 응답"
    errors = []
    cover = page.locator(".picture img")
    cover.evaluate("image => image.decode()")
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.reload()
    expect(page.locator("#startBtn")).to_be_visible()
    loaded = page.evaluate("""async () => {
      const sprite = new Image();
      sprite.src = 'assets/usagi.png';
      await sprite.decode();
      return [sprite.naturalWidth, sprite.naturalHeight];
    }""")
    assert loaded[1] > loaded[0] > 32
    record("이미지 로드", "투명 우사기와 첫 화면 로드", {"sprite": loaded, "mode": mode})

    page.locator("#startBtn").click()
    shoot(32, 12)
    wait_status("각도나 세기")
    expect(page.locator("#lastShot")).to_contain_text("32° · 12.00 m/s")
    expect(page.locator("#shotOutcome")).to_contain_text("착지 · x 17.75 m")
    page.locator("#trail").uncheck()
    page.locator("#trail").check()
    aim(32, 15)
    expect(page.locator("#currentAim")).to_contain_text("32° · 15.00 m/s")
    expect(page.locator("#aimDifference")).to_have_text("각도 동일 · 속도 +3.00 m/s")
    page.screenshot(path=out / "aim_comparison.png")
    page.locator("#world").dispatch_event("pointercancel", {"pointerId": 1})
    page.mouse.up()
    expect(page.locator("#aimDifference")).to_be_hidden()
    expect(page.locator("#lastShot")).to_contain_text("12.00 m/s")
    expect(page.locator("#attempts")).to_contain_text("2 / 3")
    shoot(32, 15)
    wait_result("편지가 도착했어요!")
    expect(page.locator("#resultStars")).to_have_text("★★☆")
    record("실패 → 입력 비교 → 성공", "32°/12.00 착지, 32°/15.00 성공, 중간 취소는 미차감",
           {"previous": 12, "corrected": 15, "difference": 3, "stars": 2})
    page.locator("#advance").click()
    expect(page.locator("#stageTitle")).to_have_text("맞바람 골목")
    shoot(32, 15)
    wait_status("각도나 세기")
    shoot(32, 16.5)
    wait_result("편지가 도착했어요!")
    page.locator("#advance").click()
    expect(page.locator("#stageTitle")).to_have_text("바람길 우체국")
    shoot(18, 22.5)
    wait_result("편지가 도착했어요!")
    expect(page.locator("#shotOutcome")).to_contain_text("상자 E 파괴 → 배달 성공")
    page.locator("#retryResult").click()
    page.locator("#method").select_option("midpoint")
    shoot(46, 16.25)
    wait_result("편지가 도착했어요!")
    expect(page.locator("#shotOutcome")).to_contain_text("배달 성공")
    record("세 단계와 3단계 두 공략", "2단계 보정, 3단계 상자·상공, 중점법 성공", "마우스와 적분법 선택으로 확인")
    page.reload()
    expect(page.locator("#progress")).to_contain_text("7 / 9")

    select(1)
    page.locator("#method").select_option("euler")
    for i in range(3):
        shoot(32, 12)
        if i < 2:
            wait_status("각도나 세기")
    wait_result("편지가 돌아왔어요")
    page.locator("#retryResult").click()
    expect(page.locator("#attempts")).to_contain_text("3 / 3")
    expect(page.locator("#lastShot")).to_be_hidden()
    aim(32, 40)
    expect(page.locator("#currentAim")).to_contain_text("23.00 m/s")
    page.mouse.move(5, 710)
    page.mouse.up()
    expect(page.locator("#attempts")).to_contain_text("2 / 3")
    page.locator("#restart").click()
    expect(page.locator("#attempts")).to_contain_text("3 / 3")
    record("포인터 한계와 3회 실패", "최대 23 m/s, 캔버스 밖 릴리스, 초기화", "제한·차감·궤적 초기화 확인")

    shoot(14, 14)
    wait_status("각도나 세기")
    expect(page.locator("#shotOutcome")).to_contain_text("상자 A 파괴 → 착지")

    def block_pixel():
        return page.locator("#world").evaluate(
            "c => Array.from(c.getContext('2d').getImageData(445,355,1,1).data)")
    after = block_pixel()
    page.locator("#demo").click()
    wait_result("시범 배달 성공")
    page.locator("#advance").click()
    expect(page.locator("#attempts")).to_contain_text("2 / 3")
    expect(page.locator("#lastShot")).to_contain_text("14° · 14.00 m/s")
    assert block_pixel() == after
    page.locator("#restart").click()
    page.wait_for_timeout(120)
    assert block_pixel() != after
    record("상자 상태와 시범 복귀", "상자·편지·발사 기록 보존 후 재시작에서 복구", "파괴 후 픽셀 비교 및 기록 일치")

    page.locator("[data-nav=map]").click()
    page.locator("#challengeCode").fill("INVALID")
    page.locator("#challengePlay").click()
    expect(page.locator("#challengeStatus")).to_contain_text("코드를 확인")
    code = "W1-M-0000001"
    page.locator("#challengeCode").fill(code)
    page.locator("#challengePlay").click()
    expect(page.locator("#challengePlaying")).to_contain_text(code)
    expect(page.locator("#wind")).to_contain_text("맞바람 8 m/s")
    expect(page.locator("#method")).to_have_value("midpoint")
    expect(page.locator("#method")).to_be_disabled()
    page.locator("#demo").click()
    wait_result("시범 배달 성공")
    page.locator("#advance").click()
    expect(page.locator("#challengePlaying")).to_contain_text("0 / 3회 사용 · 별 0 · 최고 기록 없음")
    shoot(14, 18.25)
    wait_result("편지가 도착했어요!")
    expect(page.locator("#challengePlaying")).to_contain_text("1 / 3회 사용 · 별 3 · 최고 ★★★ (1회)")
    page.locator("#advance").click()
    expect(page.locator("#progress")).to_contain_text("7 / 9")
    page.reload()
    page.locator("#challengeCode").fill(code)
    page.locator("#challengePlay").click()
    expect(page.locator("#challengePlaying")).to_contain_text("최고 ★★★ (1회)")
    expect(page.locator("#wind")).to_contain_text("맞바람 8 m/s")
    page.screenshot(path=out / "wind_challenge.png")
    record("도전 코드와 점수", "코드 재현, 방법 잠금, 시범 제외, 코드별 최고 점수 저장",
           {"code": code, "wind": -8, "method": "midpoint", "stars": 3})

    page.locator("[data-nav=map]").click()
    page.evaluate("""() => {
      window.challengeStart = performance.now();
      window.challengeLongTasks = [];
      new PerformanceObserver(list => {
        challengeLongTasks.push(...list.getEntries().map(entry => entry.duration));
      }).observe({type: 'longtask'});
    }""")
    page.locator("#challengeMethod").select_option("euler")
    page.locator("#challengeNew").click()
    expect(page.locator("#challengePlaying")).to_be_visible()
    new_code = page.locator("#challengeCode").input_value()
    assert new_code.startswith("W1-E-") and len(new_code) == 12
    expect(page.locator("#method")).to_have_value("euler")
    elapsed, long_tasks = page.evaluate("() => [performance.now()-challengeStart, challengeLongTasks]")
    record("새 바람 도전 생성", "코드 생성 후 경기 진입 및 지정한 적분법 적용",
           {"code": new_code, "elapsedMsIncludingInput": round(elapsed, 1), "longTasksMs": long_tasks})

    page.locator("[data-nav=lab]").click()
    page.locator("#measure").click()
    expect(page.locator("#labStatus")).to_contain_text("측정 완료")
    expect(page.locator("#experiments")).to_contain_text("0.08175 m")
    expect(page.locator("#experiments")).to_contain_text("25.47 m")
    page.screenshot(path=out / "flight_lab.png", full_page=True)

    csv_differences = {}
    for index, file in enumerate(["experiment_A.csv", "experiment_B.csv", "wind_distances.csv", "launch.wav"]):
        locator = page.get_by_role("button", name="WAV 저장" if index == 3 else "CSV 저장", exact=True)
        with page.expect_download() as transfer:
            locator.nth(0 if index == 3 else index).click()
        downloaded = Path(transfer.value.path())
        expected = root / "results" / file
        if file.endswith(".csv"):
            csv_differences[file] = csv_difference(expected, downloaded)
        else:
            assert hashlib.sha256(downloaded.read_bytes()).digest() == hashlib.sha256(expected.read_bytes()).digest()
            with wave.open(str(downloaded)) as audio:
                assert (audio.getnchannels(), audio.getsampwidth(), audio.getframerate(), audio.getnframes()) == (1, 2, 44100, 14112)
    with page.expect_download() as transfer:
        page.locator("#timingCsv").click()
    trials = Path(transfer.value.path()).read_text().splitlines()
    assert len(trials) == 64
    duration = page.evaluate("""async () => {
      const context = new AudioContext();
      const sound = await context.decodeAudioData(Sound.wave(Sound.samples('launch')));
      await context.close();
      return sound.duration;
    }""")
    assert abs(duration - 0.32) < 0.001
    page.evaluate("""() => {
      const start = AudioBufferSourceNode.prototype.start;
      window.starts = 0;
      AudioBufferSourceNode.prototype.start = function(...args) { starts++; return start.apply(this, args); };
    }""")
    page.locator("#listen").click()
    assert page.evaluate("starts") == 1
    page.locator("#soundBtn").click()
    page.locator("#listen").click()
    assert page.evaluate("starts") == 1
    record("실험과 효과음 다운로드", "CSV 3개 및 WAV 일치, 개별 측정 63회, 음소거",
           {"timings": len(trials)-1, "audioSeconds": duration, "csvMaxAbsoluteDifference": csv_differences})

    page.set_viewport_size({"width": 390, "height": 844})
    page.locator("#homeBtn").click()
    assert page.evaluate("document.documentElement.scrollWidth") == 390
    page.locator("#startBtn").click()
    assert page.evaluate("document.documentElement.scrollWidth") == 390
    assert not errors, errors
    record("작은 화면과 콘솔", "390px 가로 넘침 없음 및 콘솔 오류 0", {"width": 390, "errors": errors})
    result = {"browser": browser.version, "os": platform.platform(), "launch": mode,
              "fileUrlError": error, "verification": evidence}
    (out / "browser_checks.json").write_text(json.dumps(result, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
    ctx.close()
    browser.close()
