/* دستیار تحلیلی نسخهٔ اول: پرسش‌های قاعده‌محور روی دادهٔ پردازش‌شدهٔ داشبورد.
   پرسش متنی و داده‌های تحلیلی به API هوش مصنوعی ارسال نمی‌شوند؛ تشخیص گفتار ممکن است طبق سیاست مرورگر/سیستم‌عامل از سرویس گفتار آن استفاده کند. */
import {calc, META} from "../engines/metrics.js";
import {sum} from "../engines/statistics.js";

const $ = s => document.querySelector(s);
const fa = n => Number(n||0).toLocaleString("fa-IR",{maximumFractionDigits:2});
const norm = s => String(s||"").toLowerCase().replace(/[يى]/g,"ی").replace(/ك/g,"ک").replace(/[\u064B-\u065F\u0670]/g,"").replace(/[‌\s]+/g," ").trim();
const metricDefs = [
  {id:"collection", words:["وصول","دریافت","مبلغ وصول"]},
  {id:"income", words:["درآمد","فروش","صورتحساب","فروش آب"]},
  {id:"consumption", words:["مصرف","آب مصرفی"]},
  {id:"customers", words:["مشترک","اشتراک","تعداد مشترک"]},
  {id:"debtEnd", words:["بدهی","مانده بدهی","مطالبات"]},
  {id:"idxCollection", words:["درصد وصول","نرخ وصول","جذب"]},
  {id:"idxCycle", words:["دوره وصول","مدت وصول"]}
];
function detectMetric(q){
  const n=norm(q);
  const found=metricDefs.filter(d=>d.words.some(w=>n.includes(norm(w))));
  if(found.length>1){
    const specific=found.find(x=>x.id==="idxCycle"||x.id==="idxCollection");
    return specific||found[0];
  }
  return found[0]||null;
}
function fmtMetric(id,v){
  const m=META[id]||{label:id,unit:""};
  const value=id==="consumption"&&Math.abs(v)>=1e6?fa(v/1e6):fa(v);
  const unit=id==="consumption"&&Math.abs(v)>=1e6?"میلیون مترمکعب":m.unit;
  return value+(unit?" "+unit:"");
}
function getGroup(rows,key,name){
  const subset=rows.filter(r=>norm(r[key])===norm(name));
  return subset;
}
function groupRows(rows,key){
  const map=new Map();
  rows.forEach(r=>{const k=r[key]||"نامشخص"; if(!map.has(k))map.set(k,[]);map.get(k).push(r)});
  return [...map.entries()].map(([name,items])=>({name,rows:items}));
}
function calcValue(rows,id){
  if(id==="idxCollection") return calc(rows,"idxCollection");
  if(id==="idxCycle") return calc(rows,"idxCycle");
  return calc(rows,id);
}
function pickTarget(q,rows){
  const n=norm(q);
  for(const key of ["area","city","usage"]){
    const names=[...new Set(rows.map(r=>r[key]).filter(Boolean))].sort((a,b)=>String(b).length-String(a).length);
    const hit=names.find(x=>norm(x).length>1&&n.includes(norm(x)));
    if(hit)return {key,name:hit};
  }
  return null;
}
function answerQuestion(question,rows,period){
  if(!rows?.length) return "دادهٔ اصلی هنوز بارگذاری نشده است. چند لحظه بعد دوباره سؤال کنید.";
  const q=norm(question), metric=detectMetric(q);
  if(!metric) return "شاخص موردنظر مشخص نیست. در نسخهٔ اول دربارهٔ تعداد مشترک، مصرف، درآمد، وصول، بدهی، درصد وصول یا دوره وصول سؤال کنید.";
  const target=pickTarget(q,rows);
  const metricId=metric.id, label=META[metricId]?.label||metricId;
  if(target){
    const selected=getGroup(rows,target.key,target.name);
    if(!selected.length)return "برای این محدوده داده‌ای پیدا نشد.";
    const value=calcValue(selected,metricId);
    const level=target.key==="area"?"امور":target.key==="city"?"شهر/بخش":"کاربری";
    let out=label+" "+level+" «"+target.name+"»: "+fmtMetric(metricId,value)+".";
    if(/مقایسه|میانگین|استان|نسبت به/.test(q)){
      const province=calcValue(rows,metricId);
      const delta=province?((value-province)/Math.abs(province))*100:null;
      out+=" مقدار کل استان: "+fmtMetric(metricId,province)+".";
      if(delta!==null)out+=" اختلاف نسبت به مقدار کل استان: "+fa(delta)+" درصد.";
    }
    return out;
  }
  if(/رتبه|بیشترین|بالاترین|بهترین|کمترین|پایین.?ترین/.test(q)){
    const groups=groupRows(rows,"area").map(g=>({...g,value:calcValue(g.rows,metricId)})).filter(g=>Number.isFinite(g.value));
    groups.sort((a,b)=>/کمترین|پایین.?ترین/.test(q)?a.value-b.value:b.value-a.value);
    const top=groups.slice(0,5);
    return label+" در امور "+(/کمترین|پایین.?ترین/.test(q)?"کمترین":"بیشترین")+" مقدار را دارد:\n"+top.map((x,i)=>(i+1)+". "+x.name+": "+fmtMetric(metricId,x.value)).join("\n");
  }
  const value=calcValue(rows,metricId);
  return "مقدار کل استان برای شاخص «"+label+"»: "+fmtMetric(metricId,value)+".";
}
function say(text){
  if(!("speechSynthesis" in window)){setStatus("خواندن صوتی در این مرورگر پشتیبانی نمی‌شود.");return;}
  window.speechSynthesis.cancel();
  const u=new SpeechSynthesisUtterance(text.replace(/\n/g,". "));
  u.lang="fa-IR"; window.speechSynthesis.speak(u);
}
function setStatus(s){const el=$("#agentStatus");if(el)el.textContent=s||"";}

