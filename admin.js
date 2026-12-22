"use strict";
const SUPABASE_URL="https://gndnawlqbrigyoljdurj.supabase.co";
const SUPABASE_KEY="sb_publishable_Jd66JTNFD705igZWbAp-Bw_LaTYnDjW";
const OWNER="shatayushisak@gmail.com";
const sb=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY);
const $=id=>document.getElementById(id);
let records=[];
const msg=(id,s)=>$(id).textContent=s;
function showDashboard(on){$("login").classList.toggle("hidden",on);$("dashboard").classList.toggle("hidden",!on);}
async function fetchAllMedicines(columns="id,medicine_name,composition,pack_size"){
 const all=[];const pageSize=500;let from=0;
 while(true){
  const {data,error}=await sb.from("medicines").select(columns).order("id").range(from,from+pageSize-1);
  if(error)throw error;
  const batch=data||[];all.push(...batch);
  msg("summary","Loading medicines… "+all.length.toLocaleString("en-IN")+" loaded");
  if(batch.length<pageSize)break;
  from+=pageSize;
 }
 return all;
}
async function loadRecords(){
 msg("summary","Loading all medicines…");
 try{
  records=await fetchAllMedicines();
  msg("summary",records.length.toLocaleString("en-IN")+" medicines in database.");
  $("seed").disabled=false;
  $("seed").textContent="Import missing medicines from existing catalogue";
  render();
 }catch(error){msg("summary","Could not load medicines: "+error.message);}
}
let searchRun=0;
let currentResults=[];
let visibleCount=100;
function drawVisible(){
 const shown=currentResults.slice(0,visibleCount);
 $("items").innerHTML=shown.map(x=>'<div class="item"><div><strong>'+esc(x.medicine_name)+'</strong><small>'+esc(x.composition)+' · '+esc(x.pack_size||"")+'</small></div><div><button class="secondary" data-edit="'+x.id+'">Edit</button><button class="danger" data-delete="'+x.id+'">Delete</button></div></div>').join("")||"<p>No matching medicines.</p>";
 $("items").querySelectorAll("[data-edit]").forEach(b=>b.onclick=()=>edit(Number(b.dataset.edit)));
 $("items").querySelectorAll("[data-delete]").forEach(b=>b.onclick=()=>remove(Number(b.dataset.delete)));
 if(currentResults.length>visibleCount){
  const more=document.createElement("button");more.className="secondary";more.textContent="Show next 100 medicines ("+(currentResults.length-visibleCount)+" remaining)";
  more.onclick=()=>{visibleCount+=100;drawVisible();};
  $("items").appendChild(more);
 }
}
async function render(){
 const q=$("filter").value.trim();
 const run=++searchRun;
 visibleCount=100;
 if(!q){currentResults=records;drawVisible();return;}
 $("items").innerHTML="<p>Searching all database records…</p>";
 const term="%"+q+"%";
 try{
  const results=await Promise.all([
   sb.from("medicines").select("id,medicine_name,composition,pack_size").ilike("medicine_name",term).limit(150),
   sb.from("medicines").select("id,medicine_name,composition,pack_size").ilike("composition",term).limit(150),
   sb.from("medicines").select("id,medicine_name,composition,pack_size").ilike("pack_size",term).limit(150)
  ]);
  const failed=results.find(r=>r.error);
  if(failed)throw failed.error;
  const unique=new Map();
  results.forEach(r=>(r.data||[]).forEach(x=>unique.set(x.id,x)));
  if(run!==searchRun)return;
  currentResults=[...unique.values()];
  drawVisible();
 }catch(error){
  if(run===searchRun)$("items").innerHTML="<p>Search failed: "+esc(error.message)+"</p>";
 }
}
function esc(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function edit(id){const x=records.find(r=>r.id===id);if(!x)return;$("edit-id").value=x.id;$("medicine").value=x.medicine_name;$("composition").value=x.composition;$("pack").value=x.pack_size||"";$("form-title").textContent="Edit medicine";$("save").textContent="Save changes";$("cancel").classList.remove("hidden");window.scrollTo({top:0,behavior:"smooth"});}
function resetForm(){$("edit-id").value="";$("medicine").value="";$("composition").value="";$("pack").value="";$("form-title").textContent="Add a medicine";$("save").textContent="Add medicine";$("cancel").classList.add("hidden");}
async function save(){
 const id=$("edit-id").value;const row={medicine_name:$("medicine").value.trim(),composition:$("composition").value.trim(),pack_size:$("pack").value.trim()};
 if(!row.medicine_name||!row.composition){msg("form-status","Medicine name and composition are required.");return;}
 $("save").disabled=true;msg("form-status","Saving…");
 const result=id?await sb.from("medicines").update(row).eq("id",Number(id)):await sb.from("medicines").insert(row);
 $("save").disabled=false;if(result.error){msg("form-status","Save failed: "+result.error.message);return;}
 msg("form-status","Saved successfully.");resetForm();await loadRecords();
}
async function remove(id){const x=records.find(r=>r.id===id);if(!x||!confirm('Delete "'+x.medicine_name+'"? This cannot be undone.'))return;const {error}=await sb.from("medicines").delete().eq("id",id);if(error){alert("Delete failed: "+error.message);return;}await loadRecords();}
function medicineKey(x){return [x.medicine_name,x.composition,x.pack_size||""].map(v=>String(v??"").trim().toLowerCase().replace(/\\s+/g," ")).join("|");}
async function seed(){
 if(!confirm("Import medicines from the existing website catalogue? Existing matching records will be skipped, and your saved test medicine will be kept."))return;
 $("seed").disabled=true;msg("summary","Checking existing medicines…");
 let current;
 try{current=await fetchAllMedicines("medicine_name,composition,pack_size");}
 catch(readError){msg("summary","Could not check existing medicines: "+readError.message);$("seed").disabled=false;return;}
 const known=new Set(current.map(medicineKey));
 const rows=parseCsv(window.SHATAYUSHI_CATALOGUE_CSV).map(r=>({medicine_name:r.medicine_name,composition:r.composition,pack_size:r.pack_size||""}));
 const missing=[];for(const row of rows){const key=medicineKey(row);if(!known.has(key)){known.add(key);missing.push(row);}}
 if(!missing.length){msg("summary","All medicines in the existing catalogue are already present. No duplicates added.");$("seed").disabled=false;return;}
 for(let i=0;i<missing.length;i+=200){
  const batch=missing.slice(i,i+200);
  const {error}=await sb.from("medicines").insert(batch);
  if(error){msg("summary","Import stopped after "+i+" new records: "+error.message+". You can safely run Import again; matching existing records will be skipped.");$("seed").disabled=false;return;}
  msg("summary","Imported "+Math.min(i+200,missing.length)+" of "+missing.length+" missing medicines…");
 }
 await loadRecords();msg("summary","Import complete: "+missing.length+" medicines added; existing records were kept.");
 $("seed").disabled=false;
}
function parseCsv(t){const a=[];let r=[],v="",q=false;for(let i=0;i<t.length;i++){const c=t[i];if(c==='"'&&q&&t[i+1]==='"'){v+='"';i++;}else if(c==='"')q=!q;else if(c===","&&!q){r.push(v);v="";}else if((c==="\n"||c==="\r")&&!q){if(c==="\r"&&t[i+1]==="\n")i++;r.push(v);if(r.some(x=>x!==""))a.push(r);r=[];v="";}else v+=c;}r.push(v);if(r.some(x=>x!==""))a.push(r);const h=a.shift();return a.map(row=>Object.fromEntries(h.map((k,i)=>[k,row[i]||""])));}
$("send-code").onclick=async()=>{const email=$("email").value.trim().toLowerCase();if(email!==OWNER){msg("login-status","This email is not authorized.");return;}msg("login-status","Sending one-time code…");const {error}=await sb.auth.signInWithOtp({email,options:{shouldCreateUser:false,emailRedirectTo:location.origin+location.pathname}});msg("login-status",error?"Could not send code: "+error.message:"Code sent. Check your email (including Spam).");if(!error)$("verify-area").classList.remove("hidden");};
$("verify-code").onclick=async()=>{const email=$("email").value.trim().toLowerCase(),token=$("otp").value.trim();if(email!==OWNER){msg("login-status","This email is not authorized.");return;}const {data,error}=await sb.auth.verifyOtp({email,token,type:"email"});if(error){msg("login-status","Verification failed: "+error.message);return;}if(data.user?.email?.toLowerCase()!==OWNER){await sb.auth.signOut();msg("login-status","Unauthorized account.");return;}showDashboard(true);await loadRecords();};
$("save").onclick=save;$("cancel").onclick=resetForm;$("seed").onclick=seed;$("filter").oninput=()=>render();
$("signout").onclick=async()=>{await sb.auth.signOut();showDashboard(false);};
(async()=>{const {data}=await sb.auth.getSession();if(data.session?.user?.email?.toLowerCase()===OWNER){showDashboard(true);await loadRecords();}else if(data.session){await sb.auth.signOut();}})();
