/* Upwork Job Quick Score — content script
 * Reads the job details page text (not Upwork's CSS classes, which change often),
 * extracts client + activity info and shows a compact score panel.
 */
(() => {
  'use strict';

  let lastKey = '';
  let scanTimer = null;

  // ---------- helpers ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
  };
  const num = (s) => {
    if (s == null) return null;
    const m = String(s).replace(/,/g, '').match(/([\d.]+)\s*([KkMm])?/);
    if (!m) return null;
    let n = parseFloat(m[1]);
    if (/k/i.test(m[2] || '')) n *= 1e3;
    if (/m/i.test(m[2] || '')) n *= 1e6;
    return n;
  };

  // ---------- find job details container ----------
  function findJobRoot() {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (/about the client/i.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP),
    });
    let node;
    while ((node = walker.nextNode())) {
      let el = node.parentElement;
      // skip hidden copies
      if (!el || el.getClientRects().length === 0) continue;
      while (el && el !== document.body) {
        const t = el.innerText || '';
        if (/Activity on this job/i.test(t) || /Proposals\s*:/i.test(t)) return el;
        el = el.parentElement;
      }
    }
    return null;
  }

  // ---------- parsing ----------
  function parse(root) {
    const text = root.innerText || '';
    const lines = text.split('\n').map((s) => s.trim()).filter(Boolean);
    const all = lines.join('\n');
    const d = {};

    // value after "Label:" on the same line or the next line
    const after = (label) => {
      const re = new RegExp('^' + label + '\\s*:', 'i');
      const i = lines.findIndex((l) => re.test(l));
      if (i < 0) return null;
      const rest = lines[i].replace(re, '').trim();
      return rest || lines[i + 1] || null;
    };

    // --- About the client ---
    if (/payment method verified/i.test(all)) d.paymentVerified = true;
    else if (/payment (method )?(not verified|unverified)/i.test(all)) d.paymentVerified = false;
    else d.paymentVerified = null;

    if (/phone number verified/i.test(all)) d.phoneVerified = true;
    else if (/phone number (not verified|unverified)/i.test(all)) d.phoneVerified = false;
    else d.phoneVerified = null;

    let m = all.match(/Rating is ([\d.]+) out of 5/i);
    const r2 = all.match(/([\d.]+)\s+of\s+(\d+)\s+reviews?/i);
    if (m) d.rating = parseFloat(m[1]);
    else if (r2) d.rating = parseFloat(r2[1]);
    d.reviews = r2 ? parseInt(r2[2], 10) : (/no reviews yet/i.test(all) ? 0 : null);

    m = all.match(/(\d+)\s+jobs?\s+posted/i); d.jobsPosted = m ? +m[1] : null;
    m = all.match(/(\d+)%\s*hire rate/i); d.hireRate = m ? +m[1] : null;
    m = all.match(/(\d+)\s+open jobs?/i); d.openJobs = m ? +m[1] : null;
    m = all.match(/\$\s*([\d.,]+\s*[KkMm]?)\+?\s*total spent/i); d.totalSpent = m ? num(m[1]) : (/total spent/i.test(all) ? null : 0);
    m = all.match(/(\d+)\s+hires?\s*,\s*(\d+)\s+active/i); d.clientHires = m ? +m[1] : null; d.clientActive = m ? +m[2] : null;
    m = all.match(/\$\s*([\d.,]+)\s*\/hr\s*avg hourly rate/i); d.avgRate = m ? num(m[1]) : null;
    m = all.match(/Member since\s+(.+)/i); d.memberSince = m ? m[1].trim() : null;

    // location + local time: "Country" then "City 3:15 PM" (or time on its own line)
    const aboutIdx = lines.findIndex((l) => /^about the client/i.test(l));
    const endIdx = lines.findIndex((l, i) => i > aboutIdx && /^member since/i.test(l));
    const timeRe = /(\d{1,2}:\d{2}\s?[AP]M)\s*$/i;
    if (aboutIdx >= 0) {
      for (let i = aboutIdx + 1; i < (endIdx > 0 ? endIdx : lines.length); i++) {
        const tm = lines[i].match(timeRe);
        if (!tm) continue;
        d.clientTime = tm[1].toUpperCase().replace(/(\d)([AP]M)/, '$1 $2');
        let city = lines[i].replace(timeRe, '').trim();
        let countryIdx = i - 1;
        if (!city) { city = lines[i - 1] || ''; countryIdx = i - 2; }
        const country = lines[countryIdx] || '';
        const bad = /review|rating|verified|about the client|of 5/i;
        d.country = bad.test(country) ? null : country;
        d.city = bad.test(city) ? null : city;
        break;
      }
    }

    // --- Activity on this job ---
    d.proposals = after('Proposals');
    d.lastViewed = after('Last viewed by client');
    const hiresV = after('Hires');
    d.hires = hiresV != null ? parseInt(hiresV, 10) : null;
    const interV = after('Interviewing');
    d.interviewing = interV != null ? parseInt(interV, 10) : null;
    const invV = after('Invites sent');
    d.invitesSent = invV != null ? parseInt(invV, 10) : null;
    const unV = after('Unanswered invites');
    d.unansweredInvites = unV != null ? parseInt(unV, 10) : null;
    d.acceptedInvites = d.invitesSent != null ? Math.max(0, d.invitesSent - (d.unansweredInvites || 0)) : null;

    // --- job meta ---
    m = all.match(/Posted\s+(.+?ago|yesterday|last week|last month)/i); d.posted = m ? m[1] : null;
    m = all.match(/(?:Required Connects to submit a proposal|Send a proposal for)\s*:\s*(\d+)/i); d.connects = m ? +m[1] : null;

    d.clientName = guessClientName(lines);
    return d;
  }

  // Client name from freelancer comments in "Client's recent history"
  const STOP = new Set(('the this that great thanks thank you very highly would will job work project he she they client ' +
    'communication again everyone upwork team freelancer pleasure working hope good nice amazing excellent awesome ' +
    'his her them all sir madam mr mrs ms dear hello hi there best regards cheers looking forward future recommend ' +
    'recommended definitely absolutely and for with your our we it is was are be been had has have every always ' +
    'clear quick fast professional patient kind friendly understanding wonderful fantastic perfect easy smooth ' +
    'god guys folks buyer employer boss support help time opportunity chance').split(' '));

  function guessClientName(lines) {
    const start = lines.findIndex((l) => /client'?s recent history/i.test(l));
    if (start < 0) return null;
    let end = lines.findIndex((l, i) => i > start && /other open jobs by this client|similar jobs on upwork|explore similar jobs/i.test(l));
    if (end < 0) end = lines.length;
    const section = lines.slice(start + 1, end);

    // freelancer names shown as "To freelancer: Jane D." — exclude them
    const freelancers = new Set();
    section.forEach((l) => {
      const fm = l.match(/^To freelancer\s*:\s*([A-Za-z]+)/i);
      if (fm) freelancers.add(fm[1].toLowerCase());
    });

    const text = section.filter((l) => !/^To freelancer/i.test(l)).join(' \n ');
    return nameFromText(text, freelancers);
  }

  function nameFromText(text, freelancers) {
    const re = /\b(?:working with|work with|worked with|work for|working for|thanks?,?|thank you,?|hi|hello|dear|recommend(?:ed)?|again,?|loved working with|pleasure working with|pleasure to work with)\s+([A-Z][a-z]{2,15})\b/gi;
    const re2 = /\b([A-Z][a-z]{2,15})\s+(?:is|was)\s+(?:a|an|very|super|truly|really|extremely|great|amazing|awesome|fantastic|wonderful|excellent)\b/gi;
    const counts = {};
    let m;
    for (const r of [re, re2]) {
      while ((m = r.exec(text))) {
        const n = m[1];
        if (!/^[A-Z][a-z]+$/.test(n)) continue;
        if (STOP.has(n.toLowerCase()) || freelancers.has(n.toLowerCase())) continue;
        counts[n] = (counts[n] || 0) + 1;
      }
    }
    const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    if (!ranked.length) return null;
    return ranked.slice(0, 2).map(([n, c]) => (c > 1 ? `${n} (×${c})` : n)).join(', ');
  }

  // ---------- Upwork's own job data (__NUXT_DATA__) ----------
  // Every job page embeds its full job + client record as Nuxt 3 "devalue" JSON.
  // It has exact numbers the UI rounds off (e.g. totalApplicants: 44 vs "20 to 50").
  const apiCache = new Map();

  function jobIdFrom(root) {
    const m = location.pathname.match(/~0[0-9a-z]{10,}/i);
    if (m) return m[0];
    const a = root && root.querySelector('a[href*="/jobs/"][href*="~0"]');
    const m2 = a && a.getAttribute('href').match(/~0[0-9a-z]{10,}/i);
    return m2 ? m2[0] : null;
  }

  function decodeNuxt(json) {
    const A = JSON.parse(json);
    const cache = new Map();
    const WRAP = ['Reactive', 'ShallowReactive', 'Ref', 'ShallowRef', 'EmptyRef', 'NuxtError'];
    const rv = (i) => {
      if (typeof i !== 'number' || i < 0) return undefined;
      if (cache.has(i)) return cache.get(i);
      const v = A[i];
      if (v === null || typeof v !== 'object') { cache.set(i, v); return v; }
      if (Array.isArray(v)) {
        if (typeof v[0] === 'string' && WRAP.includes(v[0])) { const r = rv(v[1]); cache.set(i, r); return r; }
        if (v[0] === 'Date') return v[1];
        if (v[0] === 'Set' || v[0] === 'Map') return null;
        const arr = []; cache.set(i, arr); v.forEach((x) => arr.push(rv(x))); return arr;
      }
      const o = {}; cache.set(i, o);
      for (const k in v) o[k] = rv(v[k]);
      return o;
    };
    return rv(0);
  }

  function findJobDetails(root) {
    const direct = root?.vuex?.jobDetails || root?.state?.vuex?.jobDetails;
    if (direct?.job?.clientActivity) return direct;
    const seen = new WeakSet();
    const walk = (o, d) => {
      if (!o || typeof o !== 'object' || d > 8 || seen.has(o)) return null;
      seen.add(o);
      if (o.job?.clientActivity && o.buyer) return o;
      for (const k in o) { const r = walk(o[k], d + 1); if (r) return r; }
      return null;
    };
    return walk(root, 0);
  }

  async function loadJobData(id) {
    if (apiCache.has(id)) return apiCache.get(id);
    const p = (async () => {
      // full job page: the data is already embedded in this document
      const el = document.getElementById('__NUXT_DATA__');
      if (el && el.textContent.includes(id.slice(1))) {
        const jd = findJobDetails(decodeNuxt(el.textContent));
        if (jd && (jd.job?.ciphertext || id) === id) return jd;
      }
      // side panel / SPA navigation: fetch the job page (same origin, your session)
      const html = await fetch(`/jobs/${id}`, { credentials: 'include' }).then((r) => (r.ok ? r.text() : ''));
      const m = html.match(/<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
      return m ? findJobDetails(decodeNuxt(m[1])) : null;
    })().catch(() => null);
    apiCache.set(id, p);
    const r = await p;
    if (!r) apiCache.delete(id); // retry on a later scan
    return r;
  }

  const ago = (iso) => {
    const t = Date.parse(iso); if (isNaN(t)) return null;
    const s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)} min ago`;
    if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
    return `${Math.floor(s / 86400)} d ago`;
  };

  function fromJobData(jd) {
    const b = jd.buyer || {}, st = b.stats || {}, loc = b.location || {}, ca = jd.job?.clientActivity || {};
    const d = {};
    d.paymentVerified = b.isPaymentMethodVerified ?? null;
    d.phoneVerified = typeof jd.isPhoneVerified === 'boolean' ? jd.isPhoneVerified : null;
    d.rating = st.score ?? null;
    d.reviews = st.feedbackCount ?? null;
    d.jobsPosted = b.jobs?.postedCount ?? null;
    d.openJobs = b.jobs?.openCount ?? null;
    if (st.totalJobsWithHires != null && d.jobsPosted) {
      d.hireRate = Math.min(100, Math.floor((st.totalJobsWithHires / Math.max(1, d.jobsPosted - (d.openJobs || 0))) * 100));
    }
    d.totalSpent = st.totalCharges?.amount ?? null;
    d.clientHires = st.totalAssignments ?? null;
    d.clientActive = st.activeAssignmentsCount ?? null;
    d.avgRate = b.avgHourlyJobsRate?.amount != null ? Math.round(b.avgHourlyJobsRate.amount * 100) / 100 : null;
    const cd = Date.parse(b.company?.contractDate);
    d.memberSince = isNaN(cd) ? null : new Date(cd).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    d.city = loc.city || null;
    d.country = loc.country || null;
    d.tz = (loc.countryTimezone || '').split(' ')[0] || null;
    d.utcOffsetMin = loc.offsetFromUtcMillis != null ? loc.offsetFromUtcMillis / 60000 : null;

    d.proposalsExact = ca.totalApplicants ?? null;
    d.hires = ca.totalHired ?? null;
    d.interviewing = ca.totalInvitedToInterview ?? null;
    d.invitesSent = ca.invitationsSent ?? null;
    d.unansweredInvites = ca.unansweredInvites ?? null;
    d.acceptedInvites = d.invitesSent != null ? Math.max(0, d.invitesSent - (d.unansweredInvites || 0)) : null;
    d.positions = ca.numberOfPositionsToHire ?? null;
    d.lastViewed = ca.lastBuyerActivity ? ago(ca.lastBuyerActivity) : null;
    d.posted = ago(jd.job?.publishTime || jd.job?.postedOn);
    d.connects = jd.connects?.requiredConnects ?? null;

    // client name: what freelancers wrote about the client
    const wh = Array.isArray(jd.workHistory) ? jd.workHistory : [];
    const freelancers = new Set(wh.map((w) => (w?.contractorInfo?.contractorName || '').split(/\s+/)[0].toLowerCase()).filter(Boolean));
    const text = wh.map((w) => w?.feedbackToClient?.comment || '').filter(Boolean).join(' \n ');
    d.clientName = b.company?.name || (text ? nameFromText(text, freelancers) : null);

    Object.keys(d).forEach((k) => d[k] == null && delete d[k]); // unknowns fall back to page text
    return d;
  }

  // ---------- scoring ----------
  function proposalsBucket(p) {
    if (!p) return null;
    if (/less than 5/i.test(p)) return 5;
    if (/50\s*\+/.test(p)) return 51;
    const m = p.match(/(\d+)\s*to\s*(\d+)/i);
    return m ? +m[2] : num(p);
  }

  function score(d) {
    let pts = 0, max = 0;
    const why = [], red = [], green = [];
    const add = (label, got, of) => { pts += got; max += of; why.push([label, got, of]); };

    if (d.paymentVerified != null) {
      add('Payment verified', d.paymentVerified ? 20 : 0, 20);
      (d.paymentVerified ? green : red).push(d.paymentVerified ? 'Payment verified' : 'Payment NOT verified');
    }
    if (d.phoneVerified != null) add('Phone verified', d.phoneVerified ? 5 : 0, 5);

    if (d.rating != null) {
      const g = d.rating >= 4.8 ? 15 : d.rating >= 4.5 ? 11 : d.rating >= 4 ? 6 : 0;
      add('Client rating', g, 15);
      if (d.rating < 4) red.push(`Low rating ${d.rating}`);
      if (d.rating >= 4.8 && (d.reviews || 0) >= 3) green.push(`Rating ${d.rating}`);
    } else if (d.reviews === 0) add('Client rating (new)', 7, 15);

    if (d.hireRate != null && (d.jobsPosted || 0) >= 2) {
      const g = d.hireRate >= 70 ? 15 : d.hireRate >= 50 ? 10 : d.hireRate >= 30 ? 5 : 0;
      add('Hire rate', g, 15);
      if (d.hireRate < 30) red.push(`Hire rate only ${d.hireRate}%`);
      if (d.hireRate >= 70) green.push(`Hire rate ${d.hireRate}%`);
    } else if (d.hireRate != null) add('Hire rate (few jobs)', 7, 15);

    if (d.totalSpent != null) {
      const g = d.totalSpent >= 10000 ? 10 : d.totalSpent >= 1000 ? 7 : d.totalSpent > 0 ? 4 : 0;
      add('Total spent', g, 10);
      if (d.totalSpent >= 10000) green.push('Big spender');
    }

    const pb = d.proposalsExact ?? proposalsBucket(d.proposals);
    if (pb != null) {
      const g = pb <= 5 ? 15 : pb <= 10 ? 12 : pb <= 15 ? 9 : pb <= 20 ? 6 : pb <= 50 ? 3 : 0;
      add('Competition', g, 15);
      if (pb > 50) red.push(`${d.proposalsExact ?? '50+'} proposals`);
      if (pb <= 5) green.push('Few proposals');
    }

    if (d.hires != null) {
      add('Not hired yet', d.hires > 0 ? 0 : 10, 10);
      if (d.hires > 0) red.push(`Already hired ${d.hires}`);
    }
    if (d.interviewing != null) {
      add('Interviews', d.interviewing === 0 ? 5 : d.interviewing <= 3 ? 3 : 0, 5);
      if (d.interviewing > 5) red.push(`${d.interviewing} interviewing`);
    }

    if (d.memberSince) {
      const t = Date.parse(d.memberSince);
      if (!isNaN(t)) add('Account age', (Date.now() - t) / 31557600000 >= 1 ? 5 : 2, 5);
    }

    let s = max ? Math.round((pts / max) * 100) : 0;
    if (d.paymentVerified === false) s = Math.min(s, 40);
    if (d.hires > 0) s = Math.min(s, 45);
    const verdict = s >= 70 ? 'APPLY' : s >= 50 ? 'MAYBE' : 'SKIP';
    return { s, verdict, why, red, green };
  }


  // ---------- collect data for the popup ----------
  async function getInfo() {
    const root = findJobRoot();
    if (!root) return { ok: false };
    const d = parse(root);
    const id = jobIdFrom(root);
    if (id) {
      const jd = await loadJobData(id);
      if (jd) {
        const api = fromJobData(jd);
        if (d.hireRate != null) delete api.hireRate; // keep Upwork's displayed rate
        Object.assign(d, api, { source: 'api' });
      }
    }
    d.jobTitle = (document.querySelector('h1, h4.job-title, [data-test="job-title"]')?.innerText || '').trim().slice(0, 120) || null;
    return { ok: true, d, sc: score(d) };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type !== 'uqs:get') return;
    getInfo().then(sendResponse, () => sendResponse({ ok: false }));
    return true; // async response
  });

  // ---------- toolbar badge: score at a glance, no overlay ----------
  async function updateBadge() {
    let msg = { type: 'uqs:badge', text: '', color: '#8c959f' };
    try {
      const r = await getInfo();
      if (r.ok) {
        const v = r.sc.verdict;
        msg = { type: 'uqs:badge', text: String(r.sc.s), color: v === 'APPLY' ? '#1a7f37' : v === 'MAYBE' ? '#bf8700' : '#cf222e' };
      }
    } catch { /* ignore */ }
    const key = location.href + msg.text;
    if (key === lastKey) return;
    lastKey = key;
    try { chrome.runtime.sendMessage(msg); } catch { /* extension reloaded */ }
  }

  const schedule = () => { clearTimeout(scanTimer); scanTimer = setTimeout(updateBadge, 700); };
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, characterData: true });
  schedule();
})();
