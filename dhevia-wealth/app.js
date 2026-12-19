const $ = (id) => document.getElementById(id);
const cfg = window.DHEVIA_SUPABASE_URL?.startsWith("https://") && window.DHEVIA_SUPABASE_KEY && !/^(MASUKKAN|GANTI)/i.test(window.DHEVIA_SUPABASE_KEY);
const baseUrl = String(window.DHEVIA_SUPABASE_URL || "").replace(/\/(rest|auth)\/v1\/?$/, "").replace(/\/+$/, "");
const APP_VERSION = "14.0";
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
  card: ["Kartu debit / bank", "#4B5563", "#fff", "other", "Kartu"], other: ["Lainnya", "#64748B", "#fff", "other", "Lain"],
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
function needDb() { if (!sb) { msg("Kunci Supabase di file supabase-config.js belum diisi atau masih contoh (GANTI_DENGAN...). Isi dengan Project URL dan Publishable key dari Supabase, lalu muat ulang."); return false; } return true; }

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
      due = `Tanggal jatuh tempo berikutnya: ${d.toLocaleDateString("id-ID", { day: "numeric", month: "short" })} (${days === 0 ? "hari ini" : days + " hari lagi"})`;
    }
    return `
    <div class="item">
      <span class="info"><b>${esc(x.name)}</b> <span class="muted">${esc(x.provider || "")}</span><br>
        ${fmt(x.monthly_amount)} / bulan${x.tenor_months ? " · jangka waktu " + x.tenor_months + " bulan" : ""}<br>${insLine(x)}
        <span class="bar"><i style="width:${pct}%"></i></span>
        Sisa pinjaman: <b>${fmt(remain)}</b> · lunas ${pct}%<br><span class="muted">${remain > 0 ? due : "Lunas"}</span></span>
      <span class="side">
        ${remain > 0 ? `<button data-pay="${x.id}">Bayar angsuran</button>` : ""}
        <button class="danger small" data-delins="${x.id}" aria-label="Hapus pinjaman">Hapus</button></span>
    </div>`;
  }).join("") || '<p class="muted">Belum ada data pinjaman.</p>';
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
function updateGreeting() { if (!user) return; const n = nameOf() || user.email; $("greet").textContent = bdayInfo()?.today ? "Selamat ulang tahun" : `Selamat ${waktu()}`; $("dname").textContent = n; applyAvatar(n); renderBday(); }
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
  ins.filter((x) => remainOf(x) > 0).forEach((x) => { const dl = Math.round((nextDue(Number(x.due_day) || 1) - new Date(new Date().toDateString())) / 864e5); if (dl <= 3) { msgs.push(`Angsuran ${x.name} jatuh tempo ${dl === 0 ? "hari ini" : dl + " hari lagi"}.`); if (!level) level = "warn"; } });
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
  const amount = parseNum($("txamount").value), name = $("txname").value.trim();
  if (!name || !(amount > 0)) return toast("Nama harus diisi dan jumlah harus lebih dari 0.", true);
  const r = await sb.from("transactions").insert({
    user_id: user.id, name, type: $("txtype").value, amount,
    transaction_date: $("txdate").value || today(), account_name: $("txaccount").value.trim() || null, payment_method: $("txmethod").value || null, wallet: "main",
  });
  if (r.error) throw r.error;
  ["txname", "txamount"].forEach((id) => ($(id).value = ""));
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
  if (!row.name || !(row.total_amount > 0) || !(row.monthly_amount > 0)) return toast("Nama, total pinjaman, dan angsuran bulanan harus diisi.", true);
  if (row.down_payment > row.total_amount) return toast("DP tidak boleh melebihi total pinjaman.", true);
  if (!(row.due_day >= 1 && row.due_day <= 31)) return toast("Tanggal jatuh tempo harus 1–31.", true);
  const r = await sb.from("installments").insert(row);
  if (r.error) throw r.error;
  ["insname", "insprovider", "instotal", "insdown", "insmonthly", "instenor", "insstart", "insdue"].forEach((id) => ($(id).value = ""));
  toast("Pinjaman disimpan.");
  await fetchData();
});

// ---------- Target tabungan ----------
$("addsv").onclick = (e) => busy(e.target, async () => {
  const name = $("svname").value.trim(), target = parseNum($("svtarget").value);
  if (!name || !(target > 0)) return toast("Isi nama target dan nominal lebih dari 0.", true);
  const r = await sb.from("savings_goals").insert({
    user_id: user.id, name, target_amount: target, target_date: $("svdate").value || null
  });
  if (r.error) throw r.error;
  ["svname", "svtarget", "svdate"].forEach((id) => ($(id).value = ""));
  toast("Target tabungan dibuat."); await fetchData();
});

// Delegasi klik untuk tombol di dalam daftar (tanpa onclick inline)
document.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-pay],button[data-deltx],button[data-delins],button[data-svadd],button[data-svdel]");
  if (!b) return;
  busy(b, async () => {
    if (b.dataset.svdel) {
      const g = savings.find((x) => x.id === b.dataset.svdel); if (!g) return;
      if (!(await ask({ title: "Hapus target tabungan?", text: "Target dan seluruh riwayat setorannya akan dihapus permanen.", ok: "Hapus", danger: true }))) return;
      const r = await sb.from("savings_goals").delete().eq("id", g.id); if (r.error) throw r.error;
    } else if (b.dataset.svadd) {
      const g = savings.find((x) => x.id === b.dataset.svadd); if (!g) return;
      const v = await ask({ title: "Tambah setoran tabungan", text: `${g.name} · terkumpul ${fmt(g.saved_amount)} dari ${fmt(g.target_amount)}`, input: { value: "", money: true, placeholder: "Jumlah setoran (Rp)" }, ok: "Simpan" });
      if (v === null) return;
      const amount = parseNum(v);
      if (!(amount > 0)) return toast("Jumlah setoran harus lebih dari 0.", true);
      const r = await sb.from("savings_contributions").insert({ user_id: user.id, goal_id: g.id, amount, contribution_date: today() });
      if (r.error) throw r.error;
      toast("Setoran tabungan dicatat.");
    } else if (b.dataset.deltx) {
      if (!(await ask({ title: "Hapus transaksi?", text: "Transaksi ini akan dihapus permanen.", ok: "Hapus", danger: true }))) return;
      const r = await sb.from("transactions").delete().eq("id", b.dataset.deltx);
      if (r.error) throw r.error;
    } else if (b.dataset.delins) {
      if (!(await ask({ title: "Hapus pinjaman?", text: "Pinjaman beserta riwayat pembayarannya akan dihapus permanen.", ok: "Hapus", danger: true }))) return;
      const r = await sb.from("installments").delete().eq("id", b.dataset.delins);
      if (r.error) throw r.error;
    } else {
      const x = ins.find((i) => i.id === b.dataset.pay); if (!x) return;
      const v = await ask({ title: "Pembayaran angsuran", text: `${x.name} · sisa pinjaman ${fmt(remainOf(x))}`, input: { value: fmtNum(x.monthly_amount), money: true, placeholder: "Jumlah (Rp)" }, method: true, ok: "Simpan" });
      if (v === null) return;
      const meth = lastMethod;
      const amt = parseNum(v);
      if (!(amt > 0)) return toast("Jumlah harus lebih dari 0.", true);
      if (amt > remainOf(x) && !(await ask({ title: "Melebihi sisa pinjaman", text: "Jumlah yang dimasukkan lebih besar dari sisa pinjaman. Lanjutkan?", ok: "Lanjutkan" }))) return;
      // paid_amount diperbarui otomatis oleh trigger database
      const r = await sb.from("installment_payments").insert({ user_id: user.id, installment_id: x.id, amount: amt, payment_date: today(), payment_method: meth || null });
      if (r.error) throw r.error;
      toast("Pembayaran angsuran dicatat.");
    }
    await fetchData();
  });
});
$("month").onchange = render;

// ---------- Navigasi (bar bawah) ----------
function setDrawer(open) { $("sheet").classList.toggle("hidden", !open); }
const ORDER = ["dashboard", "transactions", "installments", "business", "customers", "report", "currency", "savings", "history", "calendar", "members", "theme", "budget", "accounts", "plan", "profile", "loans", "loandetail"];
let curView = "dashboard";
function go(id) {
  if (!$(id)) return;
  const dir = ORDER.indexOf(id) >= ORDER.indexOf(curView) ? "in-r" : "in-l"; curView = id;
  document.querySelectorAll(".view").forEach((v) => v.classList.add("hidden"));
  const v = $(id); v.classList.remove("hidden", "in-l", "in-r"); void v.offsetWidth; v.classList.add(dir);
  document.querySelectorAll("#bnav [data-go]").forEach((b) => b.classList.toggle("active", b.dataset.go === ({ customers: "business", installments: "loans", loandetail: "loans", plan: "loans" }[id] || id)));
  document.querySelectorAll(".seg [data-go]").forEach((b) => b.classList.toggle("on", b.dataset.go === id));
  if (id === "calendar") renderCalendar(); if (id === "report") renderReport(); if (id === "history") renderHistory(); if (id === "members") renderMembers(); if (id === "theme") renderThemeUI(); if (id === "budget") renderBudget(); if (id === "accounts") renderAccounts(); if (id === "plan") renderPlan(); if (id === "installments") renderHub(); if (id === "dashboard") renderFlow(); if (id === "profile") renderProfile(); if (id === "loans") renderLoans(); if (id === "loandetail") renderLoanDetail();
  scrollTo({ top: 0 });
}
document.addEventListener("click", (e) => { const b = e.target.closest("[data-go]"); if (b) go(b.dataset.go); });
$("avatar").onclick = () => go("profile");
$("sclose").onclick = () => setDrawer(false);
$("sheet").onclick = (e) => e.target === $("sheet") && setDrawer(false);
document.addEventListener("keydown", (e) => e.key === "Escape" && (setDrawer(false), closeDD()));

// ---------- Riwayat (tabel terpisah) ----------
const CAT = { tx: "Transaksi", biz: "Usaha", kredit: "Pinjaman", tabungan: "Tabungan" };
let hf = "tx";
function renderHistory() {
  const r = [];
  tx.forEach((x) => r.push({ d: x.transaction_date, k: x.created_at, c: "tx", n: x.name + who(x), m: x.payment_method, s: x.type === "income" ? 1 : -1, a: x.amount, del: "data-deltx", id: x.id }));
  btx.forEach((x) => r.push({ d: x.transaction_date, k: x.created_at, c: "biz", n: x.name, m: x.payment_method, s: x.type === "income" ? 1 : -1, a: x.amount, del: "data-delbx", id: x.id }));
  opay.forEach((p) => { const o = ords.find((x) => x.id === p.order_id); r.push({ d: p.payment_date, k: p.created_at, c: "biz", n: `${o ? o.customer_name : "Pelanggan"} · ${kindLbl[p.kind] || "Bayar"}`, m: p.payment_method, s: 1, a: p.amount }); });
  ipay.forEach((p) => { const i = ins.find((x) => x.id === p.installment_id); r.push({ d: p.payment_date, k: p.created_at, c: "kredit", n: `Angsuran · ${i ? i.name : ""}`, m: p.payment_method, s: -1, a: p.amount }); });
  savings.forEach((g) => (g.contributions || []).forEach((p) => r.push({ d: p.contribution_date, k: p.created_at, c: "tabungan", n: `Setoran · ${g.name}`, s: 0, a: p.amount })));
  r.sort((a, b) => ((b.d || "") + (b.k || "")).localeCompare((a.d || "") + (a.k || "")));
  $("hchips").innerHTML = Object.entries(CAT).map(([k, l]) => `<button class="chip${hf === k ? " on" : ""}" data-hf="${k}">${l}</button>`).join("");
  const rows = r.filter((x) => x.c === hf);
  $("hbody").innerHTML = rows.map((x) => `<tr><td>${fmtDate(x.d)}</td><td>${badge(x.m)}${esc(x.n)}</td><td><span class="tag cat-${x.c}">${CAT[x.c]}</span></td><td class="r ${x.s > 0 ? "in" : x.s < 0 ? "out" : "sv"}">${x.s > 0 ? "+" : x.s < 0 ? "−" : ""}${fmt(x.a)}</td><td>${x.c === "tx" ? `<button class="secondary small" data-edtx="${x.id}" aria-label="Ubah">✎</button> ` : ""}${x.del ? `<button class="danger small" ${x.del}="${x.id}" aria-label="Hapus">✕</button>` : ""}</td></tr>`).join("") || '<tr><td colspan="5" class="muted">Belum ada riwayat.</td></tr>';
}
document.addEventListener("click", (e) => { const c = e.target.closest("[data-hf]"); if (c) { hf = c.dataset.hf; renderHistory(); } });

