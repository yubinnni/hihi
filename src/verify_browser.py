"""[과제 목적] 새 폴더의 실제 Chromium에서 조작, 재생, 다운로드를 검증한다."""
import argparse
import csv
import hashlib
import json
import math
from datetime import datetime, timedelta, timezone
from pathlib import Path
import platform
import shutil
from statistics import median
from urllib.parse import unquote, urlparse
import wave

from playwright.sync_api import Error, expect, sync_playwright

# 실행: python src/verify_browser.py [--browser 크롬 경로] [--root 검사할 폴더] [--out 결과 폴더]
# 실제 브라우저를 Playwright로 띄워 사람처럼 마우스·키보드로 조작하고, 결과를 browser_checks.json에 남긴다.
parser = argparse.ArgumentParser()
parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
parser.add_argument("--out", type=Path)
parser.add_argument("--browser", default=shutil.which("chromium"))
args = parser.parse_args()
root = args.root.resolve()
out = (args.out or root / "results").resolve()
out.mkdir(parents=True, exist_ok=True)
evidence = []


# 통과한 검사 한 건을 기록한다(실패하면 그 전에 assert나 expect에서 멈춘다).
def check(label, **actual):
    evidence.append({"test": label, "pass": True, "actual": actual})
    print(label, flush=True)


# file:// 접근이 막힌 환경에서 http://localhost/ 요청을 압축 해제 폴더의 실제 파일로 응답한다.
# 폴더 밖 경로는 거부한다.
def route_local(route):
    path = root / unquote(urlparse(route.request.url).path.lstrip("/"))
    route.fulfill(path=path) if path.is_file() and path.is_relative_to(root) else route.abort()


# 브라우저에서 내려받은 CSV와 Node.js로 만든 CSV를 칸마다 비교해 최대 차이를 구한다(10⁻¹² 이하여야 통과).
def csv_difference(expected, downloaded):
    with expected.open(newline="", encoding="utf-8") as left, downloaded.open(newline="", encoding="utf-8") as right:
        rows, actual = csv.DictReader(left), csv.DictReader(right)
        assert rows.fieldnames == actual.fieldnames
        worst = 0.0
        for want, got in zip(rows, actual, strict=True):
            for field in want:
                if field == "method":
                    assert want[field] == got[field]
                else:
                    worst = max(worst, abs(float(want[field]) - float(got[field])))
        assert worst <= 1e-12, worst
        return worst


# 원하는 각도·속도가 되도록 새총을 마우스로 당긴다(버튼은 누른 채로 둔다).
# render.js의 카메라 변환을 같은 식으로 계산해, 게임 좌표를 화면 픽셀 좌표로 바꾼다.
def aim(angle, speed):
    canvas = page.locator("#world")
    # 앱이 실제 포인터 조준에서 사용한 카메라를 읽어 독립적으로 화면 좌표를 계산한다.
    view = canvas.evaluate("""c => ({
        center:Number(c.dataset.cameraCenter), scale:Number(c.dataset.cameraScale)
      })""")
    box = canvas.bounding_box()
    factor = box["width"] / 1100
    x = box["x"] + (550 + (3.5 - view["center"]) * view["scale"]) * factor
    y = box["y"] + (350 - 1.52 * view["scale"]) * factor
    pull = (94 / 35) * (speed / 23) * view["scale"] * factor
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x - math.cos(math.radians(angle)) * pull,
                    y + math.sin(math.radians(angle)) * pull, steps=8)


# 조준한 뒤 화면에 표시된 조준값이 기대값과 같은지 확인하고 마우스를 놓아 발사한다.
def shoot(angle, speed):
    aim(angle, speed)
    expected = f"{angle}° · {min(speed,23):.2f} m/s"
    if page.locator("#analysis").get_attribute("open") is None:
        expect(page.locator("#status")).to_contain_text(expected)
    else:
        expect(page.locator("#currentAim")).to_contain_text(expected)
    page.mouse.up()