export function initAssistant({getRows,getPeriod}){
  const fab=$("#agentFab"), panel=$("#agentPanel"), form=$("#agentForm"), input=$("#agentQuestion"), output=$("#agentAnswer");
  if(!fab||!panel||!form||!input||!output)return;
  fab.addEventListener("click",()=>{panel.hidden=!panel.hidden;if(!panel.hidden)input.focus()});
  $("#agentClose")?.addEventListener("click",()=>panel.hidden=true);
  $("#agentMic")?.addEventListener("click",()=>{
    const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
    if(!SR){setStatus("تشخیص گفتار در این مرورگر پشتیبانی نمی‌شود؛ از تایپ استفاده کنید.");return;}
    const rec=new SR(); rec.lang="fa-IR";rec.interimResults=true;rec.continuous=false;
    setStatus("در حال شنیدن…");
    rec.onresult=e=>{let text="";for(let i=e.resultIndex;i<e.results.length;i++)text+=e.results[i][0].transcript;input.value=text;};
    rec.onerror=e=>setStatus("تشخیص صدا انجام نشد: "+(e.error||"خطا"));
    rec.onend=()=>setStatus("متن تشخیص‌داده‌شده را بررسی و ارسال کنید.");
    try{rec.start()}catch(e){setStatus("امکان شروع میکروفون وجود ندارد.");}
  });
  $("#agentSpeak")?.addEventListener("click",()=>{if(output.textContent)say(output.textContent)});
  form.addEventListener("submit",e=>{
    e.preventDefault();
    const question=input.value.trim();if(!question)return;
    const rows=getRows?.()||[];
    const p=getPeriod?.()||{};
    const result=answerQuestion(question,rows,p);
    output.textContent=result;
    setStatus(p.from&&p.to?"مبنای پاسخ: "+p.from+" تا "+p.to:"مبنای پاسخ: دادهٔ بارگذاری‌شدهٔ داشبورد");
  });
}
