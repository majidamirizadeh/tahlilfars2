/* دستیار هوشمند نسخهٔ اول: پرسش‌خوانی قاعده‌محور روی دادهٔ پردازش‌شدهٔ موجود؛ بدون API مدل زبانی. */
import {getCachedRecord, syncDataset} from "../data/dataLoader.js";
import {isLoggedIn} from "../auth/auth.js";
import {META, calc} from "../engines/metrics.js";

let initialized = false;
let recordPromise = null;
let recognition = null;
let listening = false;

const $ = (s, root=document) => root.querySelector(s);
const normalize = value => String(value ?? "")
  .replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d))
  .replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
  .replace(/ي/g,"ی").replace(/ك/g,"ک").replace(/[‌\s]+/g," ")
  .replace(/[؟?،,؛;.!:()\[\]{}]/g," ").trim().toLowerCase();

const METRICS = [
  {id:"idxCycle", words:["دوره وصول مطالبات","دوره وصول","مدت وصول","چرخه وصول"]},
  {id:"idxCollection", words:["درصد وصول","درصد جذب","نرخ وصول","درصد جذب وصول","وضعیت وصول مطالبات"]},
  {id:"debtRisk", words:["ریسک بدهی","شاخص ریسک"]},
  {id:"debtGrowth", words:["رشد بدهی","درصد رشد بدهی"]},
  {id:"idxPrice", words:["قیمت هر متر","قیمت آب","قیمت فروش"]},
  {id:"perCollection", words:["سرانه وصول"]},
  {id:"perIncome", words:["سرانه درآمد"]},
  {id:"perConsumption", words:["سرانه مصرف"]},
  {id:"perDebt", words:["سرانه بدهی"]},
  {id:"debtStart", words:["بدهی اول دوره","بدهی ابتدای دوره"]},
  {id:"debtEnd", words:["بدهی","مانده مطالبات","مانده بدهی"]},
  {id:"collection", words:["وصول","دریافتی","وصولی"]},
  {id:"consumption", words:["مصرف","آب مصرفی"]},
  {id:"income", words:["درآمد","فروش","آب بها"]},
  {id:"customers", words:["مشترک","اشتراک"]}
];
const METRIC_LABELS = {
  idxCycle:"دوره وصول مطالبات", idxCollection:"درصد وصول", debtRisk:"شاخص ریسک بدهی",
  debtGrowth:"درصد رشد بدهی", idxPrice:"قیمت هر مترمکعب", debtStart:"بدهی ابتدای دوره",
  debtEnd:"بدهی پایان دوره", collection:"وصول", consumption:"مصرف", income:"درآمد",
  customers:"تعداد مشترک", perCollection:"سرانه وصول", perIncome:"سرانه درآمد",
  perConsumption:"سرانه مصرف", perDebt:"سرانه بدهی"
};