// ---------- Dompet usaha dan pelanggan ----------
const ordRemain = (o) => Math.max(Number(o.total_amount) - Number(o.paid_amount || 0), 0);
const kindLbl = { dp: "DP", cicilan: "Angsuran", pelunasan: "Pelunasan" };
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
  document.querySelectorAll(".remcnt").forEach((c) => { c.textContent = rem.out.length; c.classList.toggle("hidden", !rem.out.length); });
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
// Manajer pemasangan PWA: prompt otomatis bila tersedia, petunjuk manual per perangkat, dan pemeriksa kesiapan
const isStandalone = () => matchMedia("(display-mode: standalone)").matches || matchMedia("(display-mode: minimal-ui)").matches || navigator.standalone === true;
const UA = navigator.userAgent, isIOS = /iphone|ipad|ipod/i.test(UA) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1), isAndroid = /android/i.test(UA);
let deferred = window.__dwPrompt || null;
const instDismissed = () => Date.now() - Number(localStorage.getItem("dw_inst_no") || 0) < 7 * 864e5;
function updateInstallUI() {
  const inst = isStandalone();
  $("install").classList.toggle("hidden", inst);
  $("instbanner").classList.toggle("hidden", inst || !(deferred || isIOS) || instDismissed());
  $("instgo").textContent = deferred ? "Pasang" : "Cara pasang";
}
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; updateInstallUI(); });
window.addEventListener("dw-prompt", () => { deferred = window.__dwPrompt; updateInstallUI(); });
window.addEventListener("appinstalled", () => { deferred = null; updateInstallUI(); closePwa(); toast("DHEVIA WEALTH terpasang di perangkat Anda."); });
matchMedia("(display-mode: standalone)").addEventListener?.("change", updateInstallUI);
function pwaSteps() {
  if (isIOS) return ["Buka aplikasi lewat Safari (bukan Chrome).", "Ketuk tombol Bagikan (kotak dengan panah ke atas).", "Gulir lalu pilih “Tambahkan ke Layar Utama”.", "Ketuk “Tambah”. Ikon DHEVIA WEALTH muncul di layar utama."];
  if (isAndroid) return ["Buka aplikasi lewat Chrome dengan alamat https.", "Ketuk menu ⋮ di kanan atas.", "Pilih “Instal aplikasi” (atau “Tambahkan ke layar utama”).", "Ketuk “Instal”. Ikon DHEVIA WEALTH muncul di layar utama."];
  return ["Di Chrome atau Edge, cari ikon pasang di ujung kanan bilah alamat.", "Atau buka menu ⋮, lalu “Cast, simpan, dan bagikan”, lalu “Instal halaman sebagai aplikasi”.", "Klik “Instal”."];
}
function openPwa() {
  $("pwaintro").textContent = isStandalone() ? "Aplikasi sudah dibuka sebagai aplikasi terpasang." : deferred ? "Perangkat Anda siap memasang aplikasi. Tekan tombol Pasang di bawah, atau ikuti langkah manual ini:" : "Tombol pasang otomatis belum tersedia di browser ini. Ikuti langkah manual berikut:";
  $("pwasteps").innerHTML = pwaSteps().map((s) => `<li>${esc(s)}</li>`).join(""); $("pwachecks").innerHTML = ""; $("pwamodal").classList.remove("hidden");
}
const closePwa = () => $("pwamodal").classList.add("hidden");
async function installApp() {
  if (isStandalone()) return toast("Aplikasi sudah terpasang.");
  if (deferred) { deferred.prompt(); const c = await deferred.userChoice; deferred = null; updateInstallUI(); if (c.outcome !== "accepted") toast("Pemasangan dibatalkan. Anda bisa memasangnya kapan saja dari menu Akun."); return; }
  openPwa();
}
async function pwaCheck() {
  const rows = [], add = (ok, t) => rows.push(`<div class="ck ${ok === true ? "ok" : ok === false ? "no" : "na"}"><i>${ok === true ? "✓" : ok === false ? "✕" : "–"}</i><span>${esc(t)}</span></div>`);
  $("pwachecks").innerHTML = '<div class="ck na"><i>…</i><span>Memeriksa…</span></div>';
  add(window.isSecureContext, "Dibuka lewat https (wajib untuk pemasangan)");
  let man = null; try { const r = await fetch(document.querySelector('link[rel="manifest"]').href, { cache: "no-store" }); man = r.ok ? await r.json() : null; } catch {}
  add(!!man, "File manifest.json terbaca"); if (man) { add(!!(man.name && man.start_url && man.display === "standalone"), "Manifest memuat nama, start_url, dan display standalone");
    for (const s of ["192x192", "512x512"]) { const ic = (man.icons || []).find((x) => x.sizes === s); let ok = false; if (ic) { try { ok = (await fetch(new URL(ic.src, document.baseURI), { cache: "no-store" })).ok; } catch {} } add(ok, `Ikon ${s} tersedia di server`); } }
  let reg = null; try { reg = await navigator.serviceWorker?.getRegistration(); } catch {}
  add(!!(reg && (reg.active || reg.waiting)), "Service worker terpasang dan aktif" + (reg ? "" : " (muat ulang halaman lalu periksa lagi)"));
  add(deferred ? true : null, deferred ? "Chrome menawarkan pemasangan otomatis" : "Prompt pemasangan otomatis belum diberikan Chrome (bisa muncul setelah beberapa detik; pemasangan manual tetap bisa)");
  add(isStandalone() ? true : null, isStandalone() ? "Sedang dibuka sebagai aplikasi terpasang" : "Sedang dibuka di tab browser");
  $("pwachecks").innerHTML = rows.join("");
}
$("install").onclick = () => { setDrawer(false); installApp(); }; $("instgo").onclick = installApp;
$("instno").onclick = () => { localStorage.setItem("dw_inst_no", Date.now()); updateInstallUI(); };
$("pwacheck").onclick = pwaCheck; $("pwaclose").onclick = closePwa; $("pwamodal").onclick = (e) => e.target === $("pwamodal") && closePwa();
updateInstallUI();
[["txmethod", "txbadge"], ["bxmethod", "bxbadge"], ["ocmethod", "ocbadge"], ["msel", "mbadge"]].forEach(([s, b]) => methodSelect($(s), $(b)));
document.querySelectorAll(".money, #minput").forEach(moneyInput);
$("bxdate").value = today();

// ---------- Inisialisasi ----------
$("txdate").value = today();
showState();
if (!sb) msg("Kunci Supabase di file supabase-config.js belum diisi atau masih contoh (GANTI_DENGAN...). Isi dengan Project URL dan Publishable key dari Supabase, lalu muat ulang.");
else sb.auth.onAuthStateChange((_e, s) => {
  user = s?.user || null;
  showState(); onAuthLock();
  if (user) setTimeout(fetchData, 0); // hindari memanggil Supabase langsung di dalam callback auth
  else { tx = []; ins = []; btx = []; ords = []; opay = []; savings = []; ipay = []; }
});

// ====== v5: diagram lingkaran, dompet/kategori, dana pendidikan, laporan, kalender, dropdown animasi ======
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
async function saveMeta(patch) {
  if (legacy || !hh) { const u = await sb.auth.updateUser({ data: patch }); if (u.error) throw u.error; user = u.data.user; return; }
  const s = { ...(hh?.settings || {}), ...patch }; Object.keys(patch).forEach((k) => patch[k] == null && delete s[k]);
  const r = await sb.from("households").update({ settings: s }).eq("id", hh.id).select().single();
  if (r.error) throw r.error; hh = r.data;
}
const myRems = () => appCfg().reminders || [];
if (!$("savelimit").onclick) $("savelimit").onclick = (e) => busy(e.currentTarget, async () => {
  const v = parseNum($("limit").value); await saveMeta({ expense_limit: Number.isFinite(v) && v > 0 ? v : null });
  toast(Number.isFinite(v) && v > 0 ? "Batas pengeluaran disimpan." : "Batas pengeluaran dihapus."); render();
});

// Diagram lingkaran: pengeluaran per dompet pada periode terpilih
const PAL = ["#59a8ff", "#5fd39a", "#f5b84a", "#ff8fa3", "#a78bfa", "#2dd4bf", "#fb923c", "#94a3b8"];
function drawDonut() {
  const m = $("month").value, rows = (m === "all" ? tx : tx.filter((x) => (x.transaction_date || "").startsWith(m))).filter((x) => x.type === "expense");
  const by = {}; rows.forEach((x) => { const k = x.account_name || "Umum"; by[k] = (by[k] || 0) + Number(x.amount); });
  const ent = Object.entries(by).sort((a, b) => b[1] - a[1]), total = ent.reduce((s, e) => s + e[1], 0);
  if (!total) { $("chart").innerHTML = '<p class="muted">Belum ada pengeluaran pada periode ini.</p>'; return; }
  const R = 70, C = 2 * Math.PI * R; let off = 0;
  const segs = ent.map(([k, v], i) => { const len = (v / total) * C; const s = `<circle class="dseg" r="${R}" cx="100" cy="100" fill="none" stroke="${PAL[i % PAL.length]}" stroke-width="28" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 100 100)" style="animation-delay:${i * 90}ms"><title>${esc(k)}: ${fmt(v)}</title></circle>`; off += len; return s; }).join("");
  const leg = ent.map(([k, v], i) => `<span><i style="background:${PAL[i % PAL.length]}"></i>${esc(k)} · ${Math.round((v / total) * 100)}%</span>`).join("");
  const compact = new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 }).format(total);
  $("chart").innerHTML = `<div class="donut"><svg viewBox="0 0 200 200" role="img" aria-label="Diagram lingkaran pengeluaran per dompet"><circle r="${R}" cx="100" cy="100" fill="none" style="stroke:var(--line)" stroke-width="28"/>${segs}<text x="100" y="95" text-anchor="middle" font-size="11" style="fill:var(--muted)">Total keluar</text><text x="100" y="115" text-anchor="middle" font-size="16" font-weight="800" style="fill:var(--text)">${compact}</text></svg><div class="legend col">${leg}</div></div>`;
}

// Dompet = kategori baru (disimpan di metadata akun, tanpa tabel baru)
const DEFW = ["Umum", "Makan & minum", "Transport", "Belanja", "Tagihan", "Hiburan", "Kesehatan", "Pendidikan"];
const walletsAll = () => [...new Set([...DEFW, ...(appCfg().wallets || []), ...tx.map((x) => x.account_name).filter(Boolean)])];
function fillWallets(keep) {
  const s = $("txaccount"), v = keep ?? s.value, all = walletsAll();
  s.innerHTML = all.map((w) => `<option>${esc(w)}</option>`).join(""); s.value = all.includes(v) ? v : "Umum";
}
$("addwallet").onclick = (e) => busy(e.currentTarget, async () => {
  const v = await ask({ title: "Dompet / kategori baru", text: "Contoh: Anak, Liburan, Zakat.", input: { placeholder: "Nama dompet" }, ok: "Tambah" });
  const n = (v || "").trim().slice(0, 30); if (!n) return;
  const ex = walletsAll().find((w) => w.toLowerCase() === n.toLowerCase());
  if (!ex) await saveMeta({ wallets: [...(appCfg().wallets || []), n] });
  fillWallets(ex || n); toast(`Dompet ${ex || n} siap dipakai.`);
});

// Dana pendidikan -> target tabungan dengan inflasi
const eduCalc = () => { const c = parseNum($("edcost").value), y = Number($("edyears").value), i = Number($("edinf").value) || 0; if (!(c > 0 && y >= 1)) return null; const f = Math.round(c * Math.pow(1 + i / 100, y)); return { f, y, mo: Math.ceil(f / (y * 12)) }; };
["edcost", "edyears", "edinf"].forEach((id) => $(id).addEventListener("input", () => { const r = eduCalc(); $("edprev").textContent = r ? `Perkiraan biaya nanti ${fmt(r.f)}. Perlu menabung sekitar ${fmt(r.mo)} per bulan selama ${r.y} tahun.` : ""; }));
$("addedu").onclick = (e) => busy(e.currentTarget, async () => {
  const r = eduCalc(), n = $("edname").value.trim();
  if (!r || !n) return toast("Isi nama, biaya saat ini, dan jumlah tahun.", true);
  const d = new Date(); d.setFullYear(d.getFullYear() + r.y);
  const res = await sb.from("savings_goals").insert({ user_id: user.id, name: "Dana Pendidikan · " + n, target_amount: r.f, target_date: ymd(d) });
  if (res.error) throw res.error;
  ["edname", "edcost", "edyears"].forEach((id) => ($(id).value = "")); $("edprev").textContent = "";
  toast("Target dana pendidikan dibuat."); await fetchData();
});

// Laporan harian, mingguan, bulanan, tahunan
let rp = "day";
function repSrc() {
  if ($("rwallet").value === "business") return [...btx.map((x) => ({ d: x.transaction_date, t: x.type, a: Number(x.amount) })), ...opay.map((p) => ({ d: p.payment_date, t: "income", a: Number(p.amount) }))];
  return tx.map((x) => ({ d: x.transaction_date, t: x.type, a: Number(x.amount) }));
}
function pkey(ds, p) {
  if (p === "month") return ds.slice(0, 7); if (p === "year") return ds.slice(0, 4); if (p === "day") return ds;
  const d = new Date(ds + "T00:00:00"); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return ymd(d);
}
function plist(p) {
  const n = new Date(), N = { day: 14, week: 8, month: 12, year: 5 }[p], out = [];
  for (let i = 0; i < N; i++) {
    const d = p === "day" ? new Date(n.getFullYear(), n.getMonth(), n.getDate() - i) : p === "week" ? new Date(n.getFullYear(), n.getMonth(), n.getDate() - i * 7) : p === "month" ? new Date(n.getFullYear(), n.getMonth() - i, 1) : new Date(n.getFullYear() - i, 0, 1);
    out.push(pkey(ymd(d), p));
  }
  return out;
}
function plabel(k, p) {
  if (p === "day") return fmtDate(k); if (p === "year") return k;
  if (p === "month") { const [y, m] = k.split("-"); return new Date(y, m - 1).toLocaleDateString("id-ID", { month: "long", year: "numeric" }); }
  const e = new Date(k + "T00:00:00"); e.setDate(e.getDate() + 6); return `${fmtDate(k)} – ${fmtDate(ymd(e))}`;
}
function renderReport() {
  const p = rp, src = repSrc();
  const rows = plist(p).map((k) => { const r = src.filter((x) => x.d && pkey(x.d, p) === k), s = (t) => r.filter((x) => x.t === t).reduce((a, x) => a + x.a, 0); return { k, i: s("income"), o: s("expense"), n: r.length }; });
  const c = rows[0]; lastRep = { p, rows, w: $("rwallet").value };
  $("rtitle").textContent = { day: "Hari ini", week: "Minggu ini", month: "Bulan ini", year: "Tahun ini" }[p];
  countUp("rin", c.i); countUp("rout", c.o); countUp("rnet", c.i - c.o); $("rcount").textContent = c.n;
  $("rnet").closest("article").classList.toggle("bad", c.o > c.i);
  $("rbody").innerHTML = rows.map((r) => `<tr><td>${plabel(r.k, p)}</td><td class="r in">${fmt(r.i)}</td><td class="r out">${fmt(r.o)}</td><td class="r ${r.i - r.o < 0 ? "out" : ""}">${fmt(r.i - r.o)}</td></tr>`).join("");
  document.querySelectorAll("#rseg [data-rp]").forEach((b) => b.classList.toggle("on", b.dataset.rp === p));
}
$("rseg").onclick = (e) => { const b = e.target.closest("[data-rp]"); if (b) { rp = b.dataset.rp; renderReport(); } };
$("rwallet").addEventListener("change", renderReport);

// Kalender pengingat: cicilan, pesanan, target tabungan, dan pengingat sendiri
let calM = new Date(); calM.setDate(1); let calSel = today();
function eventsOn(ds) {
  const [y, m, d] = ds.split("-").map(Number), last = new Date(y, m, 0).getDate(), ev = [];
  ins.forEach((x) => { if (remainOf(x) > 0 && Math.min(Number(x.due_day) || 1, last) === d) ev.push({ t: "ins", l: `Jatuh tempo angsuran: ${x.name} (${fmt(x.monthly_amount)})` }); });
  ords.forEach((o) => { if (!o.done && o.schedule_date === ds) ev.push({ t: "ord", l: `Pesanan ${o.customer_name}` }); });
  savings.forEach((g) => { if (g.target_date === ds) ev.push({ t: "sv", l: `Target tabungan: ${g.name}` }); });
  myRems().forEach((r) => { if (r.date === ds) ev.push({ t: "rem", l: r.title, id: r.id }); });
  planList("bills").forEach((b) => { if (Math.min(Number(b.day) || 1, last) === d) ev.push({ t: "ins", l: `Tagihan: ${b.name} (${fmt(b.amount)})` }); });
  planList("debts").forEach((x) => { if (!x.done && x.due === ds) ev.push({ t: "ord", l: `${x.kind === "piutang" ? "Piutang" : "Utang"}: ${x.who} (${fmt(x.amount)})` }); });
  return ev;
}
function renderCalendar() {
  const y = calM.getFullYear(), m = calM.getMonth(), first = (new Date(y, m, 1).getDay() + 6) % 7, days = new Date(y, m + 1, 0).getDate();
  $("caltitle").textContent = calM.toLocaleDateString("id-ID", { month: "long", year: "numeric" });
  let h = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"].map((n) => `<b class="dow">${n}</b>`).join("") + "<i></i>".repeat(first);
  for (let d = 1; d <= days; d++) {
    const ds = `${y}-${pad(m + 1)}-${pad(d)}`, dots = [...new Set(eventsOn(ds).map((e) => e.t))].map((t) => `<span class="dot d-${t}"></span>`).join("");
    h += `<button class="day${ds === today() ? " td" : ""}${ds === calSel ? " sel" : ""}" data-day="${ds}">${d}<span class="dots">${dots}</span></button>`;
  }
  $("calgrid").innerHTML = h;
  $("calday").textContent = fmtDate(calSel); $("remdate").value = calSel;
  $("callist").innerHTML = eventsOn(calSel).map((e) => `<div class="pl"><span class="dot d-${e.t}"></span><span style="flex:1">${esc(e.l)}</span>${e.id ? `<button class="danger small" data-remdel="${e.id}" aria-label="Hapus pengingat">✕</button>` : ""}</div>`).join("") || '<p class="muted">Tidak ada agenda di tanggal ini.</p>';
}
$("calgrid").onclick = (e) => { const b = e.target.closest("[data-day]"); if (b) { calSel = b.dataset.day; renderCalendar(); } };
$("calprev").onclick = () => { calM.setMonth(calM.getMonth() - 1); renderCalendar(); };
$("calnext").onclick = () => { calM.setMonth(calM.getMonth() + 1); renderCalendar(); };
$("addrem").onclick = (e) => busy(e.currentTarget, async () => {
  const t = $("remtitle").value.trim(), d = $("remdate").value;
  if (!t || !d) return toast("Isi judul dan tanggal pengingat.", true);
  await saveMeta({ reminders: [...myRems(), { id: Date.now().toString(36), title: t.slice(0, 80), date: d }] });
  $("remtitle").value = ""; calSel = d; calM = new Date(d + "T00:00:00"); calM.setDate(1);
  renderCalendar(); render(); toast("Pengingat ditambahkan.");
});
$("callist").onclick = (e) => { const b = e.target.closest("[data-remdel]"); if (b) busy(b, async () => { await saveMeta({ reminders: myRems().filter((r) => r.id !== b.dataset.remdel) }); renderCalendar(); render(); }); };

