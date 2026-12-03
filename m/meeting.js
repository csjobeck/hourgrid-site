// Shared meeting page. The Hourgrid app shares links like
//   m/#v=1&s=<unix seconds UTC>&d=<minutes>&g=<group>&p=<IANA tz>|<place title>&p=...
// The fragment never reaches the server; everything is worked out here with the browser's Intl.
// All fragment text goes into the page through textContent only.
(function () {
  const meeting = document.getElementById("meeting");
  const broken = document.getElementById("broken");
  const MAX_PLACES = 40;
  const MAX_TEXT = 80;

  function validZone(tz) {
    if (!tz) return false;
    try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch (e) { return false; }
  }
  // "America/New_York" -> "New York", "America/Argentina/Buenos_Aires" -> "Buenos Aires".
  function city(tz) {
    return tz.split("/").pop().replace(/_/g, " ");
  }
  function clip(text) {
    const t = text.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
    return t.length > MAX_TEXT ? t.slice(0, MAX_TEXT - 1) + "…" : t;
  }

  function parse(hash) {
    const q = new URLSearchParams(hash.replace(/^#/, ""));
    const s = q.get("s");
    if (!s || !/^-?\d{1,12}$/.test(s)) return null;
    const start = Number(s) * 1000;
    if (!isFinite(new Date(start).getTime())) return null;
    let minutes = Number(q.get("d"));
    if (!q.get("d") || !Number.isInteger(minutes) || minutes <= 0 || minutes > 7 * 24 * 60) minutes = 60;
    const group = clip(q.get("g") || "");
    const places = [];
    for (const raw of q.getAll("p")) {
      if (places.length >= MAX_PLACES) break;
      const bar = raw.indexOf("|");
      const tz = (bar < 0 ? raw : raw.slice(0, bar)).trim();
      if (!validZone(tz)) continue;
      const title = clip(bar < 0 ? "" : raw.slice(bar + 1)) || city(tz);
      places.push({ tz, title });
    }
    if (!places.length) return null;
    return { start, end: start + minutes * 60000, minutes, group, places };
  }

  // The page is in English, so dates are English too (the visitor's own English variant when they
  // use one, else en-GB), but the clock follows the visitor's locale: 12-hour or 24-hour.
  const lang = (navigator.languages || [navigator.language]).find((l) => /^en\b/i.test(l || "")) || "en-GB";
  const h12 = new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hour12 === true;
  const cache = {};
  function fmt(tz, key, options) {
    const id = tz + "|" + key;
    return cache[id] || (cache[id] = new Intl.DateTimeFormat(lang, Object.assign({ timeZone: tz }, options)));
  }
  const isoDay = (tz, ms) => {
    const p = {};
    for (const x of new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(ms)) p[x.type] = x.value;
    return `${p.year}-${p.month}-${p.day}`;
  };
  const hour = (tz, ms) => {
    const p = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).formatToParts(ms);
    return Number(p.find((x) => x.type === "hour").value) % 24;
  };
  const time = (tz, ms) => fmt(tz, "time", { hour: "numeric", minute: "2-digit", hourCycle: h12 ? "h12" : "h23" }).format(ms);
  const longDate = (tz, ms) => fmt(tz, "long", { weekday: "long", day: "numeric", month: "long" }).format(ms);
  const shortDate = (tz, ms) => fmt(tz, "short", { weekday: "short", day: "numeric", month: "short" }).format(ms);
  const weekday = (tz, ms) => fmt(tz, "wd", { weekday: "short" }).format(ms);

  // "Thursday 4 December, 15:00–16:00"; the end gets its weekday when it falls on the next day.
  function range(tz, m, dateFn) {
    const endsLater = isoDay(tz, m.start) !== isoDay(tz, m.end);
    const end = (endsLater ? weekday(tz, m.end) + " " : "") + time(tz, m.end);
    return `${dateFn(tz, m.start)}, ${time(tz, m.start)}–${end}`;
  }
  // Night 22–6, morning/evening 6–8 and 18–22, else day (the app's colours).
  function kind(h) {
    if (h >= 22 || h < 6) return { cls: "n", label: "night" };
    if (h < 8 || h >= 18) return { cls: "e", label: "morning or evening" };
    return { cls: "d", label: "day" };
  }
  function duration(min) {
    const h = Math.floor(min / 60), mi = min % 60;
    const parts = [];
    if (h) parts.push(h === 1 ? "1 hour" : `${h} hours`);
    if (mi) parts.push(`${mi} minutes`);
    return parts.join(" ");
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  let current = null;

  function render() {
    current = parse(location.hash);
    meeting.hidden = !current;
    broken.hidden = !!current;
    if (!current) { document.title = "Meeting time | Hourgrid"; return; }
    const m = current;
    let me = "UTC";
    try { me = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch (e) { /* keep UTC */ }
    if (!validZone(me)) me = "UTC";

    meeting.querySelector("[data-heading]").textContent = m.group ? `${m.group} meeting` : "Meeting time";
    meeting.querySelector("[data-when]").textContent = `${range(me, m, longDate)} your time (${city(me)})`;
    meeting.querySelector("[data-length]").textContent = `${duration(m.minutes)}, organised from ${m.places[0].title}.`;

    const list = meeting.querySelector("[data-places]");
    list.replaceChildren();
    const myDay = isoDay(me, m.start);
    m.places.forEach((p, i) => {
      const li = el("li");
      const name = el("strong", null, p.title);
      const sub = i === 0 ? "organiser" : (p.title !== city(p.tz) ? city(p.tz) : "");
      if (sub) name.appendChild(el("small", null, sub));
      li.appendChild(name);
      li.appendChild(el("span", "t", range(p.tz, m, shortDate)));
      const k = kind(hour(p.tz, m.start));
      li.appendChild(el("span", "tag " + k.cls, k.label));
      const day = isoDay(p.tz, m.start);
      if (day !== myDay) li.appendChild(el("span", "shift", day > myDay ? "(next day)" : "(previous day)"));
      list.appendChild(li);
    });
  }

  // --- Calendar file -------------------------------------------------------------------------
  const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const icsText = (t) => t.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
  // Fold lines at 75 octets (RFC 5545), never splitting a UTF-8 character.
  function fold(line) {
    const enc = new TextEncoder();
    let out = "", cur = "", size = 0;
    for (const ch of line) {
      const n = enc.encode(ch).length;
      if (size + n > 75) { out += cur + "\r\n "; cur = ""; size = 1; }
      cur += ch; size += n;
    }
    return out + cur;
  }
  function ics(m) {
    const summary = m.group ? `${m.group} meeting` : "Meeting";
    const lines = m.places.map((p) => `${p.title}: ${range(p.tz, m, longDate)}`);
    const uid = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)) + "@hourgrid";
    return [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Sjobeck Digital//Hourgrid//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      "UID:" + uid,
      "DTSTAMP:" + stamp(Date.now()),
      "DTSTART:" + stamp(m.start),
      "DTEND:" + stamp(m.end),
      "SUMMARY:" + icsText(summary),
      "DESCRIPTION:" + icsText(lines.join("\n") + "\n\nPlanned with Hourgrid"),
      "END:VEVENT",
      "END:VCALENDAR",
    ].map(fold).join("\r\n") + "\r\n";
  }

  meeting.querySelector("[data-ics]").addEventListener("click", () => {
    if (!current) return;
    const blob = new Blob([ics(current)], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = ((current.group || "meeting").replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "meeting") + ".ics";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  window.addEventListener("hashchange", render);
  render();
})();
