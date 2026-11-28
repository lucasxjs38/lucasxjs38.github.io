/* 小智 · 站点交互 —— 原生 JS，无依赖 */
(function () {
  "use strict";

  var root = document.documentElement;
  var THEME_KEY = "xz-theme";

  /* ---------- 主题 ---------- */
  function applyTheme(theme) {
    root.setAttribute("data-theme", theme);
    var btn = document.getElementById("themeBtn");
    if (btn) {
      btn.setAttribute("aria-label", theme === "dark" ? "切换到浅色" : "切换到深色");
      btn.title = theme === "dark" ? "切换到浅色" : "切换到深色";
    }
  }

  var saved = null;
  try { saved = localStorage.getItem(THEME_KEY); } catch (e) {}
  if (saved === "dark" || saved === "light") {
    applyTheme(saved);
  } else {
    var prefersLight = window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches;
    applyTheme(prefersLight ? "light" : "dark");
  }

  var themeBtn = document.getElementById("themeBtn");
  if (themeBtn) {
    themeBtn.addEventListener("click", function () {
      var next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
      applyTheme(next);
      try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
    });
  }

  /* ---------- 移动端菜单 ---------- */
  var menuBtn = document.getElementById("menuBtn");
  var nav = document.getElementById("nav");
  function closeMenu() {
    if (!nav) return;
    nav.classList.remove("open");
    if (menuBtn) menuBtn.setAttribute("aria-expanded", "false");
  }
  if (menuBtn && nav) {
    menuBtn.addEventListener("click", function () {
      var open = nav.classList.toggle("open");
      menuBtn.setAttribute("aria-expanded", open ? "true" : "false");
    });
    nav.addEventListener("click", function (e) {
      if (e.target.closest("a")) closeMenu();
    });
    window.addEventListener("resize", function () {
      if (window.innerWidth > 720) closeMenu();
    });
  }

  /* ---------- 能力筛选 ---------- */
  var chips = Array.prototype.slice.call(document.querySelectorAll(".chip"));
  var cards = Array.prototype.slice.call(document.querySelectorAll(".card"));

  chips.forEach(function (chip) {
    chip.addEventListener("click", function () {
      var filter = chip.getAttribute("data-filter");
      chips.forEach(function (c) {
        var on = c === chip;
        c.classList.toggle("is-active", on);
        c.setAttribute("aria-pressed", on ? "true" : "false");
      });
      cards.forEach(function (card) {
        var show = filter === "all" || card.getAttribute("data-cat") === filter;
        card.classList.toggle("hidden", !show);
      });
    });
  });

  /* ---------- 能力弹窗 ---------- */
  var modal = document.getElementById("modal");
  var modalTag = document.getElementById("modalTag");
  var modalTitle = document.getElementById("modalTitle");
  var modalDesc = document.getElementById("modalDesc");
  var modalTools = document.getElementById("modalTools");
  var modalExample = document.getElementById("modalExample");
  var modalClose = document.getElementById("modalClose");
  var lastFocus = null;

  function openCard(card) {
    if (!modal || !modal.showModal) return;
    lastFocus = card;
    modalTag.textContent = card.getAttribute("data-tag") || "";
    modalTitle.textContent = card.getAttribute("data-title") || "";
    modalDesc.textContent = card.getAttribute("data-desc") || "";
    modalTools.textContent = card.getAttribute("data-tools") || "";
    modalExample.textContent = card.getAttribute("data-example") || "";
    modal.showModal();
  }

  cards.forEach(function (card) {
    card.addEventListener("click", function () { openCard(card); });
    card.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openCard(card);
      }
    });
  });

  if (modal) {
    if (modalClose) {
      modalClose.addEventListener("click", function () { modal.close(); });
    }
    modal.addEventListener("click", function (e) {
      if (e.target === modal) modal.close();
    });
    modal.addEventListener("close", function () {
      if (lastFocus && typeof lastFocus.focus === "function") lastFocus.focus();
      lastFocus = null;
    });
  }

  /* ---------- 滚动进度 + 回到顶部 ---------- */
  var progress = document.getElementById("progress");
  var toTop = document.getElementById("toTop");
  var ticking = false;

  function onScroll() {
    var doc = document.documentElement;
    var max = doc.scrollHeight - window.innerHeight;
    var pct = max > 0 ? (window.scrollY / max) * 100 : 0;
    if (progress) progress.style.width = pct + "%";
    if (toTop) toTop.classList.toggle("show", window.scrollY > 600);
    if (window.scrollY < 120) {
      var actives = document.querySelectorAll(".nav a.is-active");
      for (var i = 0; i < actives.length; i++) actives[i].classList.remove("is-active");
    }
    ticking = false;
  }

  window.addEventListener("scroll", function () {
    if (!ticking) {
      ticking = true;
      window.requestAnimationFrame(onScroll);
    }
  }, { passive: true });
  onScroll();

  function jumpTop() {
    // 双保险：即使样式表里还残留 scroll-behavior:smooth，也强制瞬时到顶
    var html = document.documentElement;
    var body = document.body;
    html.style.setProperty("scroll-behavior", "auto", "important");
    body.style.setProperty("scroll-behavior", "auto", "important");
    // 强制一次样式重算，否则浏览器可能仍按旧的 smooth 值调度滚动
    void getComputedStyle(html).scrollBehavior;
    window.scrollTo(0, 0);
    window.setTimeout(function () {
      html.style.removeProperty("scroll-behavior");
      body.style.removeProperty("scroll-behavior");
    }, 250);
    // 清掉地址栏里的锚点，避免下次刷新又跳回旧位置
    if (window.location.hash && history.replaceState) {
      try {
        history.replaceState(null, "", window.location.pathname + window.location.search);
      } catch (e) {}
    }
  }

  if (toTop) {
    toTop.addEventListener("click", function () {
      jumpTop();
    });
  }

  /* ---------- 当前章节高亮 ---------- */
  var navLinks = Array.prototype.slice.call(document.querySelectorAll(".nav a[href^='#']"));
  var sections = navLinks
    .map(function (a) { return document.querySelector(a.getAttribute("href")); })
    .filter(Boolean);

  if ("IntersectionObserver" in window && sections.length) {
    var byId = {};
    navLinks.forEach(function (a) { byId[a.getAttribute("href").slice(1)] = a; });

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var link = byId[entry.target.id];
        navLinks.forEach(function (a) { a.classList.toggle("is-active", a === link); });
      });
    }, { rootMargin: "-45% 0px -50% 0px", threshold: 0 });

    sections.forEach(function (s) { io.observe(s); });
  }


  /* ---------- 页内锚点平滑滚动 ---------- */
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  document.addEventListener("click", function (e) {
    var link = e.target.closest ? e.target.closest('a[href^="#"]') : null;
    if (!link) return;
    var hash = link.getAttribute("href");
    if (!hash || hash.length < 2) return;
    var target = document.querySelector(hash);
    if (!target) return;
    e.preventDefault();

    // 指向页首的链接（含「回到顶部」按钮）一律瞬时跳转
    if (hash === "#top") {
      jumpTop();
      if (history.pushState) history.pushState(null, "", hash);
      closeMenu();
      return;
    }

    var top = target.getBoundingClientRect().top + window.scrollY - 74;
    window.scrollTo({ top: Math.max(0, top), behavior: reduceMotion ? "auto" : "smooth" });
    if (history.pushState) history.pushState(null, "", hash);
    closeMenu();
  });

  /* ---------- 复制页面地址 ---------- */
  var copyBtn = document.getElementById("copyBtn");
  var copyHint = document.getElementById("copyHint");

  function showHint(text) {
    if (!copyHint) return;
    copyHint.textContent = text;
    window.setTimeout(function () {
      if (copyHint.textContent === text) copyHint.textContent = "";
    }, 2600);
  }

  if (copyBtn) {
    copyBtn.addEventListener("click", function () {
      var url = window.location.href;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(function () {
          showHint("已复制：" + url);
        }).catch(function () {
          fallbackCopy(url);
        });
      } else {
        fallbackCopy(url);
      }
    });
  }

  function fallbackCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    showHint(ok ? "已复制：" + text : "复制失败，请手动复制地址栏");
  }
})();