// Dropdown kustom beranimasi (menggantikan daftar bawaan browser)
const SELV = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
function closeDD(except) { document.querySelectorAll(".dd.open").forEach((d) => d !== except && d.classList.remove("open")); }
function enhance(sel) {
  if (sel.dataset.dd) return; sel.dataset.dd = "1";
  const w = document.createElement("div"), b = document.createElement("button"), l = document.createElement("div");
  w.className = "dd"; b.type = "button"; b.className = "ddb"; b.setAttribute("aria-haspopup", "listbox"); l.className = "ddl"; l.setAttribute("role", "listbox");
  sel.parentNode.insertBefore(w, sel); w.append(b, l, sel); sel.classList.add("ddsel"); sel.tabIndex = -1; sel.setAttribute("aria-hidden", "true");
  const opt = (o) => `<div class="ddo${o.value === sel.value ? " on" : ""}" role="option" data-v="${esc(o.value)}">${esc(o.text)}</div>`;
  const refresh = () => {
    b.textContent = sel.options[sel.selectedIndex]?.text || ""; b.dataset.empty = sel.value === "" ? "1" : "";
    l.innerHTML = [...sel.children].map((c) => c.tagName === "OPTGROUP" ? `<div class="ddg">${esc(c.label)}</div>` + [...c.children].map(opt).join("") : opt(c)).join("");
  };
  b.onclick = (e) => {
    e.stopPropagation(); const open = !w.classList.contains("open"); closeDD(w);
    if (open) { const r = b.getBoundingClientRect(); w.classList.toggle("up", innerHeight - r.bottom < 280 && r.top > 280); }
    w.classList.toggle("open", open); if (open) l.querySelector(".on")?.scrollIntoView({ block: "nearest" });
  };
  l.onclick = (e) => { const o = e.target.closest(".ddo"); if (!o) return; SELV.set.call(sel, o.dataset.v); refresh(); w.classList.remove("open"); sel.dispatchEvent(new Event("change", { bubbles: true })); };
  Object.defineProperty(sel, "value", { get() { return SELV.get.call(this); }, set(v) { SELV.set.call(this, v); refresh(); }, configurable: true });
  new MutationObserver(refresh).observe(sel, { childList: true, subtree: true });
  sel.addEventListener("change", refresh); refresh();
}
document.addEventListener("click", () => closeDD());
document.querySelectorAll("select").forEach(enhance);

// ====== v6: dashboard satu kartu + grafik periode, jam, PIN, ekspor laporan ======
let lastRep = null;
const compactRp = (x) => (x < 0 ? "-" : "") + "Rp" + new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 }).format(Math.abs(x));
const clockTick = () => { const n = new Date(); $("clock").textContent = n.toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) + " · " + n.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }); };
clockTick(); setInterval(clockTick, 15000);

// Progres tabungan + grafik saldo (pemasukan - pengeluaran) per periode
var renderBoard = function renderBoard0() {
  const T = savings.reduce((s, g) => s + (Number(g.target_amount) || 0), 0), S = savings.reduce((s, g) => s + Math.min(Number(g.saved_amount) || 0, Number(g.target_amount) || 0), 0), pc = T > 0 ? Math.round((S / T) * 100) : 0;
  $("svpct").textContent = T ? pc + "%" : "–"; $("svbar").style.width = pc + "%";
  $("svtxt").textContent = T ? `${fmt(S)} dari ${fmt(T)} · ${savings.length} target` : "Belum ada target tabungan. Buat di menu Target.";
  try { renderFlow(); } catch {} // dipanggil ulang setelah semua modul termuat
}
const shortLbl = (k, p) => p === "day" ? k.slice(8) : p === "week" ? k.slice(8) + "/" + k.slice(5, 7) : p === "month" ? new Date(k + "-01T00:00:00").toLocaleDateString("id-ID", { month: "short" }) : k;
function miniChart(p, n) {
  const keys = plist(p).slice(0, n).reverse();
  const v = keys.map((k) => tx.filter((x) => x.transaction_date && pkey(x.transaction_date, p) === k).reduce((s, x) => s + (x.type === "income" ? 1 : -1) * Number(x.amount), 0));
  const hi = Math.max(0, ...v), lo = Math.min(0, ...v), sc = 50 / (hi - lo || 1), y0 = 6 + hi * sc, bw = 200 / n;
  const bars = v.map((x, i) => { const h = Math.max(Math.abs(x) * sc, x ? 2 : 0); return `<rect x="${i * bw + bw * 0.18}" y="${x >= 0 ? y0 - h : y0}" width="${bw * 0.64}" height="${h}" rx="3" style="fill:${x >= 0 ? "var(--in)" : "var(--out)"}"><title>${shortLbl(keys[i], p)}: ${fmt(x)}</title></rect><text x="${i * bw + bw / 2}" y="76" text-anchor="middle" font-size="9" style="fill:var(--muted)">${shortLbl(keys[i], p)}</text>`; }).join("");
  $("mc-" + p).innerHTML = `<svg viewBox="0 0 200 80" role="img" aria-label="Grafik saldo ${p}"><line x1="0" x2="200" y1="${y0}" y2="${y0}" style="stroke:var(--line)"/>${bars}</svg>`;
  const last = v[v.length - 1]; $("mv-" + p).textContent = compactRp(last); $("mv-" + p).className = last < 0 ? "out" : "in";
}

// ---------- PIN (kunci lokal di perangkat; password tetap jalur utama) ----------
const PINK = () => "dw_pin_" + user.id, hasPin = () => !!(user && localStorage.getItem(PINK()));
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
async function hashPin(pin, salt) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", salt: new TextEncoder().encode(salt), iterations: 100000, hash: "SHA-256" }, k, 256));
}
let pinMode = "unlock", pinBuf = "", pinFirst = "", pinFails = 0;
const lockOpen = () => !$("lock").classList.contains("hidden");
const pinDots = () => ($("lkdots").innerHTML = Array.from({ length: 6 }, (_, i) => `<i class="${i < pinBuf.length ? "on" : ""}"></i>`).join(""));
function pinUI(mode, sub) {
  if (!window.crypto?.subtle) return toast("PIN membutuhkan koneksi aman (https).", true);
  pinMode = mode; pinBuf = ""; $("lock").classList.remove("hidden");
  $("lktitle").textContent = { unlock: "Masukkan PIN", set1: "Buat PIN 6 angka", set2: "Ulangi PIN" }[mode];
  $("lksub").textContent = sub || { unlock: "Buka DHEVIA WEALTH", set1: "Untuk membuka aplikasi lebih cepat di perangkat ini", set2: "Masukkan PIN yang sama sekali lagi" }[mode];
  $("lkforgot").classList.toggle("hidden", mode !== "unlock"); $("lkskip").classList.toggle("hidden", mode === "unlock"); pinDots();
}
async function pinDone() {
  const p = pinBuf; pinBuf = ""; pinDots();
  if (pinMode === "unlock") {
    const o = JSON.parse(localStorage.getItem(PINK()));
    if ((await hashPin(p, o.s)) === o.h) { sessionStorage.dw_ok = "1"; pinFails = 0; $("lock").classList.add("hidden"); return; }
    if (++pinFails >= 5) { localStorage.removeItem(PINK()); $("lock").classList.add("hidden"); toast("Terlalu banyak salah. Masuk lagi dengan password.", true); await sb.auth.signOut(); }
    else $("lksub").textContent = `PIN salah (${pinFails}/5)`;
  } else if (pinMode === "set1") { const f = p; pinUI("set2"); pinFirst = f; }
  else if (p === pinFirst) {
    const s = hex(crypto.getRandomValues(new Uint8Array(16)));
    localStorage.setItem(PINK(), JSON.stringify({ s, h: await hashPin(p, s) })); sessionStorage.dw_ok = "1";
    $("lock").classList.add("hidden"); toast("PIN aktif. Lain kali masuk cukup dengan PIN.");
  } else pinUI("set1", "PIN tidak sama. Coba lagi.");
}
function pinKey(k) {
  if (!lockOpen()) return;
  if (k === "del") pinBuf = pinBuf.slice(0, -1); else if (pinBuf.length < 6) pinBuf += k;
  pinDots(); if (pinBuf.length === 6) pinDone();
}
$("lkpad").innerHTML = [1, 2, 3, 4, 5, 6, 7, 8, 9, "", 0, "del"].map((k) => k === "" ? '<span></span>' : `<button type="button" data-k="${k}" aria-label="${k === "del" ? "Hapus" : k}">${k === "del" ? "⌫" : k}</button>`).join("");
$("lkpad").onclick = (e) => { const b = e.target.closest("[data-k]"); if (b) pinKey(b.dataset.k); };
document.addEventListener("keydown", (e) => { if (!lockOpen()) return; if (/^\d$/.test(e.key)) pinKey(e.key); else if (e.key === "Backspace") pinKey("del"); });
$("lkskip").onclick = () => { if (user) localStorage.setItem("dw_skip_" + user.id, "1"); $("lock").classList.add("hidden"); };
$("lkforgot").onclick = async () => { localStorage.removeItem(PINK()); sessionStorage.removeItem("dw_ok"); $("lock").classList.add("hidden"); await sb.auth.signOut(); };
const markFresh = () => (sessionStorage.dw_fresh = Date.now());
["login", "signup", "google"].forEach((id) => $(id).addEventListener("click", markFresh));
function onAuthLock() {
  if (!user) { sb.removeAllChannels(); rtChan = null; hh = null; me = null; appliedRole = ""; members = []; isAdmin = false; document.body.classList.remove("member", "canedit"); canEdit = false; $("onboard").classList.add("hidden"); sessionStorage.removeItem("dw_ok"); $("lock").classList.add("hidden"); return; }
  const fresh = Date.now() - Number(sessionStorage.dw_fresh || 0) < 180000; sessionStorage.removeItem("dw_fresh");
  if (fresh) sessionStorage.dw_ok = "1";
  if (lockOpen()) return;
  if (hasPin()) { if (sessionStorage.dw_ok !== "1") pinUI("unlock"); }
  else if (fresh && !localStorage.getItem("dw_skip_" + user.id)) pinUI("set1");
}
let hiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (hasPin() && hiddenAt && Date.now() - hiddenAt > 300000) { sessionStorage.removeItem("dw_ok"); if (!lockOpen()) pinUI("unlock"); }
});
$("avatar").addEventListener("click", () => { const h = hasPin(); $("pinbtn").textContent = h ? "Ubah PIN" : "Buat PIN"; $("pindel").classList.toggle("hidden", !h); });
$("pinbtn").onclick = () => { setDrawer(false); pinUI("set1"); };
$("pindel").onclick = async () => { setDrawer(false); if (await ask({ title: "Hapus PIN?", text: "Anda akan memakai password saat membuka aplikasi.", ok: "Hapus" })) { localStorage.removeItem(PINK()); toast("PIN dihapus."); } };

// ---------- Ekspor laporan: CSV, PDF, WhatsApp ----------
const PN = { day: "Harian", week: "Mingguan", month: "Bulanan", year: "Tahunan" };
const repName = () => `Laporan ${PN[lastRep.p]} · ${lastRep.w === "business" ? "Dompet usaha" : "Dompet pribadi"}`;
const repFile = (ext) => `laporan-${PN[lastRep.p].toLowerCase()}-${today()}.${ext}`;
function download(blob, name) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
$("rcsv").onclick = () => {
  if (!lastRep) return toast("Belum ada data laporan.", true);
  const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
  const lines = [[q(repName())], ["Periode", "Pemasukan", "Pengeluaran", "Selisih"], ...lastRep.rows.map((r) => [q(plabel(r.k, lastRep.p)), r.i, r.o, r.i - r.o])];
  download(new Blob(["\ufeff" + lines.map((l) => l.join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }), repFile("csv")); toast("CSV diunduh.");
};
const loadPdf = () => window.jspdf ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js"; s.onload = ok; s.onerror = () => no(Error("Pustaka PDF tidak dapat dimuat. Periksa internet.")); document.head.appendChild(s); });
$("rpdf").onclick = (e) => busy(e.currentTarget, async () => {
  if (!lastRep) return toast("Belum ada data laporan.", true);
  await loadPdf(); const d = new window.jspdf.jsPDF(), L = lastRep;
  d.setFontSize(16); d.text(repName().replace("·", "-"), 14, 18);
  d.setFontSize(9); d.text(`${nameOf()} - dicetak ${new Date().toLocaleString("id-ID")}`, 14, 25);
  const cols = [[14, "Periode", "left"], [112, "Pemasukan", "right"], [152, "Pengeluaran", "right"], [196, "Selisih", "right"]]; let y = 36;
  const head = () => { d.setFontSize(10); d.setFont(undefined, "bold"); cols.forEach(([x, t, a]) => d.text(t, x, y, { align: a })); d.line(14, y + 2, 196, y + 2); d.setFont(undefined, "normal"); y += 9; }; head();
  L.rows.forEach((r) => { if (y > 280) { d.addPage(); y = 20; head(); } [plabel(r.k, L.p), fmt(r.i), fmt(r.o), fmt(r.i - r.o)].forEach((t, i) => d.text(t, cols[i][0], y, { align: cols[i][2] })); y += 8; });
  const ti = L.rows.reduce((s, r) => s + r.i, 0), to = L.rows.reduce((s, r) => s + r.o, 0);
  d.line(14, y - 4, 196, y - 4); d.setFont(undefined, "bold"); ["Total", fmt(ti), fmt(to), fmt(ti - to)].forEach((t, i) => d.text(t, cols[i][0], y + 2, { align: cols[i][2] }));
  d.save(repFile("pdf")); toast("PDF diunduh.");
});
function buildWaText() {
  const L = lastRep, c = L.rows[0], per = { day: "Hari ini", week: "Minggu ini", month: "Bulan ini", year: "Tahun ini" }[L.p], biz = L.w === "business";
  const src = biz ? [] : tx.filter((x) => x.transaction_date && pkey(x.transaction_date, L.p) === c.k), by = {};
  src.filter((x) => x.type === "expense").forEach((x) => { const k = x.account_name || "Umum"; by[k] = (by[k] || 0) + Number(x.amount); });
  const cat = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 5), totOut = c.o || 1;
  const all = tx.reduce((s, x) => s + (x.type === "income" ? 1 : -1) * Number(x.amount), 0), lim = limitOf(), mspent = tx.filter((x) => x.type === "expense" && (x.transaction_date || "").startsWith(today().slice(0, 7))).reduce((s, x) => s + Number(x.amount), 0);
  const T = savings.reduce((s, g) => s + (Number(g.target_amount) || 0), 0), S = savings.reduce((s, g) => s + Math.min(Number(g.saved_amount) || 0, Number(g.target_amount) || 0), 0), debt = ins.reduce((s, x) => s + Math.max(0, remainOf(x)), 0);
  const ln = [`*DHEVIA WEALTH*`, `*LAPORAN KEUANGAN*${biz ? " (DOMPET USAHA)" : ""}`, "", `Periode: ${per} (${plabel(c.k, L.p)})`, "", `Total Pemasukan: ${fmt(c.i)}`, `Total Pengeluaran: ${fmt(c.o)}`, `Selisih Periode: ${fmt(c.i - c.o)}`];
  if (!biz) ln.push(`Saldo Akhir: ${fmt(all)}`, lim > 0 ? `Total Anggaran Bulanan: ${fmt(lim)} (terpakai ${Math.round((mspent / lim) * 100)}%, sisa ${fmt(Math.max(0, lim - mspent))})` : "Total Anggaran Bulanan: belum diatur", T > 0 ? `Total Tabungan: ${fmt(S)} dari target ${fmt(T)} (${Math.round((S / T) * 100)}%)` : "Total Tabungan: belum ada target", `Sisa Pinjaman: ${fmt(debt)}`);
  ln.push("", "*RINGKASAN*", `Jumlah transaksi: ${c.n}`);
  if (cat.length) { ln.push("Pengeluaran terbesar:"); cat.forEach(([k, v], i) => ln.push(`${i + 1}. ${k}: ${fmt(v)} (${Math.round((v / totOut) * 100)}%)`)); }
  const prev = L.rows.slice(1, 4); if (prev.length) { ln.push("", "Periode sebelumnya:"); prev.forEach((r) => ln.push(`• ${plabel(r.k, L.p)}: +${fmt(r.i)} / −${fmt(r.o)}`)); }
  ln.push("", "_Laporan dibuat otomatis oleh DHEVIA WEALTH._"); return ln.join("\n");
}
$("rwa").onclick = () => { if (!lastRep) return toast("Belum ada data laporan.", true); window.open("https://wa.me/?text=" + encodeURIComponent(buildWaText()), "_blank", "noopener"); };
if (navigator.share) { $("rshare").classList.remove("hidden"); $("rshare").onclick = () => { if (!lastRep) return toast("Belum ada data laporan.", true); navigator.share({ title: "Laporan DHEVIA WEALTH", text: buildWaText() }).catch(() => {}); }; }
renderBoard();

