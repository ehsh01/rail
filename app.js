/* Rail — your closet on a rail. Offline-first; AI via your own Gemini key. */
"use strict";

/* ---------- tiny helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const today = () => new Date().toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);
const money = n => n ? "$" + Number(n).toLocaleString(undefined, { maximumFractionDigits: n < 10 ? 2 : 0 }) : "—";
const pick = a => a[Math.floor(Math.random() * a.length)];

const CATS = [
  ["top", "Tops"], ["bottom", "Bottoms"], ["dress", "Dresses & sets"], ["outerwear", "Outerwear"],
  ["shoes", "Shoes"], ["accessory", "Accessories"], ["bag", "Bags"]
];
const CAT_NAME = Object.fromEntries(CATS);
const OCCASIONS = [["everyday", "Everyday", 2], ["work", "Work", 3], ["date", "Date night", 3.5], ["weekend", "Weekend", 2], ["gym", "Gym", 1], ["formal", "Formal", 5]];
const ESSENTIALS = ["Phone charger", "Toiletries", "Sleepwear", "Underwear & socks", "Sunglasses", "Medications", "Passport / ID"];

const ICON = {
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  heart: '<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',
  spark: '<svg viewBox="0 0 24 24"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/></svg>',
  camera: '<svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  image: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9" r="1.6"/><path d="M20 15l-5-5-8 9"/></svg>',
  shuffle: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.7M20 4v4.7h-4.7M20 12a8 8 0 0 1-13.7 5.6L4 15.3M4 20v-4.7h4.7"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/></svg>',
};

/* ---------- storage: IndexedDB for wardrobe, localStorage for settings ---------- */
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open("rail", 1);
      r.onupgradeneeded = () => ["items", "looks", "trips"].forEach(s => r.result.objectStoreNames.contains(s) || r.result.createObjectStore(s, { keyPath: "id" }));
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  all(store) { return new Promise(res => { const q = this.db.transaction(store).objectStore(store).getAll(); q.onsuccess = () => res(q.result || []); }); },
  put(store, v) { return new Promise(res => { const t = this.db.transaction(store, "readwrite"); t.objectStore(store).put(v); t.oncomplete = res; }); },
  del(store, id) { return new Promise(res => { const t = this.db.transaction(store, "readwrite"); t.objectStore(store).delete(id); t.oncomplete = res; }); },
};
const S = {
  items: [], looks: [], trips: [], suggestions: [],
  tab: "closet", filter: "all", occasion: "everyday", weather: null,
  settings: Object.assign({ apiKey: "", textModel: "gemini-3.1-flash-lite", imageModel: "gemini-3.1-flash-image-preview", units: "F", cleanup: true }, JSON.parse(localStorage.getItem("rail.settings") || "{}")),
  profile: Object.assign({ taste: {}, avatar: "" }, JSON.parse(localStorage.getItem("rail.profile") || "{}")),
};
const saveSettings = () => localStorage.setItem("rail.settings", JSON.stringify(S.settings));
const saveProfile = () => localStorage.setItem("rail.profile", JSON.stringify(S.profile));
const byId = id => S.items.find(i => i.id === id);
const hasAI = () => !!S.settings.apiKey;

/* ---------- images ---------- */
function loadImg(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; }); }
function fileToDataURL(f) { return new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); }); }
async function resize(src, max = 1024, q = .85) {
  const img = await loadImg(src);
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", q);
}
const b64 = d => d.split(",")[1];
const mime = d => d.slice(5, d.indexOf(";"));

/* dominant colours, ignoring near-white backgrounds */
async function dominantColors(src, n = 3) {
  const img = await loadImg(src); const c = document.createElement("canvas"); c.width = c.height = 48;
  const x = c.getContext("2d"); x.drawImage(img, 0, 0, 48, 48);
  const d = x.getImageData(0, 0, 48, 48).data, buckets = {};
  for (let i = 0; i < d.length; i += 4) {
    const [r, g, b] = [d[i], d[i + 1], d[i + 2]];
    if (r > 235 && g > 235 && b > 235) continue;
    const key = [r >> 5, g >> 5, b >> 5].join();
    (buckets[key] ||= { n: 0, r: 0, g: 0, b: 0 }); const k = buckets[key]; k.n++; k.r += r; k.g += g; k.b += b;
  }
  return Object.values(buckets).sort((a, b) => b.n - a.n).slice(0, n)
    .map(k => "#" + [k.r, k.g, k.b].map(v => Math.round(v / k.n).toString(16).padStart(2, "0")).join(""));
}
function hsl(hex) {
  const n = parseInt((hex || "#888888").slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
  if (mx !== mn) { const d = mx - mn; s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; }
  return { h, s, l };
}
const isNeutral = hex => { const { s, l, h } = hsl(hex); return s < .18 || l < .14 || l > .9 || (h > 15 && h < 45 && s < .45 && l < .45); };

/* ---------- AI (Gemini) ---------- */
async function gemini(model, parts, { json = false, image = false } = {}) {
  const body = { contents: [{ role: "user", parts }] };
  if (json) body.generationConfig = { responseMimeType: "application/json", temperature: .4 };
  if (image) body.generationConfig = { responseModalities: ["IMAGE", "TEXT"] };
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": S.settings.apiKey }, body: JSON.stringify(body)
  }).catch(() => { throw new Error(navigator.onLine ? "couldn't reach Gemini. Try again in a moment" : "you're offline. AI features need a connection"); });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const raw = data.error?.message || `Gemini returned ${r.status}`;
    const msg = /api key/i.test(raw) ? "your Gemini key isn't working. Check it under You → AI"
      : r.status === 404 ? `the model "${model}" wasn't found. Change it under You → AI → Models`
      : r.status === 429 ? "Gemini's usage limit was reached. Wait a minute, or turn on billing for your key"
      : raw;
    const e = new Error(msg); e.status = r.status; throw e;
  }
  const out = data.candidates?.[0]?.content?.parts || [];
  if (image) { const p = out.find(p => p.inlineData || p.inline_data); const d = p?.inlineData || p?.inline_data;
    if (!d) throw new Error("The image model returned no picture. Try another photo."); return `data:${d.mimeType || d.mime_type};base64,${d.data}`; }
  const text = out.map(p => p.text || "").join("");
  return json ? JSON.parse(text.replace(/^```json|```$/g, "").trim()) : text;
}
const imgPart = d => ({ inline_data: { mime_type: mime(d), data: b64(d) } });
async function geminiImage(parts) {
  const models = [...new Set([S.settings.imageModel, "gemini-3.1-flash-image-preview", "gemini-2.5-flash-image"])];
  let last;
  for (const m of models) { try { return await gemini(m, parts, { image: true }); } catch (e) { last = e; if (e.status !== 404 && e.status !== 400) break; } }
  throw last;
}

const TAG_PROMPT = `You are a fashion cataloguer. Look at the main clothing item, shoe, bag or accessory in the photo.
Return JSON: {"name": short natural name like "Black leather Chelsea boots", "category": one of ${CATS.map(c => c[0]).join("|")},
"colors": [{"name": colour name, "hex": "#rrggbb"}] (1-3, main first), "tags": 3-6 lowercase style words (e.g. minimal, streetwear, tailored, preppy, boho, sporty, edgy, classic, denim, leather, linen, oversized, slim),
"formality": 1-5 (1 gym, 3 smart casual, 5 black tie), "seasons": subset of ["spring","summer","fall","winter"], "brand": brand if visible else ""}`;

async function aiTag(photo) {
  return gemini(S.settings.textModel, [{ text: TAG_PROMPT }, imgPart(photo)], { json: true });
}
async function aiCleanup(photo) {
  const out = await geminiImage([{ text: "Create a clean e-commerce product photo of the single main clothing item, shoe, bag or accessory in this picture. Remove the person, hanger, hands and background. Show it whole, centred, front-facing, as a flat lay or ghost mannequin, on a pure white #FFFFFF background with a soft natural shadow. Keep the exact colours, fabric, pattern, logos and proportions. No text." }, imgPart(photo)]);
  return resize(out, 900, .88);
}