# 결과 창에 '배달 완료!'가 뜨는지(필요하면 점수까지) 확인한다.
def won(score=None):
    expect(page.locator("#result")).to_be_visible(timeout=22000)
    expect(page.locator("#resultTitle")).to_have_text("배달 완료!", timeout=18000)
    if score is not None:
        expect(page.locator("#score")).to_have_text(f"{score}점")


# 배달 지도에서 단계를 골라 시작하고 카메라 준비가 끝날 때까지 기다린다.
def start(stage):
    page.locator("[data-nav=map]").click()
    page.locator(".route").nth(stage - 1).click()
    expect(page.locator("#stageNum")).to_contain_text("STAGE " + str(stage))
    page.wait_for_function("Number(document.querySelector('#world').dataset.cameraScale)>0")


# 한 발의 연쇄 반응이 끝나 다음 조작이 가능해질 때까지 기다린다.
def after_shot():
    expect(page.locator("#demo")).to_be_enabled(timeout=14000)


# ---- 검사 14건: 시작 화면 → 1~6단계 실제 플레이 → 조작 예외 → W2 도전 → 실험실 다운로드
#      → 좁은 화면 레이아웃 → 3단계 돌진 분석·재도전 ----
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=args.browser)
    context = browser.new_context(viewport={"width": 1280, "height": 820}, accept_downloads=True)
    page = context.new_page()
    errors = []
    file_error = None
    mode = "file://"
    try:
        page.goto((root / "index.html").as_uri())
        expect(page.locator("#startBtn")).to_be_visible()
    except Error as exc:
        # 일부 환경(클라우드 Chromium 등)은 file:// 열기를 막는다. 그때만 오프라인 로컬 출처로 대신 연다.
        if "ERR_BLOCKED_BY_ADMINISTRATOR" not in str(exc):
            raise
        file_error = "ERR_BLOCKED_BY_ADMINISTRATOR"
        context.close()
        context = browser.new_context(viewport={"width":1280,"height":820}, accept_downloads=True, offline=True)
        context.route("http://localhost/**", route_local)
        page = context.new_page()
        page.goto("http://localhost/index.html")
        mode = "Chromium 오프라인: 압축 해제본 파일을 로컬 테스트 출처에 매핑"
    page.on("pageerror", lambda error: errors.append(str(error)))
    failed = []
    page.on("requestfailed", lambda r: failed.append(r.url))
    page.reload()
    assets = page.evaluate("""async () => {
      const files=['assets/meadow.webp','assets/usagi.png','assets/references/chiikawa-shop.png'];
      return await Promise.all(files.map(async file=>{
        const image=new Image(); image.src=file; await image.decode();
        return image.naturalWidth;
      }));
    }""")
    assert min(assets) > 30
    assert page.locator(".route").count() == 6
    check("시작 화면, 로컬 이미지, 6개 스테이지 표시", imageWidths=assets)

    page.locator("#startBtn").click()
    page.wait_for_function("Number(document.querySelector('#world').dataset.cameraScale)>0")
    shoot(-17,10)
    after_shot()
    expect(page.locator("#attempts")).to_have_text("발사 2회")
    expect(page.locator("#goals")).to_have_text("꾸러미 0 / 2")
    page.locator("#analysis summary").click()
    aim(10,17)
    expect(page.locator("#lastShot")).to_contain_text("-17° · 10.00 m/s")
    expect(page.locator("#aimDifference")).to_have_text("각도 +27° · 속도 +7.00 m/s")
    expect(page.locator("#timelineHeading")).to_have_text("1번째 발사 타임라인")
    expect(page.locator("#timelineEvents li")).to_have_count(1)
    page.screenshot(path=out / "aim_comparison.png")
    page.locator("#world").dispatch_event("pointercancel", {"pointerId":1})
    page.mouse.up()
    expect(page.locator("#aimDifference")).to_be_hidden()
    expect(page.locator("#attempts")).to_have_text("발사 2회")
    page.locator("#analysis summary").click()
    shoot(10,17)
    expect(page.locator("#status")).to_contain_text("움직임을 기다리는 중", timeout=7000)
    expect(page.locator("#goals")).to_have_text("꾸러미 1 / 2", timeout=9000)
    page.screenshot(path=out / "chaos_first_chain.png")
    won(305)
    check("1단계 첫 실패 뒤 마우스 조정과 판자·공 연쇄 성공", first=[-17,10], second=[10,17], score=305)

    page.locator("#analysis summary").click()
    expect(page.locator("#timelineHeading")).to_have_text("2번째 발사 타임라인")
    times = ["0.66초", "2.27초", "3.29초", "4.49초"]
    events = ["우사기 → 받침 파괴", "비행 종료 · 착지 후 정지",
              "돌 공 → 꾸러미 A 회수", "돌 공 → 꾸러미 B 회수"]
    expect(page.locator("#timelineEvents time")).to_have_text(times)
    expect(page.locator("#timelineEvents li span")).to_have_text(events)
    page.set_viewport_size({"width":390,"height":844})
    assert page.evaluate("document.documentElement.scrollWidth") == 390
    expect(page.locator("#timelineEvents li").last).to_be_visible()
    page.set_viewport_size({"width":1280,"height":820})
    check("발사 타임라인에 파괴·비행 종료·종료 후 회수를 시간순으로 표시",
          seconds=times, events=events, mobileWidth=390)

    page.locator("#advance").click()
    expect(page.locator("#stageNum")).to_contain_text("STAGE 2")
    expect(page.locator("#timelineEmpty")).to_be_visible()
    expect(page.locator("#timelineEvents li")).to_have_count(0)
    page.locator("#analysis summary").click()
    shoot(4,18.5)
    after_shot()
    expect(page.locator("#goals")).to_have_text("꾸러미 2 / 3")
    expect(page.locator("#score")).to_have_text("245점")
    page.locator("#analysis summary").click()
    expect(page.locator("#timelineHeading")).to_have_text("1번째 발사 타임라인")
    player_timeline = page.locator("#timelineEvents li").all_text_contents()
    assert len(player_timeline) > 1
    page.locator("#demo").click()
    expect(page.locator("#demo")).to_have_text("내 판으로 복귀")
    expect(page.locator("#timelineEmpty")).to_be_visible()
    page.locator("#demo").click()
    expect(page.locator("#score")).to_have_text("245점")
    expect(page.locator("#attempts")).to_have_text("발사 2회")
    page.locator("#demo").click()
    expect(page.locator("#result")).to_be_visible(timeout=16000)
    expect(page.locator("#resultLabel")).to_have_text("DEMO")
    page.locator("#advance").click()
    expect(page.locator("#goals")).to_have_text("꾸러미 2 / 3")
    expect(page.locator("#score")).to_have_text("245점")
    expect(page.locator("#attempts")).to_have_text("발사 2회")
    assert page.locator("#timelineEvents li").all_text_contents() == player_timeline
    page.locator("#analysis summary").click()
    shoot(14,23)
    won(405)
    check("2단계 낙하 상자 회수, 시범 이후 발사 상태와 타임라인 복원",
          initialPoints=245, finalPoints=405)

    page.locator("#advance").click()
    expect(page.locator("#stageNum")).to_contain_text("STAGE 3")
    # 발사 직후 눌러 둔 키가 반복돼도 자동 돌진하지 않는다.
    shoot(10,20)
    page.keyboard.down("Space")
    page.wait_for_timeout(100)
    page.keyboard.down("Space")
    page.keyboard.up("Space")
    expect(page.locator("#status")).to_contain_text("지금 클릭",timeout=2200)
    page.keyboard.press("Space")
    expect(page.locator("#dash")).to_have_text("⚡ 돌진 사용함")
    page.keyboard.press("Space")
    expect(page.locator("#dash")).to_be_disabled()
    page.screenshot(path=out / "chaos_dash.png")
    won(365)
    page.locator("#analysis summary").click()
    expect(page.locator("#timelineEvents li span").first).to_have_text("우사기 돌진")
    page.locator("#retryResult").click()
    expect(page.locator("#timelineEmpty")).to_be_visible()
    page.locator("#analysis summary").click()
    shoot(10,20)
    expect(page.locator("#status")).to_contain_text("지금 클릭",timeout=2200)
    page.locator("#world").click(position={"x":480,"y":102})
    expect(page.locator("#dash")).to_have_text("⚡ 돌진 사용함")
    won(365)
    check("3단계 Space·마우스 돌진과 반복 키 차단", angle=10, speed=20, score=365)

    page.locator("#advance").click()
    expect(page.locator("#stageNum")).to_contain_text("STAGE 4")
    page.evaluate("""() => {
      window.frameTrace=[];
      let prior=performance.now();
      function sample(now){ frameTrace.push(now-prior); prior=now; if(frameTrace.length<950) requestAnimationFrame(sample); }
      requestAnimationFrame(sample);
    }""")
    shoot(34,20.5)
    won(365)
    frames=[v for v in page.evaluate("frameTrace") if v>0]
    values=sorted(frames)
    performance={
      "stage":4,"samples":len(frames),"medianFrameMs":round(median(frames),2),
      "p95FrameMs":round(values[math.ceil(len(values)*.95)-1],2),
      "framesOver50Ms":sum(v>50 for v in frames),
    }
    check("4단계 경사로 아래 두 꾸러미와 프레임 측정", **performance)

    page.locator("#advance").click()
    expect(page.locator("#stageNum")).to_contain_text("STAGE 5")
    page.locator("#analysis summary").click()
    page.locator("#method").select_option("midpoint")
    shoot(30,18)
    won(365)
    expect(page.locator("#method")).to_have_value("midpoint")
    page.locator("#analysis summary").click()
    check("5단계 바람길 비행, 중점법 실제 조작", angle=30, speed=18, score=365, method="midpoint")

    page.locator("#advance").click()
    expect(page.locator("#stageNum")).to_contain_text("STAGE 6")
    shoot(10,17)
    after_shot()
    expect(page.locator("#goals")).to_have_text("꾸러미 2 / 3")
    shoot(24,19.5)
    won(405)
    page.locator("#retryResult").click()
    expect(page.locator("#score")).to_have_text("0점")
    expect(page.locator("#goals")).to_have_text("꾸러미 0 / 3")
    shoot(18,18.5)
    after_shot()
    expect(page.locator("#goals")).to_have_text("꾸러미 2 / 3")
    shoot(24,19.5)
    won(405)
    page.screenshot(path=out / "chaos_final.png")
    check("6단계 연쇄·직접 회수 공략과 재시작 복원", firstRoute=[[10,17],[24,19.5]],
          secondRoute=[[18,18.5],[24,19.5]], score=405)

    page.reload()
    expect(page.locator("#progress")).to_contain_text("15 / 18")
    start(1)
    shoot(75,22)
    page.wait_for_function("Number(document.querySelector('#world').dataset.cameraZoom)<.9",timeout=5000)
    after_shot()
    aim(10,17)
    expect(page.locator("#status")).to_contain_text("10° · 17.00 m/s")
    page.mouse.move(-5,850)
    page.mouse.up()
    expect(page.locator("#attempts")).to_have_text("발사 1회")
    page.locator("#world").focus()
    page.keyboard.press("r")
    expect(page.locator("#attempts")).to_have_text("발사 3회")
    aim(10,17)
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    page.mouse.up()
    expect(page.locator("#attempts")).to_have_text("발사 3회")
    check("확대 이후 포인터 좌표, 뷰포트 밖 해제, 창 전환 이벤트와 R", zoomBelow=.9)

    page.locator("[data-nav=map]").click()
    page.locator("#challengeCode").fill("W1-E-0000001")
    page.locator("#challengePlay").click()
    expect(page.locator("#challengeStatus")).to_contain_text("W2")
    page.locator("#challengeCode").fill("w2-e-0000001")
    page.locator("#challengePlay").click()
    expect(page.locator("#stageNum")).to_have_text("W2-E-0000001",timeout=15000)
    expect(page.locator("#stageTitle")).to_have_text("구르는 돌 공")
    expect(page.locator("#best")).to_have_text("최고 0점")
    shoot(34,20.5)
    won(365)
    page.reload()
    page.locator("#challengeCode").fill("W2-E-0000001")
    page.locator("#challengePlay").click()
    expect(page.locator("#best")).to_have_text("최고 365점",timeout=15000)
    page.screenshot(path=out/"wind_challenge.png")
    check("W2 코드 재현과 독립 최고 기록 저장, 이전 규칙 버전 구분", code="W2-E-0000001",best=365)

    page.locator("[data-nav=lab]").click()
    page.locator("#measure").click()
    expect(page.locator("#labStatus")).to_contain_text("측정 완료")
    expect(page.locator("#experiments")).to_contain_text("0.08175 m")
    expect(page.locator("#experiments")).to_contain_text("4.29e-5 m")
    page.screenshot(path=out/"flight_lab.png",full_page=True)
    differences={}
    for i,name in enumerate(["experiment_A.csv","experiment_B.csv","wind_distances.csv","launch.wav"]):
        which=page.get_by_role("button",name="WAV 저장" if i==3 else "CSV 저장",exact=True)
        with page.expect_download() as transfer:
            which.nth(0 if i==3 else i).click()
        actual=Path(transfer.value.path())
        expected=root/"results"/name
        if i<3:
            differences[name]=csv_difference(expected,actual)
        else:
            assert hashlib.sha256(actual.read_bytes()).digest() == hashlib.sha256(expected.read_bytes()).digest()
            with wave.open(str(actual)) as wav:
                assert (wav.getnchannels(),wav.getsampwidth(),wav.getframerate())==(1,2,44100)
    with page.expect_download() as transfer:
        page.locator("#timingCsv").click()
    assert len(Path(transfer.value.path()).read_text().splitlines())==64
    page.evaluate("""() => {
      const start=AudioBufferSourceNode.prototype.start;
      window.sounds=0;
      AudioBufferSourceNode.prototype.start=function(...args){sounds++; return start.apply(this,args);};
    }""")
    page.locator("#listen").click()
    assert page.evaluate("sounds")==1
    page.locator("#soundBtn").click()
    page.locator("#listen").click()
    assert page.evaluate("sounds")==1
    check("해석해 CSV·PCM WAV·개별 시간 다운로드와 음소거", csvMaxDifference=differences)

    page.set_viewport_size({"width":390,"height":844})
    page.locator("#homeBtn").click()
    assert page.evaluate("document.documentElement.scrollWidth")==390
    page.locator("#startBtn").click()
    assert page.evaluate("document.documentElement.scrollWidth")==390
    page.set_viewport_size({"width":800,"height":690})
    assert page.evaluate("document.documentElement.scrollWidth")==800
    assert not errors, errors
    assert not failed, failed
    check("390/800 px 레이아웃, 미로드 이미지와 런타임 오류", errors=errors, requestsFailed=failed)

    # 좁은 돌진 구간을 실제 키 입력으로 고정해 재현한다.
    target = page.url
    page.close()
    page = context.new_page()
    page.set_viewport_size({"width":1280,"height":820})
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("requestfailed", lambda request: failed.append(request.url))
    now = datetime(2026, 1, 1, tzinfo=timezone.utc)
    page.clock.install(time=now)
    page.clock.pause_at(now + timedelta(seconds=1))
    page.goto(target)
    page.locator("[data-nav=map]").click(force=True)
    page.locator(".route").nth(2).click(force=True)
    page.clock.run_for(40)
    expect(page.locator("#stageNum")).to_have_text("STAGE 3")
    expect(page.locator("#dashTimingToggle")).to_be_hidden()
    shoot(10,20)
    page.clock.run_for(160)
    page.keyboard.press("Space")
    expect(page.locator("#dash")).to_have_text("⚡ 돌진 사용함")
    page.clock.run_for(5400)
    expect(page.locator("#score")).to_have_text("0점")
    expect(page.locator("#attempts")).to_have_text("발사 2회")
    page.locator("#dashTimingToggle").click(force=True)
    page.clock.run_for(120)
    expect(page.locator("#dashTimingRanges [data-outcome=delivered]")).to_have_text("배달 성공 · 27–60틱")
    expect(page.locator("#dashTimingRanges [data-outcome=broken]")).to_have_text("대문 파괴 · 배달 실패 · 12–26틱")
    expect(page.locator("#dashTimingRanges [data-outcome=standing]")).to_have_text("대문 유지 · 배달 실패 · 61–90틱")
    first_status = page.locator("#dashTimingStatus").inner_text()
    assert "성공 34 / 79개" in first_status
    first_dash = int(first_status.split()[3].removesuffix("틱"))
    assert 12 <= first_dash <= 26, first_status
    expect(page.locator("#dashTimingBar .dash-timing-marker")).to_have_count(1)
    expect(page.locator("#attempts")).to_have_text("발사 2회")
    page.screenshot(path=out / "dash_timing_analysis.png", full_page=True)
    page.set_viewport_size({"width":390,"height":844})
    assert page.evaluate("document.documentElement.scrollWidth") == 390
    expect(page.locator("#dashTimingBar")).to_be_visible()
    page.set_viewport_size({"width":1280,"height":820})
    page.locator("#dashTimingRetry").click(force=True)
    expect(page.locator("#dashTimingToggle")).to_be_hidden()
    page.clock.run_for(330)
    expect(page.locator("#dash.timing-window")).to_be_visible()
    expect(page.locator("#dash")).to_have_text("⚡ 돌진!")
    page.keyboard.press("Space")
    expect(page.locator("#dash")).to_have_text("⚡ 돌진 사용함")
    page.clock.run_for(5200)
    won(365)
    expect(page.locator("#dashTimingToggle")).to_be_hidden()
    check("3단계 첫 발 실패를 분석하고 같은 조준으로 재발사해 수동 돌진 성공",
          firstDashTick=first_dash, successTicks=[27,60], sampleCount=79, finalPoints=365,
          mobileWidth=390)

    page.locator("#retryResult").click(force=True)
    page.clock.run_for(40)
    shoot(11,21)
    page.clock.run_for(5400)
    page.locator("#dashTimingToggle").click(force=True)
    page.clock.run_for(120)
    expect(page.locator("#dashTimingStatus")).to_contain_text("돌진하지 않았어요 / 성공 9 / 79개")
    expect(page.locator("#dashTimingBar .dash-timing-marker")).to_have_count(0)
    expect(page.locator("#dashTimingRanges [data-outcome=delivered]")).to_have_text("배달 성공 · 49–57틱")
    page.locator("[data-nav=map]").click(force=True)
    expect(page.locator("#dashTiming")).to_be_hidden()
    assert not errors, errors
    assert not failed, failed
    check("3단계 조준을 바꾸면 성공 구간이 바뀌고 분석 화면은 맵 복귀 시 닫힘",
          input=[11,21], successTicks=[49,57], successfulTicks=9)

    report={"browser":browser.version,"os":platform.platform(),"launch":mode,"fileUrlError":file_error,
            "performance":performance,"verification":evidence}
    (out/"browser_checks.json").write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    context.close()
    browser.close()
