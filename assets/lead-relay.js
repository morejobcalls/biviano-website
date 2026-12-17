/* ============================================================
   Biviano lead delivery with a safety net (deck calculator, 2026-12-16).
   1. The lead is saved on the device first (localStorage queue).
   2. POST to the lead relay (Cloudflare Worker), which stores it, forwards it to GHL
      server-side and later confirms it exists in the CRM (texts Spencer if not).
   3. Relay unreachable -> POST straight to the GHL webhook, keep the queued copy, and
      re-send it to the relay on the next page view (the relay de-duplicates by _sid).
   ============================================================ */
(function () {
  'use strict';
  var RELAY = 'https://biviano-lead-relay.spencer-80c.workers.dev/lead';
  var GHL = 'https://services.leadconnectorhq.com/hooks/zPo4vLlEjjXCflgDSXlI/webhook-trigger/UQn9RlvrTuRiaebW61cS';
  var QK = 'bgc_lead_queue_v1';
  function q() { try { return JSON.parse(localStorage.getItem(QK) || '[]'); } catch (e) { return []; } }
  function save(a) { try { localStorage.setItem(QK, JSON.stringify(a.slice(-20))); } catch (e) {} }
  function put(p) { var a = q().filter(function (x) { return x._sid !== p._sid; }); a.push(p); save(a); }
  function drop(sid) { save(q().filter(function (x) { return x._sid !== sid; })); }
  function relay(p, ms) {
    var t = new Promise(function (_, no) { setTimeout(function () { no(new Error('timeout')); }, ms); });
    var r = fetch(window.__BGC_RELAY || RELAY, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(p), keepalive: true })
      .then(function (res) { return res.json().then(function (j) { if (!res.ok || !j.ok) throw new Error('relay ' + res.status); return j; }); });
    return Promise.race([r, t]);
  }
  function direct(p) {
    var b = new URLSearchParams();
    for (var k in p) if (Object.prototype.hasOwnProperty.call(p, k) && k.charAt(0) !== '_') b.append(k, p[k]);
    return fetch(window.__BGC_TEST_HOOK || GHL, { method: 'POST', mode: 'no-cors', keepalive: true,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' }, body: b.toString() })
      .then(function () { return true; }, function () { return false; });
  }
  window.bgcSendLead = function (p) {
    p._sid = p._sid || (Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
    if (window.__BGC_TEST) p._test = window.__BGC_TEST;
    put(p);
    return relay(p, 8000).then(function () { drop(p._sid); return { ok: true, via: 'relay' }; })
      .catch(function () {
        return direct(p).then(function (sent) { p._delivered = sent ? '1' : '0'; put(p); return { ok: true, via: sent ? 'direct' : 'queued' }; });
      });
  };
  function flush() { q().forEach(function (p) { relay(p, 8000).then(function () { drop(p._sid); }, function () {}); }); }
  window.bgcFlushLeads = flush;
  setTimeout(flush, 1500);
})();