function detectMetric(text) {
  const q = normalize(text);
  for (const item of METRICS) if (item.words.some(w => q.includes(normalize(w)))) return item.id;
  return "";
}
function detectScope(rows, text) {
  const q = normalize(text);
  if ((q.includes("استان فارس") || q.includes("کل استان") || q.includes("استان")) && !q.includes("امور") && !q.includes("شهر") && !q.includes("کاربری")) return {rows, label:"استان فارس", level:"province"};
  const find = key => [...new Set(rows.map(r => String(r[key] || "").trim()).filter(Boolean))]
    .sort((x,y)=>y.length-x.length).find(v => q.includes(normalize(v))) || "";
  // نوع دامنه‌ای که کاربر صریحاً گفته، بر تشابه نام شهر و امور اولویت دارد.
  const order = q.includes("امور") ? ["area"] : q.includes("شهر") || q.includes("بخش") ? ["city","area"] :
    q.includes("کاربری") ? ["usage"] : ["area","city","usage"];
  for (const key of order) {
    const value = find(key);
    if (value) return {rows:rows.filter(r=>r[key]===value), label:value, level:key};
  }
  // اگر کاربر دامنه‌ای را صریحاً نام برده ولی در داده نیست، به‌اشتباه آمار کل استان را نمایش نده.
  if (q.includes("امور")) return {rows:[], label:"امر نامشخص", level:"area"};
  if (q.includes("شهر") || q.includes("بخش")) return {rows:[], label:"شهر نامشخص", level:"city"};
  if (q.includes("کاربری")) return {rows:[], label:"کاربری نامشخص", level:"usage"};
  return {rows, label:"استان فارس", level:"province"};
}
function fmt(value, metric) {
  const meta = META[metric] || {};
  const n = meta.format ? meta.format(value) : Number(value||0).toLocaleString("fa-IR",{maximumFractionDigits:1});
  const unit = meta.unitFor ? meta.unitFor(value) : meta.unit || "";
  return unit ? n+" "+unit : n;
}
function periodText(p) {
  if (!p?.from || !p?.to) return "";
  return "بازه گزارش: "+p.from+" تا "+p.to;
}
async function loadRecord() {
  if (recordPromise) return recordPromise;
  const current = (async()=>{
    let rec = await getCachedRecord("main");
    if (!rec) {
      const result = await syncDataset("main");
      rec = result?.record || await getCachedRecord("main");
    }
    if (!rec?.processedData?.rows?.length) throw new Error("دادهٔ معتبر گزارش ۱۵۲۰ در حافظهٔ داشبورد پیدا نشد. ابتدا داشبورد را به‌روزرسانی کنید.");
    const p = rec.processedData.period || {};
    // همان مبنای زمانی که محاسبات اصلی داشبورد استفاده می‌کنند.
    window.__REPORT_MONTHS = p.months || window.__REPORT_MONTHS || 1;
    window.__REPORT_DAYS = p.days || window.__REPORT_DAYS || 1;
    return rec;
  })();
  recordPromise = current;
  try { return await current; }
  finally { if (recordPromise === current) recordPromise = null; }
}
function answerQuestion(question, rec) {
  const rows = rec.processedData.rows;
  const metric = detectMetric(question);
  if (!metric) return "شاخص موردنظر مشخص نیست. در نسخه اول می‌توانم درباره تعداد مشترک، مصرف، درآمد، وصول، بدهی، درصد وصول، دوره وصول مطالبات، ریسک بدهی و رشد بدهی پاسخ بدهم.";
  const scope = detectScope(rows, question);
  if (!scope.rows.length) return "برای دامنه‌ای که در سؤال آمده رکوردی در گزارش پیدا نکردم. نام امور، شهر یا کاربری را دقیق‌تر بنویسید.";
  const value = calc(scope.rows, metric);
  const title = METRIC_LABELS[metric] || metric;
  let result = "در "+scope.label+"، "+title+" برابر **"+fmt(value,metric)+"** است.";
  const q = normalize(question);
  if (q.includes("مقایسه") || q.includes("میانگین استان") || q.includes("نسبت به استان")) {
    if (scope.level === "area") {
      const areaNames = [...new Set(rows.map(r=>r.area).filter(Boolean))];
      const areaValues = areaNames.map(name=>calc(rows.filter(r=>r.area===name),metric)).filter(Number.isFinite);
      if (areaValues.length) {
        const avg = areaValues.reduce((a,b)=>a+b,0)/areaValues.length;
        const diff = value-avg, pct = avg ? diff/Math.abs(avg)*100 : null;
        result += "\n\nمیانگین سادهٔ امور استان: **"+fmt(avg,metric)+"**.";
        if (pct !== null) result += " اختلاف این امر با میانگین امور: **"+(diff>0?"+":"")+pct.toLocaleString("fa-IR",{maximumFractionDigits:1})+"٪**.";
      }
    } else {
      result += "\n\nبرای مقایسه با میانگین امور، نام یک امر را هم در سؤال مشخص کنید.";
    }
  }
  const p = rec.processedData.period;
  const period = periodText(p);
  if (period) result += "\n\n"+period+".";
  result += "\n\nمنبع: گزارش ۱۵۲۰ پردازش‌شدهٔ همین داشبورد. محاسبه با موتور شاخص‌های فعلی پروژه انجام شده است.";
  return result;
}
function renderAnswer(container, text) {
  const safe = String(text).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
    .replace(/\*\*(.*?)\*\*/g,"<strong>$1</strong>").replace(/\n/g,"<br>");
  container.innerHTML = safe;
}
function speak(text) {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(String(text).replace(/\*\*/g,""));
  utter.lang = "fa-IR";
  utter.rate = 0.94;
  window.speechSynthesis.speak(utter);
}
function stopListening(button) {
  listening = false;
  button?.classList.remove("is-listening");
  if (recognition) { try { recognition.stop(); } catch {} }
}
function initVoice(input, button, status) {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    status.textContent = "تشخیص گفتار در این مرورگر پشتیبانی نمی‌شود؛ سؤال را تایپ کنید.";
    button.disabled = true;
    return;
  }
  button.addEventListener("click",()=>{
    if (listening) { stopListening(button); status.textContent="ضبط متوقف شد."; return; }
    recognition = new SpeechRecognition();
    recognition.lang = "fa-IR";
    recognition.continuous = false;
    recognition.interimResults = true;
    listening = true;
    button.classList.add("is-listening");
    status.textContent = "در حال شنیدن…";
    recognition.onresult = event => {
      let transcript = "";
      for (let i=0;i<event.results.length;i++) transcript += event.results[i][0].transcript;
      input.value = transcript;
    };
    recognition.onerror = event => {
      status.textContent = event.error === "not-allowed" ? "دسترسی میکروفون داده نشد." : "تشخیص صدا انجام نشد؛ سؤال را تایپ کنید.";
      stopListening(button);
    };
    recognition.onend = () => {
      listening = false; button.classList.remove("is-listening");
      if (input.value.trim()) status.textContent = "متن تشخیص داده‌شده را بررسی و ارسال کنید.";
      else if (status.textContent === "در حال شنیدن…") status.textContent = "صدایی تشخیص داده نشد.";
    };
    try { recognition.start(); } catch { stopListening(button); status.textContent="شروع میکروفون ممکن نشد."; }
  });
}