// ====== v7: multi-pengguna (admin & anggota), sinkronisasi real-time ======
// Catatan keamanan: menyembunyikan tombol hanya kosmetik. Pembatasan sebenarnya ada di RLS Supabase (migrasi-multiuser.sql).
let canEdit = false, legacy = false, appliedRole = "", hh = null, me = null, members = [], isAdmin = false, rtChan = null, rtT = null;
const who = (x) => members.length > 1 && x.created_by ? " · oleh " + (members.find((m) => m.user_id === x.created_by)?.display_name || "anggota") : "";

const appCfg = () => hh?.settings || user?.user_metadata || {};
async function loadHousehold() {
  const r = await sb.from("household_members").select("*");
  if (r.error) {
    if (/does not exist|schema cache|42P01|PGRST205/i.test((r.error.code || "") + " " + (r.error.message || ""))) { // migrasi belum dijalankan: mode satu pengguna seperti sebelumnya
      legacy = true; canEdit = true; hh = null; me = null; members = []; isAdmin = true; document.body.classList.remove("member"); document.body.classList.add("nomu"); $("onboard").classList.add("hidden"); return true;
    }
    toast(errId(r.error), true); return false;
  }
  legacy = false; document.body.classList.remove("nomu");
  members = r.data || []; me = members.find((m) => m.user_id === user.id);
  if (!me) { $("onboard").classList.remove("hidden"); return false; }
  $("onboard").classList.add("hidden");
  const h = await sb.from("households").select("*").eq("id", me.household_id).single();
  if (h.error) { toast(errId(h.error), true); return false; }
  hh = h.data; isAdmin = me.role === "admin"; document.body.classList.toggle("member", !isAdmin); canEdit = isAdmin || !!me.can_edit; document.body.classList.toggle("canedit", canEdit);
  $("rolechip").classList.toggle("hidden", isAdmin); $("rolechip").textContent = me.can_edit ? "Anggota · boleh mengubah" : "Anggota · bisa mencatat";
  if (appliedRole !== me.role + user.id) { applyRole(); appliedRole = me.role + user.id; } startRealtime();
  if (nameOf() && me.display_name !== nameOf()) sb.rpc("set_my_name", { p_name: nameOf() });
  if (isAdmin && !hh.settings?.migrated) { // salin pengaturan lama (batas, dompet, pengingat) dari akun ke household, sekali saja
    const m = user.user_metadata || {}, p = { migrated: true };
    ["expense_limit", "wallets", "reminders"].forEach((k) => { if (m[k] != null && hh.settings?.[k] == null) p[k] = m[k]; });
    try { await saveMeta(p); } catch {}
  }
  return true;
}
function applyRole() { // adm = khusus admin; wr = butuh izin ubah. (Pembatasan sesungguhnya ada di RLS Supabase)
  const mark = (el, c) => el && el.classList.add(c);
  const txForm = $("addtx").closest(".formgrid"), insForm = $("addins").closest(".formgrid"); // anggota selalu boleh mencatat transaksi & membuat cicilan
  document.querySelectorAll("#transactions .formgrid,#installments .formgrid,#business .formgrid,#customers .formgrid,#savings .formgrid,#calendar .formgrid,#dashboard .formgrid,#budget .formgrid").forEach((f) => {
    if (f === txForm || f === insForm) return;
    const c = f.closest("#calendar,#dashboard,#budget") ? "adm" : "wr"; mark(f, c);
    const p = f.previousElementSibling; if (p && /^H[23]$/.test(p.tagName) && /^(tambah|catat|buat|simpan)/i.test(p.textContent.trim())) mark(p, c);
  });
  mark($("addedu").closest("article"), "wr"); mark($("hppsend"), "wr"); mark($("addwallet"), "adm");
}
function startRealtime() {
  if (rtChan) return; rtChan = sb.channel("dw-" + hh.id);
  ["transactions", "installments", "installment_payments", "orders", "order_payments", "savings_goals", "savings_contributions", "household_members", "households"]
    .forEach((t) => rtChan.on("postgres_changes", { event: "*", schema: "public", table: t }, () => { clearTimeout(rtT); rtT = setTimeout(fetchData, 600); }));
  rtChan.subscribe();
}
$("joinbtn").onclick = (e) => busy(e.currentTarget, async () => {
  const c = $("joincode").value.trim(); if (!c) return toast("Masukkan kode bergabung.", true);
  const r = await sb.rpc("join_household", { p_code: c }); if (r.error) throw r.error;
  $("joincode").value = ""; toast("Berhasil bergabung sebagai anggota."); await fetchData();
});
$("mkhh").onclick = (e) => busy(e.currentTarget, async () => {
  const r = await sb.rpc("create_household", { p_name: "Keluarga " + nameOf() }); if (r.error) throw r.error;
  toast("Akun keluarga dibuat. Anda adalah admin."); await fetchData();
});
$("obout").onclick = () => sb.auth.signOut();
document.addEventListener("click", (e) => { if (e.target.closest("#sheet [data-go]")) setDrawer(false); });
$("avatar").addEventListener("click", () => { $("semail").textContent = legacy ? user.email : `${user.email} · ${isAdmin ? "Admin" : canEdit ? "Anggota (boleh mengubah)" : "Anggota"}`; });

// ---------- Kelola anggota (khusus admin) ----------
async function renderMembers() {
  if (!isAdmin) return;
  const r = await sb.from("invites").select("*").is("used_by", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false });
  $("memlist").innerHTML = members.map((m) => { const self = m.user_id === user.id;
    return `<div class="item"><span class="info"><b>${esc(m.display_name || "Pengguna")}</b>${self ? " (Anda)" : ""}<br><span class="muted">${m.role === "admin" ? "Admin" : m.can_edit ? "Anggota · boleh mengubah" : "Anggota · bisa mencatat"}</span></span><span class="side">${self ? "" : `${m.role === "member" ? `<button class="secondary small" data-medit="${m.user_id}" data-to="${m.can_edit ? 0 : 1}">${m.can_edit ? "Cabut izin ubah" : "Izinkan mengubah"}</button>` : ""}<button class="secondary small" data-mrole="${m.user_id}" data-to="${m.role === "admin" ? "member" : "admin"}">${m.role === "admin" ? "Jadikan anggota" : "Jadikan admin"}</button><button class="danger small" data-mdel="${m.user_id}">Keluarkan</button>`}</span></div>`; }).join("");
  $("invlist").innerHTML = (r.data || []).map((i) => `<div class="item"><span class="info"><b>${esc(i.code)}</b><br><span class="muted">berlaku sampai ${fmtDate(i.expires_at.slice(0, 10))}</span></span><span class="side"><button class="wa small" data-invwa="${esc(i.code)}">WhatsApp</button><button class="danger small" data-invdel="${esc(i.code)}">Hapus</button></span></div>`).join("") || '<p class="muted">Belum ada kode aktif.</p>';
}
$("mkinvite").onclick = (e) => busy(e.currentTarget, async () => { const r = await sb.rpc("create_invite"); if (r.error) throw r.error; toast("Kode dibuat: " + r.data); renderMembers(); });
$("members").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.invwa) window.open("https://wa.me/?text=" + encodeURIComponent(`Kode bergabung DHEVIA WEALTH: ${b.dataset.invwa}\nBuka ${location.origin}, daftar dengan email dan password Anda, lalu masukkan kode ini. Berlaku 7 hari.`), "_blank", "noopener");
  else if (b.dataset.invdel) busy(b, async () => { const r = await sb.from("invites").delete().eq("code", b.dataset.invdel); if (r.error) throw r.error; renderMembers(); });
  else if (b.dataset.medit) busy(b, async () => { const r = await sb.from("household_members").update({ can_edit: b.dataset.to === "1" }).eq("household_id", hh.id).eq("user_id", b.dataset.medit).select(); if (r.error) throw r.error; toast(b.dataset.to === "1" ? "Izin mengubah diberikan." : "Izin mengubah dicabut."); await fetchData(); renderMembers(); });
  else if (b.dataset.mrole) busy(b, async () => { const r = await sb.from("household_members").update({ role: b.dataset.to }).eq("household_id", hh.id).eq("user_id", b.dataset.mrole).select(); if (r.error) throw r.error; await fetchData(); renderMembers(); });
  else if (b.dataset.mdel) busy(b, async () => {
    if (!(await ask({ title: "Keluarkan anggota?", text: "Ia tidak lagi bisa mengakses data keluarga.", ok: "Keluarkan", danger: true }))) return;
    const r = await sb.from("household_members").delete().eq("household_id", hh.id).eq("user_id", b.dataset.mdel); if (r.error) throw r.error; await fetchData(); renderMembers();
  });
});

// ---------- Ubah transaksi (admin, atau anggota yang diberi izin) ----------
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-edtx]"); if (!b) return;
  busy(b, async () => {
    const x = tx.find((t) => String(t.id) === b.dataset.edtx); if (!x) return;
    const n = await ask({ title: "Ubah keterangan", input: { value: x.name }, ok: "Lanjut" }); if (n === null || !n.trim()) return;
    const a = await ask({ title: "Ubah jumlah (Rp)", input: { value: fmtNum(x.amount), money: true }, ok: "Simpan" }); if (a === null) return;
    const amt = parseNum(a); if (!(amt > 0)) return toast("Jumlah tidak valid.", true);
    const r = await sb.from("transactions").update({ name: n.trim().slice(0, 120), amount: amt }).eq("id", x.id).select();
    if (r.error) throw r.error; if (!r.data?.length) return toast("Anda tidak diizinkan mengubah transaksi ini.", true);
    toast("Transaksi diubah."); await fetchData();
  });
});

