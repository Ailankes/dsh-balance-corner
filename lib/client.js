// Corner balance pill for DSH: a small fixed badge in the bottom-right corner that
// reads the signed-in DeepSeek account balance through the account Remote.
// Collapsed, it shows only the balance. Clicking expands a detail card with the
// current model's live token price; during DeepSeek peak hours an alert card warns
// that the price is doubled, once per peak window until dismissed.
window.__ModuleLoader__.load({
  id: "dsh-balance-corner",
  factory: (require) => {
    const React = require("react");
    const h = React.createElement;

    // ---------------------------------------------------------------------
    // Token price table: CNY per 1,000,000 tokens.
    // Source: https://api-docs.deepseek.com/zh-cn/quick_start/pricing/
    // Peak hours are Beijing time, Monday-Friday, 09:00-12:00 and 14:00-18:00,
    // excluding Chinese statutory holidays. Every other hour is off-peak and
    // costs half the peak price.
    // ---------------------------------------------------------------------
    const PRICE_UPDATED = "2026-12-05";
    const PRICE_SOURCE = "DeepSeek 官方定价页 api-docs.deepseek.com";
    const HOLIDAY_TABLE_UNTIL = 2027;

    const PRICE_TABLE = {
      "deepseek-flash": {
        name: "DeepSeek-V4.1-Flash",
        peak: { input: 2, cacheHit: 0.04, output: 8 },
        offPeak: { input: 1, cacheHit: 0.02, output: 4 }
      },
      "deepseek-v4-pro": {
        name: "DeepSeek-V4-Pro",
        peak: { input: 9, cacheHit: 0.3, output: 27 },
        offPeak: { input: 4.5, cacheHit: 0.15, output: 13.5 }
      }
    };

    // Legacy model names that are still routed to the current Flash model.
    const PRICE_ALIASES = {
      "deepseek-v4-flash": "deepseek-flash",
      "deepseek-v4-flash-vision-exp": "deepseek-flash",
      "deepseek-v4.1-flash": "deepseek-flash"
    };

    // Chinese statutory holiday leave dates. Weekends are already off-peak, so
    // only these dates matter on weekdays. Extend the ranges when the annual
    // State Council notice for a new year is published.
    const CN_HOLIDAYS = (() => {
      const days = new Set();
      const addRange = (start, end) => {
        const from = Date.parse(start + "T00:00:00Z");
        const to = Date.parse(end + "T00:00:00Z");
        for (let day = from; day <= to; day += 86400000) {
          days.add(new Date(day).toISOString().slice(0, 10));
        }
      };
      // 2026 (国办发明电〔2025〕7号)
      addRange("2026-01-01", "2026-01-03");
      addRange("2026-02-15", "2026-02-23");
      addRange("2026-04-04", "2026-04-06");
      addRange("2026-05-01", "2026-05-05");
      addRange("2026-06-19", "2026-06-21");
      addRange("2026-09-25", "2026-09-27");
      addRange("2026-10-01", "2026-10-07");
      // 2027 (国办发明电〔2026〕10号)
      addRange("2027-01-01", "2027-01-03");
      addRange("2027-02-05", "2027-02-13");
      addRange("2027-04-03", "2027-04-05");
      addRange("2027-05-01", "2027-05-05");
      addRange("2027-06-09", "2027-06-09");
      addRange("2027-09-15", "2027-09-15");
      addRange("2027-10-01", "2027-10-07");
      return days;
    })();

    const PEAK_BOUNDARIES = [540, 720, 840, 1080];

    // China has no daylight saving time, so a fixed UTC+8 is exact.
    function beijingClock(ms) {
      const date = new Date(ms + 8 * 3600000);
      return {
        day: date.toISOString().slice(0, 10),
        weekday: date.getUTCDay(),
        minutes: date.getUTCHours() * 60 + date.getUTCMinutes()
      };
    }

    function isPeakHour(ms) {
      const clock = beijingClock(ms);
      if (clock.weekday === 0 || clock.weekday === 6) return false;
      if (CN_HOLIDAYS.has(clock.day)) return false;
      return (clock.minutes >= 540 && clock.minutes < 720) ||
        (clock.minutes >= 840 && clock.minutes < 1080);
    }

    // Identifier of the current peak window, used to remember a dismissal until
    // the same window comes around again (morning 9-12 vs afternoon 14-18).
    function peakWindowKey(ms) {
      const clock = beijingClock(ms);
      return clock.day + (clock.minutes < 720 ? ":am" : ":pm");
    }

    // End of the peak window currently active: 12:00 or 18:00 Beijing time.
    function peakEndLabel(ms) {
      return beijingClock(ms).minutes < 720 ? "12:00" : "18:00";
    }

    // Milliseconds until the next display-relevant price boundary (Beijing
    // 9:00/12:00/14:00/18:00), so the pill flips exactly on time instead of
    // sampling on a fixed interval.
    function msToNextPeriodChange(ms) {
      const clock = beijingClock(ms);
      const withinMinute = ms % 60000;
      for (const boundary of PEAK_BOUNDARIES) {
        if (boundary > clock.minutes) {
          return (boundary - clock.minutes) * 60000 - withinMinute;
        }
      }
      return (1440 - clock.minutes + PEAK_BOUNDARIES[0]) * 60000 - withinMinute;
    }

    function priceFor(modelId) {
      if (typeof modelId !== "string" || modelId === "") return null;
      return PRICE_TABLE[PRICE_ALIASES[modelId] || modelId] || null;
    }

    function formatPrice(value) {
      const n = Number(value);
      if (!isFinite(n)) return "—";
      return String(n);
    }

    // "DeepSeek-V4.1-Flash" -> "Flash", "DeepSeek-V4-Pro" -> "Pro".
    function shortModelName(entry, model) {
      const name = (model && model.name) || (entry && entry.name) || "";
      const tail = name.split("-").pop();
      return tail || name;
    }

    // Shared, module-level hand-off: the composer-side reporter publishes the
    // Session's current model, the overlay pill subscribes to it.
    function createModelStore() {
      let current = null;
      const listeners = new Set();
      const same = (left, right) => left === right ||
        (left !== null && right !== null && left.provider === right.provider &&
          left.model === right.model && left.name === right.name);
      return {
        get: () => current,
        set(next) {
          if (same(current, next)) return;
          current = next;
          for (const listener of listeners) listener();
        },
        subscribe(listener) {
          listeners.add(listener);
          return () => { listeners.delete(listener); };
        }
      };
    }

    const modelStore = createModelStore();

    // Dragged position. The Desktop window is served from
    // http://127.0.0.1:<per-launch port>, so localStorage alone would forget
    // the spot on every restart; a cookie is port-independent and keeps it.
    // The default (nothing saved) keeps the CSS bottom-right anchor.
    const POSITION_KEY = "dsh-balance-corner:position";
    const POSITION_COOKIE = "dshbal_pos";
    // Acknowledged peak window, so the warning card shows once per window.
    const PEAK_NOTICE_COOKIE = "dshbal_peak_notice";

    function clampPosition(value, min, max) {
      return Math.max(min, Math.min(value, max));
    }

    function parsePosition(raw) {
      if (typeof raw !== "string" || raw === "") return null;
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed.x !== "number" || typeof parsed.y !== "number" ||
          !isFinite(parsed.x) || !isFinite(parsed.y)) return null;
        return { x: parsed.x, y: parsed.y };
      } catch (err) {
        return null;
      }
    }

    function readCookie(name) {
      try {
        for (const entry of document.cookie.split("; ")) {
          const index = entry.indexOf("=");
          if (index > 0 && entry.slice(0, index) === name) {
            return decodeURIComponent(entry.slice(index + 1));
          }
        }
      } catch (err) { /* cookie access optional */ }
      return null;
    }

    function writeCookie(name, value, maxAgeSeconds) {
      try {
        document.cookie = name + "=" + encodeURIComponent(value) +
          "; path=/; max-age=" + String(maxAgeSeconds) + "; SameSite=Lax";
      } catch (err) { /* cookie access optional */ }
    }

    function readPosition() {
      const fromCookie = parsePosition(readCookie(POSITION_COOKIE));
      if (fromCookie !== null) return fromCookie;
      try {
        return parsePosition(localStorage.getItem(POSITION_KEY));
      } catch (err) {
        return null;
      }
    }

    function savePosition(position) {
      try {
        if (position === null) localStorage.removeItem(POSITION_KEY);
        else localStorage.setItem(POSITION_KEY, JSON.stringify(position));
      } catch (err) { /* storage optional */ }
      if (position === null) {
        try { document.cookie = POSITION_COOKIE + "=; path=/; max-age=0; SameSite=Lax"; } catch (err) { /* ignore */ }
      } else {
        writeCookie(POSITION_COOKIE, JSON.stringify(position), 31536000);
      }
    }

    function readPeakNotice() {
      return readCookie(PEAK_NOTICE_COOKIE) || "";
    }

    function savePeakNotice(key) {
      if (key === "") return;
      writeCookie(PEAK_NOTICE_COOKIE, key, 172800);
    }

    const CSS = [
      ".dshbal-anchor{position:fixed;right:18px;bottom:52px;z-index:60;pointer-events:none}",
      ".dshbal{position:relative;display:flex;align-items:center;gap:7px;padding:7px 12px 7px 10px;",
      "border-radius:999px;cursor:pointer;touch-action:none;user-select:none;pointer-events:auto;",
      "background:var(--dsw-alias-bg-layer-1,rgba(18,22,30,.84));color:var(--dsw-alias-label-primary,#f2f2f2);",
      "border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));",
      "box-shadow:0 8px 22px rgba(0,0,0,.28);backdrop-filter:blur(10px);",
      "font-family:system-ui,-apple-system,'Segoe UI',sans-serif;font-weight:500;line-height:1.15;",
      "font-size:var(--dsh-content-font-size-secondary,12px);",
      "transition:transform .14s ease,opacity .14s ease;max-width:calc(100vw - 36px);",
      "-webkit-app-region:no-drag}",
      ".dshbal:hover{transform:translateY(-1px)}",
      ".dshbal:active{transform:translateY(0)}",
      ".dshbal[data-dragging='true']{cursor:grabbing;transition:none}",
      ".dshbal[data-dragging='true']:hover{transform:none}",
      ".dshbal:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}",
      ".dshbal[data-period='peak']{border-color:var(--dsw-alias-state-warn-primary,#fbbf24)}",
      ".dshbal .dshbal-dot{width:6px;height:6px;border-radius:50%;flex:none;",
      "background:var(--dsw-alias-state-success-primary,#4ade80)}",
      ".dshbal[data-state='loading'] .dshbal-dot{background:var(--dsw-alias-state-warn-primary,#eab308)}",
      ".dshbal[data-state='error'] .dshbal-dot{background:var(--dsw-alias-state-error-primary,#ef4444)}",
      ".dshbal[data-state='error']{opacity:.78}",
      ".dshbal .dshbal-inset-probe{position:absolute;left:0;top:0;width:0;visibility:hidden;pointer-events:none;",
      "height:var(--dsh-frame-overlay-top,8px)}",
      ".dshbal .dshbal-cap{color:var(--dsw-alias-label-secondary);font-size:var(--dsh-content-font-size-secondary,11px)}",
      ".dshbal .dshbal-amt{font-variant-numeric:tabular-nums;letter-spacing:.2px}",
      ".dshbal-tag{flex:none;font-size:10px;line-height:1;padding:2px 4px;border-radius:4px;border:1px solid currentColor;",
      "font-family:system-ui,-apple-system,'Segoe UI',sans-serif}",
      ".dshbal-tag[data-period='peak']{color:var(--dsw-alias-state-warn-primary,#fbbf24)}",
      ".dshbal-tag[data-period='off']{color:var(--dsw-alias-state-success-primary,#4ade80)}",
      ".dshbal-panel,.dshbal-alert{position:absolute;z-index:61;box-sizing:border-box;border-radius:12px;",
      "pointer-events:auto;cursor:default;text-align:left;background:var(--dsw-alias-bg-overlay,rgba(18,22,30,.94));",
      "color:var(--dsw-alias-label-primary,#f2f2f2);border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));",
      "box-shadow:0 14px 36px rgba(0,0,0,.36);backdrop-filter:blur(14px);",
      "font-family:system-ui,-apple-system,'Segoe UI',sans-serif;font-weight:400;line-height:1.4;font-size:12px;",
      "-webkit-app-region:no-drag}",
      ".dshbal-panel{width:284px;max-width:calc(100vw - 16px);max-height:calc(100vh - 120px);overflow-y:auto;padding:12px}",
      ".dshbal-alert{width:272px;max-width:calc(100vw - 16px);padding:12px;",
      "border-color:var(--dsw-alias-state-warn-primary,#fbbf24)}",
      ".dshbal-panel[data-placement='above'],.dshbal-alert[data-placement='above']{bottom:calc(100% + 8px)}",
      ".dshbal-panel[data-placement='below'],.dshbal-alert[data-placement='below']{top:calc(100% + 8px)}",
      ".dshbal-panel[data-align='left'],.dshbal-alert[data-align='left']{left:0}",
      ".dshbal-panel[data-align='right'],.dshbal-alert[data-align='right']{right:0}",
      ".dshbal-panel-head{display:flex;align-items:center;justify-content:space-between;gap:8px}",
      ".dshbal-panel-title{color:var(--dsw-alias-label-secondary);font-size:11px}",
      ".dshbal-panel-balance{font-size:22px;font-weight:600;line-height:1.2;margin:2px 0;",
      "font-variant-numeric:tabular-nums}",
      ".dshbal-panel-line{display:flex;align-items:center;justify-content:space-between;gap:8px}",
      ".dshbal-panel-model{font-weight:500;font-size:12px}",
      ".dshbal-panel-sub{color:var(--dsw-alias-label-secondary);font-size:11px}",
      ".dshbal-panel-divider{height:1px;margin:10px 0;background:var(--dsw-alias-border-l2,rgba(255,255,255,.16))}",
      ".dshbal-panel-prices{margin:6px 0 2px}",
      ".dshbal-panel-row{display:flex;justify-content:space-between;gap:12px;line-height:20px;font-size:12px}",
      ".dshbal-panel-row dt{color:var(--dsw-alias-label-secondary)}",
      ".dshbal-panel-row dd{margin:0;font-variant-numeric:tabular-nums}",
      ".dshbal-panel-warn{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px;",
      "color:var(--dsw-alias-state-warn-primary,#fbbf24);font-size:11px}",
      ".dshbal-panel-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}",
      ".dshbal-panel-source{margin-top:8px;color:var(--dsw-alias-label-secondary);font-size:10px;line-height:1.4}",
      ".dshbal-btn{appearance:none;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.2));",
      "background:transparent;color:var(--dsw-alias-label-primary,#f2f2f2);border-radius:6px;padding:4px 8px;",
      "font:inherit;font-size:11px;line-height:1.2;cursor:pointer;-webkit-app-region:no-drag}",
      ".dshbal-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.14))}",
      ".dshbal-linkbtn{appearance:none;border:0;background:transparent;color:inherit;font:inherit;font-size:11px;",
      "text-decoration:underline;cursor:pointer;padding:0}",
      ".dshbal-linkbtn[aria-disabled='true']{opacity:.55;cursor:default;text-decoration:none}",
      ".dshbal-iconbtn{appearance:none;border:0;background:transparent;color:var(--dsw-alias-label-secondary);",
      "font:inherit;font-size:18px;line-height:1;cursor:pointer;padding:2px 6px;min-width:24px;min-height:24px;",
      "border-radius:6px}",
      ".dshbal-alert-title{font-weight:600;color:var(--dsw-alias-state-warn-primary,#fbbf24)}",
      ".dshbal-alert-body{margin-top:4px}",
      ".dshbal-alert-note{margin-top:2px;color:var(--dsw-alias-label-secondary);font-size:11px}",
      ".dshbal-alert-actions{display:flex;gap:8px;margin-top:8px}"
    ].join("");

    function clientMeta(ctx) {
      let locale = "zh";
      try { locale = ctx.locale.getSnapshot().active || "zh"; } catch (err) { /* locale optional */ }
      let version = "0.2.1-rc.2";
      try {
        const boot = globalThis.__DSH_BOOT__;
        const candidate = boot && (boot.clientVersion || boot.version || (boot.build && boot.build.version));
        if (typeof candidate === "string" && candidate) version = candidate;
      } catch (err) { /* keep default */ }
      return { version, locale, timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60 };
    }

    // A wallet is { balance, currency, ... }. Prefer CNY, otherwise take the first.
    function pickWallet(wallets) {
      if (!Array.isArray(wallets) || wallets.length === 0) return null;
      return wallets.find((w) => w && w.currency === "CNY") || wallets[0];
    }

    // Bonus (granted) credit arrives as its own wallet list; sum the same currency.
    function sumWallets(wallets, currency) {
      if (!Array.isArray(wallets)) return null;
      let total = 0;
      let seen = false;
      for (const w of wallets) {
        if (!w) continue;
        if (currency && w.currency && w.currency !== currency) continue;
        const n = Number(w.balance);
        if (!isFinite(n) || n <= 0) continue;
        total += n;
        seen = true;
      }
      return seen ? total : null;
    }

    function formatAmount(value, currency) {
      const n = Number(value);
      if (!isFinite(n)) return "—";
      const symbol = currency === "CNY" ? "¥" : currency === "USD" ? "$" : "";
      if (n > 0 && n < 0.01) return "<" + symbol + "0.01";
      return symbol + n.toFixed(2);
    }

    function CornerPill(props) {
      const ctx = props && props.ctx;
      const [state, setState] = React.useState("loading");
      const [amount, setAmount] = React.useState("—");
      const [bonus, setBonus] = React.useState(null);
      const [balanceTip, setBalanceTip] = React.useState("正在读取余额…");
      const [model, setModel] = React.useState(() => modelStore.get());
      const [now, setNow] = React.useState(() => Date.now());
      const [position, setPosition] = React.useState(readPosition);
      const [dragging, setDragging] = React.useState(false);
      const [expanded, setExpanded] = React.useState(false);
      const [dismissedPeak, setDismissedPeak] = React.useState(readPeakNotice);
      const [previewAlert, setPreviewAlert] = React.useState(false);
      const [panelPlacement, setPanelPlacement] = React.useState("above");
      const [panelAlign, setPanelAlign] = React.useState("right");
      const [cardMaxHeight, setCardMaxHeight] = React.useState(360);
      const alive = React.useRef(true);
      const positionRef = React.useRef(position);
      const pillRef = React.useRef(null);
      const anchorRef = React.useRef(null);
      const panelRef = React.useRef(null);
      const dragRef = React.useRef(null);
      const movedRef = React.useRef(false);
      const suppressClickUntil = React.useRef(0);
      const insetRef = React.useRef(null);
      const safeTopRef = React.useRef(8);

      const peak = isPeakHour(now);
      const entry = model ? priceFor(model.model) : null;
      const peakKey = peak ? peakWindowKey(now) : "";
      const peakDismissed = peakKey !== "" && dismissedPeak === peakKey;
      const showAlert = !expanded && (peak ? !peakDismissed : previewAlert);

      React.useEffect(() => modelStore.subscribe(() => setModel(modelStore.get())), []);

      React.useEffect(() => {
        if (peak && previewAlert) setPreviewAlert(false);
      }, [peak, previewAlert]);

      React.useEffect(() => { positionRef.current = position; }, [position]);

      // Keep a remembered position inside the current viewport after a resize
      // or after the pill's own width changes (balance and price grow/shrink).
      // The clamped value is display state only; the stored anchor is clamped
      // again on the next mount, so no write is needed here.
      React.useLayoutEffect(() => {
        const keepInside = () => {
          const el = pillRef.current;
          const previous = positionRef.current;
          // The Windows/macOS window drag strip is a real title-bar region:
          // an overlay placed there receives no pointer events and a click
          // restores/maximizes the window. Measure the host's safe inset
          // (--dsh-frame-overlay-top) through a hidden probe and never let the
          // pill rise above it.
          const probe = insetRef.current;
          if (probe !== null) {
            const html = document.documentElement;
            const measured = probe.getBoundingClientRect().height;
            let inset = measured;
            // Fallback mirroring the host's own chrome math: the Windows
            // caption height is an inline custom property, and macOS reserves
            // a fixed strip (20px in fullscreen).
            if (!isFinite(inset) || inset <= 8) {
              const titlebar = parseFloat(html.style.getPropertyValue("--dsh-windows-titlebar-height"));
              if (html.hasAttribute("data-windows-titlebar") && isFinite(titlebar)) {
                inset = titlebar + 20;
              } else if (html.getAttribute("data-platform") === "darwin") {
                inset = html.hasAttribute("data-fullscreen") ? 20 : 68;
              }
            }
            if (isFinite(inset) && inset > 0) safeTopRef.current = Math.max(8, inset);
          }
          if (!el || previous === null) return;
          const rect = el.getBoundingClientRect();
          const next = {
            x: clampPosition(previous.x, 8, Math.max(8, window.innerWidth - rect.width - 8)),
            y: clampPosition(previous.y, Math.max(8, safeTopRef.current),
              Math.max(8, window.innerHeight - rect.height - 8))
          };
          if (next.x !== previous.x || next.y !== previous.y) {
            positionRef.current = next;
            setPosition(next);
          }
        };
        keepInside();
        window.addEventListener("resize", keepInside);
        const observer = typeof ResizeObserver === "function" ? new ResizeObserver(keepInside) : null;
        if (observer !== null && pillRef.current !== null) observer.observe(pillRef.current);
        return () => {
          window.removeEventListener("resize", keepInside);
          if (observer !== null) observer.disconnect();
        };
      }, []);

      // Flip the price exactly on the next Beijing peak boundary and resync
      // whenever the tab becomes visible again (background timers throttle).
      React.useEffect(() => {
        let timer = 0;
        const schedule = () => {
          clearTimeout(timer);
          const nowMs = Date.now();
          setNow(nowMs);
          timer = setTimeout(schedule, Math.max(1000, msToNextPeriodChange(nowMs) + 500));
        };
        schedule();
        const onVisibility = () => { if (!document.hidden) schedule(); };
        document.addEventListener("visibilitychange", onVisibility);
        return () => {
          clearTimeout(timer);
          document.removeEventListener("visibilitychange", onVisibility);
        };
      }, []);

      const load = React.useCallback(async () => {
        if (!ctx || !ctx.remote || !ctx.remote.account) {
          setState("error");
          setAmount("—");
          setBonus(null);
          setBalanceTip("当前客户端没有账户服务");
          return;
        }
        setState("loading");
        setBalanceTip("正在读取余额…");
        try {
          const result = await ctx.remote.account.getBalance(clientMeta(ctx));
          if (!result || !result.ok) {
            throw new Error((result && (result.error || result.message)) || "余额接口返回失败");
          }
          const payload = result.value;
          if (!payload || payload.status !== "ready") {
            throw new Error(payload && payload.status ? "余额状态：" + payload.status : "未登录 DeepSeek 账号");
          }
          const wallet = pickWallet(payload.value);
          if (!wallet) throw new Error("没有可显示的余额记录");
          const bonusTotal = sumWallets(payload.bonusWallets, wallet.currency);
          if (!alive.current) return;
          setAmount(formatAmount(wallet.balance, wallet.currency));
          setBonus(bonusTotal === null ? null : formatAmount(bonusTotal, wallet.currency));
          setState("ok");
          setBalanceTip(
            "充值余额 " + formatAmount(wallet.balance, wallet.currency) +
            (bonusTotal === null ? "" : " · 赠送余额 " + formatAmount(bonusTotal, wallet.currency))
          );
        } catch (err) {
          if (!alive.current) return;
          setState("error");
          setAmount("—");
          setBonus(null);
          setBalanceTip(String((err && err.message) || err).slice(0, 160));
        }
      }, [ctx]);

      React.useEffect(() => {
        alive.current = true;
        load();
        const timer = setInterval(load, 60000);
        return () => { alive.current = false; clearInterval(timer); };
      }, [load]);

      // Close the detail card on an outside press or Escape.
      React.useEffect(() => {
        if (!expanded) return;
        const onPointerDown = (event) => {
          const anchor = anchorRef.current;
          if (anchor && event.target instanceof Node && anchor.contains(event.target)) return;
          setExpanded(false);
        };
        const onKeyDown = (event) => {
          if (event.key !== "Escape") return;
          setExpanded(false);
          const pill = pillRef.current;
          if (pill) pill.focus();
        };
        document.addEventListener("pointerdown", onPointerDown, true);
        document.addEventListener("keydown", onKeyDown);
        return () => {
          document.removeEventListener("pointerdown", onPointerDown, true);
          document.removeEventListener("keydown", onKeyDown);
        };
      }, [expanded]);

      // Move focus into the opened detail card so keyboard users land on its
      // controls instead of on a button that no longer exists.
      React.useEffect(() => {
        if (!expanded) return;
        const node = panelRef.current;
        if (node && typeof node.focus === "function") node.focus({ preventScroll: true });
      }, [expanded]);

      // Place the card above the pill unless it would leave the viewport, bound
      // its height to the available side, and align it toward the roomier side.
      // The top limit honors the window-drag strip measured for the pill.
      React.useLayoutEffect(() => {
        if (!expanded && !showAlert) return;
        const update = () => {
          const el = pillRef.current;
          if (!el) return;
          const rect = el.getBoundingClientRect();
          const gap = 8;
          const topLimit = Math.max(8, safeTopRef.current);
          const spaceAbove = Math.max(0, rect.top - topLimit - gap);
          const spaceBelow = Math.max(0, window.innerHeight - rect.bottom - gap - 8);
          const preferred = expanded ? 300 : 140;
          const above = spaceAbove >= preferred || spaceAbove >= spaceBelow;
          setPanelPlacement(above ? "above" : "below");
          setCardMaxHeight(Math.max(120, Math.floor(above ? spaceAbove : spaceBelow)));
          setPanelAlign(rect.left + rect.width / 2 > window.innerWidth / 2 ? "right" : "left");
        };
        update();
        window.addEventListener("resize", update);
        return () => window.removeEventListener("resize", update);
      }, [expanded, showAlert, position]);

      const beginDrag = (event) => {
        if (dragRef.current !== null) return;
        if (event.pointerType === "mouse" && event.button !== 0) return;
        const el = event.currentTarget;
        const rect = el.getBoundingClientRect();
        dragRef.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height
        };
        movedRef.current = false;
        try { el.setPointerCapture(event.pointerId); } catch (err) { /* capture optional */ }
      };

      const moveDrag = (event) => {
        const drag = dragRef.current;
        if (drag === null || drag.pointerId !== event.pointerId) return;
        const dx = event.clientX - drag.startX;
        const dy = event.clientY - drag.startY;
        if (!movedRef.current) {
          if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
          movedRef.current = true;
          setDragging(true);
        }
        event.preventDefault();
        const next = {
          x: clampPosition(drag.left + dx, 8, Math.max(8, window.innerWidth - drag.width - 8)),
          y: clampPosition(drag.top + dy, Math.max(8, safeTopRef.current),
            Math.max(8, window.innerHeight - drag.height - 8))
        };
        positionRef.current = next;
        setPosition(next);
      };

      const endDrag = (event) => {
        const drag = dragRef.current;
        if (drag === null || (event.pointerId !== undefined && drag.pointerId !== event.pointerId)) return;
        dragRef.current = null;
        try { event.currentTarget.releasePointerCapture(event.pointerId); } catch (err) { /* ignore */ }
        if (movedRef.current) {
          movedRef.current = false;
          // The trailing click after a drag must not toggle the card; a short
          // deadline also survives a drag whose click never arrives.
          suppressClickUntil.current = Date.now() + 350;
          setDragging(false);
          savePosition(positionRef.current);
        }
      };

      const resetPosition = () => {
        positionRef.current = null;
        setPosition(null);
        setDragging(false);
        savePosition(null);
      };

      const toggleExpanded = () => {
        const next = !expanded;
        setExpanded(next);
        if (next) load();
      };

      const closeDetails = (focusPill) => {
        setExpanded(false);
        if (focusPill) {
          const pill = pillRef.current;
          if (pill) pill.focus();
        }
      };

      const dismissPeak = (focusPill) => {
        if (peakKey === "") return;
        setDismissedPeak(peakKey);
        savePeakNotice(peakKey);
        if (focusPill) {
          const pill = pillRef.current;
          if (pill) pill.focus();
        }
      };

      const previewPeak = () => {
        setPreviewAlert(true);
        setExpanded(false);
        const pill = pillRef.current;
        if (pill) pill.focus();
      };

      const dismissAlert = (focusPill) => {
        if (peak) {
          dismissPeak(focusPill);
          return;
        }
        setPreviewAlert(false);
        if (focusPill) {
          const pill = pillRef.current;
          if (pill) pill.focus();
        }
      };

      const openFromAlert = () => {
        if (peak) dismissPeak(false);
        setPreviewAlert(false);
        setExpanded(true);
        load();
      };

      const pillChildren = [
        h("span", { className: "dshbal-inset-probe", key: "inset", ref: insetRef, "aria-hidden": "true" }),
        h("span", { className: "dshbal-dot", key: "dot" }),
        h("span", { className: "dshbal-cap", key: "cap" }, "余额"),
        h("span", { className: "dshbal-amt", key: "amt" }, amount)
      ];

      const other = entry ? entry[peak ? "offPeak" : "peak"] : null;

      const renderPanel = () => {
        const period = entry ? entry[peak ? "peak" : "offPeak"] : null;
        const rows = [
          h("div", { className: "dshbal-panel-head", key: "head" }, [
            h("span", { className: "dshbal-panel-title", key: "title" }, "DeepSeek 余额"),
            h("button", {
              type: "button",
              className: "dshbal-iconbtn",
              key: "close",
              "aria-label": "收起余额详情",
              onClick: () => closeDetails(true)
            }, "×")
          ]),
          h("div", { className: "dshbal-panel-balance", key: "balance" }, amount)
        ];
        if (bonus) rows.push(h("div", { className: "dshbal-panel-sub", key: "bonus" }, "赠送余额 " + bonus));
        if (state === "error") rows.push(h("div", { className: "dshbal-panel-sub", key: "error" }, balanceTip));
        rows.push(h("div", { className: "dshbal-panel-divider", key: "d1" }));
        rows.push(h("div", { className: "dshbal-panel-line", key: "model" }, [
          h("span", { className: "dshbal-panel-model", key: "name" },
            model ? (model.name || model.model) : "正在读取当前模型…"),
          entry
            ? h("span", { className: "dshbal-tag", "data-period": peak ? "peak" : "off", key: "tag" },
              peak ? "高峰" : "空闲")
            : null
        ]));
        if (entry) {
          rows.push(h("div", { className: "dshbal-panel-title", key: "pricecap" }, "当前模型单价（每百万 tokens）"));
          rows.push(h("dl", { className: "dshbal-panel-prices", key: "prices" }, [
            h("div", { className: "dshbal-panel-row", key: "in" }, [
              h("dt", { key: "l" }, "输入"),
              h("dd", { key: "v" }, "¥" + formatPrice(period.input))
            ]),
            h("div", { className: "dshbal-panel-row", key: "cache" }, [
              h("dt", { key: "l" }, "缓存命中输入"),
              h("dd", { key: "v" }, "¥" + formatPrice(period.cacheHit))
            ]),
            h("div", { className: "dshbal-panel-row", key: "out" }, [
              h("dt", { key: "l" }, "输出"),
              h("dd", { key: "v" }, "¥" + formatPrice(period.output))
            ])
          ]));
          rows.push(h("div", { className: "dshbal-panel-sub", key: "other" },
            (peak ? "空闲" : "高峰") + "价：输入 ¥" + formatPrice(other.input) +
            " · 输出 ¥" + formatPrice(other.output)));
        } else if (model) {
          rows.push(h("div", { className: "dshbal-panel-sub", key: "unknown" }, "暂未收录这个模型的单价。"));
        }
        rows.push(h("div", { className: "dshbal-panel-sub", key: "hours" },
          "高峰：北京时间周一至周五 9:00–12:00、14:00–18:00（法定节假日除外）"));
        if (entry && peak) {
          rows.push(h("div", { className: "dshbal-panel-warn", key: "warn" }, [
            h("span", { key: "text" }, "高峰时段至 " + peakEndLabel(now) + "，单价是空闲时段的 2 倍"),
            h("button", {
              type: "button",
              className: "dshbal-linkbtn",
              key: "dismiss",
              onClick: () => dismissPeak(false),
              "aria-disabled": peakDismissed || undefined
            }, peakDismissed ? "本时段提醒已关闭" : "本时段不再提醒")
          ]));
        }
        rows.push(h("div", { className: "dshbal-panel-actions", key: "actions" }, [
          h("button", { type: "button", className: "dshbal-btn", key: "refresh", onClick: () => { load(); } }, "刷新余额"),
          h("button", { type: "button", className: "dshbal-btn", key: "reset", onClick: resetPosition }, "复位位置"),
          !peak
            ? h("button", { type: "button", className: "dshbal-btn", key: "preview", onClick: previewPeak }, "预览高峰提示")
            : null
        ]));
        rows.push(h("div", { className: "dshbal-panel-source", key: "source" },
          "价目更新 " + PRICE_UPDATED + " · 人民币计价 · " + PRICE_SOURCE +
          "（节假日表至 " + HOLIDAY_TABLE_UNTIL + " 年）"));
        return h("div", {
          ref: panelRef,
          className: "dshbal-panel",
          role: "dialog",
          id: "dshbal-panel",
          tabIndex: -1,
          "aria-label": "余额与 token 单价",
          "data-placement": panelPlacement,
          "data-align": panelAlign,
          style: { maxHeight: cardMaxHeight + "px", overflowY: "auto", outline: "none" }
        }, rows);
      };

      const renderAlert = () => {
        const alertPeak = peak || previewAlert;
        const period = entry ? entry[alertPeak ? "peak" : "offPeak"] : null;
        return h("div", {
          className: "dshbal-alert",
          role: "alert",
          "data-placement": panelPlacement,
          "data-align": panelAlign,
          style: { maxHeight: cardMaxHeight + "px", overflowY: "auto" }
        }, [
          h("div", { className: "dshbal-alert-title", key: "title" }, "⚠ 高峰时段 · 单价翻倍"),
          h("div", { className: "dshbal-alert-body", key: "body" },
            entry
              ? shortModelName(entry, model) + " 输入 ¥" + formatPrice(period.input) +
                " / 输出 ¥" + formatPrice(period.output) + "（每百万 tokens）"
              : "当前模型的 token 单价已进入高峰价"),
          h("div", { className: "dshbal-alert-note", key: "note" },
            peak
              ? "北京时间 " + peakEndLabel(now) + " 后恢复空闲价（半价）"
              : "当前为空闲时段，以上是高峰价预览 · 高峰：周一至周五 9:00–12:00、14:00–18:00（法定节假日除外）"),
          h("div", { className: "dshbal-alert-actions", key: "actions" }, [
            h("button", {
              type: "button",
              className: "dshbal-btn",
              key: "ok",
              onClick: () => dismissAlert(true)
            }, "知道了"),
            h("button", {
              type: "button",
              className: "dshbal-btn",
              key: "more",
              onClick: openFromAlert
            }, "查看详情")
          ])
        ]);
      };

      const ariaParts = ["DeepSeek 账户余额 " + amount];
      if (entry) {
        ariaParts.push(
          (model.name || entry.name) + (peak ? " 高峰时段" : " 空闲时段") +
          "，输入 ¥" + formatPrice(entry[peak ? "peak" : "offPeak"].input) +
          "，输出 ¥" + formatPrice(entry[peak ? "peak" : "offPeak"].output) + " 每百万 tokens"
        );
      }
      ariaParts.push("单击" + (expanded ? "收起" : "展开") + "余额与 token 单价详情，可拖动移动位置");

      const anchorStyle = position === null
        ? undefined
        : { left: position.x + "px", top: position.y + "px", right: "auto", bottom: "auto" };

      const pill = h("div", {
        ref: pillRef,
        className: "dshbal",
        "data-state": state,
        "data-period": entry ? (peak ? "peak" : "off") : undefined,
        "data-dragging": dragging ? "true" : undefined,
        role: "button",
        tabIndex: 0,
        "aria-expanded": expanded,
        "aria-haspopup": "dialog",
        "aria-controls": expanded ? "dshbal-panel" : undefined,
        "aria-label": ariaParts.join("。"),
        title: "余额 " + amount + (expanded ? " · 单击收起详情" : " · 单击查看 token 单价") + " · 拖动移动位置",
        onClick: (event) => {
          if (event.detail > 1) return;
          if (Date.now() < suppressClickUntil.current) return;
          toggleExpanded();
        },
        onPointerDown: beginDrag,
        onPointerMove: moveDrag,
        onPointerUp: endDrag,
        onPointerCancel: endDrag,
        onLostPointerCapture: endDrag,
        onKeyDown: (event) => {
          if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
            event.preventDefault();
            toggleExpanded();
          } else if (event.key === "Escape" && expanded) {
            event.preventDefault();
            closeDetails(true);
          }
        }
      }, pillChildren);

      const content = [pill];
      if (expanded) content.push(renderPanel());
      else if (showAlert) content.push(renderAlert());

      return h("div", { ref: anchorRef, className: "dshbal-anchor", style: anchorStyle }, content);
    }

    // Invisible Session-scoped reporter: tracks the current model (durable
    // projection with the shared directory's catalog default as fallback) and
    // publishes it to the overlay pill. It renders nothing of its own.
    function ModelReporter(props) {
      const ctx = props.ctx;
      const sessionId = props.sessionId;
      const snapshotId = props.useSession((snapshot) => snapshot.sessionId);
      const id = sessionId || snapshotId;
      const projection = props.useProjection("modelSelection");
      const lastPublished = React.useRef(null);

      const directory = React.useMemo(() => {
        if (!ctx || !id || typeof ctx.get !== "function") return null;
        try {
          const service = ctx.get("modelDirectories");
          return service && typeof service.directoryFor === "function" ? service.directoryFor(id) : null;
        } catch (err) {
          return null;
        }
      }, [ctx, id]);

      const directoryState = React.useSyncExternalStore(
        React.useCallback((callback) => (directory ? directory.store.subscribe(callback) : () => {}), [directory]),
        React.useCallback(() => (directory ? directory.store.getSnapshot() : null), [directory])
      );

      const projected = projection && (projection.next || projection.pending || projection.lastUsed);
      const selection = (directoryState && directoryState.current) || projected || null;
      let name = null;
      if (selection && directoryState && Array.isArray(directoryState.groups)) {
        const group = directoryState.groups.find((item) => item && item.id === selection.provider);
        const model = group && Array.isArray(group.models)
          ? group.models.find((item) => item && item.id === selection.model)
          : null;
        if (model) name = model.name;
      }

      React.useEffect(() => {
        const next = selection
          ? { provider: selection.provider, model: selection.model, name: name || null }
          : null;
        lastPublished.current = next;
        modelStore.set(next);
      }, [
        selection && selection.provider,
        selection && selection.model,
        name
      ]);

      React.useEffect(() => () => {
        const published = lastPublished.current;
        const current = modelStore.get();
        if (published && current && published.provider === current.provider &&
          published.model === current.model) {
          modelStore.set(null);
        }
      }, []);

      return null;
    }

    const inject = ["slots", "locale", "remote", "remote.account"];

    function apply(ctx) {
      ctx.effect(() => {
        const style = document.createElement("style");
        style.setAttribute("data-dsh-balance-corner", "");
        style.textContent = CSS;
        document.head.appendChild(style);
        return () => { try { style.remove(); } catch (err) { /* ignore */ } };
      }, "balance-corner: styles");

      ctx.slots.inject("shell.overlay", () => ctx.slots.register({
        name: "shell.overlay",
        id: "dsh-balance-corner",
        inject: () => ({ ctx })
      }, CornerPill));

      ctx.slots.inject("conversation.composer.dock", () => ctx.slots.register({
        name: "conversation.composer.dock",
        id: "dsh-balance-corner:model-price",
        inject: () => ({ ctx })
      }, ModelReporter));
    }

    return { inject, apply };
  }
});
