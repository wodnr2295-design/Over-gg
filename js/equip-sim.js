/* ==========================================================================
   equip-sim.js — 장비 일반·축복 강화 시뮬레이션 모델
   --------------------------------------------------------------------------
   · 확률은 넥슨 확률형 아이템 공개표(장비 일반 강화 8000 · 장비 축복 강화 7998)를
     data/game-data.json > equipEnhance 에 그대로 옮긴 값을 씁니다.
   · 재료(강화석·골드) 소모량과 파괴된 장비의 이후 처리는 공식 글에 없어
     숫자를 지어내지 않고, 시도 횟수와 확률만 계산합니다.
   ========================================================================== */
(function (window) {
  "use strict";

  const OGG = (window.OGG = window.OGG || {});
  const KEY = "ogg.equip.v1";

  function conf() {
    return OGG.data.equipEnhance;
  }

  function types() {
    return conf().types.map(function (t) {
      const gen = conf().tables.general[t.general];
      return {
        id: t.id,
        name: t.name,
        group: t.group,
        icon: t.icon || "hammer",
        maxLevel: gen.maxLevel,
        failKind: gen.failKind,
        general: t.general,
        blessing: t.blessing,
        hasBlessing: !!t.blessing && !!conf().tables.blessing[t.blessing]
      };
    });
  }

  function typeInfo(id) {
    const list = types();
    return list.find((t) => t.id === id) || list[0];
  }

  /** 축복 표가 없는 종류(성물·유물)는 일반 강화로 되돌립니다. */
  function modeOf(typeId, mode) {
    return mode === "blessing" && typeInfo(typeId).hasBlessing ? "blessing" : "general";
  }

  function pick(roll, row) {
    let acc = 0;
    for (let i = 0; i < row.outcomes.length; i += 1) {
      acc += row.outcomes[i].rate;
      if (roll < acc) return row.outcomes[i];
    }
    return row.outcomes[row.outcomes.length - 1];
  }

  /** {mode, maxLevel, failKind, rows[{level, outcomes[]}]} */
  function tableFor(typeId, mode) {
    const t = typeInfo(typeId);
    const m = modeOf(typeId, mode);
    const c = conf();
    if (m === "blessing") {
      const tbl = c.tables.blessing[t.blessing];
      return {
        mode: m,
        maxLevel: tbl.maxLevel,
        failKind: tbl.failKind,
        rows: tbl.rows.map(function (r, i) {
          const outcomes = [];
          if (r.inc1 != null) outcomes.push({ kind: "up1", rate: r.inc1 });
          if (r.inc2 != null) outcomes.push({ kind: "up2", rate: r.inc2 });
          if (r.hold != null) outcomes.push({ kind: "hold", rate: r.hold });
          if (r.fail != null) outcomes.push({ kind: "destroy", rate: r.fail, label: tbl.failKind });
          return { level: i + 1, outcomes: outcomes.filter((o) => o.rate > 0) };
        })
      };
    }
    const tbl = c.tables.general[t.general];
    return {
      mode: "general",
      maxLevel: tbl.maxLevel,
      failKind: tbl.failKind,
      rows: tbl.success.map(function (rate, i) {
        const outcomes = [{ kind: "up1", rate: rate }];
        if (rate < 100) outcomes.push({ kind: "destroy", rate: 100 - rate, label: tbl.failKind });
        return { level: i + 1, outcomes: outcomes };
      })
    };
  }

  function rowAt(typeId, mode, level) {
    const tb = tableFor(typeId, mode);
    return tb.rows[level] || null;
  }

  function stepOdds(typeId, mode, level) {
    const row = rowAt(typeId, mode, level);
    const p = { p1: 0, p2: 0, ph: 0, pd: 0 };
    if (!row) return p;
    row.outcomes.forEach(function (o) {
      if (o.kind === "up1") p.p1 += o.rate / 100;
      else if (o.kind === "up2") p.p2 += o.rate / 100;
      else if (o.kind === "hold") p.ph += o.rate / 100;
      else if (o.kind === "destroy") p.pd += o.rate / 100;
    });
    return p;
  }

  /* ------------------------------------------------------------- exact math */
  /**
   * from → target(까지) 계산값.
   *  · success : 파괴 없이 목표에 닿을 확률
   *  · meanSession : 목표 도달 또는 파괴로 끝나는 한 장비의 평균 시도 횟수
   *  · restartMean : 파괴되면 +0 새 장비로 계속할 때 목표까지 기대 시도 횟수
   *  · advance : 1회 시도당 기대 상승 단계
   */
  function analysis(typeId, mode, from, to) {
    const tb = tableFor(typeId, mode);
    const target = Math.max(1, Math.min(to, tb.maxLevel));
    const start = Math.max(0, Math.min(from, target));
    const p1 = [];
    const p2 = [];
    const ph = [];
    const pd = [];
    for (let l = 0; l < target; l += 1) {
      const o = stepOdds(typeId, mode, l);
      if (o.p1 + o.p2 + o.pd <= 0) {
        /* 표에 없는 단계 — 더 올라갈 수 없음 */
        p1[l] = 0; p2[l] = 0; ph[l] = 1; pd[l] = 0;
      } else {
        p1[l] = o.p1; p2[l] = o.p2; ph[l] = o.ph; pd[l] = o.pd;
      }
    }

    const at = (arr, idx) => arr[Math.min(idx, target)];

    const S = new Array(target + 1).fill(0);
    S[target] = 1;
    for (let l = target - 1; l >= 0; l -= 1) {
      const den = 1 - ph[l];
      S[l] = den > 0 ? (p1[l] * at(S, l + 1) + p2[l] * at(S, l + 2)) / den : 0;
    }

    const A = new Array(target + 1).fill(0);
    for (let l = target - 1; l >= 0; l -= 1) {
      const den = 1 - ph[l];
      A[l] = den > 0 ? (1 + p1[l] * at(A, l + 1) + p2[l] * at(A, l + 2)) / den : 0;
    }

    /* 파괴 시 +0 새 장비 — E[l] = a[l]·E[0] + b[l] 로 두고 풉니다. */
    const a = new Array(target + 2).fill(0);
    const b = new Array(target + 2).fill(0);
    for (let l = target - 1; l >= 0; l -= 1) {
      const den = 1 - ph[l];
      if (den <= 0) { a[l] = 0; b[l] = 0; continue; }
      a[l] = (p1[l] * at(a, l + 1) + p2[l] * at(a, l + 2) + pd[l]) / den;
      b[l] = (1 + p1[l] * at(b, l + 1) + p2[l] * at(b, l + 2)) / den;
    }
    let restartMean = null;
    if (a[0] < 1 - 1e-12 && b[0] > 0) restartMean = b[0] / (1 - a[0]);

    const odds = stepOdds(typeId, mode, start);
    const advance = odds.p1 + odds.p2 * 2;

    return {
      target: target,
      start: start,
      success: S[start],
      meanSession: A[start],
      restartMean: restartMean,
      advance: advance,
      steps: target - start
    };
  }

  /* --------------------------------------------------------- monte carlo */
  const BUDGET = 3000;

  /**
   * 1회 = 한 장비를 from 에서 target 까지 밀어 보는 세션.
   * 파괴(곡괭이는 초기화) 뒤에도 계속하는 경우가 아니라, 한 장비 기준입니다.
   * 시도 BUDGET 회를 넘기면 미도달로 셉니다.
   */
  function simulate(typeId, mode, from, to, runs) {
    const tb = tableFor(typeId, mode);
    const target = Math.max(1, Math.min(to, tb.maxLevel));
    const start = Math.max(0, Math.min(from, target - 1));
    const n = runs || 1000;
    const dist = {};
    const lengths = [];
    let success = 0;
    let destroy = 0;
    let reset = 0;
    let capped = 0;
    let finalSum = 0;

    for (let i = 0; i < n; i += 1) {
      let level = start;
      let tries = 0;
      let dead = false;
      while (level < target && tries < BUDGET) {
        const row = tb.rows[level];
        const hit = pick(Math.random() * 100, row);
        tries += 1;
        if (hit.kind === "up1") level = Math.min(tb.maxLevel, level + 1);
        else if (hit.kind === "up2") level = Math.min(tb.maxLevel, level + 2);
        else if (hit.kind === "destroy") {
          if (tb.failKind === "초기화") {
            reset += 1;
            level = 0;
          } else {
            destroy += 1;
            dead = true;
            break;
          }
        }
      }
      if (!dead) {
        if (level >= target) success += 1;
        else capped += 1;
      }
      lengths.push(tries);
      finalSum += level;
      dist[level] = (dist[level] || 0) + 1;
    }

    lengths.sort((x, y) => x - y);
    const sum = lengths.reduce((x, y) => x + y, 0);
    return {
      runs: n,
      budget: BUDGET,
      target: target,
      success: success,
      destroy: destroy,
      reset: reset,
      capped: capped,
      meanAttempts: sum / n,
      p50: lengths[Math.floor(n * 0.5)],
      p90: lengths[Math.floor(n * 0.9)],
      meanFinal: finalSum / n,
      dist: Object.keys(dist)
        .map((k) => ({ level: Number(k), count: dist[k] }))
        .sort((x, y) => y.count - x.count)
        .slice(0, 6)
    };
  }

  /* ---------------------------------------------------------------- state */
  function createState() {
    return {
      type: "weapon",
      mode: "general",
      level: 0,
      target: 12,
      destroyed: false,
      brokenLevel: 0,
      last: null,
      runs: 1000,
      sim: null,
      stats: { attempts: 0, up1: 0, up2: 0, hold: 0, destroy: 0, reset: 0, best: 0 },
      log: []
    };
  }

  function load() {
    const fresh = createState();
    const saved = OGG.util.storeGet(KEY, null);
    if (!saved || typeof saved !== "object") return fresh;
    const state = Object.assign(fresh, saved, {
      stats: Object.assign({}, fresh.stats, saved.stats || {})
    });
    if (!types().some((t) => t.id === state.type)) state.type = "weapon";
    const info = typeInfo(state.type);
    state.mode = modeOf(state.type, state.mode);
    state.level = OGG.util.clamp(Number(state.level) || 0, 0, info.maxLevel);
    state.target = OGG.util.clamp(Number(state.target) || info.maxLevel, 1, info.maxLevel);
    if (state.target <= state.level) state.target = Math.min(info.maxLevel, state.level + 1);
    return state;
  }

  function save(state) {
    OGG.util.storeSet(KEY, state);
  }

  /* -------------------------------------------------------------- attempt */
  /**
   * kind: up1 | up2 | hold | destroy | reset | max | dead
   */
  function attempt(state) {
    const tb = tableFor(state.type, state.mode);
    if (state.destroyed) return { kind: "dead" };
    if (state.level >= tb.maxLevel) return { kind: "max", max: tb.maxLevel };

    const from = state.level;
    const row = tb.rows[from];
    const hit = pick(Math.random() * 100, row);
    let kind = hit.kind;

    if (kind === "destroy") {
      if (tb.failKind === "초기화") {
        state.level = 0;
        kind = "reset";
      } else {
        state.destroyed = true;
        state.brokenLevel = from;
        kind = "destroy";
      }
    } else if (kind === "up1") {
      state.level = Math.min(tb.maxLevel, from + 1);
    } else if (kind === "up2") {
      state.level = Math.min(tb.maxLevel, from + 2);
    }

    state.stats.attempts += 1;
    state.stats[kind] = (state.stats[kind] || 0) + 1;
    state.stats.best = Math.max(state.stats.best || 0, state.level);

    const result = {
      kind: kind,
      from: from,
      to: state.level,
      rate: hit.rate,
      label: hit.label || null,
      failKind: tb.failKind,
      max: tb.maxLevel,
      row: row
    };
    state.last = result;
    return result;
  }

  function restore(state) {
    if (!state.destroyed) return false;
    state.level = state.brokenLevel;
    state.destroyed = false;
    return true;
  }

  function newItem(state) {
    state.destroyed = false;
    state.brokenLevel = 0;
    state.level = 0;
    return true;
  }

  /* 상단 시뮬레이터 전환 탭 */
  function tabBar(active) {
    const items = [
      { id: "simulator", href: "#/simulator", label: "오버기어드 슬롯", icon: "gauge" },
      { id: "equipment", href: "#/equipment", label: "장비 일반·축복 강화", icon: "shield" }
    ];
    return `<nav class="segmented eq-tabs" aria-label="시뮬레이터 종류">
      ${items
        .map(
          (it) =>
            `<a class="${it.id === active ? "is-active" : ""}" href="${it.href}" ${it.id === active ? 'aria-current="page"' : ""}>${OGG.util.icon(it.icon)}${it.label}</a>`
        )
        .join("")}
    </nav>`;
  }

  OGG.equip = {
    KEY,
    BUDGET,
    types,
    typeInfo,
    modeOf,
    tableFor,
    rowAt,
    stepOdds,
    analysis,
    simulate,
    createState,
    load,
    save,
    attempt,
    restore,
    newItem,
    tabBar,
    reset() {
      const fresh = createState();
      OGG.util.storeSet(KEY, fresh);
      return fresh;
    }
  };
})(window);
