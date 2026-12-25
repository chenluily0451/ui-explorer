// Static, hash-authorized script embedded in each local report.
(() => {
  const backTop = document.querySelector(".back-top");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  function syncBackTop() {
    backTop.hidden = window.scrollY < 120;
  }
  window.addEventListener("scroll", syncBackTop, { passive: true });
  window.addEventListener("pageshow", syncBackTop);
  syncBackTop();
  backTop.onclick = () => {
    document.querySelector("header").focus({ preventScroll: true });
    window.scrollTo({
      top: 0,
      behavior: motion.matches ? "instant" : "smooth",
    });
  };

  const viewer = document.querySelector("#gallery");
  const track = viewer.querySelector(".slides");
  const close = viewer.querySelector(".dismiss");
  const prev = viewer.querySelector(".prev");
  const next = viewer.querySelector(".next");
  const caption = viewer.querySelector("output");
  const count = viewer.querySelector(".count");
  // The action log has one entry per screenshot, in chronological order.
  const shots = Array.from(document.querySelectorAll(".entry .shot"));
  let index = 0,
    drag = null;
  function update(i) {
    index = Math.max(0, Math.min(shots.length - 1, i));
    const shot = shots[index];
    count.textContent = index + 1 + " / " + shots.length;
    caption.textContent = shot.textContent + "　" + shot.dataset.action;
    prev.disabled = index === 0;
    next.disabled = index === shots.length - 1;
  }
  function go(i, smooth = true) {
    update(i);
    track.scrollTo({
      left: index * track.clientWidth,
      behavior: smooth && !motion.matches ? "smooth" : "instant",
    });
  }
  document.addEventListener("click", (event) => {
    const thumb = event.target.closest(".shot");
    if (!thumb) return;
    const n = shots.findIndex((s) => s.dataset.step === thumb.dataset.step);
    if (n < 0) return;
    if (!track.childElementCount) {
      for (const shot of shots) {
        const img = shot.querySelector("img").cloneNode();
        img.draggable = false;
        track.append(img);
      }
    }
    viewer.showModal();
    go(n, false);
  });
  close.onclick = () => viewer.close();
  prev.onclick = () => go(index - 1);
  next.onclick = () => go(index + 1);
  viewer.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      go(index + (e.key === "ArrowRight" ? 1 : -1));
    }
  });
  // Native horizontal scrolling handles trackpads and touch. Enable mouse drag too.
  track.addEventListener("scroll", () => {
    if (!drag && track.clientWidth)
      update(Math.round(track.scrollLeft / track.clientWidth));
  });
  track.onpointerdown = (e) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    drag = { x: e.clientX, start: track.scrollLeft, step: index };
    track.setPointerCapture(e.pointerId);
    track.classList.add("dragging");
  };
  track.onpointermove = (e) => {
    if (drag) track.scrollLeft = drag.start + drag.x - e.clientX;
  };
  track.onlostpointercapture = () => {
    if (!drag) return;
    const delta = track.scrollLeft - drag.start;
    const target = drag.step + (Math.abs(delta) > 35 ? Math.sign(delta) : 0);
    drag = null;
    track.classList.remove("dragging");
    go(target);
  };
  window.addEventListener("resize", () => {
    if (viewer.open) go(index, false);
  });
  viewer.addEventListener("close", () => {
    drag = null;
    track.classList.remove("dragging");
  });
})();

for (const panel of document.querySelectorAll(".replay")) {
  const frames = [...panel.querySelectorAll("[data-label]")];
  if (!frames.length) continue;
  const button = panel.querySelector("button");
  let index = 0,
    timer;
  function show(n) {
    frames[index].hidden = true;
    index = n;
    frames[n].hidden = false;
    panel.querySelector("span").textContent = frames[n].dataset.label;
  }
  function stop() {
    clearInterval(timer);
    timer = undefined;
    button.textContent = index === frames.length - 1 ? "重播" : "播放";
  }
  button.onclick = () => {
    if (timer) {
      stop();
      return;
    }
    if (index === frames.length - 1) show(0);
    button.textContent = "暂停";
    timer = setInterval(() => {
      show(index + 1);
      if (index === frames.length - 1) stop();
    }, 1500);
  };
  panel.ontoggle = () => {
    if (!panel.open) stop();
  };
  show(0);
}