// ====== v8: tema tampilan ======
const THEME_KEY = "dw_theme";
const hex2 = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (a) => "#" + a.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
const mixHex = (a, b, t) => { const x = hex2(a), y = hex2(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); };
const lumOf = (h) => { const [r, g, b] = hex2(h).map((v) => v / 255).map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const x = lumOf(a), y = lumOf(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
function customVars(c) { // warna pilihan pengguna -> variabel tema; teks otomatis dijaga agar tetap terbaca
  const dark = lumOf(c.bg) < 0.4; let text = c.text, fixed = false;
  if (contrast(text, c.bg) < 4.5 || contrast(text, c.surface) < 4.5) { text = dark ? "#f1f5fb" : "#17202f"; fixed = true; }
  let muted = mixHex(text, c.surface, 0.3); for (let t = 0.2; contrast(muted, c.surface) < 4.5 && t >= 0; t -= 0.1) muted = mixHex(text, c.surface, t);
  let a2 = dark ? mixHex(c.accent, "#ffffff", 0.25) : mixHex(c.accent, "#000000", 0.2);
  for (let i = 0; i < 5 && contrast(a2, c.surface) < 4.5; i++) a2 = mixHex(a2, dark ? "#ffffff" : "#000000", 0.2);
  return { dark, fixed, vars: { "--bg": c.bg, "--surface": c.surface, "--text": text, "--muted": muted, "--accent": c.accent, "--accent2": a2, "--on-accent": lumOf(c.accent) > 0.45 ? "#0f1b2d" : "#ffffff", "--in": dark ? "#5fd39a" : "#14804a", "--out": dark ? "#ff8fa3" : "#c62839", "--warn": dark ? "#f5b84a" : "#8f5a00", "--hi": dark ? "rgba(255,255,255,.2)" : "rgba(255,255,255,.85)" } };
}
const sysTheme = () => (matchMedia("(prefers-color-scheme: dark)").matches ? "gelap" : "terang");
let theme = (() => { try { return JSON.parse(localStorage.getItem(THEME_KEY)); } catch { return null; } })() || { id: sysTheme(), dim: 0 };
if (theme.id === "dhevia") theme.id = "gelap";
const cssVar = (k) => getComputedStyle(document.documentElement).getPropertyValue(k).trim();
function saveTheme() { try { localStorage.setItem(THEME_KEY, JSON.stringify(theme)); } catch {} }
function applyTheme() {
  const root = document.documentElement, keys = ["--bg", "--surface", "--text", "--muted", "--accent", "--accent2", "--on-accent", "--in", "--out", "--warn", "--hi"];
  keys.forEach((k) => root.style.removeProperty(k)); root.dataset.theme = theme.id; let dark = theme.id !== "terang", fixed = false;
  if (theme.id === "kustom" && theme.c) { const r = customVars(theme.c); Object.entries(r.vars).forEach(([k, v]) => root.style.setProperty(k, v)); dark = r.dark; fixed = r.fixed; theme.vars = r.vars; theme.dark = dark; }
  root.style.colorScheme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", cssVar("--bg") || "#071225");
  $("dim").style.opacity = (theme.dim || 0) / 100;
  $("cnote").textContent = fixed ? "Warna teks disesuaikan otomatis agar tetap terbaca di latar ini." : "";
}
function renderThemeUI() {
  document.querySelectorAll("[data-theme-pick]").forEach((b) => b.classList.toggle("on", b.dataset.themePick === theme.id));
  $("custbox").classList.toggle("hidden", theme.id !== "kustom");
  if (theme.c) [["cAccent", "accent"], ["cBg", "bg"], ["cSurf", "surface"], ["cText", "text"]].forEach(([id, k]) => ($(id).value = theme.c[k]));
  $("dimr").value = theme.dim || 0; $("dimv").textContent = (theme.dim || 0) + "%";
}
document.querySelectorAll("[data-theme-pick]").forEach((b) => (b.onclick = () => {
  const id = b.dataset.themePick;
  if (id === "kustom" && !theme.c) theme.c = { accent: cssVar("--accent"), bg: cssVar("--bg"), surface: cssVar("--surface"), text: cssVar("--text") }; // mulai dari tema yang sedang dipakai
  theme.id = id; applyTheme(); saveTheme(); renderThemeUI();
}));
[["cAccent", "accent"], ["cBg", "bg"], ["cSurf", "surface"], ["cText", "text"]].forEach(([id, k]) => $(id).addEventListener("input", (e) => { theme.c[k] = e.target.value; applyTheme(); saveTheme(); }));
$("dimr").addEventListener("input", (e) => { theme.dim = Number(e.target.value); $("dimv").textContent = theme.dim + "%"; applyTheme(); saveTheme(); });
$("themereset").onclick = () => { theme = { id: sysTheme(), dim: 0 }; applyTheme(); saveTheme(); renderThemeUI(); toast("Tema mengikuti pengaturan perangkat."); };
applyTheme(); renderThemeUI();

// ====== v9: identitas DHEVIA WEALTH (logo A), anggaran, rekening, ringkasan dashboard ======
$("themebtn").onclick = () => { theme.id = theme.id === "terang" ? "gelap" : "terang"; applyTheme(); saveTheme(); renderThemeUI(); };
const hideSplash = () => $("splash").classList.add("hide");
window.addEventListener("load", () => setTimeout(hideSplash, 700)); setTimeout(hideSplash, 3500);
const monthRows = () => { const m = $("month").value; return (m === "all" ? tx : tx.filter((x) => (x.transaction_date || "").startsWith(m))); };
function renderBudget() {
  const lim = limitOf(), ex = monthRows().filter((x) => x.type === "expense"), tot = ex.reduce((s, x) => s + Number(x.amount), 0), by = {};
  ex.forEach((x) => { const k = x.account_name || "Umum"; by[k] = (by[k] || 0) + Number(x.amount); });
  const base = lim > 0 ? lim : tot || 1;
  $("budlist").innerHTML = Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div class="bl"><div class="mh"><span>${esc(k)}</span><b>${fmt(v)}</b></div><div class="bar"><i style="width:${Math.min(100, Math.round((v / base) * 100))}%"></i></div></div>`).join("") || '<p class="muted">Belum ada pengeluaran pada periode ini.</p>';
}
function renderAccounts() {
  const by = {}; tx.forEach((x) => { const k = x.payment_method || "Tunai / lainnya"; const o = (by[k] ||= { i: 0, o: 0 }); o[x.type === "income" ? "i" : "o"] += Number(x.amount); });
  $("accbody").innerHTML = Object.entries(by).sort((a, b) => b[1].i + b[1].o - (a[1].i + a[1].o)).map(([k, v]) => `<tr><td>${typeof badge === "function" && k !== "Tunai / lainnya" ? badge(k) : ""}${esc(k)}</td><td class="r in">${fmt(v.i)}</td><td class="r out">${fmt(v.o)}</td><td class="r ${v.i - v.o < 0 ? "out" : ""}">${fmt(v.i - v.o)}</td></tr>`).join("") || '<tr><td colspan="4" class="muted">Belum ada transaksi.</td></tr>';
}
const _board = renderBoard;
renderBoard = function () {
  _board();
  const lim = limitOf(), spent = monthRows().filter((x) => x.type === "expense").reduce((s, x) => s + Number(x.amount), 0), pc = lim > 0 ? Math.min(100, Math.round((spent / lim) * 100)) : 0;
  $("dbbar").style.width = pc + "%"; $("dbbar").className = pc >= 100 ? "over" : pc >= 80 ? "warnb" : "";
  $("dbtext").textContent = lim > 0 ? `${fmt(spent)} dari ${fmt(lim)} (${pc}%) · sisa ${fmt(Math.max(0, lim - spent))}` : "Belum ada batas anggaran. Atur di halaman Anggaran.";
  const act = ins.filter((x) => remainOf(x) > 0), left = act.reduce((s, x) => s + remainOf(x), 0);
  const nx = act.map((x) => ({ x, d: nextDue(Number(x.due_day) || 1) })).sort((a, b) => a.d - b.d)[0];
  $("dashins").innerHTML = act.length ? `<b class="bigv">${fmt(left)}</b><small class="muted">${act.length} pinjaman aktif${nx ? ` · terdekat ${esc(nx.x.name)}, ${fmtDate(ymd(nx.d))}` : ""}</small>` : '<p class="muted">Belum ada pinjaman aktif.</p>';
  $("dashtx").innerHTML = tx.slice(0, 4).map((x) => `<div class="tx"><span>${esc(x.name)}<small class="muted">${esc(x.payment_method || x.account_name || "Umum")} · ${fmtDate(x.transaction_date)}${esc(who(x))}</small></span><b class="${x.type === "income" ? "in" : "out"}">${x.type === "income" ? "+" : "−"}${fmt(x.amount)}</b></div>`).join("") || '<p class="muted">Belum ada transaksi. Catat transaksi pertama Anda di menu Transaksi.</p>';
  renderAccounts(); renderHub(); renderDashExtra(); if (curView === "plan") renderPlan();
};

// ====== v9.1: total seluruh cicilan otomatis dan perhitungan bunga ======
// total dibayar = DP + cicilan x tenor; pokok = nilai total - DP; bunga = total dibayar - nilai total.
function irrMonthly(P, m, n) { // suku bunga efektif bulanan dari anuitas (bagi dua)
  if (!(P > 0 && m > 0 && n > 0) || m * n <= P) return 0; let lo = 0, hi = 1;
  for (let i = 0; i < 60; i++) { const r = (lo + hi) / 2, pv = m * (1 - Math.pow(1 + r, -n)) / r; if (pv > P) lo = r; else hi = r; }
  return (lo + hi) / 2;
}
function interestInfo(total, dn, m, n) {
  const T = m * n, paid = dn + T, P = Math.max(total - dn, 0), bunga = Math.max(paid - total, 0), r = irrMonthly(P, m, n);
  return { T, paid, P, bunga, pct: P > 0 ? (bunga / P) * 100 : 0, flat: P > 0 && n > 0 ? (bunga / P / (n / 12)) * 100 : 0, eff: (Math.pow(1 + r, 12) - 1) * 100 };
}
function insLine(x) {
  const m = Number(x.monthly_amount) || 0, n = Number(x.tenor_months) || 0, dn = Number(x.down_payment) || 0, tot = Number(x.total_amount) || 0;
  if (!(m > 0 && n > 0)) return "";
  const i = interestInfo(tot, dn, m, n);
  let s = `<span class="muted">Total seluruh angsuran ${fmt(i.T)}${dn > 0 ? ` + DP ${fmt(dn)} = ${fmt(i.paid)}` : ""}</span><br>`;
  if (i.bunga > 0 && tot > 0) s += `<span class="warnline">Bunga ± <b>${fmt(i.bunga)}</b> (${i.pct.toFixed(1)}% dari pokok · flat ${i.flat.toFixed(1)}%/thn · efektif ${i.eff.toFixed(1)}%/thn)</span><br>`;
  return s;
}
function updateInsCalc() {
  const dn = parseNum($("insdown").value) || 0, m = parseNum($("insmonthly").value) || 0, n = Number($("instenor").value) || 0, auto = $("insauto").checked, T = m * n;
  if (auto && T > 0) $("instotal").value = fmtNum(dn + T);
  $("instotal").readOnly = auto; $("instotal").placeholder = auto ? "Total pinjaman (otomatis)" : "Pokok pinjaman / harga (Rp)";
  const tot = parseNum($("instotal").value) || 0; let h = "";
  if (T > 0) {
    h += `<div class="cr"><span>Total seluruh angsuran (${fmtNum(m)} × ${n} bulan)</span><b>${fmt(T)}</b></div><div class="cr"><span>Total dibayar (DP + angsuran)</span><b>${fmt(dn + T)}</b></div>`;
    if (auto) h += '<p class="muted">Total pinjaman sudah termasuk bunga. Hilangkan centang dan isi pokok pinjaman/harga untuk melihat besar bunganya.</p>';
    else if (tot > 0) { const i = interestInfo(tot, dn, m, n); h += i.bunga > 0 ? `<div class="cr warnline"><span>Bunga total</span><b>${fmt(i.bunga)}</b></div><div class="cr"><span>Bunga dari pokok ${fmt(i.P)}</span><b>${i.pct.toFixed(1)}%</b></div><div class="cr"><span>Bunga flat per tahun</span><b>${i.flat.toFixed(1)}%</b></div><div class="cr"><span>Bunga efektif per tahun</span><b>${i.eff.toFixed(1)}%</b></div>` : '<p class="muted">Total angsuran tidak melebihi total pinjaman, jadi tidak ada bunga.</p>'; }
  } else h = '<p class="muted">Isi DP (jika ada), angsuran per bulan, dan jangka waktu untuk melihat total seluruh angsuran dan bunga.</p>';
  $("inscalc").innerHTML = h;
}
["insdown", "insmonthly", "instenor", "instotal"].forEach((id) => $(id).addEventListener("input", updateInsCalc));
$("insauto").addEventListener("change", updateInsCalc);
$("addins").addEventListener("click", () => setTimeout(updateInsCalc, 1500));
updateInsCalc();

// ====== v9.2: kalkulator HPP dan harga jual (hanya perhitungan; tidak menyimpan data) ======
const hpN = (id) => Number($(id).value) || 0, hpM = (id) => parseNum($(id).value) || 0, up100 = (x) => Math.ceil(x / 100) * 100;
let hpLast = null;
function hpCalc() {
  const u = $("hpunit").value, lab = { kg: "kg", liter: "liter", pcs: "pcs" }[u];
  $("hppr").placeholder = `Harga beli per ${lab} (Rp)`; $("hpqty").placeholder = `Jumlah dibeli (${lab})`;
  $("hpgram").placeholder = u === "liter" ? "Isi per pcs hasil (ml)" : "Berat per pcs hasil (gram)"; $("hpgram").classList.toggle("hidden", u === "pcs");
  document.querySelectorAll("#hpchips [data-pct]").forEach((b) => b.classList.toggle("on", Number(b.dataset.pct) === hpN("hpmargin")));
  const price = hpM("hppr"), qty = hpN("hpqty"), sh = Math.min(hpN("hpshr"), 99) / 100, usable = qty * (1 - sh), gram = hpN("hpgram"), yl = hpN("hpyield");
  const bahan = price * qty, tambah = hpM("hpextra") + hpM("hplabor") + hpM("hpship");
  const pcs = yl > 0 ? yl : u === "pcs" ? Math.floor(usable) : gram > 0 ? Math.floor((usable * 1000) / gram) : 0;
  const pack = hpM("hppack") * pcs, total = bahan + tambah + pack; hpLast = { total, qty, lab, pcs };
  if (!(price > 0 && qty > 0)) { $("hpres").innerHTML = '<p class="muted">Isi harga beli dan jumlah dibeli. Harga jual, untung, dan saran terhadap harga pasar muncul otomatis.</p>'; return; }
  const row = (l, v, c = "") => `<div class="cr ${c}"><span>${l}</span><b>${v}</b></div>`, sec = (t) => `<p class="sec">${t}</p>`;
  let h = sec("Modal");
  if (sh > 0) h += row(`Harga beli efektif per ${lab} (setelah susut ${fmtNum(sh * 100)}%)`, fmt(price / (1 - sh)));
  h += row("Total biaya bahan", fmt(bahan)) + (tambah > 0 ? row("Bahan tambahan, tenaga kerja, ongkir, lain-lain", fmt(tambah)) : "") + (pack > 0 ? row(`Kemasan (${fmtNum(pcs)} pcs)`, fmt(pack)) : "") + row("Total modal (satu kali produksi/beli)", fmt(total), "tot");
  if (u !== "pcs" && usable > 0) h += row(`HPP per ${lab} bersih`, fmt(total / usable));
  const base = pcs > 0 ? "pcs" : lab, den = pcs > 0 ? pcs : usable;
  if (!(den > 0)) { $("hpres").innerHTML = h + `<p class="muted">Isi ${u === "pcs" ? "jumlah dibeli" : "berat per pcs hasil atau jumlah hasil jadi"} untuk melihat harga per pcs. HPP per ${lab} di atas sudah bisa dipakai.</p>`; return; }
  const hpp = total / den;
  if (pcs > 0) h += row("Jumlah hasil jadi", `${fmtNum(pcs)} pcs`) + row("Harga beli bahan per pcs", fmt(bahan / pcs));
  h += row(`HPP per ${base}`, fmt(hpp), "tot") + sec("Harga jual dan keuntungan");
  const sell = hpM("hpsell"), pct = Math.max(hpN("hpmargin"), 0) / 100, basis = $("hpbasis").value;
  const rec = basis === "margin" ? hpp / (1 - Math.min(pct, 0.95)) : hpp * (1 + pct), stp = (x) => { const s = x < 1000 ? 50 : 100; return Math.ceil(x / s) * s; };
  const S = sell > 0 ? sell : stp(rec), laba = S - hpp, mk = (laba / hpp) * 100, mg = (laba / S) * 100;
  h += row(sell > 0 ? `Harga jual Anda per ${base}` : `Harga jual disarankan per ${base} (untung ${fmtNum(pct * 100)}% ${basis === "margin" ? "dari harga jual" : "dari modal"})`, fmt(S), "tot") + row(`Untung per ${base}`, fmt(laba), laba < 0 ? "out" : "in") + row("Untung dari modal (markup)", `${mk.toFixed(1)}%`) + row("Margin dari harga jual", `${mg.toFixed(1)}%`);
  const isi = hpN("hpbung");
  if (pcs > 0 && isi > 0) h += row(`HPP per bungkus (isi ${fmtNum(isi)} pcs)`, fmt(hpp * isi)) + row("Harga jual per bungkus", fmt(S * isi), "tot") + row("Untung per bungkus", fmt(laba * isi), laba < 0 ? "out" : "in");
  if (u !== "pcs" && pcs > 0 && gram > 0) h += row(`Harga jual setara per ${lab}`, fmt((S * 1000) / gram));
  const lb = S * den - total; h += row("Untung satu kali produksi", fmt(lb), lb < 0 ? "out" : "in") + row("Titik balik modal", `${fmtNum(Math.ceil(total / S))} ${base} terjual`);
  if (laba < 0) h += '<p class="tip warn"><b>Perhatian:</b> harga jual di bawah HPP, usaha rugi pada harga ini.</p>';
  const mkt = hpM("hpmarket");
  if (mkt > 0) { // saran terhadap harga pasar
    const d = ((S - mkt) / mkt) * 100, mkUp = ((mkt - hpp) / hpp) * 100, mkMg = ((mkt - hpp) / mkt) * 100, near = fmt(stp(mkt * 0.97));
    h += sec("Saran terhadap harga pasar");
    h += mkt <= hpp ? `<p class="tip warn"><b>Perhatian:</b> harga pasar ${fmt(mkt)} sama dengan atau di bawah HPP Anda (${fmt(hpp)}). Mengikuti pasar berarti tidak untung. Tekan biaya (susut, bahan tambahan, tenaga kerja) atau jual dengan nilai lebih.</p>`
      : Math.abs(d) <= 5 ? `<p class="tip ok"><b>Sesuai pasar:</b> harga jual ${fmt(S)} sejajar dengan pasar ${fmt(mkt)} (selisih ${d.toFixed(1)}%), dengan untung ${mk.toFixed(1)}% dari modal. Harga ini kompetitif.</p>`
      : d < 0 ? `<p class="tip info"><b>Di bawah pasar:</b> harga jual ${fmt(S)} lebih murah ${(-d).toFixed(1)}% dari pasar (${fmt(mkt)}). Masih ada ruang naik: pada harga pasar untung bisa ${mkUp.toFixed(1)}% dari modal (margin ${mkMg.toFixed(1)}%). Pertimbangkan naik ke sekitar ${near} agar tetap terasa lebih murah tetapi untung lebih besar.</p>`
      : `<p class="tip warn"><b>Di atas pasar:</b> harga jual ${fmt(S)} lebih mahal ${d.toFixed(1)}% dari pasar (${fmt(mkt)}). Pembeli bisa pindah ke penjual lain. Jika mengikuti pasar, untung ${mkUp.toFixed(1)}% dari modal (margin ${mkMg.toFixed(1)}%). Turunkan persen untung, atau beri nilai lebih (kemasan, ukuran, kualitas) untuk membenarkan harga.</p>`;
  }
  $("hpres").innerHTML = h;
}
$("hpchips").innerHTML = '<small class="muted">Untung cepat:</small>' + [10, 20, 30, 40, 50].map((p) => `<button type="button" class="chip" data-pct="${p}">${p}%</button>`).join("");
$("hpchips").onclick = (e) => { const b = e.target.closest("[data-pct]"); if (b) { $("hpmargin").value = b.dataset.pct; hpCalc(); } };
["hppr", "hpqty", "hpshr", "hpgram", "hpyield", "hppack", "hpextra", "hplabor", "hpship", "hpsell", "hpmargin", "hpbung", "hpmarket"].forEach((id) => $(id).addEventListener("input", hpCalc));
$("hpunit").addEventListener("change", hpCalc); $("hpbasis").addEventListener("change", hpCalc);
$("hppsend").onclick = () => {
  if (!hpLast || !(hpLast.total > 0)) return toast("Isi perhitungan HPP dulu.", true);
  $("bxtype").value = "expense"; $("bxname").value = `Modal ${$("hpname").value.trim() || "produksi"} (${fmtNum(hpLast.qty)} ${hpLast.lab})`; $("bxamount").value = fmtNum(Math.round(hpLast.total));
  $("bxname").scrollIntoView({ block: "center" }); toast("Terisi di form transaksi usaha. Periksa lalu simpan.");
};
hpCalc();

// ====== v10: label bidang formulir otomatis (label di atas kolom, bukan hanya placeholder) ======
function autoLabel() {
  const MAP = { txtype: "Jenis transaksi", txdate: "Tanggal transaksi", insstart: "Tanggal mulai pinjaman", insdue: "Tanggal jatuh tempo (tiap bulan, 1-31)" };
  document.querySelectorAll(".formgrid,.hppgrid").forEach((g) => [...g.children].forEach((el) => {
    if (el.classList.contains("fld") || el.matches(".calcbox,.chk,button,label,p,h2,h3,small,.walletpick .dd")) return;
    let text = "", ex = "";
    if (el.matches("input")) {
      if (["checkbox", "hidden", "file"].includes(el.type)) return;
      const ph = el.getAttribute("placeholder") || "", m = ph.match(/\((?:mis\.|contoh)\s*([^)]*)\)|,\s*contoh\s*(.*)$/i);
      ex = m ? (m[1] || m[2] || "").trim() : ""; text = MAP[el.id] || ph.replace(/\s*\((?:mis\.|contoh)[^)]*\)|,\s*contoh.*$/i, "").trim() || (el.type === "date" ? "Tanggal" : "");
      if (!text) return; el.setAttribute("aria-label", text); el.placeholder = ex;
    } else {
      const s = el.matches("select") ? el : el.querySelector("select"); if (!s) return;
      text = MAP[s.id] || s.getAttribute("aria-label") || (s.options[0] && s.options[0].value === "" ? s.options[0].text : ""); if (!text) return;
    }
    const lb = document.createElement("label"), sp = document.createElement("span"); lb.className = "fld" + (el.matches(".walletpick,.mpick") ? " wide" : ""); sp.className = "fl"; sp.textContent = text;
    el.replaceWith(lb); lb.append(sp, el);
  }));
}
autoLabel();

// ====== v11: menu Rencana & tagihan (kartu) dan modul ringan; data disimpan di pengaturan akun bersama (tanpa tabel baru) ======
const planList = (k) => appCfg()["plan_" + k] || [];
const canPlan = () => legacy || isAdmin;
const curKey = (c) => { const n = new Date(); return c === "Tahunan" ? String(n.getFullYear()) : `${n.getFullYear()}-${pad(n.getMonth() + 1)}`; };
const PLAN = {
  bills: { t: "Tagihan & Langganan", icon: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6", c: "--warn",
    f: [["name", "Nama tagihan / langganan", "text"], ["amount", "Jumlah (Rp)", "money"], ["day", "Jatuh tempo tiap bulan (tanggal 1-31)", "number"], ["cycle", "Siklus", ["Bulanan", "Tahunan"]]],
    paid: (x) => x.paid === curKey(x.cycle), tile: (l) => { const n = l.filter((x) => !PLAN.bills.paid(x)).length; return l.length ? `${n} belum dibayar` : "Belum ada tagihan"; },
    line: (x) => [x.name, `${x.cycle} · tanggal ${x.day} · ${PLAN.bills.paid(x) ? "sudah dibayar periode ini" : "belum dibayar"}`, fmt(x.amount)],
    acts: (x) => [["pay", PLAN.bills.paid(x) ? "Batalkan bayar" : "Tandai dibayar"]], run: (x) => { x.paid = PLAN.bills.paid(x) ? "" : curKey(x.cycle); },
    sum: (l) => `Total per bulan (bulanan): ${fmt(l.filter((x) => x.cycle === "Bulanan").reduce((s, x) => s + Number(x.amount), 0))}` },
  debts: { t: "Utang & Piutang", icon: "M7 7h10l-3-3M17 17H7l3 3", c: "--accent2",
    f: [["who", "Nama pihak", "text"], ["amount", "Jumlah (Rp)", "money"], ["kind", "Jenis", [["utang", "Saya berutang"], ["piutang", "Orang berutang ke saya"]]], ["due", "Jatuh tempo", "date"], ["note", "Catatan (opsional)", "text"]],
    paid: (x) => x.done, tile: (l) => { const n = l.filter((x) => !x.done).length; return l.length ? `${n} belum lunas` : "Belum ada catatan"; },
    line: (x) => [x.who, `${x.kind === "piutang" ? "Piutang (ia berutang ke saya)" : "Utang saya"}${x.due ? " · jatuh tempo " + fmtDate(x.due) : ""}${x.note ? " · " + x.note : ""}${x.done ? " · LUNAS" : ""}`, fmt(x.amount)],
    acts: (x) => [["done", x.done ? "Buka lagi" : "Tandai lunas"]], run: (x) => { x.done = !x.done; },
    sum: (l) => { const s = (k) => l.filter((x) => !x.done && x.kind === k).reduce((a, x) => a + Number(x.amount), 0); return `Utang saya ${fmt(s("utang"))} · Piutang ${fmt(s("piutang"))}`; } },
  patungan: { t: "Patungan", icon: "M17 21v-2a4 4 0 00-4-4H7a4 4 0 00-4 4v2M10 11a4 4 0 100-8 4 4 0 000 8M21 21v-2a4 4 0 00-3-3.9", c: "--out",
    f: [["name", "Nama kegiatan", "text"], ["total", "Total biaya (Rp)", "money"], ["people", "Jumlah orang", "number"]],
    paid: (x) => (x.got || 0) >= Number(x.people), tile: (l) => { const n = l.filter((x) => !PLAN.patungan.paid(x)).length; return l.length ? `${n} patungan berjalan` : "Bagi tagihan, lihat siapa belum bayar"; },
    line: (x) => [x.name, `${x.people} orang · ${fmt(Math.ceil(Number(x.total) / Number(x.people || 1)))} per orang · terbayar ${x.got || 0} dari ${x.people} orang`, fmt(x.total)],
    acts: (x) => [["plus", "+1 sudah bayar"], ["minus", "−1"]], run: (x, k) => { x.got = Math.max(0, Math.min(Number(x.people), (x.got || 0) + (k === "plus" ? 1 : -1))); },
    sum: (l) => `${l.length} patungan tercatat` },
  arisan: { t: "Arisan", icon: "M21 12a9 9 0 11-3-6.7L21 8M21 3v5h-5", c: "--in",
    f: [["name", "Nama arisan", "text"], ["fee", "Iuran per orang (Rp)", "money"], ["members", "Jumlah anggota", "number"]],
    paid: (x) => (x.round || 1) > Number(x.members), tile: (l) => { const n = l.filter((x) => !PLAN.arisan.paid(x)).length; return l.length ? `${n} arisan berjalan` : "Undian, setoran, giliran"; },
    line: (x) => [x.name, `${x.members} anggota · iuran ${fmt(x.fee)} · hasil per putaran ${fmt(Number(x.fee) * Number(x.members))} · ${PLAN.arisan.paid(x) ? "selesai" : `giliran ke-${x.round || 1} dari ${x.members}`}`, fmt(Number(x.fee) * Number(x.members))],
    acts: (x) => [["next", "Giliran berikutnya"]], run: (x) => { x.round = (x.round || 1) + 1; },
    sum: (l) => `${l.length} arisan tercatat` },
  zakat: { t: "Zakat & THR", icon: "M20.8 5.6a5 5 0 00-7.1 0L12 7.3l-1.7-1.7a5 5 0 00-7.1 7.1L12 21l8.8-8.3a5 5 0 000-7.1z", c: "--warn",
    f: [["type", "Jenis", ["Zakat fitrah", "Zakat mal", "THR", "Sedekah / infak"]], ["name", "Penerima / catatan", "text"], ["amount", "Jumlah (Rp)", "money"], ["date", "Tanggal rencana", "date"]],
    paid: (x) => x.done, tile: (l) => l.length ? `${l.filter((x) => !x.done).length} belum disalurkan` : "Zakat, THR, sedekah",
    line: (x) => [x.type, `${x.name || "-"}${x.date ? " · " + fmtDate(x.date) : ""}${x.done ? " · sudah disalurkan" : ""}`, fmt(x.amount)],
    acts: (x) => [["done", x.done ? "Batalkan" : "Tandai disalurkan"]], run: (x) => { x.done = !x.done; },
    sum: (l) => `Sudah disalurkan ${fmt(l.filter((x) => x.done).reduce((s, x) => s + Number(x.amount), 0))} · Direncanakan ${fmt(l.filter((x) => !x.done).reduce((s, x) => s + Number(x.amount), 0))}` }
};
let planKey = "bills";
const tileHtml = (go, t, icon, c, sub) => `<button class="tile" style="--tc:var(${c})" ${go}><span class="tic"><svg viewBox="0 0 24 24"><path d="${icon}"/></svg></span><b>${t}</b><small>${esc(sub)}</small></button>`;
function renderHub() {
  const lim = limitOf(), spent = monthRows().filter((x) => x.type === "expense").reduce((s, x) => s + Number(x.amount), 0), act = ins.filter((x) => remainOf(x) > 0).length;
  const P = (k) => { const m = PLAN[k]; return tileHtml(`data-plan="${k}"`, m.t, m.icon, m.c, m.tile(planList(k))); };
  const g = (...t) => `<div class="hubg">${t.join("")}</div>`;
  $("hub").innerHTML = '<h3 class="hubh">Anggaran &amp; tabungan</h3>' + g(tileHtml('data-go="budget"', "Anggaran", "M12 3v9h9a9 9 0 11-9-9z", "--accent", lim > 0 ? `Terpakai ${Math.round((spent / lim) * 100)}%` : "Atur batas bulanan"), tileHtml('data-go="savings"', "Target Tabungan", "M5 21V4h11l-2 4 2 4H5", "--in", `${savings.length} target berjalan`))
    + '<h3 class="hubh">Tagihan &amp; utang</h3>' + g(P("bills"), tileHtml('data-go="calendar"', "Kalender Tagihan", "M3 5h18v16H3zM3 10h18M8 3v4M16 3v4", "--muted", "Jatuh tempo bulan ini"), P("debts"), tileHtml('data-hubins="1"', "Pinjaman & Paylater", "M2 6h20v12H2zM2 10h20", "--accent", `${act} pinjaman aktif`))
    + '<h3 class="hubh">Uang bersama &amp; berbagi</h3>' + g(P("patungan"), P("arisan"), P("zakat"));
}
$("hub").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.plan) { planKey = b.dataset.plan; go("plan"); }
  else if (b.dataset.hubins) $("inshead").scrollIntoView({ behavior: "smooth", block: "start" });
});
function renderPlan() {
  const m = PLAN[planKey], l = planList(planKey), can = canPlan(); $("plantitle").textContent = m.t; $("plansum").textContent = m.sum(l);
  $("planformbox").classList.toggle("hidden", !can);
  $("planform").innerHTML = m.f.map(([id, lb, ty]) => { const ctl = Array.isArray(ty) ? `<select id="pf_${id}">${ty.map((o) => (Array.isArray(o) ? `<option value="${o[0]}">${o[1]}</option>` : `<option>${o}</option>`)).join("")}</select>` : `<input id="pf_${id}" ${ty === "money" ? 'class="money" inputmode="numeric" autocomplete="off"' : `type="${ty}"${ty === "number" ? ' min="1" step="any"' : ""}`} autocomplete="off">`; return `<label class="fld${id === m.f[0][0] ? " wide" : ""}"><span class="fl">${lb}</span>${ctl}</label>`; }).join("");
  $("planform").querySelectorAll(".money").forEach(moneyInput); $("planform").querySelectorAll("select").forEach(enhance);
  $("planlist").innerHTML = l.map((x) => { const [t, s, a] = m.line(x), done = m.paid(x); return `<div class="item ${done ? "dn" : ""}"><span class="info"><b>${esc(t)}</b><br><span class="muted">${esc(s)}</span></span><span class="side"><b>${a}</b>${can ? m.acts(x).map(([k, lb]) => `<button class="secondary small" data-pa="${k}" data-id="${x.id}">${lb}</button>`).join("") + `<button class="danger small" data-pa="del" data-id="${x.id}">Hapus</button>` : ""}</span></div>`; }).join("") || '<p class="muted emp">Belum ada data. Tambahkan yang pertama lewat formulir di atas.</p>';
}
$("planadd").onclick = (e) => busy(e.currentTarget, async () => {
  const m = PLAN[planKey], it = { id: Date.now().toString(36) };
  for (const [id, lb, ty] of m.f) { const el = $("pf_" + id), v = ty === "money" ? String(parseNum(el.value) || "") : el.value.trim(); if (!v && !/opsional/i.test(lb) && ty !== "date") return toast(`Isi dulu: ${lb}`, true); it[id] = v; }
  await saveMeta({ ["plan_" + planKey]: [...planList(planKey), it] }); toast("Tersimpan."); renderPlan(); renderHub();
});
$("planlist").addEventListener("click", (e) => {
  const b = e.target.closest("[data-pa]"); if (!b) return;
  busy(b, async () => {
    let l = planList(planKey).map((x) => ({ ...x }));
    if (b.dataset.pa === "del") { if (!(await ask({ title: "Hapus catatan ini?", text: "Tindakan ini tidak bisa dibatalkan.", ok: "Hapus", danger: true }))) return; l = l.filter((x) => x.id !== b.dataset.id); }
    else { const x = l.find((y) => y.id === b.dataset.id); if (x) PLAN[planKey].run(x, b.dataset.pa); }
    await saveMeta({ ["plan_" + planKey]: l }); renderPlan(); renderHub();
  });
});
renderHub();

// Info versi dan status koneksi di layar login (membantu mendiagnosis; tidak menampilkan kunci)
(() => { const p = document.createElement("p"); p.className = "muted verinfo"; let host = ""; try { host = new URL(baseUrl).host; } catch {}
  p.textContent = `Versi ${APP_VERSION} · Supabase: ${sb ? "terhubung ke " + host : window.supabase ? "kunci belum diisi" : "pustaka Supabase gagal dimuat (periksa internet)"}`;
  $("authmsg").insertAdjacentElement("afterend", p); })();

// ====== v12: dashboard interaktif (arus kas dapat disentuh, perkembangan tabungan, perbandingan bulanan) ======
let flowP = "day", flowSel = -1;
function flowData(p) {
  const keys = plist(p).slice(0, { day: 14, week: 8, month: 12, year: 5 }[p]).reverse(), src = tx.map((x) => ({ d: x.transaction_date, t: x.type, a: Number(x.amount) }));
  return keys.map((k) => { const r = src.filter((x) => x.d && pkey(x.d, p) === k), s = (t) => r.filter((x) => x.t === t).reduce((a, x) => a + x.a, 0); return { k, i: s("income"), o: s("expense"), n: r.length }; });
}
function renderFlow() {
  const rows = flowData(flowP), mx = Math.max(1, ...rows.flatMap((r) => [r.i, r.o])), W = Math.max(300, Math.round($("flowsvg").clientWidth || 320)), H = 150, pad = 18, bw = W / rows.length; if (flowSel < 0 || flowSel >= rows.length) flowSel = rows.length - 1;
  const bars = rows.map((r, i) => { const x = i * bw, h1 = (r.i / mx) * (H - pad - 14), h2 = (r.o / mx) * (H - pad - 14), w = Math.max(3, bw * 0.3);
    return `<g data-i="${i}" class="fb${i === flowSel ? " on" : ""}"><rect x="${x}" y="0" width="${bw}" height="${H}" fill="transparent"/><rect x="${x + bw * 0.18}" y="${H - pad - h1}" width="${w}" height="${Math.max(h1, r.i ? 2 : 0)}" rx="2" style="fill:var(--in)"/><rect x="${x + bw * 0.18 + w + 2}" y="${H - pad - h2}" width="${w}" height="${Math.max(h2, r.o ? 2 : 0)}" rx="2" style="fill:var(--out)"/><text x="${x + bw / 2}" y="${H - 4}" text-anchor="middle" font-size="9" style="fill:var(--muted)">${shortLbl(r.k, flowP)}</text></g>`; }).join("");
  $("flowsvg").innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafik arus kas ${flowP}">${bars}</svg>`;
  const r = rows[flowSel]; $("flowdet").innerHTML = `<div class="fd"><b>${plabel(r.k, flowP)}</b><span class="in">Masuk ${fmt(r.i)}</span><span class="out">Keluar ${fmt(r.o)}</span><span class="${r.i - r.o < 0 ? "out" : "in"}">Selisih ${fmt(r.i - r.o)}</span><small class="muted">${r.n} transaksi</small></div>`;
  document.querySelectorAll("#flowseg [data-fp]").forEach((b) => b.classList.toggle("on", b.dataset.fp === flowP));
}
$("flowseg").addEventListener("click", (e) => { const b = e.target.closest("[data-fp]"); if (b) { flowP = b.dataset.fp; flowSel = -1; renderFlow(); } });
$("flowsvg").addEventListener("click", (e) => { const g = e.target.closest("[data-i]"); if (g) { flowSel = Number(g.dataset.i); renderFlow(); } });
document.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target.classList?.contains("lk")) { e.preventDefault(); go(e.target.dataset.go); } });
var renderDashExtra = function renderDashExtra0() {
  $("dashsv").innerHTML = savings.slice(0, 4).map((g) => { const t = Number(g.target_amount) || 0, s = Math.min(Number(g.saved_amount) || 0, t), p = t ? Math.round((s / t) * 100) : 0; return `<button class="svrow" data-go="savings"><div class="mh"><span>${esc(g.name)}</span><b>${p}%</b></div><div class="bar"><i style="width:${p}%"></i></div><small class="muted">${fmt(s)} dari ${fmt(t)}</small></button>`; }).join("") || '<p class="muted">Belum ada target tabungan.</p>';
  const ym = (o) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + o); return d.getFullYear() + "-" + pad(d.getMonth() + 1); }, sum = (k, t) => tx.filter((x) => x.type === t && (x.transaction_date || "").startsWith(k)).reduce((a, x) => a + Number(x.amount), 0);
  const row = (l, a, b, upGood) => { const ch = b > 0 ? ((a - b) / b) * 100 : a > 0 ? 100 : 0, up = a >= b; return `<div class="cr"><span>${l}</span><b>${fmt(a)} <small class="${up === upGood ? "in" : "out"}">${up ? "▲" : "▼"} ${Math.abs(ch).toFixed(0)}%</small></b></div>`; };
  const i1 = sum(ym(0), "income"), i0 = sum(ym(-1), "income"), o1 = sum(ym(0), "expense"), o0 = sum(ym(-1), "expense");
  $("dashcmp").innerHTML = row("Pemasukan", i1, i0, true) + row("Pengeluaran", o1, o0, false) + row("Selisih", i1 - o1, i0 - o0, true) + `<small class="muted">Bulan lalu: masuk ${fmt(i0)}, keluar ${fmt(o0)}</small>`;
}
renderBoard(); renderDashExtra();

