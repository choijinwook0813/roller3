/* R/W(리워크) 재고: 기준 재고 + 기준 이후 입력한 리워크 식별표 − 처리(차감)
   - 기준(재고 맞추기)을 정한 시각 이후에 "입력한" 리워크 식별표만 더함
   - 식별표를 고치거나 지우면 재고도 바로 다시 계산됨 */
(function () {
  'use strict';
  const { Store, esc, fmt, toInt, today, dayLabel } = R3;
  const $ = (id) => document.getElementById(id);

  // 보고 양식 순서·이름 그대로
  const CATS = [
    { id: 'rough', name: '황삭 드레싱 초품', match: (t) => t.process === '황삭' },
    { id: 'mid', name: '중삭 드레싱 초품', match: (t) => t.process === '중삭' },
    { id: 'finish', name: '사상 드레싱 초품', match: (t) => t.process === '사상' },
    { id: 'sf', name: 'S/F R/W 재고', match: (t) => t.process === 'S/F' },
    { id: 'etc', name: '기타 R/W', match: (t) => !['황삭', '중삭', '사상', 'S/F'].includes(t.process), optional: true },
    // 불량 재고: 모든 공정의 불량 식별표를 합산, [폐기 완료]로 0 초기화
    { id: 'scrap', name: '불량 재고', kind: 'defect', match: () => true, scrap: true },
  ];
  // 처음 시작할 때 미리 채워 둘 값 (2026-11-30 기준 보고 수치)
  const START = { rough: 78400, mid: 60900, finish: 102500, sf: 113300, etc: 0, scrap: 57450 };

  const st = () => { Store.db.stock = Store.db.stock || { moves: [], seq: 1 }; return Store.db.stock; };
  const stamp = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

  function calc() {
    const s = st();
    return CATS.map((c) => {
      const sets = s.moves.filter((m) => m.cat === c.id && m.type === 'set').sort((a, b) => b.at - a.at);
      const base = sets[0];
      const baseAt = base ? base.at : 0;
      const tags = Store.db.tags.filter((t) => t.kind === (c.kind || 'rework') && c.match(t) && t.createdAt > baseAt);
      const inQty = tags.reduce((a, t) => a + t.qty, 0);
      const outs = s.moves.filter((m) => m.cat === c.id && m.type === 'out' && m.at > baseAt);
      const outQty = outs.reduce((a, m) => a + m.qty, 0);
      const todayIn = tags.filter((t) => t.date === today()).reduce((a, t) => a + t.qty, 0);
      return { ...c, base: base ? base.qty : 0, baseAt, inQty, inN: tags.length, outQty, todayIn, qty: (base ? base.qty : 0) + inQty - outQty };
    });
  }

  function reportText(rows) {
    const shown = rows.filter((r) => !r.scrap && (!r.optional || r.qty));
    const total = shown.reduce((a, r) => a + r.qty, 0);
    return [`R/W 재고: ${fmt(total)}EA`, ...shown.map((r) => `  -. ${r.name}: ${fmt(r.qty)}EA`)].join('\n');
  }

  function render(el) {
    const s = st();
    if (!s.moves.some((m) => m.type === 'set' && m.cat !== 'scrap')) return renderSetup(el);
    const rows = calc();
    const shown = rows.filter((r) => !r.scrap && (!r.optional || r.qty || r.inQty || r.outQty));
    const scrap = rows.find((r) => r.scrap);
    const scrapStarted = s.moves.some((m) => m.cat === 'scrap' && m.type === 'set');
    const lastScrap = s.moves.filter((m) => m.cat === 'scrap' && m.memo === '폐기 완료').sort((a, b) => b.at - a.at)[0];
    const total = shown.reduce((a, r) => a + r.qty, 0);
    const todayIn = shown.reduce((a, r) => a + r.todayIn, 0);
    el.innerHTML = `
      <div class="stock-hero card">
        <div class="sub">R/W 재고 (현재)</div>
        <div class="stock-total">${fmt(total)}<small>EA</small></div>
        <div class="sub">오늘 입력한 리워크 +${fmt(todayIn)} · 식별표를 저장하면 자동으로 더해집니다</div>
        <button type="button" class="btn big primary" id="k-copy" style="margin-top:10px">보고 양식으로 복사</button>
      </div>
      <div class="stock-list">
        ${shown.map((r) => `
          <div class="card stock-row" data-cat="${r.id}">
            <div class="sr-head"><b>${esc(r.name)}</b><span class="sr-qty">${fmt(r.qty)}<small>EA</small></span></div>
            <div class="sr-calc">기준 ${fmt(r.base)}${r.baseAt ? ` (${stamp(r.baseAt)})` : ''} <span class="plus">+ 입고 ${fmt(r.inQty)}</span> <span class="minus">− 처리 ${fmt(r.outQty)}</span></div>
            <div class="btn-row"><button type="button" class="btn" data-act="out">처리 (차감)</button><button type="button" class="btn" data-act="set">재고 맞추기</button></div>
          </div>`).join('')}
      </div>
      <div class="stock-list" style="margin-top:14px">
        ${scrapStarted ? `
          <div class="card stock-row scrap-row" data-cat="scrap">
            <div class="sr-head"><b>불량 재고</b><span class="sr-qty">${fmt(scrap.qty)}<small>EA</small></span></div>
            <div class="sr-calc">기준 ${fmt(scrap.base)}${scrap.baseAt ? ` (${stamp(scrap.baseAt)})` : ''} <span class="plus">+ 불량 ${fmt(scrap.inQty)}</span> · 오늘 +${fmt(scrap.todayIn)}${lastScrap ? ` · 마지막 폐기 ${stamp(lastScrap.at)}` : ''}</div>
            <div class="btn-row"><button type="button" class="btn danger" data-act="scrap">폐기 완료 (0으로)</button><button type="button" class="btn" data-act="set">재고 맞추기</button></div>
          </div>` : `
          <div class="card stack scrap-row" id="scrap-setup">
            <b>불량 재고 시작하기</b>
            <div class="sub">지금 불량 재고를 넣고 시작하면, 이후 입력하는 불량 식별표(모든 공정)가 자동으로 더해집니다.</div>
            <label class="qtybox"><input inputmode="numeric" pattern="[0-9]*" id="scrap-start-qty" value="${START.scrap}"><em>EA</em></label>
            <button type="button" class="btn big primary" id="scrap-start">불량 재고 시작</button>
          </div>`}
      </div>
      <div class="card" style="margin-top:14px">
        <h3>처리 · 맞추기 · 폐기 기록</h3>
        <div id="k-hist"></div>
      </div>
      <p class="meta">입고 = 기준을 정한 뒤 입력한 리워크 식별표 (황삭·중삭·사상은 공정별 드레싱 초품, S/F는 S/F 리워크 전체). 실제 수량과 다르면 [재고 맞추기]로 실사 수량을 넣으면 그 시점부터 다시 계산합니다.</p>`;

    const hist = [...s.moves].sort((a, b) => b.at - a.at).slice(0, 40);
    $('k-hist').innerHTML = hist.length ? `<div class="taglist">${hist.map((m) => `
      <button type="button" class="tag ${m.type === 'out' ? 'defect' : ''}" data-mid="${m.id}">
        <span class="sh">${m.type === 'out' ? '처리' : m.memo === '폐기 완료' ? '폐기' : '맞춤'}</span>
        <span class="what">${esc(CATS.find((c) => c.id === m.cat).name)}${m.memo ? ` · ${esc(m.memo)}` : ''}<small>${stamp(m.at)}</small></span>
        <span class="q">${m.type === 'out' ? '−' + fmt(m.qty) : m.memo === '폐기 완료' ? '−' + fmt(m.prev || 0) : '=' + fmt(m.qty)}</span>
      </button>`).join('')}</div>` : '<div class="empty">아직 없습니다</div>';

    $('k-copy').addEventListener('click', async () => {
      const ok = await UI.copyText(reportText(rows));
      UI.toast(ok ? '복사했습니다. 카톡·문서에 붙여넣으세요' : '복사가 막혀 있습니다', ok ? '' : 'error');
    });
    const scrapStart = $('scrap-start');
    if (scrapStart) scrapStart.addEventListener('click', () => {
      s.moves.push({ id: s.seq++, cat: 'scrap', type: 'set', qty: toInt($('scrap-start-qty').value) || 0, memo: '시작', at: Date.now(), date: today() });
      Store.save();
      UI.toast('불량 재고를 시작했습니다');
      render(el);
    });
    el.querySelectorAll('.stock-list').forEach((list) => list.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const r = rows.find((x) => x.id === b.closest('.stock-row').dataset.cat);
      if (b.dataset.act === 'scrap') {
        const ok = await UI.sheet('불량 폐기 완료?', `불량 재고 ${fmt(r.qty)}EA를 폐기 완료로 처리하고 0으로 초기화합니다.\n이후 입력하는 불량 식별표부터 다시 더해집니다.`, [{ label: '폐기 완료', value: true, cls: 'danger' }]);
        if (!ok) return;
        s.moves.push({ id: s.seq++, cat: 'scrap', type: 'set', qty: 0, memo: '폐기 완료', prev: r.qty, at: Date.now(), date: today() });
        Store.save();
        UI.buzz(40);
        UI.toast(`불량 ${fmt(r.qty)}EA 폐기 완료 · 0으로 초기화`);
        render(el);
        return;
      }
      const isOut = b.dataset.act === 'out';
      const body = document.createElement('div');
      body.innerHTML = `<div class="sub" style="margin-bottom:8px">현재 ${fmt(r.qty)}EA</div>
        <label class="qtybox"><input inputmode="numeric" pattern="[0-9]*" placeholder="0" id="k-qty"><em>EA</em></label>
        <input class="txt" id="k-memo" placeholder="메모 (선택)" style="margin-top:8px" autocomplete="off">`;
      setTimeout(() => { const i = body.querySelector('#k-qty'); if (i) i.focus(); }, 50);
      const res = await UI.sheet(`${r.name} ${isOut ? '처리 (차감)' : '재고 맞추기 (실사 수량)'}`, body,
        [{ label: isOut ? '차감' : '이 수량으로 맞추기', cls: 'primary', value: (bd) => ({ qty: toInt(bd.querySelector('#k-qty').value), memo: bd.querySelector('#k-memo').value.trim() }) }]);
      if (!res || res.qty == null || (isOut && !res.qty)) return;
      if (isOut && res.qty > r.qty) {
        const go = await UI.sheet('재고보다 많이 차감합니다', `현재 ${fmt(r.qty)}EA인데 ${fmt(res.qty)}EA를 차감하면 마이너스가 됩니다. 그래도 할까요?`, [{ label: '그래도 차감', value: true, cls: 'danger' }]);
        if (!go) return;
      }
      s.moves.push({ id: s.seq++, cat: r.id, type: isOut ? 'out' : 'set', qty: res.qty, memo: res.memo, at: Date.now(), date: today() });
      Store.save();
      UI.buzz(40);
      UI.toast(`${r.name} ${isOut ? `−${fmt(res.qty)}` : `= ${fmt(res.qty)}`}EA`);
      render(el);
    }));
    $('k-hist').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-mid]');
      if (!b) return;
      const m = s.moves.find((x) => x.id === Number(b.dataset.mid));
      const ok = await UI.sheet('이 기록을 삭제할까요?', `${CATS.find((c) => c.id === m.cat).name} · ${m.type === 'out' ? '처리 −' : '맞춤 = '}${fmt(m.qty)}EA · ${stamp(m.at)}`, [{ label: '삭제', value: true, cls: 'danger' }]);
      if (!ok) return;
      s.moves = s.moves.filter((x) => x !== m);
      Store.save();
      render(el);
    });
  }

  // 처음: 현재 재고 입력 (보고 수치로 미리 채움)
  function renderSetup(el) {
    el.innerHTML = `
      <div class="card stack">
        <h3 style="margin:0">재고 시작하기</h3>
        <div class="sub">지금 실제 재고를 넣고 [시작]을 누르면, 이후 입력하는 리워크·불량 식별표가 자동으로 더해집니다. 보내주신 수치로 미리 채워 두었습니다.</div>
        ${CATS.filter((c) => !c.optional && !c.scrap).map((c) => `
          <div><div class="lbl">${esc(c.name)}</div>
          <label class="qtybox"><input inputmode="numeric" pattern="[0-9]*" data-cat="${c.id}" value="${START[c.id]}"><em>EA</em></label></div>`).join('')}
        <div class="stock-total" id="k-sum" style="font-size:24px"></div>
        <div><div class="lbl">불량 재고 (모든 공정 불량 합산)</div>
          <label class="qtybox"><input inputmode="numeric" pattern="[0-9]*" data-scrap value="${START.scrap}"><em>EA</em></label></div>
        <button type="button" class="btn big primary" id="k-start">이 수량으로 시작</button>
      </div>`;
    const sum = () => {
      const t = [...el.querySelectorAll('[data-cat]')].reduce((a, i) => a + (toInt(i.value) || 0), 0);
      $('k-sum').textContent = `R/W 합계 ${fmt(t)}EA`;
    };
    el.addEventListener('input', (e) => { if (e.target.dataset.scrap !== undefined) e.target.value = e.target.value.replace(/[^0-9]/g, ''); if (e.target.dataset.cat) { e.target.value = e.target.value.replace(/[^0-9]/g, ''); sum(); } });
    sum();
    $('k-start').addEventListener('click', () => {
      const s = st();
      const at = Date.now();
      el.querySelectorAll('[data-cat]').forEach((i) => s.moves.push({ id: s.seq++, cat: i.dataset.cat, type: 'set', qty: toInt(i.value) || 0, memo: '시작', at, date: today() }));
      if (!s.moves.some((m) => m.cat === 'scrap' && m.type === 'set')) s.moves.push({ id: s.seq++, cat: 'scrap', type: 'set', qty: toInt(el.querySelector('[data-scrap]').value) || 0, memo: '시작', at, date: today() });
      Store.save();
      UI.toast('재고를 시작했습니다');
      render(el);
    });
  }

  window.Pages = window.Pages || {};
  Pages.stock = { render, calc, reportText };
  void dayLabel;
})();
