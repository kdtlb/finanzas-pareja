/* ========= 1) Put your Supabase credentials here ========= */
const SUPABASE_URL = "https://tyvxinanvxwdypprlnbo.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_Z0-i4dTCLvPrLJr01xGdaA_9C3lMnog";

/* ========= 2) Init ========= */
const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const $ = (id) => document.getElementById(id);

const authView = $("authView");
const appView = $("appView");
const btnLogout = $("btnLogout");
const authMsg = $("authMsg");
const appMsg = $("appMsg");

let state = {
  user: null,
  coupleId: null,
  coupleCode: null,
  members: [],         // [{user_id, display_name}]
  partner: null,       // member != current user
  month: new Date(),   // current selected month
  chart: null,
  tx: []
};

/* ========= Utilities ========= */
function fmtMoney(n){
  const x = Number(n || 0);
  return x.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function monthKey(d){
  const y = d.getFullYear();
  const m = String(d.getMonth()+1).padStart(2,"0");
  return `${y}-${m}`;
}

function monthLabel(d){
  return d.toLocaleString(undefined, { month: "long", year: "numeric" });
}

function firstDayOfMonth(d){
  return new Date(d.getFullYear(), d.getMonth(), 1);
}
function lastDayOfMonth(d){
  return new Date(d.getFullYear(), d.getMonth()+1, 0);
}

function setMsg(el, text, isError=false){
  el.textContent = text || "";
  el.style.color = isError ? "#ff8fa3" : "var(--muted)";
}

/* ========= Auth ========= */
$("btnSignUp").addEventListener("click", async () => {
  setMsg(authMsg, "Creating account...");
  const email = $("authEmail").value.trim();
  const password = $("authPassword").value.trim();
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) return setMsg(authMsg, error.message, true);
  setMsg(authMsg, "Account created. Now sign in.");
});

$("btnSignIn").addEventListener("click", async () => {
  setMsg(authMsg, "Signing in...");
  const email = $("authEmail").value.trim();
  const password = $("authPassword").value.trim();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return setMsg(authMsg, error.message, true);
  setMsg(authMsg, "");
  await boot();
});

btnLogout.addEventListener("click", async () => {
  await supabase.auth.signOut();
  location.reload();
});

/* ========= Create / Join couple ========= */
$("btnCreateCouple").addEventListener("click", async () => {
  const display_name = $("displayName").value.trim() || "Me";
  const code = $("coupleCode").value.trim();
  if (!code) return setMsg(authMsg, "Enter a couple code.", true);

  const user = (await supabase.auth.getUser()).data.user;
  if (!user) return setMsg(authMsg, "Please sign in first.", true);

  setMsg(authMsg, "Creating couple...");
  // Create couple row
  const { data: couple, error: cErr } = await supabase
    .from("couples")
    .insert({ code })
    .select()
    .single();

  if (cErr) return setMsg(authMsg, cErr.message, true);

  // Add yourself as member
  const { error: mErr } = await supabase
    .from("couple_members")
    .insert({ couple_id: couple.id, user_id: user.id, display_name });

  if (mErr) return setMsg(authMsg, mErr.message, true);

  setMsg(authMsg, "Couple created. Your partner can now join with the same code.");
  await boot();
});

$("btnJoinCouple").addEventListener("click", async () => {
  const display_name = $("displayName").value.trim() || "Me";
  const code = $("coupleCode").value.trim();
  if (!code) return setMsg(authMsg, "Enter the couple code.", true);

  const user = (await supabase.auth.getUser()).data.user;
  if (!user) return setMsg(authMsg, "Please sign in first.", true);

  setMsg(authMsg, "Joining couple...");
  const { data: couple, error: cErr } = await supabase
    .from("couples")
    .select("*")
    .eq("code", code)
    .single();

  if (cErr) return setMsg(authMsg, "Couple code not found. Ask your partner to create it.", true);

  // Insert membership (ignore if already exists)
  const { error: mErr } = await supabase
    .from("couple_members")
    .insert({ couple_id: couple.id, user_id: user.id, display_name });

  if (mErr && !String(mErr.message).toLowerCase().includes("duplicate")) {
    return setMsg(authMsg, mErr.message, true);
  }

  setMsg(authMsg, "Joined! Loading dashboard...");
  await boot();
});