let flowRz; window.addEventListener("resize", () => { clearTimeout(flowRz); flowRz = setTimeout(() => { if (curView === "dashboard") renderFlow(); }, 200); });

// ====== v13: halaman Profil, foto, tanggal lahir, ucapan ulang tahun ======
const meta = () => user?.user_metadata || {}, photoKey = () => "dw_photo_" + (user?.id || ""), firstName = () => (nameOf() || "").split(" ")[0] || "";
function applyAvatar(n) {
  let url = null; try { url = localStorage.getItem(photoKey()); } catch {}
  const ini = ((n || nameOf() || user?.email || "?").trim().charAt(0) || "?").toUpperCase();
  ["avatar", "pavimg"].forEach((id) => { const el = $(id); if (!el) return; el.style.backgroundImage = url ? `url("${url}")` : ""; el.classList.toggle("hasimg", !!url); el.textContent = url ? "" : ini; });
  $("pphotodel").classList.toggle("hidden", !url);
}
function bdayInfo() {
  const b = meta().birth_date; if (!/^\d{4}-\d{2}-\d{2}$/.test(b || "")) return null;
  const [y, m, d] = b.split("-").map(Number), n = new Date(), t = new Date(n.getFullYear(), n.getMonth(), n.getDate());
  let nx = new Date(n.getFullYear(), m - 1, d); if (nx < t) nx = new Date(n.getFullYear() + 1, m - 1, d);
  const days = Math.round((nx - t) / 864e5), age = n.getFullYear() - y - (n.getMonth() + 1 < m || (n.getMonth() + 1 === m && n.getDate() < d) ? 1 : 0);
  return { days, age, today: days === 0, y, m, d };
}
function renderBday() {
  if (!user) return; const b = bdayInfo(), key = "dw_bday_" + user.id + "_" + new Date().getFullYear(); let off = false; try { off = !!localStorage.getItem(key); } catch {}
  const show = !!(b && b.today && !off); $("bdaybanner").classList.toggle("hidden", !show);
  if (show) { $("bdaytitle").textContent = `Selamat ulang tahun, ${firstName()}!`; $("bdaymsg").textContent = `Usia ke-${b.age}. Semoga sehat, bahagia, dan keuangan Anda terus bertumbuh.`; }
}
$("bdayno").onclick = () => { try { localStorage.setItem("dw_bday_" + user.id + "_" + new Date().getFullYear(), "1"); } catch {} renderBday(); };
function renderProfile() {
  if (!user) return; const n = nameOf() || user.email, role = legacy ? "Pengguna" : isAdmin ? "Admin" : canEdit ? "Anggota (boleh mengubah)" : "Anggota (bisa mencatat)";
  $("pname").textContent = n; $("pr_name").value = nameOf() || ""; $("pr_birth").value = meta().birth_date || ""; $("pr_phone").value = meta().phone || ""; $("pr_email").value = user.email || "";
  $("semail").textContent = `${user.email} · ${role}${hh?.name ? " · " + hh.name : ""}`; $("pver").textContent = APP_VERSION;
  const b = bdayInfo(); $("pbdayinfo").textContent = b ? `Usia ${b.age} tahun · ulang tahun berikutnya ${b.today ? "hari ini" : b.days + " hari lagi"}.` : "Isi tanggal lahir agar Anda mendapat ucapan di hari ulang tahun.";
  $("pbdaycard").classList.toggle("hidden", !(b && b.today)); if (b && b.today) { $("pbtitle").textContent = `Selamat ulang tahun, ${firstName()}!`; $("pbday").textContent = `Hari ini usia Anda ke-${b.age}. Semoga selalu sehat dan sejahtera.`; }
  applyAvatar(n); const h = hasPin(); $("pinbtn").textContent = h ? "Ubah PIN" : "Buat PIN"; $("pindel").classList.toggle("hidden", !h);
}
$("psave").onclick = (e) => busy(e.currentTarget, async () => {
  const name = $("pr_name").value.trim().slice(0, 60), birth = $("pr_birth").value, phone = $("pr_phone").value.replace(/\D/g, "");
  if (!name) return toast("Nama tidak boleh kosong.", true);
  if (birth) { const d = new Date(birth + "T00:00:00"); if (isNaN(d) || d > new Date() || d.getFullYear() < 1900) return toast("Tanggal lahir tidak valid.", true); }
  if (phone && (phone.length < 8 || phone.length > 15)) return toast("Nomor WhatsApp tidak valid (8 sampai 15 angka).", true);
  const r = await sb.auth.updateUser({ data: { full_name: name, birth_date: birth || null, phone: phone || null } }); if (r.error) throw r.error;
  user = r.data.user; if (!legacy) sb.rpc("set_my_name", { p_name: name }); updateGreeting(); renderProfile(); toast("Profil disimpan.");
});
async function resizePhoto(file) { const bmp = await createImageBitmap(file), s = 256, cv = document.createElement("canvas"); cv.width = cv.height = s; const r = Math.max(s / bmp.width, s / bmp.height), w = bmp.width * r, h = bmp.height * r; cv.getContext("2d").drawImage(bmp, (s - w) / 2, (s - h) / 2, w, h); return cv.toDataURL("image/jpeg", 0.82); }
$("pphoto").onclick = () => $("pfile").click();
$("pfile").onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  if (!f.type.startsWith("image/")) return toast("Pilih file gambar (JPG atau PNG).", true);
  try { const url = await resizePhoto(f); localStorage.setItem(photoKey(), url); applyAvatar(); toast("Foto profil diganti (disimpan di perangkat ini)."); } catch { toast("Foto tidak dapat diproses. Coba gambar JPG atau PNG.", true); }
};
$("pphotodel").onclick = async () => { if (!(await ask({ title: "Hapus foto profil?", text: "Foto di perangkat ini akan dihapus.", ok: "Hapus", danger: true }))) return; try { localStorage.removeItem(photoKey()); } catch {} applyAvatar(); toast("Foto dihapus."); };
$("pwtoggle").onclick = () => $("pwbox").classList.toggle("hidden");
$("pwsave").onclick = (e) => busy(e.currentTarget, async () => {
  const a = $("pwnew").value, b = $("pwconf").value; if (a.length < 6) return toast("Password minimal 6 karakter.", true); if (a !== b) return toast("Konfirmasi password tidak sama.", true);
  const r = await sb.auth.updateUser({ password: a }); if (r.error) throw r.error; $("pwnew").value = $("pwconf").value = ""; $("pwbox").classList.add("hidden"); toast("Password diperbarui.");
});
$("pexport").onclick = () => {
  if (!tx.length) return toast("Belum ada transaksi untuk diekspor.", true); const q = (s) => `"${String(s ?? "").replace(/"/g, '""')}"`;
  const lines = ["Tanggal,Keterangan,Jenis,Jumlah,Rekening/Bank,Dompet/Kategori", ...tx.map((x) => [x.transaction_date, q(x.name), x.type === "income" ? "Pemasukan" : "Pengeluaran", x.amount, q(x.payment_method), q(x.account_name)].join(","))];
  download(new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }), `transaksi-${today()}.csv`); toast("CSV diunduh.");
};
// pintasan ikon aplikasi (tekan lama ikon di layar utama): ./?go=transactions
(() => { const g = new URLSearchParams(location.search).get("go"); if (g && ORDER.includes(g)) window.__goOnce = g; })();
const _rde = renderDashExtra; renderDashExtra = function () { _rde(); if (window.__goOnce) { const g = window.__goOnce; window.__goOnce = null; go(g); } };
applyAvatar();