/* ---------- style learning ---------- */
function itemFeatures(it) { return [...(it.tags || []), ...(it.colors || []).map(c => "colour:" + (c.name || "").toLowerCase()), "cat:" + it.category]; }
function learn(itemIds, w) {
  itemIds.map(byId).filter(Boolean).forEach(it => itemFeatures(it).forEach(f => { S.profile.taste[f] = Math.max(-8, Math.min(12, (S.profile.taste[f] || 0) + w)); }));
  saveProfile();
}
function tasteScore(it) { return itemFeatures(it).reduce((s, f) => s + (S.profile.taste[f] || 0), 0); }
function tasteSummary() {
  const e = Object.entries(S.profile.taste).filter(([k]) => !k.startsWith("cat:")).sort((a, b) => b[1] - a[1]);
  return { likes: e.filter(x => x[1] > 0).slice(0, 10).map(x => x[0]), dislikes: e.filter(x => x[1] < 0).slice(-6).map(x => x[0]) };
}

/* ---------- outfit engine (works offline) ---------- */
function colourHarmony(items) {
  const chroma = items.flatMap(i => (i.colors || []).slice(0, 1)).map(c => c.hex).filter(h => h && !isNeutral(h));
  if (chroma.length <= 1) return 2;
  const hues = chroma.map(h => hsl(h).h); let score = 0;
  for (let i = 0; i < hues.length; i++) for (let j = i + 1; j < hues.length; j++) {
    const d = Math.min(Math.abs(hues[i] - hues[j]), 360 - Math.abs(hues[i] - hues[j]));
    score += d < 30 ? 1.5 : d > 150 && d < 210 ? 1 : d < 60 ? .3 : -1.5;
  }
  return score - Math.max(0, chroma.length - 2);
}
function localLooks(occasion, n = 4, mustInclude) {
  const f = (OCCASIONS.find(o => o[0] === occasion) || OCCASIONS[0])[2];
  const pool = c => S.items.filter(i => i.category === c && !i.laundry);
  const tops = pool("top"), bottoms = pool("bottom"), dresses = pool("dress"), shoes = pool("shoes"), outer = pool("outerwear"), acc = pool("accessory"), bags = pool("bag");
  const cold = S.weather ? S.weather.tempC < 16 : false;
  const seen = new Set(), out = [];
  for (let t = 0; t < 400 && out.length < n * 4; t++) {
    let base = (dresses.length && (!tops.length || !bottoms.length || Math.random() < .3)) ? [pick(dresses)] : (tops.length && bottoms.length ? [pick(tops), pick(bottoms)] : []);
    if (!base.length) break;
    const look = [...base];
    if (shoes.length) look.push(pick(shoes));
    if (outer.length && (cold || Math.random() < .25)) look.push(pick(outer));
    if (acc.length && Math.random() < .5) look.push(pick(acc));
    if (bags.length && Math.random() < .3) look.push(pick(bags));
    if (mustInclude && !look.some(i => i.id === mustInclude.id)) {
      const k = look.findIndex(i => i.category === mustInclude.category);
      if (k >= 0) look[k] = mustInclude; else look.push(mustInclude);
    }
    const key = look.map(i => i.id).sort().join();
    if (seen.has(key)) continue; seen.add(key);
    const form = look.reduce((s, i) => s + (i.formality || 3), 0) / look.length;
    const recent = look.reduce((s, i) => s + ((i.wears || []).some(d => daysBetween(d, today()) < 3) ? 1 : 0), 0);
    const score = look.reduce((s, i) => s + tasteScore(i), 0) * .4 + colourHarmony(look) * 2 - Math.abs(form - f) * 1.6 - recent * 2 + Math.random();
    out.push({ itemIds: look.map(i => i.id), score });
  }
  // pick the best looks one by one, penalising pieces already used so the set stays varied
  const chosen = [], used = {};
  while (chosen.length < n && out.length) {
    out.forEach(l => l.adj = l.score - l.itemIds.reduce((s, id) => s + (used[id] || 0) * 2.5, 0));
    out.sort((a, b) => b.adj - a.adj); const best = out.shift(); chosen.push(best);
    best.itemIds.forEach(id => used[id] = (used[id] || 0) + 1);
  }
  return chosen.map(l => ({ id: uid(), ...l, occasion, name: lookName(l.itemIds, occasion), why: "Picked on colour balance, the occasion and what you've liked so far." }));
}
function lookName(ids, occ) {
  const its = ids.map(byId).filter(Boolean); const tag = its.flatMap(i => i.tags || [])[0] || "easy";
  const lead = its.find(i => i.category === "outerwear" || i.category === "dress") || its[0];
  return `${tag[0].toUpperCase() + tag.slice(1)} ${OCCASIONS.find(o => o[0] === occ)?.[1].toLowerCase() || ""} with the ${(lead?.name || "").toLowerCase()}`.replace(/\s+/g, " ");
}
function catalogText(items = S.items) {
  return items.filter(i => !i.laundry).map(i => `${i.id} | ${i.category} | ${i.name} | ${(i.colors || []).map(c => c.name).join("/")} | ${(i.tags || []).join(",")} | formality ${i.formality || 3} | worn ${(i.wears || []).length}x`).join("\n");
}
async function aiLooks(occasion, n = 4, mustInclude) {
  const t = tasteSummary(), w = S.weather;
  const liked = S.looks.filter(l => l.rating > 0).slice(-5).map(l => l.itemIds.map(id => byId(id)?.name).filter(Boolean).join(" + "));
  const prompt = `You are a sharp personal stylist. Build ${n} distinct outfits ONLY from this wardrobe (id | category | name | colours | tags | formality | times worn):
${catalogText()}

Occasion: ${OCCASIONS.find(o => o[0] === occasion)?.[1]}. ${w ? `Weather now: ${Math.round(w.tempC)}°C, ${w.desc}.` : ""}
Style they like: ${t.likes.join(", ") || "not known yet"}. Avoid: ${t.dislikes.join(", ") || "nothing yet"}.
Outfits they loved: ${liked.join(" ; ") || "none yet"}.
${mustInclude ? `Every outfit must include item ${mustInclude.id}.` : ""}
Each outfit: a dress OR a top + bottom, plus shoes when available; add outerwear if it's cold; accessories optional. Favour pieces worn less often. Use exact ids.
Return JSON {"looks":[{"name": evocative 3-6 word title,"itemIds":[...],"why": one sentence on why it works}]}`;
  const r = await gemini(S.settings.textModel, [{ text: prompt }], { json: true });
  return (r.looks || []).map(l => ({ id: uid(), occasion, name: l.name, why: l.why, itemIds: (l.itemIds || []).filter(byId) })).filter(l => l.itemIds.length >= 2);
}
async function styleMe(occasion, mustInclude) {
  if (hasAI() && navigator.onLine) { try { const r = await aiLooks(occasion, 4, mustInclude); if (r.length) return r; } catch (e) { toast("AI styling failed: " + e.message + ". Using offline stylist."); } }
  return localLooks(occasion, 4, mustInclude);
}

