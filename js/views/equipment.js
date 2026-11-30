/* ==========================================================================
   views/equipment.js — 장비 일반·축복 강화 시뮬레이터
   --------------------------------------------------------------------------
   넥슨 공식 확률표(장비 일반 강화 8000 · 장비 축복 강화 7998)로
   한 단계씩 직접 돌려 보고, 1,000회 통계와 계산값을 함께 봅니다.
   재료 소모량·파괴 이후 처리는 공식 미공개라 숫자를 만들지 않습니다.
   ========================================================================== */
(function (window) {
  "use strict";

  const OGG = (window.OGG = window.OGG || {});
  const U = OGG.util;

  let state = null;

  function stamp() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
  }

  function pushLog(s, kind, text) {
    s.log.unshift({ t: stamp(), kind: kind, text: text });
    s.log = s.log.slice(0, 60);
  }

  function ensureState() {
    if (!state) {
      state = OGG.equip.load();
      if (!state.log.length) {
        pushLog(state, "sys", "장비 강화 시뮬레이터 준비 · 확률은 넥슨 공식 확률표 그대로");
        OGG.equip.save(state);
      }
    }
    return state;
  }

  /* ------------------------------------------------------------ formatting */
  function pctLabel(p) {
    const v = p * 100;
    if (!(v > 0)) return "0%";
    if (v >= 10) return `${v.toFixed(1)}%`;
    if (v >= 0.1) return `${v.toFixed(2)}%`;
    if (v >= 0.001) return `${v.toFixed(4)}%`;
    return `${v.toFixed(6)}%`;
  }

  function oneIn(p) {
    if (!(p > 0)) return "불가능";
    if (p >= 1) return "1회";
    const n = 1 / p;
    if (n >= 1e8) return `${(n / 1e8).toFixed(1)}억 회`;
    if (n >= 1e4) {
      const man = n / 1e4;
      return `${man >= 100 ? U.num(Math.round(man)) : man.toFixed(1)}만 회`;
    }
    return `${U.num(Math.round(n))}회`;
  }

  function modeLabel(mode) {
    return mode === "blessing" ? "축복 강화" : "일반 강화";
  }

  function failWord(state) {
    return OGG.equip.tableFor(state.type, state.mode).failKind;
  }

  /* --------------------------------------------------------------- control */
  function typeOptions(s) {
    const groups = [];
    OGG.equip.types().forEach((t) => {
      let g = groups.find((x) => x.name === t.group);
      if (!g) {
        g = { name: t.group, items: [] };
        groups.push(g);
      }
      g.items.push(t);
    });
    return groups
      .map(
        (g) =>
          `<optgroup label="${U.esc(g.name)}">${g.items
            .map((t) => `<option value="${t.id}" ${t.id === s.type ? "selected" : ""}>${U.esc(t.name)}</option>`)
            .join("")}</optgroup>`
      )
      .join("");
  }

  function levelOptions(s, max, active, min) {
    let html = "";
    for (let i = min; i <= max; i += 1) {
      html += `<option value="${i}" ${i === active ? "selected" : ""}>+${i}${i === max ? " (최대)" : ""}</option>`;
    }
    return html;
  }

  function oddsChips(s) {
    const row = OGG.equip.rowAt(s.type, s.mode, s.level);
    if (!row) return `<span class="tiny dim">표에 없는 단계입니다.</span>`;
    return row.outcomes
      .map((o) => {
        if (o.kind === "destroy") {
          return `<span class="odds-chip is-low"><b>${o.label || "파괴"}</b><small>${o.rate}%</small></span>`;
        }
        if (o.kind === "hold") {
          return `<span class="odds-chip is-mid"><b>유지</b><small>${o.rate}%</small></span>`;
        }
        return `<span class="odds-chip is-big"><b>${o.kind === "up2" ? "+2 강화" : "+1 강화"}</b><small>${o.rate}%</small></span>`;
      })
      .join("");
  }

  function oddsBar(s) {
    const row = OGG.equip.rowAt(s.type, s.mode, s.level);
    if (!row) return "";
    return `<div class="eq-oddsbar" aria-hidden="true">
      ${row.outcomes
        .map((o) => {
          const cls = o.kind === "destroy" ? "is-fail" : o.kind === "hold" ? "is-hold" : "is-up";
          return `<i class="${cls}" style="width:${o.rate}%" title="${o.rate}%"></i>`;
        })
        .join("")}
    </div>`;
  }

  function resultLine(s) {
    const r = s.last;
    if (!r) return `<p class="tiny dim" style="margin:0">${U.icon("info")} 아래 버튼으로 한 단계씩 돌려 볼 수 있습니다.</p>`;
    if (r.kind === "up1" || r.kind === "up2") {
      return `<div class="eq-result is-ok">${U.icon("check")}<b>${r.kind === "up2" ? "＋2 강화" : "＋1 강화"}</b><span>+${r.from} → +${r.to} · 확률 ${r.rate}%</span></div>`;
    }
    if (r.kind === "hold") {
      return `<div class="eq-result is-hold">${U.icon("refresh")}<b>유지</b><span>+${r.from} 그대로 · 확률 ${r.rate}%</span></div>`;
    }
    if (r.kind === "reset") {
      return `<div class="eq-result is-fail">${U.icon("alert")}<b>초기화</b><span>+${r.from} → +0 · 확률 ${r.rate}%</span></div>`;
    }
    if (r.kind === "destroy") {
      return `<div class="eq-result is-fail">${U.icon("alert")}<b>파괴</b><span>+${r.from}에서 파괴 · 확률 ${r.rate}%</span></div>`;
    }
    if (r.kind === "max") {
      return `<div class="eq-result is-hold">${U.icon("lock")}<b>최대 단계</b><span>+${r.max}이 상한입니다</span></div>`;
    }
    return "";
  }

  function destroyBanner(s) {
    if (!s.destroyed) return "";
    return `<div class="eq-banner">
      <div class="eq-banner-head">${U.icon("alert")}장비가 파괴되었습니다 · +${s.brokenLevel} 단계</div>
      <p class="tiny" style="line-height:1.7;margin:0">
        공식 확률 공개 글에는 파괴된 장비가 어떻게 되는지(소멸·복구·잔여물) 적혀 있지 않습니다.
        이어서 해 보려면 아래에서 고르세요. 두 선택 모두 시뮬레이터용이며 공식 규칙이 아닙니다.
      </p>
      <div class="row-wrap" style="gap:8px">
        <button class="btn btn-sm btn-cyan" type="button" data-act="restore">${U.icon("shield")}직전 단계(+${s.brokenLevel})로 복구</button>
        <button class="btn btn-sm" type="button" data-act="newitem">${U.icon("plus")}새 장비 +0으로 시작</button>
      </div>
    </div>`;
  }

  function controlCard(s) {
    const t = OGG.equip.typeInfo(s.type);
    const tb = OGG.equip.tableFor(s.type, s.mode);
    const max = tb.maxLevel;
    const atMax = s.level >= max;
    const canBless = t.hasBlessing;

    return `
      <div class="card-head">
        <h3>${U.icon("anvil")}강화 설정</h3>
        <span class="tiny dim">확률은 공식 표 그대로 · 재료 소모량은 미공개</span>
      </div>
      <div class="card-body stack-sm">
        <div class="eq-form">
          <label class="eq-field">
            <span>장비 종류</span>
            <select class="select" id="eqType" aria-label="장비 종류">${typeOptions(s)}</select>
          </label>
          <div class="eq-field">
            <span>강화 방식</span>
            <div class="segmented" role="group" aria-label="강화 방식">
              <button type="button" data-mode="general" class="${tb.mode === "general" ? "is-active" : ""}" ${tb.mode === "general" ? 'aria-pressed="true"' : 'aria-pressed="false"'}>일반</button>
              <button type="button" data-mode="blessing" class="${tb.mode === "blessing" ? "is-active" : ""}" ${canBless ? "" : "disabled"} ${tb.mode === "blessing" ? 'aria-pressed="true"' : 'aria-pressed="false"'}>축복</button>
            </div>
          </div>
        </div>
        ${canBless ? "" : `<p class="tiny dim" style="margin:0">${U.icon("info")} ${U.esc(t.name)}은(는) 공식 확률표에 축복 강화 표가 없어 일반 강화만 돌릴 수 있습니다.</p>`}

        <div class="eq-form">
          <label class="eq-field">
            <span>현재 단계</span>
            <select class="select" id="eqFrom" aria-label="현재 단계">${levelOptions(s, max, s.level, 0)}</select>
          </label>
          <label class="eq-field">
            <span>목표 단계</span>
            <select class="select" id="eqTo" aria-label="목표 단계">${levelOptions(s, max, s.target, 1)}</select>
          </label>
        </div>

        <div class="eq-level">
          <span class="big">+${s.level}</span>
          <span class="of">/ 최대 +${max} · ${U.esc(tb.failKind)} 처리</span>
          <span class="eq-goal">목표 <b>+${s.target}</b></span>
        </div>

        <div class="odds-box">
          <div class="odds-head">
            <span>+${s.level} → +${Math.min(max, s.level + 1)} 확률 ${U.confBadge("official")}</span>
            <span class="tiny dim mono">${U.esc(t.name)} · ${modeLabel(tb.mode)}</span>
          </div>
          <div class="odds-row">${oddsChips(s)}</div>
          ${oddsBar(s)}
        </div>

        ${destroyBanner(s)}
        ${resultLine(s)}

        <div class="sc-actions">
          <button class="btn btn-primary" type="button" data-act="one" ${s.destroyed || atMax ? "disabled" : ""}>${U.icon("hammer")}1회 강화</button>
          <button class="btn" type="button" data-act="ten" ${s.destroyed || atMax ? "disabled" : ""}>${U.icon("refresh")}10회</button>
          <button class="btn" type="button" data-act="goal" ${s.destroyed || atMax ? "disabled" : ""}>${U.icon("gauge")}목표(+${s.target})까지</button>
          <button class="btn btn-ghost" type="button" data-act="reset">${U.icon("refresh")}처음부터</button>
        </div>
        <p class="tiny dim" style="margin:0;line-height:1.7">
          ${U.icon("info")} ${U.esc(tb.mode === "blessing" ? "축복 강화는 한 번에 +1 또는 +2가 오르고, +6부터는 유지·파괴가 섞입니다." : "일반 강화는 실패하면 " + tb.failKind + "입니다" + (tb.failKind === "초기화" ? "(장비는 남고 수치만 +0)." : "되고, 실패 뒤 장비 처리는 공식 글에 없습니다."))}
        </p>
      </div>`;
  }

  /* ---------------------------------------------------------- 계산값 (정확) */
  function calcCard(s) {
    const tb = OGG.equip.tableFor(s.type, s.mode);
    const a = OGG.equip.analysis(s.type, tb.mode, s.level, s.target);
    const t = OGG.equip.typeInfo(s.type);

    return `
      <div class="card">
        <div class="card-head">
          <h3>${U.icon("chip")}계산값 · 확률로 바로 나오는 숫자</h3>
          ${U.confBadge("official")}
        </div>
        <div class="card-body stack-sm">
          <p class="tiny dim" style="margin:0">+${a.start} → +${a.target} · ${U.esc(t.name)} · ${modeLabel(tb.mode)}</p>
          <div class="sim-summary">
            <div class="meta-box">
              <span class="mk">파괴 없이 닿을 확률</span>
              <span class="mv ${a.success >= 0.5 ? "is-safe" : "is-risk"}">${pctLabel(a.success)}</span>
            </div>
            <div class="meta-box">
              <span class="mk">한 장비로는</span>
              <span class="mv">${oneIn(a.success)}</span>
            </div>
            <div class="meta-box">
              <span class="mk">세션 평균 시도</span>
              <span class="mv">${U.num(Math.round(a.meanSession))}회</span>
            </div>
            <div class="meta-box">
              <span class="mk">1회 기대 상승</span>
              <span class="mv">${a.advance.toFixed(2)}단계</span>
            </div>
          </div>
          <div class="eq-restart">
            <span class="mk">${U.icon("refresh")}파괴되면 +0 새 장비로 계속할 때</span>
            <span class="mv">${a.restartMean ? `${U.num(Math.round(a.restartMean))}회` : "계산 불가"}</span>
            <span class="tiny dim">번 시도해야 평균 한 번 +${a.target}에 닿습니다. ${tb.failKind === "초기화" ? "곡괭이는 실패가 초기화라 장비는 남습니다." : "파괴되면 장비를 새로 구해야 하므로, 새 장비 값은 여기에 들어가지 않습니다."}</span>
          </div>
          <p class="tiny dim" style="margin:0;line-height:1.7">
            ${U.icon("info")} 공식 확률만으로 계산한 값입니다. 단계별 재료 소모량이 공개되면 시도 횟수에 곱해 비용을 낼 수 있습니다.
          </p>
        </div>
      </div>`;
  }

  /* ------------------------------------------------------- 통계 시뮬레이션 */
  function staleKey(s) {
    return `${s.type}|${OGG.equip.tableFor(s.type, s.mode).mode}|${s.level}|${s.target}`;
  }

  function simCard(s) {
    const tb = OGG.equip.tableFor(s.type, s.mode);
    const sim = s.sim;
    const fresh = sim && sim.key === staleKey(s);
    const head = `
      <div class="card-head">
        <h3>${U.icon("gauge")}통계 시뮬레이션 · 한 장비 기준</h3>
        <span class="tiny dim">+${s.level} → +${s.target}</span>
      </div>`;
    const buttons = `
      <div class="row-wrap" style="gap:8px">
        <button class="btn btn-primary btn-sm" type="button" data-runs="1000">${U.icon("refresh")}${U.num(1000)}회 돌리기</button>
        <button class="btn btn-sm" type="button" data-runs="10000">${U.icon("refresh")}${U.num(10000)}회</button>
      </div>`;

    if (!fresh) {
      return `${head}
        <div class="card-body stack-sm">
          ${buttons}
          <div class="empty" style="padding:22px">
            ${U.icon("gauge")}
            <b>아직 돌리지 않았습니다</b>
            <span>${sim ? "설정이 바뀌어 이전 결과를 지웠습니다. 다시 돌려 주세요." : "버튼을 누르면 한 장비를 목표까지 밀어 보는 시도를 수천 번 반복합니다."}</span>
          </div>
          <p class="tiny dim" style="margin:0;line-height:1.7">
            ${U.icon("info")} ${U.esc(tb.failKind)}되면 그 세션은 끝납니다(곡괭이는 +0에서 다시). 시도 ${U.num(OGG.equip.BUDGET)}회를 넘기면 미도달로 셉니다.
          </p>
        </div>`;
    }

    const succRate = sim.success / sim.runs;
    const dist = sim.dist;
    const maxCount = Math.max.apply(null, dist.map((d) => d.count).concat([1]));

    return `${head}
      <div class="card-body stack-sm">
        ${buttons}
        <p class="tiny dim" style="margin:0">${U.num(sim.runs)}회 중 ${U.num(sim.success)}회가 +${sim.target} 도달 · ${U.esc(tb.failKind)} ${U.num(sim.destroy)}회${sim.reset ? ` · 초기화 ${U.num(sim.reset)}회` : ""}${sim.capped ? ` · 한도 초과 ${U.num(sim.capped)}회` : ""}</p>
        <div class="sim-summary">
          <div class="meta-box">
            <span class="mk">목표 도달</span>
            <span class="mv ${succRate >= 0.5 ? "is-safe" : "is-risk"}">${pctLabel(succRate)}</span>
          </div>
          <div class="meta-box">
            <span class="mk">${U.esc(tb.failKind)}</span>
            <span class="mv">${pctLabel(sim.destroy / sim.runs)}</span>
          </div>
          <div class="meta-box">
            <span class="mk">평균 시도</span>
            <span class="mv">${U.num(Math.round(sim.meanAttempts))}회</span>
          </div>
          <div class="meta-box">
            <span class="mk">가운데(중앙값)</span>
            <span class="mv">${U.num(sim.p50)}회</span>
          </div>
          <div class="meta-box">
            <span class="mk">운 나쁜 편(상위 10%)</span>
            <span class="mv">${U.num(sim.p90)}회</span>
          </div>
          <div class="meta-box">
            <span class="mk">평균 종료 단계</span>
            <span class="mv">+${sim.meanFinal.toFixed(1)}</span>
          </div>
        </div>

        <div class="eq-dist">
          <span class="tiny dim">세션이 끝난 단계</span>
          ${dist
            .map(
              (d) => `<div class="eq-dist-row">
                <span class="dl">+${d.level}</span>
                <span class="db"><i style="width:${Math.round((d.count / maxCount) * 100)}%"></i></span>
                <span class="dc mono">${U.num(d.count)}</span>
              </div>`
            )
            .join("")}
        </div>
        <p class="tiny dim" style="margin:0;line-height:1.7">
          ${U.icon("info")} 표본 ${U.num(sim.runs)}회라 결과가 조금씩 달라집니다. 같은 조건을 반복하면 평균은 계산값에 가까워집니다.
        </p>
      </div>`;
  }

  /* ----------------------------------------------------------- 공식 확률표 */
  function tableCard(s) {
    const t = OGG.equip.typeInfo(s.type);
    const tb = OGG.equip.tableFor(s.type, s.mode);
    const src = OGG.data.equipEnhance.sources[tb.mode];

    const head =
      tb.mode === "blessing"
        ? `<tr><th>단계</th><th>+1</th><th>+2</th><th>유지</th><th>${U.esc(tb.failKind)}</th><th>1회 기대 상승</th></tr>`
        : `<tr><th>단계</th><th>성공</th><th>${U.esc(tb.failKind)}</th><th>1회 기대 상승</th></tr>`;

    const rate = (row, kind) => {
      const o = row && row.outcomes.find((x) => x.kind === kind);
      return o ? `${o.rate}%` : "—";
    };
    const adv = (row) => {
      let p1 = 0;
      let p2 = 0;
      row.outcomes.forEach((o) => {
        if (o.kind === "up1") p1 = o.rate;
        if (o.kind === "up2") p2 = o.rate;
      });
      return (p1 / 100 + (p2 / 100) * 2).toFixed(2);
    };

    const body = tb.rows
      .map((row) => {
        const active = row.level === s.level + 1;
        const cells =
          tb.mode === "blessing"
            ? `<td>${rate(row, "up1")}</td><td>${rate(row, "up2")}</td><td>${rate(row, "hold")}</td><td>${rate(row, "destroy")}</td>`
            : `<td>${rate(row, "up1")}</td><td>${rate(row, "destroy")}</td>`;
        return `<tr class="${active ? "is-active" : ""}"><td>+${row.level}</td>${cells}<td class="mono">${adv(row)}</td></tr>`;
      })
      .join("");

    const compare = OGG.equip
      .types()
      .map((ty) => {
        let generalP = OGG.equip.analysis(ty.id, "general", 0, ty.maxLevel);
        let blessP = ty.hasBlessing ? OGG.equip.analysis(ty.id, "blessing", 0, ty.maxLevel) : null;
        return { ty: ty, generalP: generalP, blessP: blessP };
      })
      .map(
        (r) =>
          `<tr><td>${U.esc(r.ty.name)}</td><td class="mono">+${r.ty.maxLevel}</td><td class="mono">${pctLabel(r.generalP.success)}</td><td class="mono">${r.blessP ? pctLabel(r.blessP.success) : "—"}</td><td>${U.esc(r.ty.failKind)}</td></tr>`
      )
      .join("");

    return `
      <div class="card">
        <div class="card-head">
          <h3>${U.icon("scroll")}공식 확률표 · ${U.esc(t.name)} · ${modeLabel(tb.mode)}</h3>
          ${U.confBadge("official")}
        </div>
        <div class="card-body stack-sm">
          <p class="tiny" style="color:var(--text-2);line-height:1.7;margin:0">
            넥슨 확률형 아이템 공개 페이지의 <b>${U.esc(src.label)}</b> 표를 그대로 옮겼습니다.
            <a href="${src.url}" target="_blank" rel="noopener noreferrer" style="color:var(--gold);font-weight:700;white-space:nowrap;display:inline-flex;align-items:center;gap:3px;vertical-align:-1px">원문 보기 ${U.icon("external")}</a>
            <span class="tiny dim" style="white-space:nowrap">(2026.11.30 확인)</span>
          </p>
          <div class="table-wrap">
            <table class="cmp exp-table">
              <thead>${head}</thead>
              <tbody>${body}</tbody>
            </table>
          </div>
          <details class="exp-levels">
            <summary>${U.icon("chevron-down")} 장비 종류별 +0 → 최대, 파괴 없이 도달할 확률</summary>
            <div class="table-wrap">
              <table class="cmp exp-table">
                <thead><tr><th>종류</th><th>최대</th><th>일반 강화</th><th>축복 강화</th><th>실패 시</th></tr></thead>
                <tbody>${compare}</tbody>
              </table>
            </div>
          </details>
          <p class="tiny dim" style="margin:0;line-height:1.7">
            ${U.icon("info")} 강화석·골드 소모량은 공식 미공개라 비용을 계산하지 않고 <b>시도 횟수</b>만 셉니다.
            파괴된 장비의 이후 처리도 공식 글에 없어, 복구·새 장비 선택은 시뮬레이터용입니다.
          </p>
        </div>
      </div>`;
  }

  /* ------------------------------------------------------------------ log */
  function logPanel(s) {
    const rows = s.log.length
      ? s.log
          .map((l) => `<div class="log-line is-${l.kind}"><span class="lt">${l.t}</span><span class="lx">${l.text}</span></div>`)
          .join("")
      : `<div class="log-empty">아직 기록이 없습니다. 강화를 눌러 보세요.</div>`;
    return `
      <div class="log-panel">
        <div class="log-head">
          <span>Enhance Log</span>
          <span>${U.num(s.stats.attempts)} attempts</span>
        </div>
        <div class="log-body" id="eqLogBody">${rows}</div>
      </div>`;
  }

  /* --------------------------------------------------------------- render */
  function render(data) {
    const s = ensureState();
    state = s;

    return `
    <div class="stack" style="gap:20px">
      <section class="section">
        <div class="section-head">
          <div class="titles">
            <span class="eyebrow">Equipment Enhancement</span>
            <h2 class="section-title">장비 일반·축복 강화 시뮬레이터</h2>
            <p class="section-desc">
              넥슨 공식 확률표대로 장비 강화를 한 단계씩 돌려 보고, 목표 단계까지 <b>파괴 없이 닿을 확률</b>과
              <b>몇 번 시도해야 하는지</b>를 확인합니다. 진행 상태는 이 브라우저에 저장됩니다.
            </p>
          </div>
          <div class="row-wrap" style="gap:8px">
            <button class="btn btn-ghost btn-sm" type="button" data-act="reset">${U.icon("refresh")}초기화</button>
          </div>
        </div>

        <div class="eq-tabs-row">${OGG.equip.tabBar("equipment")}</div>

        <div class="notice notice-info">
          ${U.icon("check")}
          <span>
            <b>공식 확률 그대로 · </b>일반 강화는 실패하면 <b>파괴</b>(곡괭이는 <b>+0 초기화</b>)이고,
            축복 강화는 한 번에 <b>+1 또는 +2</b>가 오르며 +6부터는 <b>유지·파괴</b>가 섞입니다.
            확률은 넥슨 확률형 아이템 공개표
            <a href="${OGG.data.equipEnhance.sources.general.url}" target="_blank" rel="noopener noreferrer" style="color:var(--cyan);font-weight:700">장비 일반 강화</a> ·
            <a href="${OGG.data.equipEnhance.sources.blessing.url}" target="_blank" rel="noopener noreferrer" style="color:var(--cyan);font-weight:700">장비 축복 강화</a>와 같은 값입니다.
          </span>
        </div>
        <div class="notice">
          ${U.icon("alert")}
          <span>
            <b>미공개 값 안내 · </b>${U.esc(OGG.data.equipEnhance.materialNote)}
          </span>
        </div>

        <div class="row-wrap" style="gap:10px;justify-content:space-between">
          <div class="row" style="gap:8px">
            <span class="icon-tile is-sm is-cyan">${U.icon("shield")}</span>
            <span>
              <span class="tiny dim" style="display:block">지금 설정</span>
              <b style="font-size:14px">${U.esc(OGG.equip.typeInfo(s.type).name)} · ${modeLabel(OGG.equip.tableFor(s.type, s.mode).mode)} · +${s.level} → +${s.target}</b>
            </span>
          </div>
          <span class="tiny dim">공식 표 기준 · 단계별 재료 소모량은 공개되지 않아 시도 횟수만 셉니다</span>
        </div>
      </section>

      <div class="sim-shell">
        <div class="sim-main">
          <div class="card" id="eqControlWrap">${controlCard(s)}</div>
          <div class="card" id="eqSimWrap">${simCard(s)}</div>
          <div class="card" id="eqTableWrap">${tableCard(s)}</div>
        </div>

        <div class="sim-side">
          <div id="eqCalcWrap">${calcCard(s)}</div>
          <section class="widget">
            <div class="widget-head"><span class="wh-l">${U.icon("book")} 읽는 법</span></div>
            <div class="widget-body stack-sm">
              <p class="tiny" style="color:var(--text-2);line-height:1.7"><b style="color:var(--gold)">+N</b> — +N-1 에서 +N 으로 올리는 시도입니다. 표의 단계는 목표 단계 기준입니다.</p>
              <p class="tiny" style="color:var(--text-2);line-height:1.7"><b style="color:var(--green)">파괴 없이 닿을 확률</b> — 장비 한 개를 버티게 두고 목표까지 한 번에 올라갈 확률입니다. 단계마다 곱해집니다.</p>
              <p class="tiny" style="color:var(--text-2);line-height:1.7"><b style="color:var(--cyan)">통계 시뮬레이션</b> — 같은 조건으로 수천 번 돌려 목표 도달 비율과 평균 시도 횟수를 봅니다.</p>
              <p class="tiny" style="color:var(--text-2);line-height:1.7"><b style="color:var(--red)">미공개</b> — 강화석·골드 소모량과 파괴된 장비의 처리는 공식 글에 없어 계산하지 않습니다.</p>
              <a class="btn btn-ghost btn-sm btn-block" href="#/simulator">${U.icon("gauge")}오버기어드 슬롯 강화 보기</a>
            </div>
          </section>
        </div>

        <div class="sim-extra">
          <div id="eqLogWrap">${logPanel(s)}</div>
        </div>
      </div>
    </div>`;
  }

  /* -------------------------------------------------------------- refresh */
  function refresh(root, parts) {
    const s = state;
    const set = (sel, html) => {
      const el = root.querySelector(sel);
      if (el) el.innerHTML = html;
    };
    const want = parts || ["control", "calc", "sim", "table", "log"];
    if (want.includes("control")) set("#eqControlWrap", controlCard(s));
    if (want.includes("calc")) set("#eqCalcWrap", calcCard(s));
    if (want.includes("sim")) set("#eqSimWrap", simCard(s));
    if (want.includes("table")) set("#eqTableWrap", tableCard(s));
    if (want.includes("log")) set("#eqLogWrap", logPanel(s));
    OGG.equip.save(s);
  }

  /* -------------------------------------------------------------- actions */
  function logResult(s, name, r) {
    const label = `${name} ${modeLabel(OGG.equip.tableFor(s.type, s.mode).mode)}`;
    if (r.kind === "up1" || r.kind === "up2") {
      pushLog(s, "lv", `[${label}] ${r.kind === "up2" ? "＋2" : "＋1"} (${r.rate}%) · +${r.from} → +${r.to}`);
    } else if (r.kind === "hold") {
      pushLog(s, "info", `[${label}] 유지 (${r.rate}%) · +${r.from}`);
    } else if (r.kind === "reset") {
      pushLog(s, "fail", `[${label}] 초기화 (${r.rate}%) · +${r.from} → +0`);
    } else if (r.kind === "destroy") {
      pushLog(s, "fail", `[${label}] 파괴 (${r.rate}%) · +${r.from}에서 장비 파괴`);
    }
  }

  function doAttempts(root, times) {
    const s = state;
    const name = OGG.equip.typeInfo(s.type).name;
    let done = 0;
    let end = null;
    for (let i = 0; i < times; i += 1) {
      const r = OGG.equip.attempt(s);
      if (r.kind === "dead" || r.kind === "max") {
        end = r.kind;
        break;
      }
      done += 1;
      logResult(s, name, r);
      if (r.kind === "destroy" || r.kind === "reset") break;
    }
    refresh(root);

    if (end === "max") U.toast(`+${OGG.equip.typeInfo(s.type).maxLevel}이 최대 단계입니다`, "lock");
    else if (s.destroyed) U.toast(`파괴되었습니다 · +${s.brokenLevel} → 이어서 할 방법을 골라 주세요`, "alert");
    else if (s.last && s.last.kind === "reset") U.toast("초기화되었습니다 · +0부터 다시", "refresh");
    else if (done > 1) U.toast(`${done}회 시도 · 현재 +${s.level}`, "hammer");
  }

  function doGoal(root) {
    const s = state;
    const name = OGG.equip.typeInfo(s.type).name;
    let done = 0;
    const limit = 2000;
    let reached = false;
    while (done < limit) {
      if (s.level >= s.target) {
        reached = true;
        break;
      }
      const r = OGG.equip.attempt(s);
      if (r.kind === "dead" || r.kind === "max") break;
      done += 1;
      logResult(s, name, r);
      if (r.kind === "destroy") break;
    }
    if (s.level >= s.target) reached = true;
    refresh(root);

    if (reached && !s.destroyed) U.toast(`목표 +${s.target} 도달 · ${done}회 시도`, "spark");
    else if (s.destroyed) U.toast(`목표 전에 파괴 · +${s.brokenLevel}`, "alert");
    else if (done >= limit) U.toast(`${U.num(limit)}회 시도해도 목표에 닿지 못했습니다`, "info");
    else U.toast(`+${s.level}에서 멈췄습니다`, "info");
  }

  function runSim(root, runs) {
    const s = state;
    const tb = OGG.equip.tableFor(s.type, s.mode);
    const result = OGG.equip.simulate(s.type, tb.mode, s.level, s.target, runs);
    result.key = staleKey(s);
    result.from = s.level;
    s.sim = result;
    s.runs = runs;
    pushLog(state, "sys", `통계 시뮬레이션 ${U.num(runs)}회 · +${s.level} → +${s.target} · 도달 ${U.num(result.success)}회`);
    refresh(root, ["sim", "log"]);
    U.toast(`${U.num(runs)}회 시뮬레이션 · 목표 도달 ${pctLabel(result.success / runs)}`, "gauge");
  }

  /* ---------------------------------------------------------------- mount */
  function mount(root) {
    U.on(root, "click", "[data-mode]", function (event, el) {
      const mode = el.getAttribute("data-mode");
      if (el.hasAttribute("disabled")) return;
      state.mode = OGG.equip.modeOf(state.type, mode);
      state.destroyed = false;
      state.sim = null;
      if (state.target > OGG.equip.typeInfo(state.type).maxLevel) state.target = OGG.equip.typeInfo(state.type).maxLevel;
      pushLog(state, "sys", `강화 방식 → ${modeLabel(state.mode)} (${OGG.equip.typeInfo(state.type).name})`);
      refresh(root);
    });

    U.on(root, "change", "#eqType", function (event, el) {
      const s = state;
      s.type = el.value;
      s.mode = OGG.equip.modeOf(s.type, s.mode);
      const max = OGG.equip.typeInfo(s.type).maxLevel;
      s.level = Math.min(s.level, max);
      s.target = Math.min(Math.max(s.target, s.level + 1), max);
      s.destroyed = false;
      s.sim = null;
      pushLog(s, "sys", `장비 종류 → ${OGG.equip.typeInfo(s.type).name} (${modeLabel(s.mode)})`);
      refresh(root);
    });

    U.on(root, "change", "#eqFrom", function (event, el) {
      const s = state;
      s.level = Number(el.value) || 0;
      const max = OGG.equip.typeInfo(s.type).maxLevel;
      if (s.target <= s.level) s.target = Math.min(max, s.level + 1);
      s.destroyed = false;
      s.sim = null;
      refresh(root);
    });

    U.on(root, "change", "#eqTo", function (event, el) {
      const s = state;
      s.target = Number(el.value) || 1;
      s.sim = null;
      refresh(root);
    });

    U.on(root, "click", "[data-act]", function (event, el) {
      const act = el.getAttribute("data-act");
      const s = state;
      if (act === "one") doAttempts(root, 1);
      else if (act === "ten") doAttempts(root, 10);
      else if (act === "goal") doGoal(root);
      else if (act === "restore") {
        const level = s.brokenLevel;
        OGG.equip.restore(s);
        pushLog(s, "info", `파괴된 장비를 +${level} 단계로 복구 (시뮬레이터용 선택 · 공식 규칙 아님)`);
        refresh(root);
        U.toast(`+${level} 단계로 복구했습니다`, "shield");
      } else if (act === "newitem") {
        OGG.equip.newItem(s);
        pushLog(s, "info", "새 장비 +0으로 시작");
        refresh(root);
        U.toast("새 장비 +0에서 시작합니다", "plus");
      } else if (act === "reset") {
        if (window.confirm("장비 강화 진행 상태와 기록을 초기화할까요?")) {
          state = OGG.equip.reset();
          pushLog(state, "sys", "장비 강화 시뮬레이터 초기화");
          OGG.equip.save(state);
          refresh(root);
          U.toast("초기화했습니다", "refresh");
        }
      }
    });

    U.on(root, "click", "[data-runs]", function (event, el) {
      runSim(root, Number(el.getAttribute("data-runs")) || 1000);
    });
  }

  OGG.views = OGG.views || {};
  OGG.views.equipment = { render: render, mount: mount };
})(window);