// ====== v14: dashboard Pinjaman & Cicilan (halaman terpisah; memakai tabel yang sudah ada, tanpa tabel baru) ======
// Jadwal angsuran DIHITUNG dari data: jatuh tempo pertama = tanggal jatuh tempo pada bulan setelah tanggal mulai; pembayaran dialokasikan berurutan dari angsuran pertama.
const dueOn = (y, m, day) => { const d = new Date(y, m, 1); return new Date(d.getFullYear(), d.getMonth(), Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); };
const fmtS = (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)}`;
const fmtD = (d) => d.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
const loanPays = (id) => ipay.filter((p) => p.installment_id === id).sort((a, b) => String(a.payment_date).localeCompare(String(b.payment_date)) || String(a.created_at).localeCompare(String(b.created_at)));
function loanInfo(x) {
  const m = Number(x.monthly_amount) || 0, n = Number(x.tenor_months) || 0, dn = Number(x.down_payment) || 0, tot = Number(x.total_amount) || 0, paid = Number(x.paid_amount) || 0, remain = remainOf(x), lunas = remain <= 0, day = Number(x.due_day) || 1;
  const t0 = new Date(new Date().toDateString()), pays = loanPays(x.id), paySum = pays.reduce((s, p) => s + Number(p.amount), 0), base = Math.max(tot - dn, 0);
  const info = { x, m, n, dn, tot, paid, remain, lunas, base, pays, paySum, diff: Math.abs(paySum - paid) > 1, pct: tot > 0 ? Math.min(100, Math.round(((tot - remain) / tot) * 100)) : lunas ? 100 : 0, rows: [], next: null, late: false };
  if (m > 0 && n > 0) {
    let fy, fm;
    if (x.start_date) { const s = new Date(x.start_date + "T00:00:00"); fy = s.getFullYear(); fm = s.getMonth() + 1; }
    else { const nd = nextDue(day), idx = Math.min(n - 1, Math.floor(paid / m)); fy = nd.getFullYear(); fm = nd.getMonth() - idx; }
    let left = paid, cum = 0; const cps = pays.map((p) => { cum += Number(p.amount); return { d: p.payment_date, c: cum }; });
    for (let k = 1; k <= n; k++) {
      const due = dueOn(fy, fm + k - 1, day); let st, got = 0;
      if (lunas || left >= m - 0.5) { st = "lunas"; got = m; left = Math.max(0, left - m); } else if (left > 0.5) { st = "sebagian"; got = left; left = 0; } else st = "belum";
      let pd = null; if (st === "lunas") { const hit = cps.find((c) => c.c >= k * m - 0.5); pd = hit ? hit.d : cps.length ? cps[cps.length - 1].d : null; }
      info.rows.push({ k, due, nom: m, st, over: st !== "lunas" && due < t0, got, pd, sisa: Math.max(base - k * m, 0), left: n - k });
    }
    info.next = info.rows.find((r) => r.st !== "lunas") || null; info.late = info.rows.some((r) => r.over);
  }
  info.status = lunas ? "lunas" : info.late ? "terlambat" : "berjalan"; return info;
}
const stTag = (i) => `<span class="tag st-${i.status}">${{ lunas: "Lunas", terlambat: "Terlambat", berjalan: "Berjalan" }[i.status]}</span>`;
const rowTag = (r) => r.st === "lunas" ? '<span class="tag st-lunas">Lunas</span>' : r.st === "sebagian" ? `<span class="tag st-sebagian">Sebagian ${fmtNum(r.got)}${r.over ? " · telat" : ""}</span>` : r.over ? '<span class="tag st-terlambat">Terlambat</span>' : '<span class="tag st-belum">Belum bayar</span>';
const dayWord = (d) => d === 0 ? "hari ini" : d > 0 ? `${d} hari lagi` : `terlambat ${-d} hari`;
let loanF = "aktif", loanSel = null, loanPayN = 8, loanCSel = -1;
function renderLoans() {
  if (!$("loans") || !user) return;
  const L = ins.map(loanInfo), act = L.filter((i) => !i.lunas), t0 = new Date(new Date().toDateString());
  const sum = (f) => L.reduce((s, i) => s + f(i), 0), tot = sum((i) => i.tot), rem = sum((i) => i.remain), paid = sum((i) => i.paid), dp = sum((i) => i.dn), mon = act.reduce((s, i) => s + i.m, 0), pct = tot > 0 ? Math.min(100, Math.round(((tot - rem) / tot) * 100)) : 0;
  $("loansum").innerHTML = `<article class="lhero"><small>Total pinjaman</small><h2 class="lbig">${fmt(tot)}</h2><small>${L.length} pinjaman · ${act.length} aktif · ${L.length - act.length} lunas</small><div class="bar"><i style="width:${pct}%"></i></div><small>${pct}% terbayar (termasuk DP ${fmt(dp)})</small><div class="l3"><div><small>Sisa pinjaman</small><b>${fmt(rem)}</b></div><div><small>Angsuran terbayar</small><b>${fmt(paid)}</b></div><div><small>Angsuran bulanan</small><b>${fmt(mon)}</b></div></div></article>`;
  const cand = act.map((i) => i.next ? { n: i.x.name, d: i.next.due, a: Math.max(0, i.m - i.next.got) } : { n: i.x.name, d: nextDue(Number(i.x.due_day) || 1), a: i.m }).sort((a, b) => a.d - b.d)[0];
  if (cand) { const dd = Math.round((cand.d - t0) / 864e5); $("loannext").innerHTML = `<article class="block lnext ${dd < 0 ? "late" : ""}"><small class="muted">Tanggal jatuh tempo berikutnya</small><div class="mh"><b>${esc(cand.n)}</b><b>${fmt(cand.a)}</b></div><div class="mh"><span>${fmtD(cand.d)}</span><span class="${dd < 0 ? "out" : ""}">${dayWord(dd)}</span></div></article>`; }
  else $("loannext").innerHTML = `<article class="block lnext"><small class="muted">Tanggal jatuh tempo berikutnya</small><b>${L.length ? "Semua pinjaman sudah lunas" : "Belum ada pinjaman"}</b></article>`;
  renderLoanChart();
  document.querySelectorAll("#loanseg [data-lf]").forEach((b) => { const k = b.dataset.lf; b.classList.toggle("on", k === loanF); b.textContent = { aktif: `Aktif (${act.length})`, lunas: `Lunas (${L.length - act.length})`, semua: `Semua (${L.length})` }[k]; });
  const shown = L.filter((i) => loanF === "semua" || (loanF === "lunas") === i.lunas).sort((a, b) => (a.next && b.next ? a.next.due - b.next.due : 0) || a.x.name.localeCompare(b.x.name));
  $("loanlist").innerHTML = shown.map((i) => { const x = i.x, nx = i.next ? `${fmtD(i.next.due)} · ${dayWord(Math.round((i.next.due - t0) / 864e5))}` : i.lunas ? "Pinjaman lunas" : `${fmtD(nextDue(Number(x.due_day) || 1))}`;
    return `<div class="lcard" data-loan="${x.id}" role="button" tabindex="0"><div class="mh"><b>${esc(x.name)}</b>${stTag(i)}</div><small class="muted">${esc(x.provider || "Tanpa pemberi pinjaman")}${i.n ? " · jangka waktu " + i.n + " bulan" : ""}</small><div class="bar"><i style="width:${i.pct}%"></i></div><div class="mh"><small>${i.pct}% terbayar</small><small>Sisa <b>${fmt(i.remain)}</b></small></div><div class="mh"><small class="muted">Angsuran ${fmt(i.m)} / bulan</small><small class="muted">${i.lunas ? "Lunas" : "Jatuh tempo " + nx}</small></div><div class="lbt"><button class="secondary small" data-loan="${x.id}">Detail</button>${i.lunas ? "" : `<button class="small" data-pay="${x.id}">Bayar angsuran</button>`}</div></div>`; }).join("") || `<p class="muted emp">${L.length ? "Tidak ada pinjaman pada kategori ini." : "Belum ada pinjaman. Ketuk “+ Tambah pinjaman” untuk memulai."}</p>`;
  const all = ipay.slice().sort((a, b) => String(b.payment_date).localeCompare(String(a.payment_date)) || String(b.created_at).localeCompare(String(a.created_at)));
  $("loanpay").innerHTML = all.slice(0, loanPayN).map((p) => { const x = ins.find((y) => y.id === p.installment_id); return `<tr><td>${fmtDate(p.payment_date)}</td><td>${esc(x ? x.name : "-")}</td><td class="r in">+${fmt(p.amount)}</td></tr>`; }).join("") || '<tr><td colspan="3" class="muted">Belum ada pembayaran angsuran.</td></tr>';
  $("loanpaymore").classList.toggle("hidden", all.length <= loanPayN);
}
function renderLoanChart() {
  const n = new Date(), keys = Array.from({ length: 12 }, (_, i) => { const d = new Date(n.getFullYear(), n.getMonth() - 11 + i, 1); return d.getFullYear() + "-" + pad(d.getMonth() + 1); });
  const base = ins.reduce((s, x) => s + Math.max(Number(x.total_amount) - Number(x.down_payment || 0), 0), 0), before = ipay.filter((p) => String(p.payment_date).slice(0, 7) < keys[0]).reduce((s, p) => s + Number(p.amount), 0);
  let cum = before; const rows = keys.map((k) => { const a = ipay.filter((p) => String(p.payment_date).slice(0, 7) === k).reduce((s, p) => s + Number(p.amount), 0); cum += a; return { k, a, c: cum, p: base > 0 ? Math.min(100, (cum / base) * 100) : 0 }; });
  if (!ipay.length) { $("loanchart").innerHTML = '<p class="muted emp">Belum ada pembayaran untuk ditampilkan. Grafik muncul setelah angsuran pertama dicatat.</p>'; $("loanchartdet").innerHTML = ""; return; }
  if (loanCSel < 0 || loanCSel > 11) loanCSel = 11;
  const W = Math.max(300, Math.round($("loanchart").clientWidth || 320)), H = 150, pad2 = 18, bw = W / 12, mx = Math.max(1, ...rows.map((r) => r.a)), ch = H - pad2 - 16;
  const bars = rows.map((r, i) => { const h = (r.a / mx) * ch, x = i * bw; return `<g data-i="${i}" class="fb${i === loanCSel ? " on" : ""}"><rect x="${x}" y="0" width="${bw}" height="${H}" fill="transparent"/><rect x="${x + bw * 0.2}" y="${H - pad2 - h}" width="${bw * 0.6}" height="${Math.max(h, r.a ? 2 : 0)}" rx="3" style="fill:var(--accent)"/><text x="${x + bw / 2}" y="${H - 4}" text-anchor="middle" font-size="9" style="fill:var(--muted)">${shortLbl(r.k, "month")}</text></g>`; }).join("");
  const pts = rows.map((r, i) => `${i * bw + bw / 2},${H - pad2 - (r.p / 100) * ch}`).join(" ");
  $("loanchart").innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafik perkembangan pelunasan">${bars}<polyline points="${pts}" fill="none" style="stroke:var(--in)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const r = rows[loanCSel]; $("loanchartdet").innerHTML = `<div class="fd"><b>${plabel(r.k, "month")}</b><span>Dibayar ${fmt(r.a)}</span><span class="in">Terbayar kumulatif ${fmt(r.c)} (${r.p.toFixed(0)}%)</span></div>`;
}
function renderLoanDetail() {
  const x = ins.find((y) => String(y.id) === String(loanSel)); if (!x) { if (curView === "loandetail") go("loans"); return; }
  const i = loanInfo(x), t0 = new Date(new Date().toDateString()), left = i.rows.filter((r) => r.st !== "lunas").length, stat = (l, v, c = "") => `<div class="ls"><small>${l}</small><b class="${c}">${v}</b></div>`;
  let h = `<div class="mh ldh"><div><h1>${esc(x.name)}</h1><small class="muted">${esc(x.provider || "Tanpa pemberi pinjaman")}</small></div>${stTag(i)}</div>`;
  h += `<article class="block"><div class="lgrid3">${stat("Total pinjaman", fmt(i.tot))}${stat("DP", fmt(i.dn))}${stat("Angsuran / bulan", fmt(i.m))}${stat("Jangka waktu", i.n ? i.n + " bulan" : "-")}${stat("Terbayar", fmt(i.paid), "in")}${stat("Sisa pinjaman", fmt(i.remain), i.remain > 0 ? "out" : "in")}${stat("Sisa angsuran", i.n ? left + " dari " + i.n : "-")}${stat("Jatuh tempo berikutnya", i.next ? fmtD(i.next.due) : i.lunas ? "Lunas" : fmtD(nextDue(Number(x.due_day) || 1)))}</div><div class="bar"><i style="width:${i.pct}%"></i></div><small class="muted">${i.pct}% terbayar (termasuk DP)</small>${i.lunas ? "" : `<button class="lpay" data-pay="${x.id}">Bayar angsuran</button>`}</article>`;
  if (i.diff) h += `<p class="tip warn"><b>Perhatian:</b> total pembayaran tercatat ${fmt(i.paySum)} berbeda dari total terbayar ${fmt(i.paid)}. Jadwal memakai total terbayar.</p>`;
  if (i.m > 0 && i.base > 0 && i.n > 0 && Math.abs(i.m * i.n - i.base) > 1) { const dlt = i.m * i.n - i.base; h += `<p class="tip info"><b>Catatan:</b> angsuran × jangka waktu = ${fmt(i.m * i.n)}, ${dlt > 0 ? "lebih besar " + fmt(dlt) + " (kemungkinan bunga atau biaya)" : "lebih kecil " + fmt(-dlt)} dari total pinjaman dikurangi DP (${fmt(i.base)}). Sisa pinjaman mengikuti total yang tercatat.</p>`; }
  h += `<h2 class="lh2">Jadwal angsuran</h2><p class="muted tiny">Nominal dalam rupiah (Rp). Tanggal: hari/bulan/tahun.</p>`;
  h += i.rows.length ? `<div class="twrap"><table class="tbl sch"><thead><tr><th>No</th><th>Jatuh tempo</th><th class="r">Nominal</th><th>Tgl bayar</th><th>Status</th><th class="r">Sisa angsuran</th></tr></thead><tbody>${i.rows.map((r) => `<tr class="${r === i.next ? "nx" : ""}"><td>${r.k}</td><td>${fmtS(r.due)}</td><td class="r">${fmtNum(r.nom)}</td><td>${r.pd ? fmtS(new Date(r.pd + "T00:00:00")) : "—"}</td><td>${rowTag(r)}</td><td class="r">${fmtNum(r.sisa)}</td></tr>`).join("")}</tbody></table></div>` : '<p class="muted emp">Jadwal belum bisa dibuat karena angsuran per bulan atau jangka waktu belum diisi.</p>';
  h += `<h2 class="lh2">Riwayat pembayaran</h2><div class="twrap"><table class="tbl fit"><thead><tr><th>Tanggal</th><th class="r">Jumlah</th><th>Catatan</th></tr></thead><tbody>${i.pays.slice().reverse().map((p) => `<tr><td>${fmtDate(p.payment_date)}</td><td class="r in">+${fmt(p.amount)}</td><td>${esc(p.notes || p.payment_method || "—")}</td></tr>`).join("") || '<tr><td colspan="3" class="muted">Belum ada pembayaran.</td></tr>'}</tbody></table></div>`;
  $("ldbody").innerHTML = h;
}
$("loans").addEventListener("click", (e) => {
  const f = e.target.closest("[data-lf]"); if (f) { loanF = f.dataset.lf; renderLoans(); return; }
  if (e.target.closest("[data-pay]")) return; const c = e.target.closest("[data-loan]"); if (c) { loanSel = c.dataset.loan; go("loandetail"); }
});
$("loans").addEventListener("keydown", (e) => { const c = e.target.closest?.(".lcard"); if (c && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); loanSel = c.dataset.loan; go("loandetail"); } });
$("loanchart").addEventListener("click", (e) => { const g = e.target.closest("[data-i]"); if (g) { loanCSel = Number(g.dataset.i); renderLoanChart(); } });
$("loanpaymore").onclick = () => { loanPayN += 10; renderLoans(); };
$("loanadd").onclick = () => { go("installments"); setTimeout(() => $("inshead").scrollIntoView({ behavior: "smooth", block: "start" }), 60); };
$("loanhub").onclick = () => go("installments");
const _rde2 = renderDashExtra; renderDashExtra = function () { _rde2(); renderLoans(); if (curView === "loandetail") renderLoanDetail(); };
let loanRz; window.addEventListener("resize", () => { clearTimeout(loanRz); loanRz = setTimeout(() => { if (curView === "loans") renderLoanChart(); }, 200); });
renderLoans();