/* ========= Boot app ========= */
async function boot(){
  const { data: u } = await supabase.auth.getUser();
  state.user = u.user;

  if (!state.user){
    authView.classList.remove("hidden");
    appView.classList.add("hidden");
    btnLogout.classList.add("hidden");
    return;
  }

  btnLogout.classList.remove("hidden");

  // Find couple membership
  const { data: memberships, error: memErr } = await supabase
    .from("couple_members")
    .select("couple_id, display_name")
    .eq("user_id", state.user.id);

  if (memErr) {
    authView.classList.remove("hidden");
    appView.classList.add("hidden");
    return setMsg(authMsg, memErr.message, true);
  }

  if (!memberships || memberships.length === 0){
    // Logged in but not in a couple yet
    authView.classList.remove("hidden");
    appView.classList.add("hidden");
    return setMsg(authMsg, "You’re signed in. Create or join a couple to continue.");
  }

  state.coupleId = memberships[0].couple_id;

  // Fetch couple code
  const { data: couple } = await supabase.from("couples").select("id, code").eq("id", state.coupleId).single();
  state.coupleCode = couple?.code || "";

  // Fetch members in this couple
  const { data: members, error: mErr } = await supabase
    .from("couple_members")
    .select("user_id, display_name")
    .eq("couple_id", state.coupleId);

  if (mErr) return setMsg(authMsg, mErr.message, true);

  state.members = members || [];
  state.partner = state.members.find(m => m.user_id !== state.user.id) || null;

  // Populate selects
  fillMemberSelects();

  // Set initial date
  const today = new Date();
  $("txDate").value = today.toISOString().slice(0,10);

  // Show app
  authView.classList.add("hidden");
  appView.classList.remove("hidden");

  $("helloTitle").textContent = `Dashboard`;
  $("coupleInfo").textContent = `Couple code: ${state.coupleCode} · Members: ${state.members.length}/2`;

  // Month controls
  $("monthLabel").textContent = monthLabel(state.month);

  await refreshAll();
}

/* ========= UI wiring ========= */
$("btnPrevMonth").addEventListener("click", async () => {
  state.month = new Date(state.month.getFullYear(), state.month.getMonth()-1, 1);
  $("monthLabel").textContent = monthLabel(state.month);
  await refreshAll();
});

$("btnNextMonth").addEventListener("click", async () => {
  state.month = new Date(state.month.getFullYear(), state.month.getMonth()+1, 1);
  $("monthLabel").textContent = monthLabel(state.month);
  await refreshAll();
});

$("btnRefresh").addEventListener("click", refreshAll);

$("btnAddTx").addEventListener("click", async () => {
  setMsg(appMsg, "Saving...");
  const date = $("txDate").value;
  const type = $("txType").value;
  const paid_by = $("txPaidBy").value;
  const owes = $("txOwes").value;
  const amount = Number($("txAmount").value);
  const description = $("txDesc").value.trim();

  if (!date) return setMsg(appMsg, "Please choose a date.", true);
  if (!paid_by || !owes) return setMsg(appMsg, "Select who paid and who owes.", true);
  if (paid_by === owes) return setMsg(appMsg, "Paid by and owes must be different.", true);
  if (!amount || amount <= 0) return setMsg(appMsg, "Enter a valid amount.", true);

  const payload = {
    couple_id: state.coupleId,
    created_by: state.user.id,
    date,
    type,
    paid_by,
    owes,
    amount,
    description
  };

  const { error } = await supabase.from("transactions").insert(payload);
  if (error) return setMsg(appMsg, error.message, true);

  $("txAmount").value = "";
  $("txDesc").value = "";
  setMsg(appMsg, "Saved ✅");
  await refreshAll();
});

/* ========= Core logic ========= */
function fillMemberSelects(){
  const paid = $("txPaidBy");
  const owes = $("txOwes");
  paid.innerHTML = "";
  owes.innerHTML = "";

  for (const m of state.members){
    const name = m.display_name || (m.user_id === state.user.id ? "Me" : "Partner");
    const opt1 = document.createElement("option");
    opt1.value = m.user_id; opt1.textContent = name;
    const opt2 = document.createElement("option");
    opt2.value = m.user_id; opt2.textContent = name;
    paid.appendChild(opt1);
    owes.appendChild(opt2);
  }

  // Defaults: Paid by me, owes partner (if exists)
  paid.value = state.user.id;
  if (state.partner) owes.value = state.partner.user_id;
}

async function refreshAll(){
  await loadTransactionsForSelectedMonth();
  renderList();
  renderKPIsAndChart();
}

async function loadTransactionsForSelectedMonth(){
  const start = firstDayOfMonth(state.month);
  const end = lastDayOfMonth(state.month);

  const startStr = start.toISOString().slice(0,10);
  const endStr = end.toISOString().slice(0,10);

  const { data, error } = await supabase
    .from("transactions")
    .select("*")
    .eq("couple_id", state.coupleId)
    .gte("date", startStr)
    .lte("date", endStr)
    .order("date", { ascending: false });

  if (error) {
    setMsg(appMsg, error.message, true);
    state.tx = [];
    return;
  }
  state.tx = data || [];
}

