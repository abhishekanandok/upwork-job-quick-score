/* Popup: asks the content script on the active Upwork tab for the job info and shows it. */
(() => {
  'use strict';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- client clock ----------
  function clockOffset(timeStr) {
    const m = timeStr && timeStr.match(/(\d{1,2}):(\d{2})\s?([AP]M)/i);
    if (!m) return null;
    let h = +m[1] % 12; if (/pm/i.test(m[3])) h += 12;
    const now = new Date();
    let diff = h * 60 + +m[2] - (now.getHours() * 60 + now.getMinutes());
    if (diff > 720) diff -= 1440;
    if (diff <= -720) diff += 1440;
    return Math.round(diff / 15) * 15; // minutes vs. your local time
  }
  function clientNow(d) {
    // { str, hour, offset: minutes vs. your time }
    const mine = -new Date().getTimezoneOffset();
    if (d.tz) {
      try {
        const now = new Date();
        const str = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: d.tz });
        const parts = new Intl.DateTimeFormat('en-US', { timeZone: d.tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(now);
        const g = (t) => +parts.find((p) => p.type === t).value;
        const asUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'));
        const off = Math.round((asUtc - now.getTime()) / 60000 / 15) * 15;
        return { str, hour: g('hour'), offset: off - mine };
      } catch { /* unknown tz name: fall through */ }
    }
    if (d.utcOffsetMin != null) {
      const t = new Date(Date.now() + d.utcOffsetMin * 60000);
      return { str: t.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }), hour: t.getUTCHours(), offset: d.utcOffsetMin - mine };
    }
    const off = clockOffset(d.clientTime);
    if (off == null) return null;
    const t = new Date(Date.now() + off * 60000);
    return { str: t.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }), hour: t.getHours(), offset: off };
  }

  function clockText(d) {
    const c = clientNow(d);
    if (!c) return null;
    const offset = c.offset, str = c.str;
    const awake = c.hour >= 8 && c.hour < 21;
    const sign = offset >= 0 ? '+' : '−';
    const a = Math.abs(offset);
    const rel = a === 0 ? 'same as you' : `${sign}${Math.floor(a / 60)}h${a % 60 ? String(a % 60).padStart(2, '0') : ''}`;
    return { str, rel, awake };
  }

  // ---------- UI ----------
  const CSS = `
    body{margin:0;width:330px;font:12.5px/1.4 -apple-system,Segoe UI,Roboto,sans-serif;color:#1f2328;background:#fff}
    .ttl{padding:10px 12px 0;font-weight:600;font-size:12px;color:#57606a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .empty{padding:22px 16px;text-align:center;color:#57606a}.empty b{display:block;color:#1f2328;font-size:13.5px;margin-bottom:4px}
    .hd{display:flex;align-items:center;gap:10px;padding:10px 12px}
    .ring{width:44px;height:44px;border-radius:50%;display:grid;place-items:center;font-weight:700;font-size:14px;flex:none}
    .ring span{width:36px;height:36px;border-radius:50%;background:#fff;display:grid;place-items:center}
    .v{font-weight:700;font-size:14px;letter-spacing:.3px}
    .sub{color:#57606a;font-size:11.5px}
    .tg{margin-left:auto;color:#57606a;font-size:16px}
    .bd{border-top:1px solid #eaeef2;padding:8px 12px 12px}
    .g{display:grid;grid-template-columns:auto 1fr;gap:3px 10px}
    .k{color:#57606a;white-space:nowrap}
    .val{text-align:right;font-weight:600;overflow-wrap:anywhere}
    .ok{color:#1a7f37}.no{color:#cf222e}.na{color:#8c959f;font-weight:400}
    .sec{margin:8px 0 3px;font-size:10.5px;text-transform:uppercase;letter-spacing:.6px;color:#8c959f;font-weight:700}
    .chips{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}
    .c{padding:2px 7px;border-radius:999px;font-size:11px;font-weight:600}
    .cg{background:#dafbe1;color:#1a7f37}.cr{background:#ffebe9;color:#cf222e}
    details{margin-top:8px}summary{cursor:pointer;color:#57606a;font-size:11.5px}
    .w{display:flex;justify-content:space-between;color:#57606a;font-size:11.5px}
    .hint{color:#8c959f;font-size:10.5px;margin-top:6px}
    #clk{white-space:nowrap}
  `;

  const yn = (v) => (v == null ? '<span class="na">—</span>' : v ? '<span class="ok">✓ Yes</span>' : '<span class="no">✗ No</span>');
  const val = (v, suffix = '') => (v == null || v === '' ? '<span class="na">—</span>' : esc(v) + suffix);
  const money = (n) => (n == null ? null : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}K` : `$${n}`);

  function render(d, sc) {
    const color = sc.verdict === 'APPLY' ? '#1a7f37' : sc.verdict === 'MAYBE' ? '#bf8700' : '#cf222e';
    const hasClock = !!clockText(d);
    const loc = [d.city, d.country].filter(Boolean).join(', ');
    const row = (k, v) => `<div class="k">${k}</div><div class="val">${v}</div>`;

    document.getElementById('app').innerHTML = `
      <div class="p">
        ${d.jobTitle ? `<div class="ttl" title="${esc(d.jobTitle)}">${esc(d.jobTitle)}</div>` : ''}
        <div class="hd" id="hd">
          <div class="ring" style="background:conic-gradient(${color} ${sc.s * 3.6}deg,#eaeef2 0)"><span style="color:${color}">${sc.s}</span></div>
          <div><div class="v" style="color:${color}">${sc.verdict}</div>
            <div class="sub">${d.proposalsExact != null ? esc(d.proposalsExact) + ' proposals' : d.proposals ? 'Proposals ' + esc(d.proposals) : 'Upwork quick score'}${d.posted ? ' · ' + esc(d.posted) : ''}</div></div>
        </div>
        <div class="bd">
          <div class="chips">${sc.green.map((x) => `<span class="c cg">${esc(x)}</span>`).join('')}${sc.red.map((x) => `<span class="c cr">${esc(x)}</span>`).join('')}</div>
          <div class="sec">Client</div>
          <div class="g">
            ${row('Name (from reviews)', val(d.clientName))}
            ${row('Rating', d.rating != null ? `★ ${d.rating}${d.reviews != null ? ` <span class="na">(${d.reviews})</span>` : ''}` : d.reviews === 0 ? '<span class="na">No reviews</span>' : val(null))}
            ${row('Location', val(loc))}
            ${row('Local time', hasClock ? `<span id="clk"></span>` : val(d.clientTime))}
            ${row('Payment verified', yn(d.paymentVerified))}
            ${row('Phone verified', yn(d.phoneVerified))}
            ${row('Hire rate', d.hireRate != null ? `${d.hireRate}%${d.jobsPosted != null ? ` <span class="na">of ${d.jobsPosted} jobs</span>` : ''}` : val(null))}
            ${row('Total spent', val(money(d.totalSpent)))}
            ${row('Avg rate paid', d.avgRate != null ? `$${d.avgRate}/hr` : val(null))}
            ${row('Member since', val(d.memberSince))}
          </div>
          <div class="sec">This job</div>
          <div class="g">
            ${row('Proposals', d.proposalsExact != null ? `<b>${esc(d.proposalsExact)}</b>${d.proposals ? ` <span class="na">(${esc(d.proposals)})</span>` : ''}` : val(d.proposals))}
            ${d.positions > 1 ? row('Positions', esc(d.positions)) : ''}
            ${row('Interviewing', val(d.interviewing))}
            ${row('Already hired', d.hires == null ? val(null) : d.hires > 0 ? `<span class="no">Yes (${d.hires})</span>` : '<span class="ok">No</span>')}
            ${row('Invites sent', val(d.invitesSent))}
            ${row('Accepted invites', d.acceptedInvites != null ? `${d.acceptedInvites} <span class="na">(${d.unansweredInvites ?? 0} unanswered)</span>` : val(null))}
            ${row('Last viewed', val(d.lastViewed))}
            ${row('Connects', val(d.connects))}
          </div>
          <details><summary>Why this score</summary>
            ${sc.why.map(([l, g, o]) => `<div class="w"><span>${esc(l)}</span><span>${g}/${o}</span></div>`).join('')}
          </details>
          <div class="hint">${d.source === 'api' ? 'Exact numbers from Upwork job data.' : 'From page text (exact data unavailable).'} Accepted invites = sent − unanswered. Name guessed from freelancer reviews.</div>
        </div>
      </div>`;

    const clk = document.getElementById('clk');
    if (clk && hasClock) {
      const tick = () => {
        const c = clockText(d);
        clk.innerHTML = `${esc(c.str)} <span class="na">${esc(c.rel)}</span> ${c.awake ? '<span class="ok">●</span>' : '<span class="na">☾</span>'}`;
        clk.title = c.awake ? 'Client is likely awake (8am–9pm)' : 'Client is likely asleep';
      };
      tick();
      setInterval(tick, 30000);
    }
  }

  function empty(title, text) {
    document.getElementById('app').innerHTML = `<div class="empty"><b>${esc(title)}</b>${esc(text)}</div>`;
  }

  document.head.insertAdjacentHTML('beforeend', `<style>${CSS}</style>`);
  window.__render = render; // for testing

  if (typeof chrome === 'undefined' || !chrome.tabs) return;
  chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
    if (!tab) return empty('No tab', '');
    chrome.tabs.sendMessage(tab.id, { type: 'uqs:get' }, (res) => {
      if (chrome.runtime.lastError) return empty('Open an Upwork job', 'Go to a job on upwork.com (full page or side panel). If you just installed the extension, reload the Upwork tab.');
      if (!res || !res.ok) return empty('No job open', 'Open a job’s details on Upwork, then click the icon again.');
      render(res.d, res.sc);
    });
  });
})();