export function initSmartAgent() {
  if (initialized || !isLoggedIn()) return;
  initialized = true;
  const root = document.createElement("div");
  root.id = "abfaAgentRoot";
  root.innerHTML = `
    <button type="button" class="abfa-agent-fab" id="abfaAgentOpen" aria-label="باز کردن دستیار هوشمند" title="دستیار هوشمند">
      <span aria-hidden="true">✦</span><span class="abfa-agent-fab-label">دستیار</span>
    </button>
    <section class="abfa-agent-panel" id="abfaAgentPanel" role="dialog" aria-modal="false" aria-labelledby="abfaAgentTitle" hidden>
      <header class="abfa-agent-head">
        <div><strong id="abfaAgentTitle">ABFA Smart Agent</strong><small>دستیار تحلیلی آبفا فارس</small></div>
        <button type="button" id="abfaAgentClose" aria-label="بستن">×</button>
      </header>
      <div class="abfa-agent-note">نسخهٔ قاعده‌محور بدون مدل زبانی؛ پاسخ بر پایه داده‌های گزارش ۱۵۲۰ و فرمول‌های فعلی داشبورد.</div>
      <div class="abfa-agent-messages" id="abfaAgentMessages" aria-live="polite">
        <div class="abfa-agent-message assistant">سلام. درباره مصرف، درآمد، وصول، بدهی و شاخص‌های مرتبط سؤال کنید.</div>
      </div>
      <form class="abfa-agent-form" id="abfaAgentForm">
        <textarea id="abfaAgentInput" rows="2" maxlength="500" placeholder="مثلاً درصد وصول امور مرودشت چقدر است؟" aria-label="متن سؤال"></textarea>
        <div class="abfa-agent-controls">
          <button type="button" id="abfaAgentMic" title="پرسش صوتی" aria-label="پرسش صوتی">🎙</button>
          <button type="submit" id="abfaAgentSend">ارسال</button>
        </div>
      </form>
      <div class="abfa-agent-status" id="abfaAgentStatus">برای پرسش صوتی، اجازه میکروفون را بدهید.</div>
    </section>`;
  document.body.appendChild(root);
  const panel=$("#abfaAgentPanel",root), input=$("#abfaAgentInput",root);
  const messages=$("#abfaAgentMessages",root), status=$("#abfaAgentStatus",root);
  const open=$("#abfaAgentOpen",root), close=$("#abfaAgentClose",root);
  const addMessage=(kind,text)=>{
    const el=document.createElement("div"); el.className="abfa-agent-message "+kind;
    el.textContent=text; messages.appendChild(el); messages.scrollTop=messages.scrollHeight; return el;
  };
  open.addEventListener("click",()=>{panel.hidden=false;open.hidden=true;input.focus();});
  close.addEventListener("click",()=>{panel.hidden=true;open.hidden=false;stopListening($("#abfaAgentMic",root));});
  document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!panel.hidden){panel.hidden=true;open.hidden=false;stopListening($("#abfaAgentMic",root));}});
  initVoice(input,$("#abfaAgentMic",root),status);
  $("#abfaAgentForm",root).addEventListener("submit",async e=>{
    e.preventDefault();
    const question=input.value.trim(); if(!question)return;
    input.value=""; addMessage("user",question);
    const pending=addMessage("assistant","در حال بررسی داده‌های داشبورد…");
    $("#abfaAgentSend",root).disabled=true;
    try{
      const rec=await loadRecord();
      const answer=answerQuestion(question,rec);
      renderAnswer(pending,answer);
      const speakBtn=document.createElement("button"); speakBtn.type="button"; speakBtn.className="abfa-agent-speak"; speakBtn.textContent="🔊 شنیدن پاسخ";
      speakBtn.addEventListener("click",()=>speak(answer)); pending.appendChild(speakBtn);
      status.textContent="پاسخ بر اساس دادهٔ پردازش‌شده آماده شد.";
    }catch(err){
      pending.textContent=err.message||"دریافت داده برای پاسخ ممکن نشد.";
      status.textContent="پاسخ آماده نشد.";
    }finally{$("#abfaAgentSend",root).disabled=false;}
  });
}