function memberName(user_id){
  const m = state.members.find(x => x.user_id === user_id);
  if (!m) return "Unknown";
  return m.display_name || (user_id === state.user.id ? "Me" : "Partner");
}

/**
 * Balance definition (for current user):
 *  - If YOU paid and PARTNER owes: partner owes you => +amount
 *  - If PARTNER paid and YOU owe: you owe partner => -amount
 *
 * Repayment is recorded the same way, it naturally reduces debt
 * depending on who paid whom.
 */
function computeBalanceAllTimeFromLoadedMonthOnly(){
  // This computes balance for the currently selected month (not all-time)
  let balance = 0;
  for (const t of state.tx){
    if (t.paid_by === state.user.id && t.owes !== state.user.id) balance += Number(t.amount);
    if (t.owes === state.user.id && t.paid_by !== state.user.id) balance -= Number(t.amount);
  }
  return balance;
}

function computePaidTotalsThisMonth(){
  let youPaid = 0;
  let partnerPaid = 0;

  for (const t of state.tx){
    const amt = Number(t.amount);
    if (t.paid_by === state.user.id) youPaid += amt;
    else partnerPaid += amt;
  }
  return { youPaid, partnerPaid };
}

function renderKPIsAndChart(){
  const { youPaid, partnerPaid } = computePaidTotalsThisMonth();
  $("kpiYouPaid").textContent = fmtMoney(youPaid);
  $("kpiPartnerPaid").textContent = fmtMoney(partnerPaid);

  const bal = computeBalanceAllTimeFromLoadedMonthOnly();
  $("kpiBalance").textContent = fmtMoney(Math.abs(bal));

  if (bal > 0){
    $("kpiBalanceHint").textContent = "Your partner owes you (for this month).";
  } else if (bal < 0){
    $("kpiBalanceHint").textContent = "You owe your partner (for this month).";
  } else {
    $("kpiBalanceHint").textContent = "You are even (for this month).";
  }

  // Chart: who paid more this month
  const labels = [
    memberName(state.user.id),
    state.partner ? memberName(state.partner.user_id) : "Partner"
  ];
  const values = [youPaid, partnerPaid];

  const ctx = document.getElementById("paidChart");
  if (state.chart) state.chart.destroy();
  state.chart = new Chart(ctx, {
    type: "bar",
    data: {
      labels,
      datasets: [{ label: "Paid this month", data: values }]
    },
    options: {
      responsive: true,
      plugins: {
        legend: { display: true }
      },
      scales: {
        y: { beginAtZero: true }
      }
    }
  });
}

function renderList(){
  const list = $("txList");
  list.innerHTML = "";

  if (state.tx.length === 0){
    const empty = document.createElement("div");
    empty.className = "hint";
    empty.textContent = "No transactions for this month yet.";
    list.appendChild(empty);
    return;
  }

  for (const t of state.tx){
    const el = document.createElement("div");
    el.className = "item";

    const left = document.createElement("div");
    const top = document.createElement("div");
    top.className = "itemTop";

    const tag = document.createElement("span");
    tag.className = "tag";
    tag.textContent = t.type.toUpperCase();

    const who = document.createElement("span");
    who.textContent = `${memberName(t.paid_by)} → ${memberName(t.owes)}`;

    top.appendChild(tag);
    top.appendChild(who);

    const meta = document.createElement("div");
    meta.className = "meta";
    meta.textContent = `${t.date} · ${t.description || ""}`.trim();

    left.appendChild(top);
    left.appendChild(meta);

    const right = document.createElement("div");
    right.style.display = "grid";
    right.style.justifyItems = "end";
    right.style.gap = "8px";

    const amt = document.createElement("div");
    amt.className = "amount";
    amt.textContent = fmtMoney(t.amount);

    const del = document.createElement("button");
    del.className = "smallBtn";
    del.textContent = "Delete";
    del.addEventListener("click", async () => {
      if (!confirm("Delete this transaction?")) return;
      const { error } = await supabase.from("transactions").delete().eq("id", t.id);
      if (error) return setMsg(appMsg, error.message, true);
      setMsg(appMsg, "Deleted.");
      await refreshAll();
    });

    right.appendChild(amt);
    right.appendChild(del);

    el.appendChild(left);
    el.appendChild(right);
    list.appendChild(el);
  }
}

/* ========= Start ========= */
(async () => {
  const { data } = await supabase.auth.getSession();
  state.user = data.session?.user || null;
  await boot();
})();
