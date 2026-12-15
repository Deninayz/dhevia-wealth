const $ = (id) => document.getElementById(id);
const cfg = window.DHEVIA_SUPABASE_URL?.startsWith("https://") && window.DHEVIA_SUPABASE_KEY && !window.DHEVIA_SUPABASE_KEY.startsWith("MASUKKAN");
const baseUrl = String(window.DHEVIA_SUPABASE_URL || "").replace(/\/(rest|auth)\/v1\/?$/, "").replace(/\/+$/, "");
const sb = cfg && window.supabase ? window.supabase.createClient(baseUrl, window.DHEVIA_SUPABASE_KEY) : null;

let user = null, tx = [], ins = [], btx = [], ords = [], opay = [], savings = [], ipay = [];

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
  ["hdr", "bnav"].forEach((i) => $(i).classList.toggle("hidden", !user));
  if (!user) setDrawer(false);
}

async function fetchData() {
  if (!user || !(await loadHousehold())) return;
  const [a, b, c, d, e, f, g] = await Promise.all([
    sb.from("transactions").select("*").order("transaction_date", { ascending: false }).order("created_at", { ascending: false }),
    sb.from("installments").select("*").order("created_at", { ascending: false }),
    sb.from("orders").select("*").order("created_at", { ascending: false }),
    sb.from("order_payments").select("*").order("created_at", { ascending: false }),
    sb.from("savings_goals").select("*").order("created_at", { ascending: false }),
    sb.from("savings_contributions").select("*").order("contribution_date", { ascending: false }),
    sb.from("installment_payments").select("*").order("created_at", { ascending: false }),
  ]);
  if (a.error || b.error) { toast(errId(a.error || b.error), true); return; }
  const all = a.data || [];
  tx = all.filter((x) => (x.wallet || "main") === "main"); btx = all.filter((x) => x.wallet === "business");
  ins = b.data || [];
  if (c.error || d.error) toast(errId(c.error || d.error), true);
  ords = c.data || []; opay = d.data || [];
  if (e.error || f.error) { toast("Fitur tabungan belum siap. Jalankan pembaruan supabase-schema.sql di Supabase.", true); savings = []; }
  else savings = (e.data || []).map((g) => ({ ...g, contributions: (f.data || []).filter((p) => p.goal_id === g.id) }));
  ipay = g.data || [];
  fillWallets(); render(); renderBiz(); renderHistory(); renderReport(); renderCalendar();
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

  $("txlist").innerHTML = tx.slice(0, 5).map((x) => `
    <div class="item">
      <span class="info">${badge(x.payment_method)}<b>${esc(x.name)}</b><br><span class="muted">${fmtDate(x.transaction_date)}${x.account_name ? " · " + esc(x.account_name) : ""}${esc(who(x))}</span></span>
      <span class="side"><b class="${x.type === "income" ? "in" : "out"}">${x.type === "income" ? "+" : "−"}${fmt(x.amount)}</b>
      <button class="secondary small" data-edtx="${x.id}" aria-label="Ubah transaksi">Ubah</button> <button class="danger small" data-deltx="${x.id}" aria-label="Hapus transaksi">Hapus</button></span>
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
        ${fmt(x.monthly_amount)} / bulan${x.tenor_months ? " · " + x.tenor_months + " bulan" : ""}<br>${insLine(x)}
        <span class="bar"><i style="width:${pct}%"></i></span>
        Sisa: <b>${fmt(remain)}</b> · lunas ${pct}%<br><span class="muted">${remain > 0 ? due : "Lunas"}</span></span>
      <span class="side">
        ${remain > 0 ? `<button data-pay="${x.id}">Catat pembayaran</button>` : ""}
        <button class="danger small" data-delins="${x.id}" aria-label="Hapus cicilan">Hapus</button></span>
    </div>`;
  }).join("") || '<p class="muted">Belum ada cicilan.</p>';
  renderSavings(); renderBoard();
}