/* ---------- weather (Open-Meteo, no key) ---------- */
const WMO = c => c === 0 ? "clear" : c < 3 ? "partly cloudy" : c < 50 ? "cloudy" : c < 70 ? "rain" : c < 80 ? "snow" : c < 90 ? "showers" : "storms";
const fmtTemp = c => S.settings.units === "F" ? Math.round(c * 9 / 5 + 32) + "°" : Math.round(c) + "°";
async function loadWeather() {
  const cached = JSON.parse(localStorage.getItem("rail.weather") || "null");
  if (cached && Date.now() - cached.t < 3 * 36e5) { S.weather = cached; if (S.tab === "closet") render(); return; }
  if (!navigator.geolocation || !navigator.onLine) { S.weather = cached; return; }
  navigator.geolocation.getCurrentPosition(async p => {
    try {
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${p.coords.latitude.toFixed(2)}&longitude=${p.coords.longitude.toFixed(2)}&current=temperature_2m,weather_code`).then(r => r.json());
      S.weather = { t: Date.now(), tempC: r.current.temperature_2m, desc: WMO(r.current.weather_code) };
      localStorage.setItem("rail.weather", JSON.stringify(S.weather)); if (S.tab === "closet") render();
    } catch { }
  }, () => { }, { maximumAge: 36e5, timeout: 8000 });
}

/* ---------- UI plumbing ---------- */
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), Math.max(3200, msg.length * 70)); }
let sheetOpener = null;
function openSheet(html, onMount) {
  if ($("#sheet").hidden) sheetOpener = document.activeElement;
  $("#sheetBody").innerHTML = html; $("#sheet").hidden = false; document.body.style.overflow = "hidden";
  $("#app").inert = true;
  const h = $("#sheetBody h2"); if (h) { h.id = "sheetTitle"; $(".sheet-panel").setAttribute("aria-labelledby", "sheetTitle"); }
  onMount && onMount($("#sheetBody")); setTimeout(() => $("#sheetBody").querySelector("button,input")?.focus({ preventScroll: true }), 50);
}
function closeSheet() {
  $("#sheet").hidden = true; document.body.style.overflow = ""; $("#app").inert = false;
  if (sheetOpener && document.contains(sheetOpener)) sheetOpener.focus({ preventScroll: true }); sheetOpener = null;
}
$("#sheet").addEventListener("click", e => { if (e.target.closest("[data-close]")) closeSheet(); });
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#sheet").hidden) closeSheet(); });
function pickPhoto(library = false) {
  return new Promise(res => { const inp = library ? $("#filePickLib") : $("#filePick"); inp.value = "";
    inp.onchange = async () => { const f = inp.files[0]; res(f ? await resize(await fileToDataURL(f), 1024) : null); }; inp.click(); });
}
const tagCard = (it, cls = "") => `<div class="tag-card ${cls}"><img src="${esc(it.img)}" alt="">${it.laundry ? '<span class="badge">In laundry</span>' : ""}</div>`;
function collage(ids) {
  const pos = { outerwear: [0, 2, 52, 50], top: [26, 0, 50, 46], dress: [22, 2, 56, 70], bottom: [28, 40, 46, 46], shoes: [58, 70, 40, 28], accessory: [70, 4, 30, 26], bag: [0, 58, 34, 34] };
  const used = {};
  return `<div class="collage">${ids.map(byId).filter(Boolean).map(it => {
    const p = pos[it.category] || [30, 30, 40, 40]; const k = (used[it.category] = (used[it.category] || 0) + 1) - 1;
    return `<img src="${esc(it.img)}" alt="${esc(it.name)}" style="left:${p[0] + k * 6}%;top:${p[1] + k * 6}%;width:${p[2]}%;height:${p[3]}%">`;
  }).join("")}</div>`;
}
const swatches = cs => `<span class="swatches">${(cs || []).map(c => `<i class="sw" style="background:${esc(c.hex)}" title="${esc(c.name)}"></i>`).join("")}</span>`;

/* ---------- screens ---------- */
const TITLES = { closet: "Rail", looks: "Looks", scan: "Scan", trips: "Trips", you: "You" };
function render() {
  $("#screenTitle").textContent = TITLES[S.tab];
  $$(".tab").forEach(b => { b.classList.toggle("on", b.dataset.tab === S.tab); b.toggleAttribute("aria-current", b.dataset.tab === S.tab); if (b.dataset.tab === S.tab) b.setAttribute("aria-current", "page"); });
  $("#topActions").innerHTML = S.tab === "closet" ? `<button class="icon-btn" id="addTop" aria-label="Add a piece">${ICON.plus}</button>` : "";
  $("#addTop")?.addEventListener("click", () => addItemFlow());
  ({ closet: renderCloset, looks: renderLooks, scan: renderScan, trips: renderTrips, you: renderYou })[S.tab]();
}
$$(".tab").forEach(b => b.addEventListener("click", () => { S.tab = b.dataset.tab; render(); window.scrollTo(0, 0); }));

/* Closet */
/* Today's look: built offline (instant, free), kept for the day */
function saveToday(l) { localStorage.setItem("rail.today", JSON.stringify({ date: today(), look: l })); }
function todayLook() {
  const t = JSON.parse(localStorage.getItem("rail.today") || "null");
  if (t && t.date === today() && t.look.itemIds.every(byId)) return S.looks.find(l => l.id === t.look.id) || t.look;
  return nextTodayLook();
}
function nextTodayLook() {
  const prev = JSON.parse(localStorage.getItem("rail.today") || "null");
  const cands = localLooks("everyday", 5).filter(l => !prev || l.itemIds.join() !== prev.look.itemIds.join());
  const l = cands[Math.floor(Math.random() * Math.min(3, cands.length))] || null; if (l) saveToday(l); else localStorage.removeItem("rail.today");
  return l;
}

function renderCloset() {
  const v = $("#view");
  if (!S.items.length) {
    v.innerHTML = `<div class="empty"><h2>Hang your first piece</h2><p>Photograph anything you own: a jacket on the bed, shoes on the floor. ${hasAI() ? "AI cleans up the photo and tags it in a few seconds." : "Add your Gemini key under You and AI will clean up and tag each photo."}</p>
      <button class="btn brass" id="first">${ICON.camera}Add a piece</button></div>`;
    $("#first").onclick = () => addItemFlow(); return;
  }
  const w = S.weather;
  const cats = CATS.filter(([c]) => S.items.some(i => i.category === c));
  const shown = S.filter === "laundry" ? [["laundry", "In laundry"]] : S.filter === "all" ? cats : cats.filter(c => c[0] === S.filter);
  const tl = todayLook();
  v.innerHTML = `
    <section class="today" aria-labelledby="todayH">
      <div class="today-head"><div><p class="today-kicker">${w ? `${fmtTemp(w.tempC)}, ${esc(w.desc)}` : new Date().toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}</p>
        <h2 id="todayH">${tl ? "Wear this today?" : "What to wear today"}</h2></div></div>
      ${tl ? `<button class="today-card" id="todayOpen" aria-label="Open today's look: ${esc(tl.name)}">${collage(tl.itemIds)}<span class="today-name">${esc(tl.name)}</span>${tl.rating > 0 ? `<span class="badge loved">Loved</span>` : ""}</button>
      <div class="today-actions">
        <button class="round" id="tNo" aria-label="Not for me, show another">${ICON.x}</button>
        <button class="round" id="tNext" aria-label="Show another look">${ICON.shuffle}</button>
        <button class="round love ${tl.rating > 0 ? "on" : ""}" id="tLove" aria-label="Love this look">${ICON.heart}</button>
        <button class="btn brass" id="tWear">${ICON.check}Wear it</button>
      </div>` : `<p>Add a top, bottoms and shoes and Rail builds today's look here.</p>`}
    </section>
    <div class="filters" role="group" aria-label="Show">${[["all", "All"], ...cats, ["laundry", "In laundry"]].map(([k, n]) => `<button class="chip ${S.filter === k ? "on" : ""}" aria-pressed="${S.filter === k}" data-f="${k}">${esc(n)}</button>`).join("")}</div>
    ${shown.map(([c, n]) => {
      const its = c === "laundry" ? S.items.filter(i => i.laundry) : S.items.filter(i => i.category === c);
      return `<section class="rail" aria-label="${esc(n)}"><div class="rail-head"><h3>${esc(n)}</h3><span>${its.length}</span></div>
        <div class="rail-track">${its.sort((a, b) => b.created - a.created).map(it => `<button class="tag" data-id="${it.id}" aria-label="${esc(it.name)}, ${(it.wears || []).length === 1 ? "worn once" : (it.wears || []).length ? `worn ${(it.wears || []).length} times` : "not worn yet"}${it.laundry ? ", in laundry" : ""}">${tagCard(it)}<div class="tag-name">${esc(it.name)}</div><div class="tag-meta">${(it.wears || []).length ? `Worn ${(it.wears || []).length}×` : "Not worn yet"}</div></button>`).join("")}
        ${c !== "laundry" ? `<button class="tag add" data-add="${c}" aria-label="Add to ${esc(n)}"><div class="tag-card">${ICON.plus}</div><div class="tag-name">Add</div></button>` : ""}</div></section>`;
    }).join("") || `<div class="empty"><h2>Nothing in the laundry</h2><p>Mark a piece as in the laundry and Rail leaves it out of outfits.</p></div>`}`;
  if (tl) {
    $("#todayOpen").onclick = () => lookSheet(tl);
    $("#tNext").onclick = () => { nextTodayLook(); render(); };
    $("#tNo").onclick = () => { learn(tl.itemIds, -1); nextTodayLook(); toast("Noted. Here's another."); render(); };
    $("#tLove").onclick = async () => { await rateLook(tl, 1); saveToday(tl); render(); };
    $("#tWear").onclick = async () => { await lookAction(tl, "wear"); saveToday(tl); render(); };
  }
  $$("[data-f]").forEach(b => b.onclick = () => { S.filter = b.dataset.f; render(); });
  $$(".tag[data-id]").forEach(b => b.onclick = () => itemSheet(byId(b.dataset.id)));
  $$("[data-add]").forEach(b => b.onclick = () => addItemFlow({ category: b.dataset.add }));
}

/* Add / edit item */
async function addItemFlow(preset = {}, photo) {
  if (!photo) {
    openSheet(`<h2>Add a piece</h2><p class="sub">Shoot it anywhere. ${hasAI() ? "Rail cleans the photo and fills in the details." : "Add a Gemini key under You for automatic clean-up and tagging."}</p>
      <div class="grid2"><button class="btn brass" id="cam">${ICON.camera}Take photo</button><button class="btn ghost" id="lib">${ICON.image}Choose photo</button></div>`, b => {
      $("#cam", b).onclick = async () => { const p = await pickPhoto(); if (p) addItemFlow(preset, p); };
      $("#lib", b).onclick = async () => { const p = await pickPhoto(true); if (p) addItemFlow(preset, p); };
    });
    return;
  }
  const it = { id: uid(), created: Date.now(), img: photo, original: photo, name: "", category: preset.category || "top", colors: [], tags: [], formality: 3, seasons: [], brand: "", price: "", wears: [], laundry: false, ...preset };
  editSheet(it, true);
  const card = () => $("#editPreview");
  const status = msg => { const s = $("#aiStatus"); if (s) s.innerHTML = msg ? `<span class="dot"></span>${esc(msg)}` : ""; };
  it.colors = (await dominantColors(photo)).map(hex => ({ name: "", hex }));
  if (!hasAI() || !navigator.onLine) { fillEdit(it); return; }
  card()?.classList.add("working"); status("Cleaning up the photo and reading the details…");
  const jobs = [
    aiTag(photo).then(t => { Object.assign(it, { name: t.name || it.name, category: CAT_NAME[t.category] ? t.category : it.category, colors: t.colors?.length ? t.colors : it.colors, tags: t.tags || [], formality: t.formality || 3, seasons: t.seasons || [], brand: t.brand || "" }); fillEdit(it); }),
    S.settings.cleanup ? aiCleanup(photo).then(img => { it.img = img; const pi = $("#editPreview img"); if (pi) pi.src = img; }) : Promise.resolve(),
  ];
  const res = await Promise.allSettled(jobs);
  card()?.classList.remove("working");
  const err = res.find(r => r.status === "rejected");
  status(err ? `Some AI steps failed (${err.reason.message}). Fill in what's missing.` : "");
}
function editSheet(it, isNew) {
  openSheet(`<h2>${isNew ? "New piece" : "Edit piece"}</h2>
    <div class="preview" id="editPreview"><img src="${esc(it.img)}" alt=""></div>
    <div class="status" id="aiStatus"></div>
    <label class="field"><span>Name</span><input class="input" id="fName" placeholder="Navy wool overcoat"></label>
    <div class="field"><span>Type</span><div class="seg" id="fCat">${CATS.map(([c, n]) => `<button data-c="${c}">${n}</button>`).join("")}</div></div>
    <div class="field"><span>Colours</span><div id="fColors"></div></div>
    <label class="field"><span>Style words, separated by commas</span><input class="input" id="fTags" placeholder="minimal, tailored, wool"></label>
    <div class="grid2"><label class="field"><span>Brand</span><input class="input" id="fBrand"></label><label class="field"><span>Price paid</span><input class="input" id="fPrice" inputmode="decimal" placeholder="$"></label></div>
    <div class="field"><span>Dressiness</span><div class="seg" id="fForm">${["Gym", "Casual", "Smart casual", "Dressy", "Formal"].map((n, i) => `<button data-v="${i + 1}">${n}</button>`).join("")}</div></div>
    <button class="btn brass block" id="fSave">${isNew ? "Hang it on the rail" : "Save changes"}</button>
    ${it.original && it.original !== it.img ? `<button class="btn ghost block" id="fOrig" style="margin-top:10px">Use my original photo</button>` : ""}`, b => {
    fillEdit(it);
    $("#fCat", b).onclick = e => { const c = e.target.closest("[data-c]"); if (c) { it.category = c.dataset.c; fillEdit(it, true); } };
    $("#fForm", b).onclick = e => { const c = e.target.closest("[data-v]"); if (c) { it.formality = +c.dataset.v; fillEdit(it, true); } };
    $("#fOrig")?.addEventListener("click", () => { it.img = it.original; $("#editPreview img").src = it.img; $("#fOrig").remove(); });
    $("#fSave", b).onclick = async () => {
      it.name = $("#fName").value.trim() || `${CAT_NAME[it.category]?.replace(/s$/, "") || "Piece"}`;
      it.tags = $("#fTags").value.split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
      it.brand = $("#fBrand").value.trim(); it.price = parseFloat($("#fPrice").value.replace(/[^\d.]/g, "")) || "";
      const fresh = !S.items.includes(it); if (fresh) S.items.push(it);
      await DB.put("items", it); closeSheet(); toast(fresh ? "Hung on the rail." : "Saved."); render();
    };
  });
}
function fillEdit(it, partial) {
  const b = $("#sheetBody"); if (!$("#fName", b)) return;
  if (!partial) { $("#fName").value = it.name || ""; $("#fTags").value = (it.tags || []).join(", "); $("#fBrand").value = it.brand || ""; $("#fPrice").value = it.price || ""; }
  $$("#fCat button").forEach(x => x.classList.toggle("on", x.dataset.c === it.category));
  $$("#fForm button").forEach(x => x.classList.toggle("on", +x.dataset.v === it.formality));
  $("#fColors").innerHTML = swatches(it.colors) + (it.colors.some(c => c.name) ? ` <span style="color:var(--mist);font-size:14px;margin-left:6px">${esc(it.colors.map(c => c.name).filter(Boolean).join(", "))}</span>` : "");
}

/* Item detail */
function itemSheet(it) {
  const wears = (it.wears || []).length, cpw = it.price ? it.price / Math.max(1, wears) : 0;
  const last = (it.wears || []).slice(-1)[0];
  openSheet(`<div class="preview"><img src="${esc(it.img)}" alt=""></div>
    <h2>${esc(it.name)}</h2>
    <p class="sub">${esc(CAT_NAME[it.category])}${it.brand ? " · " + esc(it.brand) : ""} · ${swatches(it.colors)}</p>
    <div class="stats" style="padding:0;margin-bottom:16px">
      <div class="stat"><b>${wears}</b><span>${last ? "times worn, last " + new Date(last).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "times worn"}</span></div>
      <div class="stat"><b>${cpw ? money(cpw) : "—"}</b><span>${it.price ? "cost per wear" : "add a price to see cost per wear"}</span></div>
    </div>
    <div class="grid2" style="margin-bottom:10px">
      <button class="btn brass" id="iWore">${ICON.check}Wore it today</button>
      <button class="btn ghost" id="iStyle">${ICON.spark}Style it</button>
    </div>
    <div class="grid2">
      <button class="btn ghost" id="iLaundry">${it.laundry ? "Back from laundry" : "In the laundry"}</button>
      <button class="btn ghost" id="iEdit">Edit</button>
    </div>
    <button class="btn ghost block" id="iDel" style="margin-top:10px;color:var(--warn)">Remove from closet</button>`, () => {
    $("#iWore").onclick = async () => { (it.wears ||= []).push(today()); learn([it.id], .5); await DB.put("items", it); closeSheet(); toast("Logged for today."); render(); };
    $("#iLaundry").onclick = async () => { it.laundry = !it.laundry; await DB.put("items", it); closeSheet(); toast(it.laundry ? "Moved to the laundry." : "Back on the rail."); render(); };
    $("#iEdit").onclick = () => editSheet(it, false);
    $("#iStyle").onclick = () => { closeSheet(); S.tab = "looks"; render(); generateLooks(it); };
    $("#iDel").onclick = async () => { if (!confirm(`Remove "${it.name}" from your closet? This can't be undone.`)) return;
      S.items = S.items.filter(x => x !== it); await DB.del("items", it.id); closeSheet(); toast("Removed."); render(); };
  });
}

/* Looks */
let generating = false;
async function generateLooks(mustInclude) {
  if (S.items.length < 2) { toast("Add at least a top and a bottom first."); return; }
  generating = true; S.styleFocus = mustInclude?.id || null; renderLooks();
  try { S.suggestions = await styleMe(S.occasion, mustInclude); } finally { generating = false; renderLooks(); }
  if (!S.suggestions.length) toast("Rail needs more pieces to build outfits, like a top, bottoms and shoes.");
}
function lookCard(l, hero, saved) {
  return `<article class="look ${hero ? "hero" : ""}" data-look="${l.id}">
    <div class="rate"><button data-rate="1" class="${l.rating > 0 ? "on" : ""}" aria-label="Love it">${ICON.heart}</button><button data-rate="-1" class="${l.rating < 0 ? "on" : ""}" aria-label="Not for me">${ICON.x}</button></div>
    <button data-open style="display:block;width:100%;text-align:left">${collage(l.itemIds)}<div class="look-title">${esc(l.name)}</div>${hero ? `<div class="look-note">${esc(l.why || "")}</div>` : ""}</button>
    ${hero ? `<div class="look-actions"><button class="btn small" data-act="wear">${ICON.check}Wear today</button>${saved ? "" : `<button class="btn small ghost" data-act="save">Save look</button>`}<button class="btn small ghost" data-act="try">Try it on</button></div>` : ""}
  </article>`;
}
function renderLooks() {
  if (S.tab !== "looks") return;
  const v = $("#view");
  const focus = S.styleFocus && byId(S.styleFocus);
  v.innerHTML = `<div class="occasions">${OCCASIONS.map(([k, n]) => `<button class="chip ${S.occasion === k ? "on" : ""}" data-o="${k}">${n}</button>`).join("")}</div>
    <div class="pad" style="margin-bottom:18px"><button class="btn brass block" id="gen" ${generating ? "disabled" : ""}>${ICON.spark}${generating ? "Styling…" : focus ? `Style the ${esc(focus.name.toLowerCase())} again` : "Style me"}</button>
    <p class="note">${hasAI() ? "Your AI stylist learns from every heart and cross." : "Offline stylist. Add a Gemini key under You for a smarter one."}</p></div>
    ${S.suggestions.length ? `<div class="looks-grid">${S.suggestions.map((l, i) => lookCard(l, i === 0, false)).join("")}</div>` : ""}
    <h3 class="section-title">Saved looks</h3>
    ${S.looks.length ? `<div class="looks-grid">${[...S.looks].reverse().map(l => lookCard(l, false, true)).join("")}</div>` : `<p class="pad note" style="font-size:15px">Save the looks you love and they'll live here, ready for busy mornings.</p>`}`;
  $$("[data-o]").forEach(b => b.onclick = () => { S.occasion = b.dataset.o; renderLooks(); });
  $("#gen").onclick = () => generateLooks(focus || undefined);
  $$("[data-look]").forEach(el => {
    const l = [...S.suggestions, ...S.looks].find(x => x.id === el.dataset.look);
    $("[data-open]", el).onclick = () => lookSheet(l);
    $$("[data-rate]", el).forEach(b => b.onclick = e => { e.stopPropagation(); rateLook(l, +b.dataset.rate); });
    $$("[data-act]", el).forEach(b => b.onclick = () => lookAction(l, b.dataset.act));
  });
}
async function rateLook(l, r) {
  const prev = l.rating || 0; l.rating = prev === r ? 0 : r; learn(l.itemIds, (l.rating - prev) * 1);
  if (l.rating > 0 && !S.looks.includes(l)) { S.looks.push(l); S.suggestions = S.suggestions.filter(x => x !== l); toast("Saved. Rail will lean this way."); }
  else if (l.rating < 0) toast("Noted. Fewer looks like this.");
  if (S.looks.includes(l)) await DB.put("looks", l);
  renderLooks();
}
async function lookAction(l, act) {
  if (act === "save") { if (!S.looks.includes(l)) { S.looks.push(l); S.suggestions = S.suggestions.filter(x => x !== l); } learn(l.itemIds, .5); await DB.put("looks", l); toast("Look saved."); renderLooks(); }
  if (act === "wear") { l.itemIds.map(byId).filter(Boolean).forEach(it => { (it.wears ||= []).push(today()); DB.put("items", it); }); (l.worn ||= []).push(today()); learn(l.itemIds, .5);
    if (!S.looks.includes(l)) { S.looks.push(l); S.suggestions = S.suggestions.filter(x => x !== l); } await DB.put("looks", l); toast("Logged. Have a good one."); renderLooks(); }
  if (act === "try") tryOn(l);
}
function lookSheet(l) {
  const saved = S.looks.includes(l);
  openSheet(`<div style="background:var(--chalk);border-radius:22px;padding:16px;margin-bottom:16px">${collage(l.itemIds)}</div>
    ${l.tryon ? `<img class="tryon-img" src="${esc(l.tryon)}" alt="You wearing this look">` : ""}
    <h2>${esc(l.name)}</h2><p class="sub">${esc(l.why || "")}</p>
    ${l.itemIds.map(byId).filter(Boolean).map(it => `<button class="list-row" style="padding:10px 0" data-item="${it.id}"><span class="thumb"><img src="${esc(it.img)}" alt=""></span><div>${esc(it.name)}<small>${esc(CAT_NAME[it.category])}</small></div></button>`).join("")}
    <div class="grid2" style="margin-top:16px"><button class="btn brass" id="lWear">${ICON.check}Wear today</button><button class="btn ghost" id="lTry">Try it on</button></div>
    ${saved ? `<button class="btn ghost block" id="lDel" style="margin-top:10px;color:var(--warn)">Delete look</button>` : `<button class="btn ghost block" id="lSave" style="margin-top:10px">Save look</button>`}`, () => {
    $$("[data-item]").forEach(b => b.onclick = () => itemSheet(byId(b.dataset.item)));
    $("#lWear").onclick = () => { closeSheet(); lookAction(l, "wear"); };
    $("#lTry").onclick = () => tryOn(l);
    $("#lSave")?.addEventListener("click", () => { closeSheet(); lookAction(l, "save"); });
    $("#lDel")?.addEventListener("click", async () => { if (!confirm("Delete this look?")) return; S.looks = S.looks.filter(x => x !== l); await DB.del("looks", l.id); closeSheet(); renderLooks(); });
  });
}

/* Virtual try-on */
async function tryOn(l) {
  if (!hasAI()) { toast("Try-on needs AI. Add your Gemini key under You."); return; }
  if (!S.profile.avatar) {
    openSheet(`<h2>Add a photo of you</h2><p class="sub">One full-length photo, standing, good light. It stays on this phone and is only sent to Gemini when you try something on.</p>
      <div class="grid2"><button class="btn brass" id="aCam">${ICON.camera}Take photo</button><button class="btn ghost" id="aLib">${ICON.image}Choose photo</button></div>`, () => {
      const go = async lib => { const p = await pickPhoto(lib); if (!p) return; S.profile.avatar = p; saveProfile(); tryOn(l); };
      $("#aCam").onclick = () => go(false); $("#aLib").onclick = () => go(true);
    });
    return;
  }
  const its = l.itemIds.map(byId).filter(Boolean);
  openSheet(`<h2>Trying it on</h2><p class="sub">${esc(l.name)}</p><div class="preview working" style="aspect-ratio:3/4"><img src="${esc(S.profile.avatar)}" alt="" style="mix-blend-mode:normal;object-fit:cover"></div>
    <div class="status"><span class="dot"></span>Dressing you in ${its.length} pieces. This takes about 10–20 seconds.</div>`);
  try {
    const img = await geminiImage([
      { text: `Virtual try-on. The first image is the person. The next ${its.length} images are clothing items: ${its.map(i => i.name).join("; ")}. Show this exact same person (same face, hair, skin tone, body shape and pose) wearing all of these items together, replacing their current outfit. Keep each garment's exact colour, fabric, pattern and fit. Full-length, realistic photo, clean neutral studio background, natural light.` },
      imgPart(S.profile.avatar), ...its.map(i => imgPart(i.img))]);
    l.tryon = await resize(img, 900, .86);
    if (!S.looks.includes(l)) { S.looks.push(l); S.suggestions = S.suggestions.filter(x => x !== l); }
    await DB.put("looks", l);
    openSheet(`<h2>${esc(l.name)}</h2><img class="tryon-img" src="${esc(l.tryon)}" alt="You wearing this look">
      <p class="note" style="margin-bottom:14px">AI preview: fit and drape are approximate.</p>
      <div class="grid2"><button class="btn brass" id="tLove">${ICON.heart}Love it</button><button class="btn ghost" id="tNah">Not for me</button></div>`, () => {
      $("#tLove").onclick = () => { closeSheet(); rateLook(l, 1); };
      $("#tNah").onclick = () => { closeSheet(); rateLook(l, -1); };
    });
    renderLooks();
  } catch (e) { closeSheet(); toast("Try-on failed: " + e.message); }
}

/* Scan: do I already own this? */
let scanState = null;
function renderScan() {
  const v = $("#view");
  if (!scanState) {
    v.innerHTML = `<div class="scan-hero"><div class="corners"></div><div><h2>Do I already own this?</h2>
      <p>In a store? Photograph the piece. Rail checks your closet for it, shows what's close and what it would go with.</p>
      <button class="btn brass" id="sCam">${ICON.camera}Scan an item</button><div style="height:10px"></div><button class="btn ghost small" id="sLib">Use a saved photo</button></div></div>
      ${!hasAI() ? `<p class="pad note" style="margin-top:14px">Scanning needs AI. Add your Gemini key under You.</p>` : ""}`;
    const go = async lib => { if (!hasAI()) { toast("Add your Gemini key under You first."); return; } const p = await pickPhoto(lib); if (p) runScan(p); };
    $("#sCam").onclick = () => go(false); $("#sLib").onclick = () => go(true);
    return;
  }
  const s = scanState;
  if (s.loading) {
    v.innerHTML = `<div class="pad"><div class="preview working"><img src="${esc(s.photo)}" alt=""></div><div class="status"><span class="dot"></span>${esc(s.loading)}</div></div>`; return;
  }
  const r = s.result, own = r.ownedId && byId(r.ownedId);
  v.innerHTML = `<div class="pad"><div class="preview" style="aspect-ratio:4/3"><img src="${esc(s.photo)}" alt=""></div></div>
    <div class="verdict ${own ? "owned" : ""}"><h2>${own ? "You already own this" : r.similar.length ? "Not quite, but close" : "Nothing like it yet"}</h2>
      <p>${esc(r.verdict || "")}</p></div>
    ${own ? `<h3 class="section-title">Already on your rail</h3><div class="mini-row">${[own].map(mini).join("")}</div>` : ""}
    ${r.similar.length ? `<h3 class="section-title">Similar pieces you have</h3><div class="mini-row">${r.similar.map(mini).join("")}</div>` : ""}
    ${r.pairings.length ? `<h3 class="section-title">If you buy it, wear it with</h3><div class="looks-grid">${r.pairings.map(p => `<article class="look"><div class="collage" style="aspect-ratio:1">${pairCollage(p.itemIds)}</div><div class="look-note">${esc(p.why || "")}</div></article>`).join("")}</div>` : ""}
    <div class="pad" style="margin-top:20px;display:grid;gap:10px">${own ? "" : `<button class="btn brass" id="sBuy">I bought it, add to closet</button>`}<button class="btn ghost" id="sAgain">Scan something else</button></div>`;
  $$("[data-item]").forEach(b => b.onclick = () => itemSheet(byId(b.dataset.item)));
  $("#sAgain").onclick = () => { scanState = null; renderScan(); };
  $("#sBuy")?.addEventListener("click", () => { const p = s.photo; scanState = null; addItemFlow({}, p); });
}
const mini = it => `<button class="mini" data-item="${it.id}">${tagCard(it)}<small>${esc(it.name)}</small></button>`;
function pairCollage(ids) {
  // the scanned piece sits in the centre; your pieces around it
  const its = ids.map(byId).filter(Boolean);
  return `<img src="${esc(scanState.photo)}" style="left:25%;top:18%;width:50%;height:56%;mix-blend-mode:multiply;border-radius:10px">` +
    its.slice(0, 4).map((it, i) => `<img src="${esc(it.img)}" alt="${esc(it.name)}" style="left:${[0, 66, 0, 66][i]}%;top:${[0, 0, 62, 62][i]}%;width:34%;height:36%">`).join("");
}
async function thumb(d) { return resize(d, 256, .7); }
async function runScan(photo) {
  scanState = { photo, loading: "Reading the item…" }; renderScan();
  try {
    const tag = await aiTag(photo);
    scanState.loading = "Checking your closet…"; renderScan();
    const sameCat = S.items.filter(i => i.category === tag.category);
    const candidates = (sameCat.length ? sameCat : S.items).slice(-24);
    const thumbs = await Promise.all(candidates.map(i => thumb(i.img)));
    const parts = [{ text: `A shopper photographed this item in a store: "${tag.name}" (${tag.category}). The first image is that item.
The following ${candidates.length} images are pieces they already own, in this order with these ids: ${candidates.map((c, i) => `#${i + 1}=${c.id} (${c.name})`).join(", ")}.
Their full wardrobe:
${catalogText()}

Decide: do they already own essentially the same item (same type, colour and look; brand may differ)? Which owned pieces are similar? Then suggest up to 3 outfits that pair the NEW item with pieces they own (use only owned ids; do not include the new item's id).
Return JSON {"ownedId": id or null, "confidence": 0-1, "similarIds": [up to 4 ids], "verdict": one or two plain sentences talking to the shopper, "pairings": [{"itemIds": [owned ids], "why": short sentence}]}` },
      imgPart(photo), ...thumbs.map(imgPart)];
    const r = await gemini(S.settings.textModel, parts, { json: true });
    const ownedId = r.ownedId && byId(r.ownedId) && (r.confidence ?? 1) >= .6 ? r.ownedId : null;
    scanState = { photo, tag, result: { ownedId, verdict: r.verdict, similar: (r.similarIds || []).filter(id => id !== ownedId).map(byId).filter(Boolean), pairings: (r.pairings || []).map(p => ({ ...p, itemIds: (p.itemIds || []).filter(byId) })).filter(p => p.itemIds.length) } };
  } catch (e) { scanState = null; toast("Scan failed: " + e.message); }
  renderScan();
}

/* Trips */
function renderTrips() {
  const v = $("#view");
  v.innerHTML = `<div class="pad" style="margin-bottom:18px"><button class="btn brass block" id="newTrip">${ICON.plus}Plan a trip</button></div>
    ${S.trips.length ? [...S.trips].sort((a, b) => (a.start || "").localeCompare(b.start || "")).map(t => {
      const done = t.list.filter(x => x.packed).length;
      return `<button class="trip" data-trip="${t.id}"><h3>${esc(t.name)}</h3><p>${[esc(t.dest || ""), t.start ? new Date(t.start + "T12:00").toLocaleDateString(undefined, { month: "short", day: "numeric" }) + "–" + new Date(t.end + "T12:00").toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "", `${done} of ${t.list.length} packed`].filter(Boolean).join(", ")}</p>
        <div class="progress"><i style="width:${t.list.length ? done / t.list.length * 100 : 0}%"></i></div></button>`;
    }).join("") : `<div class="empty"><h2>Pack without forgetting</h2><p>Tell Rail where and how long. It builds a packing list from your own closet, checking the forecast when it can.</p></div>`}`;
  $("#newTrip").onclick = newTripSheet;
  $$("[data-trip]").forEach(b => b.onclick = () => tripSheet(S.trips.find(t => t.id === b.dataset.trip)));
}
function newTripSheet() {
  const occ = new Set(["everyday"]);
  openSheet(`<h2>Plan a trip</h2><p class="sub">Rail picks clothes from your closet. You can change anything after.</p>
    <label class="field"><span>Trip name</span><input class="input" id="tName" placeholder="Miami weekend"></label>
    <label class="field"><span>Where</span><input class="input" id="tDest" placeholder="City"></label>
    <div class="grid2"><label class="field"><span>Leave</span><input class="input" type="date" id="tStart" value="${today()}"></label><label class="field"><span>Return</span><input class="input" type="date" id="tEnd" value="${new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10)}"></label></div>
    <div class="field"><span>What you'll be doing</span><div class="seg" id="tOcc">${OCCASIONS.map(([k, n]) => `<button data-o="${k}" class="${occ.has(k) ? "on" : ""}">${n}</button>`).join("")}</div></div>
    <button class="btn brass block" id="tGo">Build my packing list</button>`, () => {
    $("#tOcc").onclick = e => { const b = e.target.closest("[data-o]"); if (!b) return; occ.has(b.dataset.o) ? occ.delete(b.dataset.o) : occ.add(b.dataset.o); b.classList.toggle("on"); };
    $("#tGo").onclick = async () => {
      const t = { id: uid(), name: $("#tName").value.trim() || ($("#tDest").value.trim() ? `${$("#tDest").value.trim()} trip` : "My trip"), dest: $("#tDest").value.trim(), start: $("#tStart").value, end: $("#tEnd").value, occasions: [...occ], list: [] };
      $("#tGo").disabled = true; $("#tGo").textContent = "Packing…";
      t.forecast = await tripForecast(t).catch(() => null);
      t.list = buildPackingList(t);
      S.trips.push(t); await DB.put("trips", t); render(); tripSheet(t);
    };
  });
}
async function tripForecast(t) {
  if (!t.dest || !navigator.onLine) return null;
  const g = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&name=${encodeURIComponent(t.dest)}`).then(r => r.json());
  const loc = g.results?.[0]; if (!loc) return null;
  const f = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=16&timezone=auto`).then(r => r.json());
  const days = f.daily.time.map((d, i) => ({ d, hi: f.daily.temperature_2m_max[i], lo: f.daily.temperature_2m_min[i], rain: f.daily.precipitation_probability_max[i] })).filter(x => x.d >= t.start && x.d <= t.end);
  if (!days.length) return null;
  return { place: loc.name, hi: Math.max(...days.map(x => x.hi)), lo: Math.min(...days.map(x => x.lo)), rain: Math.max(...days.map(x => x.rain || 0)) };
}
function buildPackingList(t) {
  const days = Math.max(1, daysBetween(t.start, t.end) + 1), fc = t.forecast;
  const cold = fc ? fc.lo < 12 : false, hot = fc ? fc.hi > 26 : false;
  const forms = t.occasions.map(o => OCCASIONS.find(x => x[0] === o)?.[2] || 2);
  const ready = S.items.filter(i => !i.laundry);
  const rank = (cat, n) => ready.filter(i => i.category === cat)
    .map(i => ({ i, s: tasteScore(i) * .3 + (i.wears || []).length * .1 - Math.min(...forms.map(f => Math.abs((i.formality || 3) - f))) * 2
      + (hot && (i.seasons || []).includes("summer") ? 1.5 : 0) + (cold && (i.seasons || []).includes("winter") ? 1.5 : 0) }))
    .sort((a, b) => b.s - a.s).slice(0, n).map(x => x.i);
  const picks = [
    ...rank("top", Math.min(days, 7)), ...rank("bottom", Math.min(Math.ceil(days / 2), 4)), ...rank("dress", t.occasions.some(o => o === "date" || o === "formal") ? 1 : 0),
    ...rank("shoes", Math.min(2 + (t.occasions.includes("gym") ? 1 : 0), 3)), ...rank("outerwear", cold ? 1 : 0), ...rank("accessory", 2), ...rank("bag", 1)
  ];
  const ess = [...ESSENTIALS]; if (fc?.rain > 50) ess.push("Umbrella or rain jacket"); if (hot) ess.push("Swimwear", "Sunscreen");
  return [...picks.map(i => ({ id: uid(), itemId: i.id, packed: false })), ...ess.map(text => ({ id: uid(), text, packed: false }))];
}
function tripSheet(t) {
  const groups = [["Clothes", x => x.itemId && !["shoes", "accessory", "bag"].includes(byId(x.itemId)?.category)], ["Shoes & accessories", x => x.itemId && ["shoes", "accessory", "bag"].includes(byId(x.itemId)?.category)], ["Essentials", x => !x.itemId]];
  const draw = () => {
    const done = t.list.filter(x => x.packed).length, fc = t.forecast;
    openSheet(`<h2>${esc(t.name)}</h2><p class="sub">${fc ? `${esc(fc.place)}: ${fmtTemp(fc.lo)} to ${fmtTemp(fc.hi)}${fc.rain > 40 ? `, ${fc.rain}% chance of rain` : ""}` : esc(t.dest || "")}${fc || t.dest ? ". " : ""}${done} of ${t.list.length} packed</p>
      <div class="progress" style="margin-top:0"><i style="width:${t.list.length ? done / t.list.length * 100 : 0}%"></i></div>
      ${groups.map(([g, f]) => { const xs = t.list.filter(f).filter(x => !x.itemId || byId(x.itemId)); return xs.length ? `<div class="group-h">${g}</div>${xs.map(x => { const it = x.itemId && byId(x.itemId);
        return `<div class="check ${x.packed ? "done" : ""}"><button class="box" data-pk="${x.id}" aria-label="Packed">${ICON.check}</button>${it ? `<span class="thumb"><img src="${esc(it.img)}" alt=""></span>` : ""}<span class="lbl">${esc(it ? it.name : x.text)}</span><button class="x" data-rm="${x.id}" aria-label="Remove">×</button></div>`; }).join("")}` : ""; }).join("")}
      <div style="display:flex;gap:8px;margin-top:16px"><input class="input" id="tAdd" placeholder="Add something else"><button class="btn small" id="tAddBtn" style="height:46px">Add</button></div>
      <div class="grid2" style="margin-top:12px"><button class="btn ghost" id="tPickClothes">Add from closet</button><button class="btn ghost" id="tDel" style="color:var(--warn)">Delete trip</button></div>`, () => {
      const save = () => DB.put("trips", t);
      $$("[data-pk]").forEach(b => b.onclick = () => { const x = t.list.find(y => y.id === b.dataset.pk); x.packed = !x.packed; save(); draw(); render(); });
      $$("[data-rm]").forEach(b => b.onclick = () => { t.list = t.list.filter(y => y.id !== b.dataset.rm); save(); draw(); render(); });
      const add = () => { const v = $("#tAdd").value.trim(); if (!v) return; t.list.push({ id: uid(), text: v, packed: false }); save(); draw(); };
      $("#tAddBtn").onclick = add; $("#tAdd").onkeydown = e => { if (e.key === "Enter") add(); };
      $("#tPickClothes").onclick = () => pickForTrip(t, draw);
      $("#tDel").onclick = async () => { if (!confirm(`Delete "${t.name}"?`)) return; S.trips = S.trips.filter(x => x !== t); await DB.del("trips", t.id); closeSheet(); render(); };
    });
  };
  draw();
}
function pickForTrip(t, back) {
  const have = new Set(t.list.map(x => x.itemId).filter(Boolean));
  openSheet(`<h2>Add from closet</h2><p class="sub">Tap pieces to add them to ${esc(t.name)}.</p>
    ${S.items.filter(i => !have.has(i.id)).map(i => `<button class="list-row" style="padding:10px 0" data-add="${i.id}"><span class="thumb"><img src="${esc(i.img)}" alt=""></span><div>${esc(i.name)}<small>${esc(CAT_NAME[i.category])}</small></div></button>`).join("") || `<p class="note">Everything's already on the list.</p>`}
    <button class="btn brass block" id="pDone" style="margin-top:16px">Done</button>`, () => {
    $$("[data-add]").forEach(b => b.onclick = () => { t.list.push({ id: uid(), itemId: b.dataset.add, packed: false }); DB.put("trips", t); b.remove(); });
    $("#pDone").onclick = back;
  });
}

/* You: stats, taste, settings */
function renderYou() {
  const v = $("#view"), its = S.items;
  const value = its.reduce((s, i) => s + (+i.price || 0), 0), wears = its.reduce((s, i) => s + (i.wears || []).length, 0);
  const priced = its.filter(i => i.price && (i.wears || []).length);
  const cpw = priced.length ? priced.reduce((s, i) => s + i.price / i.wears.length, 0) / priced.length : 0;
  const sleepers = its.filter(i => !(i.wears || []).length && daysBetween(new Date(i.created).toISOString().slice(0, 10), today()) > 60)
    .concat(its.filter(i => (i.wears || []).length && daysBetween(i.wears.slice(-1)[0], today()) > 365));
  const palette = {}; its.forEach(i => { const c = i.colors?.[0]; if (c) palette[c.hex] = (palette[c.hex] || 0) + 1; });
  const t = tasteSummary();
  v.innerHTML = `<div class="stats">
      <div class="stat"><b>${its.length}</b><span>pieces</span></div><div class="stat"><b>${money(value)}</b><span>closet value</span></div>
      <div class="stat"><b>${wears}</b><span>wears logged</span></div><div class="stat"><b>${cpw ? money(cpw) : "—"}</b><span>average cost per wear</span></div></div>
    ${Object.keys(palette).length ? `<h3 class="section-title">Your colours</h3><div class="palette-bar">${Object.entries(palette).sort((a, b) => hsl(a[0]).h - hsl(b[0]).h).map(([h, n]) => `<i style="flex:${n};background:${esc(h)}"></i>`).join("")}</div>` : ""}
    <h3 class="section-title">Your style, as Rail sees it</h3>
    <div class="taste">${t.likes.length || t.dislikes.length ? t.likes.map(x => `<span>${esc(x.replace("colour:", ""))}</span>`).join("") + t.dislikes.map(x => `<span class="neg">${esc(x.replace("colour:", ""))}</span>`).join("") : `<span style="background:none;padding:0;color:var(--mist)">Heart or cross a few looks and your taste shows up here.</span>`}</div>
    ${sleepers.length ? `<h3 class="section-title">Haven't worn in a while</h3><p class="pad note" style="margin:-4px 0 6px">Style them, or think about passing them on.</p>${sleepers.slice(0, 8).map(i => `<button class="list-row" data-item="${i.id}"><span class="thumb"><img src="${esc(i.img)}" alt=""></span><div>${esc(i.name)}<small>${(i.wears || []).length ? "Last worn " + i.wears.slice(-1)[0] : "Never worn"}</small></div></button>`).join("")}` : ""}
    <section class="settings"><h3>Try-on photo</h3>
      ${S.profile.avatar ? `<img class="avatar" src="${esc(S.profile.avatar)}" alt="Your try-on photo" style="max-width:160px">` : `<p class="note" style="margin:0 0 10px">One full-length photo of you, used only for virtual try-on.</p>`}
      <div style="display:flex;gap:8px;margin-top:10px"><button class="btn small ghost" id="avSet">${S.profile.avatar ? "Change photo" : "Add photo"}</button>${S.profile.avatar ? `<button class="btn small ghost" id="avDel">Remove</button>` : ""}</div></section>
    <section class="settings"><h3>AI</h3>
      <label class="field"><span>Gemini API key</span><input class="input" id="key" type="password" autocomplete="off" placeholder="Paste your key" value="${esc(S.settings.apiKey)}"></label>
      <p class="note">Get one free at aistudio.google.com. It's saved only on this phone and sent only to Google. Turn on billing for the key so Google doesn't train on your photos.</p>
      <details style="margin-top:12px"><summary class="note" style="cursor:pointer">Models and options</summary><div style="margin-top:12px">
        <label class="field"><span>Text and vision model</span><input class="input" id="mText" value="${esc(S.settings.textModel)}"></label>
        <label class="field"><span>Image model (clean-up and try-on)</span><input class="input" id="mImg" value="${esc(S.settings.imageModel)}"></label>
        <div class="field"><span>Photo clean-up when adding pieces</span><div class="seg" id="cleanSeg"><button data-v="1" class="${S.settings.cleanup ? "on" : ""}">On, about 3–7¢ each</button><button data-v="0" class="${!S.settings.cleanup ? "on" : ""}">Off</button></div></div>
        <div class="field"><span>Temperature</span><div class="seg" id="unitSeg"><button data-v="F" class="${S.settings.units === "F" ? "on" : ""}">°F</button><button data-v="C" class="${S.settings.units === "C" ? "on" : ""}">°C</button></div></div>
      </div></details>
      <button class="btn brass block" id="saveAI" style="margin-top:14px">Save AI settings</button></section>
    <section class="settings"><h3>Backup</h3><p class="note" style="margin:0 0 12px">Your closet lives only on this phone. Export a backup now and then.</p>
      <div class="grid2"><button class="btn ghost small" id="exp">Export backup</button><button class="btn ghost small" id="imp">Import backup</button></div></section>`;
  $$("[data-item]").forEach(b => b.onclick = () => itemSheet(byId(b.dataset.item)));
  $("#avSet").onclick = async () => { const p = await pickPhoto(true); if (p) { S.profile.avatar = p; saveProfile(); renderYou(); } };
  $("#avDel")?.addEventListener("click", () => { S.profile.avatar = ""; saveProfile(); renderYou(); });
  $("#cleanSeg").onclick = e => { const b = e.target.closest("[data-v]"); if (!b) return; S.settings.cleanup = b.dataset.v === "1"; $$("#cleanSeg button").forEach(x => x.classList.toggle("on", x === b)); };
  $("#unitSeg").onclick = e => { const b = e.target.closest("[data-v]"); if (!b) return; S.settings.units = b.dataset.v; $$("#unitSeg button").forEach(x => x.classList.toggle("on", x === b)); };
  $("#saveAI").onclick = () => { S.settings.apiKey = $("#key").value.trim(); S.settings.textModel = $("#mText").value.trim() || "gemini-3.1-flash-lite"; S.settings.imageModel = $("#mImg").value.trim() || "gemini-3.1-flash-image-preview"; saveSettings(); toast(S.settings.apiKey ? "AI settings saved." : "Key removed. Rail works offline."); };
  $("#exp").onclick = () => { const blob = new Blob([JSON.stringify({ v: 1, items: S.items, looks: S.looks, trips: S.trips, profile: S.profile })], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `rail-backup-${today()}.json`; a.click(); };
  $("#imp").onclick = () => { const inp = document.createElement("input"); inp.type = "file"; inp.accept = "application/json";
    inp.onchange = async () => { try { const d = JSON.parse(await inp.files[0].text()); if (!confirm(`Import ${d.items?.length || 0} pieces? Pieces with the same id are replaced.`)) return;
      for (const s of ["items", "looks", "trips"]) for (const x of d[s] || []) await DB.put(s, x);
      if (d.profile) { S.profile = Object.assign(S.profile, d.profile); saveProfile(); } await loadAll(); toast("Backup imported."); render(); } catch { toast("That file isn't a Rail backup."); } };
    inp.click(); };
}

/* ---------- boot ---------- */
async function loadAll() { [S.items, S.looks, S.trips] = await Promise.all(["items", "looks", "trips"].map(s => DB.all(s))); }
(async () => {
  await DB.open(); await loadAll(); render(); loadWeather();
  if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => { });
  navigator.storage?.persist?.();
})();
