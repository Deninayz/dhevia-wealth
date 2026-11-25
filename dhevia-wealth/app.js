const $ = (id) => document.getElementById(id);
const cfg = window.DHEVIA_SUPABASE_URL?.startsWith("https://") && window.DHEVIA_SUPABASE_KEY && !window.DHEVIA_SUPABASE_KEY.startsWith("MASUKKAN");
const baseUrl = String(window.DHEVIA_SUPABASE_URL || "").replace(/\/(rest|auth)\/v1\/?$/, "").replace(/\/+$/, "");
const sb = cfg && window.supabase ? window.supabase.createClient(baseUrl, window.DHEVIA_SUPABASE_KEY) : null;

let user = null, tx = [], ins = [], btx = [], ords = [], opay = [];

const fmt = (n) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(Number(n || 0));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const pad = (n) => String(n).padStart(2, "0");
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }; // tanggal lokal, bukan UTC
const fmtDate = (s) => (s ? new Date(s + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" }) : "");
const remainOf = (x) => Math.max(Number(x.total_amount) - Number(x.down_payment || 0) - Number(x.paid_amount || 0), 0);

// ---------- Bank dan dompet digital (warna perkiraan; letakkan logo resmi di logos/<kode>.png untuk menggantinya) ----------
const METHODS = {
  bri: ["BRI / BRImo", "#00529C", "#fff", "bank", "BRI"], bca: ["BCA / m-BCA", "#0060AF", "#fff", "bank", "BCA"],
  mandiri: ["Mandiri / Livin'", "#003D79", "#FCB017", "bank", "mandiri"], bni: ["BNI Mobile", "#F26522", "#fff", "bank", "BNI"],
  bsi: ["BSI Mobile", "#00A39D", "#fff", "bank", "BSI"], cimb: ["CIMB Niaga / OCTO", "#7E1416", "#fff", "bank", "CIMB"],
  permata: ["PermataBank", "#00A651", "#fff", "bank", "Permata"], danamon: ["Danamon", "#F58220", "#fff", "bank", "Danamon"],
  btn: ["BTN Mobile", "#F9A01B", "#00386F", "bank", "BTN"], ocbc: ["OCBC", "#E3000F", "#fff", "bank", "OCBC"],
  maybank: ["Maybank / M2U", "#FFC72C", "#111", "bank", "Maybank"], panin: ["Panin", "#0057A8", "#fff", "bank", "Panin"],
  mega: ["Bank Mega", "#E30613", "#fff", "bank", "Mega"], muamalat: ["Bank Muamalat", "#8B1E3F", "#fff", "bank", "Muamalat"],
  jago: ["Bank Jago", "#FFC20E", "#111", "bank", "Jago"], seabank: ["SeaBank", "#EE4D2D", "#fff", "bank", "SeaBank"],
  blu: ["blu by BCA Digital", "#1D8AD6", "#fff", "bank", "blu"], jenius: ["Jenius (BTPN)", "#00A0E3", "#fff", "bank", "Jenius"],
  allo: ["Allo Bank", "#E50046", "#fff", "bank", "Allo"], neo: ["Neo Commerce", "#FFCD00", "#111", "bank", "neo"],
  gopay: ["GoPay", "#00AED6", "#fff", "wallet", "GoPay"], ovo: ["OVO", "#4C2A86", "#fff", "wallet", "OVO"],
  dana: ["DANA", "#118EEA", "#fff", "wallet", "DANA"], shopeepay: ["ShopeePay", "#EE4D2D", "#fff", "wallet", "ShopeePay"],
  linkaja: ["LinkAja", "#E82529", "#fff", "wallet", "LinkAja"], sakuku: ["Sakuku (BCA)", "#0060AF", "#fff", "wallet", "Sakuku"],
  paypal: ["PayPal", "#003087", "#fff", "wallet", "PayPal"],
  cash: ["Tunai", "#2E8B57", "#fff", "other", "Tunai"], qris: ["QRIS", "#E3342F", "#fff", "other", "QRIS"],
  card: ["Kartu debit/kredit", "#4B5563", "#fff", "other", "Kartu"], other: ["Lainnya", "#64748B", "#fff", "other", "Lain"],
};
const GROUPS = [["Bank", "bank"], ["Dompet digital", "wallet"], ["Lainnya", "other"]];
function badge(key, lg) {
  const m = METHODS[key]; if (!m) return "";
  return `<span class="bk${lg ? " lg" : ""}" style="background:${m[1]};color:${m[2]}" title="${esc(m[0])}">${esc(m[4])}<img src="logos/${key}.png" alt="" onerror="this.remove()"></span>`;
}
function methodSelect(sel, bd) {
  sel.innerHTML = '<option value="">Bank / dompet digital (opsional)</option>' + GROUPS.map(([g, k]) => `<optgroup label="${g}">` + Object.entries(METHODS).filter(([, m]) => m[3] === k).map(([c, m]) => `<option value="${c}">${m[0]}</option>`).join("") + "</optgroup>").join("");
  sel.addEventListener("change", () => { bd.innerHTML = sel.value ? badge(sel.value, true) : ""; });
}
let lastMethod = "";

// ---------- Angka rupiah: titik = pemisah ribuan, koma = desimal ----------
const parseNum = (s) => { const v = String(s ?? "").trim().replace(/\./g, "").replace(",", "."); return v === "" ? NaN : Number(v); };
const fmtNum = (n) => new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format(Number(n || 0));
function moneyInput(el) {
  el.addEventListener("input", () => {
    if (!el.classList.contains("money")) return;
    const dec = el.classList.contains("dec"), v = el.value.replace(/[^\d,]/g, "");
    const [i0, ...f] = v.split(",");
    const i = i0.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    el.value = i + (dec && v.includes(",") ? "," + f.join("").slice(0, 6) : "");
  });
}

// ---------- Dialog dalam aplikasi (pengganti alert/confirm/prompt browser) ----------
function ask({ title, text = "", input = null, ok = "OK", danger = false, cancel = true, method = false }) {
  return new Promise((res) => {
    const m = $("modal"), inp = $("minput");
    $("mtitle").textContent = title; $("mtext").textContent = text; $("mtext").classList.toggle("hidden", !text);
    inp.classList.toggle("hidden", input === null);
    inp.classList.toggle("money", !!input?.money);
    $("mmethod").classList.toggle("hidden", !method);
    if (method) { $("msel").value = ""; $("msel").dispatchEvent(new Event("change")); }
    if (input) { inp.value = input.value ?? ""; inp.placeholder = input.placeholder || ""; inp.inputMode = input.money ? "numeric" : "text"; }
    $("mok").textContent = ok; $("mok").className = danger ? "danger" : "";
    $("mcancel").classList.toggle("hidden", !cancel);
    m.classList.remove("hidden");
    input ? (inp.focus(), inp.select()) : $("mok").focus();
    const done = (v) => { m.classList.add("hidden"); res(v); };
    $("mok").onclick = () => { lastMethod = method ? $("msel").value : ""; done(input ? inp.value : true); };
    $("mcancel").onclick = () => done(input ? null : false);
    m.onclick = (e) => e.target === m && $("mcancel").click();
    m.onkeydown = (e) => { if (e.key === "Escape") $("mcancel").click(); if (e.key === "Enter" && input) $("mok").click(); };
  });
}

function errId(e) {
  const m = String(e?.message || e || "");
  const map = [
    [/invalid login credentials/i, "Email atau password salah. Jika belum punya akun, tekan Daftar."],
    [/email not confirmed/i, "Email belum dikonfirmasi. Buka email Anda dan klik tautan konfirmasi."],
    [/already registered|already been registered/i, "Email ini sudah terdaftar. Silakan Masuk."],
    [/rate limit|too many/i, "Terlalu banyak percobaan atau email terkirim. Tunggu beberapa menit lalu coba lagi."],
    [/signups? (not allowed|disabled)|email.*disabled/i, "Pendaftaran email nonaktif. Aktifkan di Supabase → Authentication → Sign In / Providers → Email."],
    [/failed to fetch|networkerror|retryable|load failed/i, "Tidak bisa terhubung ke Supabase. Periksa internet dan Project URL di supabase-config.js (tanpa /rest/v1/)."],
    [/provider is not enabled|unsupported provider/i, "Login Google belum diaktifkan di Supabase → Authentication → Providers → Google."],
    [/password should be|weak/i, "Password terlalu lemah, minimal 6 karakter."],
    [/does not exist|schema cache/i, "Tabel belum dibuat. Jalankan supabase-schema.sql di SQL Editor Supabase."],
    [/invalid api key|apikey/i, "API key salah. Gunakan Publishable/anon key di supabase-config.js."],
  ];
  for (const [re, t] of map) if (re.test(m)) return t;
  return m || "Terjadi kesalahan.";
}
function msg(t) { $("authmsg").textContent = t; }
let tt;
function toast(t, err) {
  const el = $("toast");
  el.textContent = t; el.className = "toast" + (err ? " err" : "");
  clearTimeout(tt); tt = setTimeout(() => el.classList.add("hidden"), 3500);
}
// Nonaktifkan tombol selama proses agar tidak terkirim dua kali
async function busy(btn, fn) {
  btn.disabled = true;
  try { await fn(); } catch (e) { toast(errId(e), true); } finally { btn.disabled = false; }
}
function needDb() { if (!sb) { msg("Konfigurasi Supabase belum diisi (supabase-config.js)."); return false; } return true; }

function showState() {
  $("auth").classList.toggle("hidden", !!user);
  $("app").classList.toggle("hidden", !user);
  $("burger").classList.toggle("hidden", !user);
  if (!user) setDrawer(false);
}

async function fetchData() {
  const [a, b, c, d] = await Promise.all([
    sb.from("transactions").select("*").order("transaction_date", { ascending: false }).order("created_at", { ascending: false }),
    sb.from("installments").select("*").order("created_at", { ascending: false }),
    sb.from("orders").select("*").order("created_at", { ascending: false }),
    sb.from("order_payments").select("*").order("created_at", { ascending: false }),
  ]);
  if (a.error || b.error) { toast(errId(a.error || b.error), true); return; }
  const all = a.data || [];
  tx = all.filter((x) => (x.wallet || "main") === "main"); btx = all.filter((x) => x.wallet === "business");
  ins = b.data || [];
  if (c.error || d.error) toast(errId(c.error || d.error), true);
  ords = c.data || []; opay = d.data || [];
  render(); renderBiz();
}

const shown = {};
function countUp(id, to) {
  const el = $(id), from = shown[id] || 0; shown[id] = to;
  if (from === to || matchMedia("(prefers-reduced-motion: reduce)").matches) { el.textContent = fmt(to); return; }
  const t0 = performance.now();
  const step = (t) => { const p = Math.min(1, (t - t0) / 800), e = 1 - Math.pow(1 - p, 3); el.textContent = fmt(from + (to - from) * e); if (p < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

function monthOptions() {
  const sel = $("month"), cur = sel.value || "all";
  const months = [...new Set(tx.map((x) => (x.transaction_date || "").slice(0, 7)).filter(Boolean))];
  const thisMonth = today().slice(0, 7);
  if (!months.includes(thisMonth)) months.push(thisMonth);
  months.sort().reverse();
  sel.innerHTML = '<option value="all">Semua waktu</option>' + months.map((m) => {
    const [y, mo] = m.split("-");
    return `<option value="${m}">${new Date(y, mo - 1).toLocaleDateString("id-ID", { month: "long", year: "numeric" })}</option>`;
  }).join("");
  sel.value = [...sel.options].some((o) => o.value === cur) ? cur : "all";
}

function nextDue(day) {
  const n = new Date(), last = (y, m) => new Date(y, m + 1, 0).getDate();
  let y = n.getFullYear(), m = n.getMonth(), d = Math.min(day, last(y, m));
  if (d < n.getDate()) { m++; if (m > 11) { m = 0; y++; } d = Math.min(day, last(y, m)); }
  return new Date(y, m, d);
}

function render() {
  monthOptions();
  const m = $("month").value;
  const rows = m === "all" ? tx : tx.filter((x) => (x.transaction_date || "").startsWith(m));
  const sum = (t) => rows.filter((x) => x.type === t).reduce((s, x) => s + Number(x.amount), 0);
  const income = sum("income"), expense = sum("expense");
  countUp("income", income);
  countUp("expense", expense);
  countUp("net", income - expense);
  countUp("debt", ins.reduce((s, x) => s + remainOf(x), 0));
  dashExtras(income, expense);

  $("txlist").innerHTML = tx.map((x) => `
    <div class="item">
      <span class="info">${badge(x.payment_method)}<b>${esc(x.name)}</b><br><span class="muted">${fmtDate(x.transaction_date)}${x.account_name ? " · " + esc(x.account_name) : ""}</span></span>
      <span class="side"><b class="${x.type === "income" ? "in" : "out"}">${x.type === "income" ? "+" : "−"}${fmt(x.amount)}</b>
      <button class="danger small" data-deltx="${x.id}" aria-label="Hapus transaksi">Hapus</button></span>
    </div>`).join("") || '<p class="muted">Belum ada transaksi. Tambahkan yang pertama di atas.</p>';

  $("inslist").innerHTML = ins.map((x) => {
    const remain = remainOf(x), total = Number(x.total_amount) || 1;
    const pct = Math.min(100, Math.round(((total - remain) / total) * 100));
    let due = "";
    if (remain > 0) {
      const d = nextDue(Number(x.due_day) || 1), days = Math.round((d - new Date(new Date().toDateString())) / 864e5);
      due = `Jatuh tempo berikutnya: ${d.toLocaleDateString("id-ID", { day: "numeric", month: "short" })} (${days === 0 ? "hari ini" : days + " hari lagi"})`;
    }
    return `
    <div class="item">
      <span class="info"><b>${esc(x.name)}</b> <span class="muted">${esc(x.provider || "")}</span><br>
        ${fmt(x.monthly_amount)} / bulan${x.tenor_months ? " · " + x.tenor_months + " bulan" : ""}<br>
        <span class="bar"><i style="width:${pct}%"></i></span>
        Sisa: <b>${fmt(remain)}</b> · lunas ${pct}%<br><span class="muted">${remain > 0 ? due : "Lunas"}</span></span>
      <span class="side">
        ${remain > 0 ? `<button data-pay="${x.id}">Catat pembayaran</button>` : ""}
        <button class="danger small" data-delins="${x.id}" aria-label="Hapus cicilan">Hapus</button></span>
    </div>`;
  }).join("") || '<p class="muted">Belum ada cicilan.</p>';
}

// ---------- Sapaan, batas pengeluaran, grafik ----------
const nameOf = () => {
  const m = user?.user_metadata || {};
  const n = (m.full_name || m.name || (user?.email || "").split("@")[0] || "").trim();
  return n ? n.charAt(0).toUpperCase() + n.slice(1) : "";
};
const waktu = () => { const h = new Date().getHours(); return h >= 4 && h < 11 ? "pagi" : h >= 11 && h < 15 ? "siang" : h >= 15 && h < 18 ? "sore" : "malam"; };
function updateGreeting() { if (!user) return; $("greet").textContent = `Selamat ${waktu()}, ${nameOf()}`; $("dname").textContent = nameOf() || user.email; }
const limitOf = () => Number(user?.user_metadata?.expense_limit) || 0;

function dashExtras(income, expense) {
  updateGreeting();
  const ym = today().slice(0, 7), limit = limitOf(), sel = $("month").value;
  const cur = (t) => tx.filter((x) => x.type === t && (x.transaction_date || "").startsWith(ym)).reduce((s, x) => s + Number(x.amount), 0);
  const ce = cur("expense"), ci = cur("income"), pct = limit ? Math.round((ce / limit) * 100) : 0;
  const msgs = []; let level = "";
  if (limit && ce > limit) { level = "red"; msgs.push(`Pengeluaran bulan ini melebihi batas sebesar ${fmt(ce - limit)}.`); }
  else if (limit && pct >= 80) { level = "warn"; msgs.push(`Pengeluaran bulan ini sudah ${pct}% dari batas. Sisa ${fmt(limit - ce)}.`); }
  if (ce > ci) { level = "red"; msgs.push("Pengeluaran bulan ini lebih besar dari pemasukan."); }
  const al = $("alert");
  al.className = "alert " + level + (msgs.length ? "" : " hidden");
  al.innerHTML = msgs.map((m) => `<div>${esc(m)}</div>`).join("");
  $("expense").closest("article").classList.toggle("bad", !!limit && sel !== "all" && expense > limit);
  $("net").closest("article").classList.toggle("bad", expense > income);
  if (document.activeElement !== $("limit")) $("limit").value = limit ? fmtNum(limit) : "";
  const bar = $("limitbar");
  bar.style.width = Math.min(100, pct) + "%";
  bar.className = limit && ce > limit ? "over" : limit && pct >= 80 ? "warnb" : "";
  $("limittext").textContent = limit ? `Bulan ini terpakai ${fmt(ce)} dari ${fmt(limit)} (${pct}%).` : "Belum ada batas. Isi batas untuk mendapat peringatan.";
  drawChart(limit);
}

function drawChart(limit) {
  const n = new Date(), keys = [];
  for (let i = 5; i >= 0; i--) { const d = new Date(n.getFullYear(), n.getMonth() - i, 1); keys.push(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`); }
  const data = keys.map((k) => {
    const r = tx.filter((x) => (x.transaction_date || "").startsWith(k));
    const s = (t) => r.filter((x) => x.type === t).reduce((a, x) => a + Number(x.amount), 0);
    return { k, i: s("income"), e: s("expense") };
  });
  if (!data.some((d) => d.i || d.e)) { $("chart").innerHTML = '<p class="muted">Belum ada data untuk 6 bulan terakhir.</p>'; return; }
  const max = Math.max(...data.flatMap((d) => [d.i, d.e]), limit) * 1.1, X0 = 54, W = 540, Y0 = 20, H = 200, g = W / 6;
  const y = (v) => Y0 + H - (v / max) * H, compact = new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 });
  let s = `<svg viewBox="0 0 600 250" role="img" aria-label="Grafik pemasukan dan pengeluaran 6 bulan terakhir">`;
  [0, 0.5, 1].forEach((f) => {
    s += `<line x1="${X0}" x2="${X0 + W}" y1="${y(max * f)}" y2="${y(max * f)}" stroke="#27334a"/><text x="${X0 - 6}" y="${y(max * f) + 4}" text-anchor="end" font-size="11" fill="#a5b5d1">${compact.format(max * f)}</text>`;
  });
  data.forEach((d, j) => {
    const gx = X0 + j * g, over = limit && d.e > limit;
    const bar = (v, x, c, l) => v ? `<rect class="gb" style="animation-delay:${j * 70}ms" x="${x}" y="${y(v)}" width="28" height="${Y0 + H - y(v)}" rx="4" fill="${c}"><title>${l}: ${fmt(v)}</title></rect>` : "";
    s += bar(d.i, gx + 14, "#5fd39a", "Pemasukan") + bar(d.e, gx + 48, over ? "#ff3b57" : "#ff8fa3", over ? "Pengeluaran (melebihi batas)" : "Pengeluaran");
    if (over) s += `<text x="${gx + 62}" y="${y(d.e) - 6}" text-anchor="middle" font-size="15" font-weight="800" fill="#ff3b57">!</text>`;
    const [yy, mm] = d.k.split("-");
    s += `<text x="${gx + g / 2}" y="240" text-anchor="middle" font-size="12" fill="#a5b5d1">${new Date(yy, mm - 1).toLocaleDateString("id-ID", { month: "short" })}</text>`;
  });
  if (limit) s += `<line x1="${X0}" x2="${X0 + W}" y1="${y(limit)}" y2="${y(limit)}" stroke="#f5b84a" stroke-dasharray="6 4"/><text x="${X0 + W}" y="${y(limit) - 5}" text-anchor="end" font-size="12" fill="#f5b84a">Batas ${compact.format(limit)}</text>`;
  $("chart").innerHTML = s + "</svg>";
}

// ---------- Auth ----------
const creds = () => ({ email: $("email").value.trim(), password: $("password").value });
function credsOk(c) {
  if (!c.email || !c.password) { msg("Email dan password harus diisi."); return false; }
  if (c.password.length < 6) { msg("Password minimal 6 karakter."); return false; }
  return true;
}
$("login").onclick = (e) => needDb() && busy(e.target, async () => {
  const c = creds(); if (!credsOk(c)) return;
  const r = await sb.auth.signInWithPassword(c);
  msg(r.error ? errId(r.error) : "");
});
$("signup").onclick = (e) => needDb() && busy(e.target, async () => {
  const c = creds(); if (!credsOk(c)) return;
  const r = await sb.auth.signUp({ ...c, options: { emailRedirectTo: location.origin + location.pathname, data: { full_name: $("fullname").value.trim() } } });
  if (r.error) msg(errId(r.error));
  else if (r.data.user && r.data.user.identities && r.data.user.identities.length === 0) msg("Email ini sudah terdaftar. Silakan Masuk.");
  else msg(r.data.session ? "Pendaftaran berhasil." : "Pendaftaran berhasil. Periksa email Anda untuk konfirmasi.");
});
$("google").onclick = (e) => needDb() && busy(e.target, async () => {
  const r = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname } });
  if (r.error) msg(errId(r.error));
});
$("logout").onclick = (e) => busy(e.target, async () => { await sb.auth.signOut(); });
[$("email"), $("password")].forEach((i) => i.addEventListener("keydown", (e) => e.key === "Enter" && $("login").click()));

// ---------- Transaksi ----------
$("addtx").onclick = (e) => busy(e.target, async () => {
  const amount = parseNum($("txamount").value), name = $("txname").value.trim();
  if (!name || !(amount > 0)) return toast("Nama harus diisi dan jumlah harus lebih dari 0.", true);
  const r = await sb.from("transactions").insert({
    user_id: user.id, name, type: $("txtype").value, amount,
    transaction_date: $("txdate").value || today(), account_name: $("txaccount").value.trim() || null, payment_method: $("txmethod").value || null, wallet: "main",
  });
  if (r.error) throw r.error;
  ["txname", "txamount", "txaccount"].forEach((id) => ($(id).value = ""));
  toast("Transaksi disimpan.");
  await fetchData();
});

// ---------- Cicilan ----------
$("addins").onclick = (e) => busy(e.target, async () => {
  const row = {
    user_id: user.id, name: $("insname").value.trim(), provider: $("insprovider").value.trim() || null,
    total_amount: parseNum($("instotal").value), down_payment: parseNum($("insdown").value) || 0,
    monthly_amount: parseNum($("insmonthly").value), tenor_months: Number($("instenor").value) || null,
    start_date: $("insstart").value || null, due_day: Number($("insdue").value || 1),
  };
  if (!row.name || !(row.total_amount > 0) || !(row.monthly_amount > 0)) return toast("Nama, total, dan cicilan bulanan harus diisi.", true);
  if (row.down_payment > row.total_amount) return toast("DP tidak boleh melebihi nilai total.", true);
  if (!(row.due_day >= 1 && row.due_day <= 31)) return toast("Tanggal jatuh tempo harus 1–31.", true);
  const r = await sb.from("installments").insert(row);
  if (r.error) throw r.error;
  ["insname", "insprovider", "instotal", "insdown", "insmonthly", "instenor", "insstart", "insdue"].forEach((id) => ($(id).value = ""));
  toast("Cicilan disimpan.");
  await fetchData();
});

// Delegasi klik untuk tombol di dalam daftar (tanpa onclick inline)
document.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-pay],button[data-deltx],button[data-delins]");
  if (!b) return;
  busy(b, async () => {
    if (b.dataset.deltx) {
      if (!(await ask({ title: "Hapus transaksi?", text: "Transaksi ini akan dihapus permanen.", ok: "Hapus", danger: true }))) return;
      const r = await sb.from("transactions").delete().eq("id", b.dataset.deltx);
      if (r.error) throw r.error;
    } else if (b.dataset.delins) {
      if (!(await ask({ title: "Hapus cicilan?", text: "Cicilan beserta riwayat pembayarannya akan dihapus permanen.", ok: "Hapus", danger: true }))) return;
      const r = await sb.from("installments").delete().eq("id", b.dataset.delins);
      if (r.error) throw r.error;
    } else {
      const x = ins.find((i) => i.id === b.dataset.pay); if (!x) return;
      const v = await ask({ title: "Catat pembayaran", text: `${x.name} · sisa ${fmt(remainOf(x))}`, input: { value: fmtNum(x.monthly_amount), money: true, placeholder: "Jumlah (Rp)" }, method: true, ok: "Simpan" });
      if (v === null) return;
      const meth = lastMethod;
      const amt = parseNum(v);
      if (!(amt > 0)) return toast("Jumlah harus lebih dari 0.", true);
      if (amt > remainOf(x) && !(await ask({ title: "Melebihi sisa cicilan", text: "Jumlah yang dimasukkan lebih besar dari sisa cicilan. Lanjutkan?", ok: "Lanjutkan" }))) return;
      // paid_amount diperbarui otomatis oleh trigger database
      const r = await sb.from("installment_payments").insert({ user_id: user.id, installment_id: x.id, amount: amt, payment_date: today(), payment_method: meth || null });
      if (r.error) throw r.error;
      toast("Pembayaran dicatat.");
    }
    await fetchData();
  });
});
$("month").onchange = render;

// ---------- Navigasi ----------
const drawer = $("drawer");
function setDrawer(open) {
  drawer.classList.toggle("open", open); $("scrim").classList.toggle("open", open);
  $("burger").setAttribute("aria-expanded", String(open)); $("burger").setAttribute("aria-label", open ? "Tutup menu" : "Buka menu");
  document.body.classList.toggle("lock", open);
}
$("burger").onclick = () => setDrawer(!drawer.classList.contains("open"));
$("scrim").onclick = () => setDrawer(false);
document.addEventListener("keydown", (e) => e.key === "Escape" && setDrawer(false));
const tabs = [...drawer.querySelectorAll("[data-tab]")];
let tabIdx = 0;
tabs.forEach((b, i) => {
  b.onclick = () => {
    setDrawer(false);
    if (i === tabIdx) return;
    const dir = i > tabIdx ? "in-r" : "in-l"; tabIdx = i;
    tabs.forEach((n) => n.classList.toggle("active", n === b));
    document.querySelectorAll(".view").forEach((v) => v.classList.add("hidden"));
    const v = $(b.dataset.tab);
    v.classList.remove("hidden", "in-l", "in-r");
    void v.offsetWidth; // ulang animasi
    v.classList.add(dir);
  };
});

// ---------- Dompet usaha dan pelanggan ----------
const ordRemain = (o) => Math.max(Number(o.total_amount) - Number(o.paid_amount || 0), 0);
const kindLbl = { dp: "DP", cicilan: "Cicilan", pelunasan: "Pelunasan" };
const daysTo = (s) => Math.round((new Date(s + "T00:00:00") - new Date(new Date().toDateString())) / 864e5);
const whenTxt = (d) => (d < 0 ? `lewat ${-d} hari` : d === 0 ? "hari ini" : `${d} hari lagi`);
function ordStatus(o) {
  const p = Number(o.paid_amount), t = Number(o.total_amount);
  return o.done ? ["Selesai", "done"] : t > 0 && p >= t ? ["Lunas", "paid"] : p > 0 ? ["DP", "dp"] : ["Belum bayar", "none"];
}
function reminders() {
  const out = []; let red = false;
  ords.filter((o) => !o.done && o.schedule_date).forEach((o) => {
    const d = daysTo(o.schedule_date);
    if (d > (o.remind_days ?? 1)) return;
    if (d <= 0) red = true;
    const rem = ordRemain(o);
    out.push(`Pesanan ${o.customer_name}: ${whenTxt(d)} (${fmtDate(o.schedule_date)})${rem > 0 ? `, sisa bayar ${fmt(rem)}` : ", sudah lunas"}.`);
  });
  return { out, level: red ? "red" : "warn" };
}
function setAlert(el, msgs, level) {
  el.className = "alert " + level + (msgs.length ? "" : " hidden");
  el.innerHTML = msgs.map((m) => `<div>${esc(m)}</div>`).join("");
}
function renderBiz() {
  const pays = opay.map((p) => { const o = ords.find((x) => x.id === p.order_id); return { id: p.id, name: `${o ? o.customer_name : "Pelanggan"} · ${kindLbl[p.kind] || "Bayar"}`, type: "income", amount: p.amount, transaction_date: p.payment_date, created_at: p.created_at, payment_method: p.payment_method, src: "op" }; });
  const all = [...btx.map((x) => ({ ...x, src: "tx" })), ...pays].sort((a, b) => (b.transaction_date + b.created_at).localeCompare(a.transaction_date + a.created_at));
  const sum = (t) => all.filter((x) => x.type === t).reduce((s, x) => s + Number(x.amount), 0), inc = sum("income"), exp = sum("expense");
  countUp("binc", inc); countUp("bexp", exp); countUp("bnet", inc - exp); countUp("brec", ords.reduce((s, o) => s + ordRemain(o), 0));
  $("bnet").closest("article").classList.toggle("bad", exp > inc);
  $("bxlist").innerHTML = all.map((x) => `<div class="item"><span class="info">${badge(x.payment_method)}<b>${esc(x.name)}</b>${x.src === "op" ? ' <span class="tag t-paid">dari pelanggan</span>' : ""}<br><span class="muted">${fmtDate(x.transaction_date)}</span></span><span class="side"><b class="${x.type === "income" ? "in" : "out"}">${x.type === "income" ? "+" : "−"}${fmt(x.amount)}</b>${x.src === "tx" ? `<button class="danger small" data-delbx="${x.id}">Hapus</button>` : ""}</span></div>`).join("") || '<p class="muted">Belum ada transaksi usaha.</p>';
  const rem = reminders();
  [$("custalert"), $("bizalert"), $("dashrem")].forEach((el) => setAlert(el, rem.out, rem.level));
  $("remcnt").textContent = rem.out.length; $("remcnt").classList.toggle("hidden", !rem.out.length);
  const sorted = [...ords].sort((a, b) => a.done - b.done || (a.schedule_date || "9999").localeCompare(b.schedule_date || "9999"));
  $("ordlist").innerHTML = sorted.map((o) => {
    const [st, cls] = ordStatus(o), rm = ordRemain(o), pct = Math.min(100, Math.round((Number(o.paid_amount) / (Number(o.total_amount) || 1)) * 100));
    const ps = opay.filter((p) => p.order_id === o.id).map((p) => `<div class="pl">${badge(p.payment_method)}<span>${kindLbl[p.kind] || "Bayar"} ${fmt(p.amount)} · ${fmtDate(p.payment_date)}</span></div>`).join("");
    return `<div class="item"><span class="info"><b>${esc(o.customer_name)}</b> <span class="tag t-${cls}">${st}</span>${o.phone ? `<br><a class="muted" href="tel:${esc(o.phone)}">${esc(o.phone)}</a>` : ""}${o.details ? `<br>${esc(o.details)}` : ""}<br>Total ${fmt(o.total_amount)} · Terbayar ${fmt(o.paid_amount)} · Sisa <b>${fmt(rm)}</b><div class="bar"><i style="width:${pct}%"></i></div>${o.schedule_date ? `<span class="muted">Jadwal ${fmtDate(o.schedule_date)}${o.done ? "" : " (" + whenTxt(daysTo(o.schedule_date)) + ")"} · pengingat H-${o.remind_days}</span>` : ""}${ps}</span><span class="side">${rm > 0 && !o.done ? `<button data-opay="${o.id}">Bayar / DP</button><button class="secondary" data-olunas="${o.id}">Lunasi</button>` : ""}<button class="secondary small" data-odone="${o.id}">${o.done ? "Buka lagi" : "Selesai"}</button><button class="danger small" data-odel="${o.id}">Hapus</button></span></div>`;
  }).join("") || '<p class="muted">Belum ada pesanan pelanggan.</p>';
}

$("addbx").onclick = (e) => busy(e.target, async () => {
  const amount = parseNum($("bxamount").value), name = $("bxname").value.trim();
  if (!name || !(amount > 0)) return toast("Keterangan harus diisi dan jumlah harus lebih dari 0.", true);
  const r = await sb.from("transactions").insert({ user_id: user.id, name, type: $("bxtype").value, amount, transaction_date: $("bxdate").value || today(), payment_method: $("bxmethod").value || null, wallet: "business" });
  if (r.error) throw r.error;
  ["bxname", "bxamount"].forEach((id) => ($(id).value = ""));
  toast("Transaksi usaha disimpan."); await fetchData();
});

$("addord").onclick = (e) => busy(e.target, async () => {
  const name = $("ocname").value.trim(), total = parseNum($("octotal").value), dp = parseNum($("ocdp").value) || 0;
  if (!name || !(total > 0)) return toast("Nama pelanggan dan total pesanan harus diisi.", true);
  if (dp > total) return toast("DP tidak boleh melebihi total pesanan.", true);
  const r = await sb.from("orders").insert({ user_id: user.id, customer_name: name, phone: $("ocphone").value.trim() || null, details: $("ocdetails").value.trim() || null, total_amount: total, schedule_date: $("ocdate").value || null, remind_days: Number($("ocremind").value) }).select("id").single();
  if (r.error) throw r.error;
  if (dp > 0) {
    const p = await sb.from("order_payments").insert({ user_id: user.id, order_id: r.data.id, amount: dp, kind: dp >= total ? "pelunasan" : "dp", payment_method: $("ocmethod").value || null, payment_date: today() });
    if (p.error) throw p.error;
  }
  ["ocname", "ocphone", "ocdetails", "octotal", "ocdp", "ocdate"].forEach((id) => ($(id).value = ""));
  toast("Pesanan disimpan."); await fetchData();
});

async function payOrder(o, full) {
  const remain = ordRemain(o), first = Number(o.paid_amount) === 0;
  const v = await ask({ title: full ? "Lunasi pesanan" : first ? "Catat DP" : "Catat pembayaran", text: `${o.customer_name} · sisa ${fmt(remain)}`, input: { value: full || !first ? fmtNum(remain) : "", money: true, placeholder: "Jumlah (Rp)" }, method: true, ok: "Simpan" });
  if (v === null) return;
  const meth = lastMethod, amt = parseNum(v);
  if (!(amt > 0)) return toast("Jumlah harus lebih dari 0.", true);
  if (amt > remain && !(await ask({ title: "Melebihi sisa pembayaran", text: "Jumlah yang dimasukkan lebih besar dari sisa. Lanjutkan?", ok: "Lanjutkan" }))) return;
  const kind = amt >= remain ? "pelunasan" : first ? "dp" : "cicilan";
  const r = await sb.from("order_payments").insert({ user_id: user.id, order_id: o.id, amount: amt, kind, payment_method: meth || null, payment_date: today() });
  if (r.error) throw r.error;
  toast(kind === "pelunasan" ? "Pesanan lunas." : "Pembayaran dicatat.");
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-opay],[data-olunas],[data-odone],[data-odel],[data-delbx]");
  if (!b) return;
  const d = b.dataset;
  busy(b, async () => {
    if (d.delbx) {
      if (!(await ask({ title: "Hapus transaksi usaha?", text: "Transaksi ini akan dihapus permanen.", ok: "Hapus", danger: true }))) return;
      const r = await sb.from("transactions").delete().eq("id", d.delbx); if (r.error) throw r.error;
    } else if (d.odel) {
      if (!(await ask({ title: "Hapus pesanan?", text: "Pesanan beserta riwayat pembayarannya akan dihapus, dan pemasukan usaha dari pesanan ini ikut hilang.", ok: "Hapus", danger: true }))) return;
      const r = await sb.from("orders").delete().eq("id", d.odel); if (r.error) throw r.error;
    } else if (d.odone) {
      const o = ords.find((x) => x.id === d.odone); if (!o) return;
      const r = await sb.from("orders").update({ done: !o.done }).eq("id", o.id); if (r.error) throw r.error;
    } else {
      const o = ords.find((x) => x.id === (d.opay || d.olunas)); if (!o) return;
      await payOrder(o, !!d.olunas);
    }
    await fetchData();
  });
});

// ---------- Mata uang ----------
const CODES = ["IDR", "USD", "EUR", "GBP", "JPY", "SGD", "MYR", "THB", "VND", "PHP", "KRW", "CNY", "HKD", "TWD", "INR", "AUD", "NZD", "CAD", "CHF", "SAR", "AED", "QAR", "KWD", "TRY", "EGP", "ZAR", "BRL", "MXN", "RUB", "SEK", "NOK", "DKK", "PLN", "CZK", "BND", "PKR", "BDT"];
const cname = (() => { try { const d = new Intl.DisplayNames(["id"], { type: "currency" }); return (c) => d.of(c); } catch { return () => ""; } })();
for (const id of ["fromcur", "tocur"]) CODES.forEach((c) => $(id).add(new Option(`${c} · ${cname(c)}`, c)));
$("fromcur").value = "IDR"; $("tocur").value = "USD";

async function getJSON(url) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 8000);
  try { const r = await fetch(url, { signal: ctl.signal }); if (!r.ok) throw Error("HTTP " + r.status); return await r.json(); } finally { clearTimeout(t); }
}
// Beberapa sumber dicoba berurutan; jika satu gagal otomatis pindah ke berikutnya
const SOURCES = [
  { n: "Frankfurter", f: async (a, b) => { const d = await getJSON(`https://api.frankfurter.dev/v1/latest?base=${a}&symbols=${b}`); return { rate: d.rates[b], date: d.date }; } },
  { n: "ExchangeRate-API", f: async (a, b) => { const d = await getJSON(`https://open.er-api.com/v6/latest/${a}`); if (d.result !== "success") throw Error("gagal"); return { rate: d.rates[b], date: (d.time_last_update_utc || "").slice(5, 16) }; } },
  { n: "currency-api", f: async (a, b) => { const d = await getJSON(`https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${a.toLowerCase()}.min.json`); return { rate: d[a.toLowerCase()][b.toLowerCase()], date: d.date }; } },
];
async function getRate(a, b) {
  for (const s of SOURCES) { try { const r = await s.f(a, b); if (Number.isFinite(r.rate) && r.rate > 0) return { ...r, source: s.n }; } catch {} }
  throw Error("Semua sumber kurs tidak dapat dihubungi. Periksa koneksi internet lalu coba lagi.");
}
$("swap").onclick = () => { const f = $("fromcur").value; $("fromcur").value = $("tocur").value; $("tocur").value = f; $("convert").click(); };
$("convert").onclick = (e) => busy(e.target, async () => {
  const amt = parseNum($("curamount").value), from = $("fromcur").value, to = $("tocur").value;
  if (!Number.isFinite(amt) || amt < 0) return toast("Masukkan jumlah yang valid.", true);
  const f2 = (n, d = 4) => n.toLocaleString("id-ID", { maximumFractionDigits: d });
  if (from === to) { $("curresult").textContent = `${f2(amt)} ${from} = ${f2(amt)} ${to}`; $("curupdated").textContent = ""; return; }
  $("curresult").textContent = "Mengambil kurs..."; $("curupdated").textContent = "";
  try {
    const r = await getRate(from, to);
    $("curresult").textContent = `${f2(amt)} ${from} = ${f2(amt * r.rate)} ${to}`;
    $("curupdated").textContent = `1 ${from} = ${f2(r.rate, 6)} ${to} · Tanggal kurs: ${r.date} · Sumber: ${r.source}`;
  } catch (err) { $("curresult").textContent = "Konversi gagal"; $("curupdated").textContent = err.message; }
});

// ---------- Aplikasi yang bisa dipasang (PWA) ----------
if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});
const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
let deferred = null;
if (standalone) $("install").classList.add("hidden");
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; });
window.addEventListener("appinstalled", () => { $("install").classList.add("hidden"); toast("Aplikasi terpasang."); });
$("install").onclick = async () => {
  setDrawer(false);
  if (deferred) { deferred.prompt(); await deferred.userChoice; deferred = null; return; }
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  await ask({ title: "Pasang aplikasi", cancel: false, ok: "Mengerti",
    text: ios ? "Buka lewat Safari, ketuk tombol Bagikan, lalu pilih 'Tambahkan ke Layar Utama'."
              : "Buka menu browser (titik tiga) lalu pilih 'Instal aplikasi' atau 'Tambahkan ke layar utama'. Aplikasi harus dibuka lewat alamat https." });
};
[["txmethod", "txbadge"], ["bxmethod", "bxbadge"], ["ocmethod", "ocbadge"], ["msel", "mbadge"]].forEach(([s, b]) => methodSelect($(s), $(b)));
document.querySelectorAll(".money, #minput").forEach(moneyInput);
$("bxdate").value = today();

// ---------- Inisialisasi ----------
$("txdate").value = today();
showState();
if (!sb) msg("Konfigurasi Supabase belum diisi (supabase-config.js).");
else sb.auth.onAuthStateChange((_e, s) => {
  user = s?.user || null;
  showState();
  if (user) setTimeout(fetchData, 0); // hindari memanggil Supabase langsung di dalam callback auth
  else { tx = []; ins = []; btx = []; ords = []; opay = []; }
});
