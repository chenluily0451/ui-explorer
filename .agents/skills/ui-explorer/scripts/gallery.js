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

// Local, fragment-only navigation keeps reports usable without a server.
(() => {
  const groups = [...document.querySelectorAll('[role="tablist"]')].map(
    (nav) => {
      const tabs = [...nav.querySelectorAll('[role="tab"]')];
      const panels = tabs.map((t) =>
        document.getElementById(t.getAttribute("aria-controls")),
      );
      return { nav, tabs, panels };
    },
  );
  function select(target, focus = false) {
    for (const { nav, tabs, panels } of groups) {
      const current = panels.find((p) => p.contains(target)) || panels[0];
      const tab = tabs[panels.indexOf(current)];
      for (const panel of panels) {
        if (!panel.hidden && panel !== current) {
          panel.querySelectorAll("video").forEach((v) => v.pause());
          panel
            .querySelectorAll(".replay[open]")
            .forEach((r) => (r.open = false));
        }
        panel.hidden = panel !== current;
      }
      for (const t of tabs) {
        t.setAttribute("aria-selected", String(t === tab));
        t.tabIndex = t === tab ? 0 : -1;
      }
      if (nav.clientWidth)
        nav.scrollLeft =
          tab.offsetLeft - (nav.clientWidth - tab.offsetWidth) / 2;
      if (focus && current === target) tab.focus({ preventScroll: true });
    }
    if (!target) return;
    if (target.matches('[role="tabpanel"]')) {
      const main = target.closest("main > section");
      if (
        main.getBoundingClientRect().top < 70 ||
        main.getBoundingClientRect().top > innerHeight / 2
      )
        main.scrollIntoView({ block: "start" });
    } else {
      const details = target.closest("details");
      if (details) details.open = true;
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "start" });
    }
  }
  function route(focus) {
    const hash = location.hash.slice(1);
    select(
      document.getElementById(
        hash === "panel-logic" ? "panel-interaction" : hash,
      ),
      focus,
    );
  }
  document.addEventListener("click", (event) => {
    const link = event.target.closest('a[href^="#"]');
    if (
      !link ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const target = document.getElementById(link.hash.slice(1));
    if (!target?.closest('[role="tabpanel"]')) return;
    event.preventDefault();
    if (location.hash !== link.hash) history.pushState(null, "", link.hash);
    select(target, true);
  });
  for (const { nav, tabs } of groups)
    nav.addEventListener("keydown", (event) => {
      const i = tabs.indexOf(event.target);
      if (i < 0) return;
      const index = {
        ArrowLeft: (i + tabs.length - 1) % tabs.length,
        ArrowRight: (i + 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1,
        " ": i,
      }[event.key];
      if (typeof index === "number") {
        event.preventDefault();
        tabs[index].click();
      }
    });
  window.addEventListener("popstate", () => route(false));
  window.addEventListener("hashchange", () => route(false));
  route(false);

  document.getElementById("priority")?.addEventListener("change", (event) => {
    const level = event.target.value;
    const rows = [...document.querySelectorAll(".finding")];
    for (const row of rows) row.hidden = !!level && row.dataset.level !== level;
    document.getElementById("no-findings").hidden = rows.some(
      (row) => !row.hidden,
    );
  });
  const table = document.querySelector(".rank table");
  if (!table) return;
  const search = document.getElementById("endpoint-search");
  const filter = document.getElementById("endpoint-filter");
  const sort = document.getElementById("endpoint-sort");
  const rows = [...table.tBodies];
  function apply() {
    const q = search.value.trim().toLowerCase();
    let count = 0;
    for (const row of rows) {
      row.hidden =
        !row.querySelector(".endpoint").textContent.toLowerCase().includes(q) ||
        (!!filter.value &&
          !row.dataset.flags.split(" ").includes(filter.value));
      if (!row.hidden) count++;
    }
    document.getElementById("endpoint-count").textContent = count
      ? count + " 个接口"
      : "没有匹配的接口";
  }
  search.addEventListener("input", apply);
  filter.addEventListener("change", apply);
  sort.addEventListener("change", () => {
    const key = sort.value;
    const value = (row) =>
      row.dataset[key] === ""
        ? Infinity
        : Number(row.dataset[key]) * (key === "min" ? 1 : -1);
    rows.sort(
      (a, b) => value(a) - value(b) || a.dataset.order - b.dataset.order,
    );
    table.append(...rows);
  });
  table.addEventListener("click", (event) => {
    const button = event.target.closest(".endpoint");
    if (!button) return;
    const calls = document.getElementById(button.getAttribute("aria-controls"));
    calls.hidden = !calls.hidden;
    button.setAttribute("aria-expanded", String(!calls.hidden));
  });
})();