function renderSavings() {
  const host = $("svlist");
  if (!host) return;
  host.innerHTML = savings.map((g) => {
    const target = Number(g.target_amount) || 0, saved = Number(g.saved_amount) || 0;
    const pct = target > 0 ? Math.min(100, Math.round(saved / target * 100)) : 0;
    let need = ""; if (g.target_date && saved < target) { const mo = Math.max(1, Math.round((new Date(g.target_date + "T00:00:00") - new Date()) / 2629800000)); need = ` · perlu ± ${fmt(Math.ceil((target - saved) / mo))}/bulan`; }
    const history = (g.contributions || []).slice(0, 4).map((p) =>
      `<div class="pl"><span>${fmtDate(p.contribution_date)} · ${fmt(p.amount)}${p.notes ? " · " + esc(p.notes) : ""}</span></div>`).join("");
    return `<div class="item savings-item">
      <span class="info"><b>${esc(g.name)}</b><br><span class="muted">Terkumpul ${fmt(saved)} dari ${fmt(target)}${g.target_date ? " · Target " + fmtDate(g.target_date) : ""}</span>
      <span class="bar"><i style="width:${pct}%"></i></span><span class="muted">${pct}% tercapai${need}</span>${history}</span>
      <span class="side"><button data-svadd="${g.id}">Tambah setoran</button><button class="danger small" data-svdel="${g.id}">Hapus</button></span>
    </div>`;
  }).join("") || '<p class="muted">Belum ada target tabungan. Buat target pertama Anda di atas.</p>';
}

// ---------- Sapaan, batas pengeluaran, grafik ----------
const nameOf = () => {
  const m = user?.user_metadata || {};
  const n = (m.full_name || m.name || (user?.email || "").split("@")[0] || "").trim();
  return n ? n.charAt(0).toUpperCase() + n.slice(1) : "";
};
const waktu = () => { const h = new Date().getHours(); return h >= 4 && h < 11 ? "pagi" : h >= 11 && h < 15 ? "siang" : h >= 15 && h < 18 ? "sore" : "malam"; };
function updateGreeting() { if (!user) return; const n = nameOf() || user.email; $("greet").textContent = `Selamat ${waktu()}`; $("dname").textContent = n; $("avatar").textContent = n.charAt(0).toUpperCase(); }
const limitOf = () => Number(appCfg().expense_limit) || 0;

function dashExtras(income, expense) {
  updateGreeting();
  const ym = today().slice(0, 7), limit = limitOf(), sel = $("month").value;
  const cur = (t) => tx.filter((x) => x.type === t && (x.transaction_date || "").startsWith(ym)).reduce((s, x) => s + Number(x.amount), 0);
  const ce = cur("expense"), ci = cur("income"), pct = limit ? Math.round((ce / limit) * 100) : 0;
  const msgs = []; let level = "";
  if (limit && ce > limit) { level = "red"; msgs.push(`Pengeluaran bulan ini melebihi batas sebesar ${fmt(ce - limit)}.`); }
  else if (limit && pct >= 80) { level = "warn"; msgs.push(`Pengeluaran bulan ini sudah ${pct}% dari batas. Sisa ${fmt(limit - ce)}.`); }
  if (ce > ci) { level = "red"; msgs.push("Pengeluaran bulan ini lebih besar dari pemasukan."); }
  else if (ci > 0 && ce / ci >= 0.8) { if (level !== "red") level = "warn"; msgs.push(`Pengeluaran bulan ini sudah ${Math.round((ce / ci) * 100)}% dari pemasukan. Saldo bersih tinggal ${fmt(ci - ce)}.`); }
  const dd0 = today(), nx = new Date(); nx.setDate(nx.getDate() + 1); const dd1 = `${nx.getFullYear()}-${pad(nx.getMonth() + 1)}-${pad(nx.getDate())}`;
  myRems().filter((r) => r.date === dd0 || r.date === dd1).forEach((r) => { msgs.push(`Pengingat ${r.date === dd0 ? "hari ini" : "besok"}: ${r.title}.`); if (!level) level = "warn"; });
  ins.filter((x) => remainOf(x) > 0).forEach((x) => { const dl = Math.round((nextDue(Number(x.due_day) || 1) - new Date(new Date().toDateString())) / 864e5); if (dl <= 3) { msgs.push(`Cicilan ${x.name} jatuh tempo ${dl === 0 ? "hari ini" : dl + " hari lagi"}.`); if (!level) level = "warn"; } });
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

function drawChart() { drawDonut(); }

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
  const amount = parseNum($("txamount").value), name = $("txnam
