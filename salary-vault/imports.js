(()=>{'use strict';
const $=s=>document.querySelector(s),bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const b64=buffer=>{const b=new Uint8Array(buffer);let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s)};
const fields=['name','company','years','education','role','monthly','annual','structure','employers','notes'];
let data,base,selectedFile=null,fileBuffer=null,fileError='',records=[],busy=false,pdfModule,submissionId='';
function notice(text,error=false){$('#import-notice').textContent=text;$('#import-notice').classList.toggle('error',error);}
function draft(){return Object.fromEntries(fields.map(k=>[k,$('#import-'+k).value.trim()]));}
function salaryAmount(text){
 const s=String(text||'').normalize('NFKC').replace(/,/g,'').trim();
 const m=s.match(/^(?:NT\$|TWD|新台幣)?\s*(\d+(?:\.\d+)?)\s*(萬|万|[wW]|千|[kK])?\s*(元)?(?:\s*\/\s*(月|年))?$/i);
 if(!m)return null;
 const amount=Number(m[1]),scale=/萬|万|w/i.test(m[2])?10000:/千|k/i.test(m[2])?1000:1;
 if(!Number.isFinite(amount*scale))return null;
 return {value:amount*scale,period:m[4]||'',ambiguous:!!m[4]&&!m[2]&&!m[3]&&amount<1000,display:m[1]+(m[2]||'').replace(/[wW]|万/g,'萬').replace(/[kK]/g,'千')+(m[3]||'')};
}
function number(text,period=''){const amount=salaryAmount(text);return !amount||amount.ambiguous||(amount.period&&period&&amount.period!==period)?'':amount.value;}
function salaryShorthand(text,period){
 const matches=[...text.matchAll(/(?:^|[^\p{L}\p{N}.])((?:NT\$|TWD|新台幣)?\s*\d[\d,]*(?:\.\d+)?\s*(?:萬|万|[wW]|千|[kK])?\s*(?:元)?\s*\/\s*(月|年))(?=$|[^\p{L}\p{N}])/gu)].filter(m=>m[2]===period);
 const values=[...new Map(matches.map(m=>{const a=salaryAmount(m[1]);return [a?.ambiguous?m[1].trim():String(a?.value),{raw:m[1].trim(),amount:a}]})).values()];
 if(values.length!==1)return {value:'',note:values.length>1?'偵測到多筆'+(period==='月'?'月薪':'年薪')+'，請核對本筆金額。':''};
 const {raw,amount}=values[0];if(!amount)return {value:'',note:''};
 return {value:amount.ambiguous?raw:amount.display,note:amount.ambiguous?'「'+raw+'」已辨識為'+(period==='月'?'月薪':'年薪')+'，但金額單位未註明；請補上千、k、萬、w 或元。':''};
}
function detect(input,filename=''){
 const text=input.normalize('NFKC').replace(/\r/g,'').replace(/[\u200B-\u200D\uFEFF]/g,''),line=label=>text.match(new RegExp('(?:^|\\n)\\s*(?:'+label+')\\s*[:：]?[ \\t]*([^\\n]+)','im'))?.[1]?.trim()||'';
 let name=line('(?:人選|中文|應徵者)?姓名');if(!name)name=text.match(/(?:^|\n)\s*([\p{Script=Han}]{2,5})\s*(?:\d{1,3}\s*歲|[男女]\s*\d{1,3}\s*歲)/u)?.[1]||'';
 const companies=[...new Set((text.match(/^[^\n:：]{1,65}(?:股份有限公司|有限公司|公司|大學|研究院|研究所)[^\n]{0,12}$/gmu)||[]).map(s=>s.trim()))];
 for(const match of text.matchAll(/(?:^|\n)\s*(?:任職公司|現職公司|公司名稱|公司)\s*[:：][ \t]*([^\n]+)/g))if(!companies.includes(match[1].trim()))companies.push(match[1].trim());
 const company=line('(?:現職|任職|公司|雇主)(?:公司)?(?:名稱)?')||companies[0]||'';
 const monthShort=salaryShorthand(text,'月'),yearShort=salaryShorthand(text,'年');
 const monthly=line('(?:現職|目前|過往)?月薪|月薪金額')||monthShort.value,annual=line('(?:現職|目前|過往)?年薪|年薪金額')||yearShort.value;
 return {name,company,years:line('總年資|工作年資|累計年資')||text.match(/\d+(?:\.\d+)?\s*年(?:\s*\d+\s*個?月)?工作經驗/)?.[0]||'',education:[line('最高學歷|學校科系|學校|教育背景'),line('科系')].filter(Boolean).join('／'),role:line('(?:現職)?職稱|職務名稱'),monthly:monthly||'',annual:annual||'',structure:line('薪資結構|薪酬結構|敘薪結構')||text.split('\n').filter(s=>/保障.*\d+.*月|年終|績效獎金|餐費津貼|固定.*\d+.*月/.test(s)).slice(0,5).join('；'),employers:companies.join('\n'),notes:[companies.length>1?'偵測到多個公司名稱，請核對任職公司清單；薪資僅歸入本筆指定公司。':'',monthShort.note,yearShort.note].filter(Boolean).join('\n')};
}
window.salaryDetect=detect;
function analyze(){const source=$('#import-text').value;if(!source.trim()&&!selectedFile){notice('請先選擇 PDF／Word，或貼上文字。',true);return;}const result=detect(source,selectedFile?.name);fields.forEach(k=>$('#import-'+k).value=result[k]||'');$('#import-preview').hidden=false;const missing=[['name','姓名'],['company','公司'],['years','年資'],['education','學校／科系']].filter(([k])=>!result[k]).map(([,v])=>v);$('#import-missing').textContent=missing.length?'尚未辨識：'+missing.join('、')+'。可直接補填；沒有的資料可留空，會標示待確認。':'已帶入可辨識的欄位，請核對後儲存。';notice(fileError||'已整理可辨識內容，請核對下方資料。',!!fileError);}
async function extract(file){const buffer=await file.arrayBuffer();fileBuffer=buffer;const ext=file.name.split('.').pop().toLowerCase();
 if(ext==='txt')return new TextDecoder().decode(buffer);
 if(ext==='docx'){if(!window.mammoth)throw Error('Word 讀取程式尚未載入，請重新整理後重試。');try{return (await mammoth.extractRawText({arrayBuffer:buffer})).value;}catch{throw Error('Word 無法讀取，可能受權限保護或格式異常。可先存為待補讀，或另存為一般 .docx／貼上文字。');}}
 if(ext==='pdf'){pdfModule??=await import('./vendor/pdf.min.mjs');pdfModule.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdf.worker.min.mjs',location.href).href;const doc=await pdfModule.getDocument({data:new Uint8Array(buffer.slice(0)),isEvalSupported:false}).promise;try{if(doc.numPages>120)throw Error('PDF 超過 120 頁，請拆分後上傳。');const pages=[];for(let i=1;i<=doc.numPages;i++){const page=await doc.getPage(i),content=await page.getTextContent();pages.push(content.items.map(item=>item.str+(item.hasEOL?'\n':' ')).join(''));}const text=pages.join('\n');if(!text.trim())throw Error('這份 PDF 是掃描影像，尚未取得文字。可先儲存為待補讀，或貼上辨識後的文字。');return text;}finally{await doc.destroy();}}
 throw Error('舊版 .doc 或受保護的 Word 無法直接辨識。可先儲存為待補讀，或另存為 .docx／貼上文字。');
}
async function encrypted(value){const iv=crypto.getRandomValues(new Uint8Array(12)),raw=value instanceof ArrayBuffer?value:new TextEncoder().encode(JSON.stringify(value)),cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},window.salaryVaultSession.key,raw);return {iv:b64(iv),ciphertext:b64(cipher)};}
async function decrypted(envelope){const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(envelope.iv)},window.salaryVaultSession.key,bytes(envelope.ciphertext));return JSON.parse(new TextDecoder().decode(raw));}
function merge(){for(const key of ['summary','people','detail','pay','logs'])data[key]=structuredClone(base[key]);
 for(const record of records){const d=record.draft||{},source='新增資料：'+(record.filename||'貼上文字'),pending=record.pending,missing='未提供';
  data.logs.push(['新增資料',record.filename||'貼上文字',pending?'無法讀取／待補讀':'已讀取（人工確認）',record.reason||d.notes||'', '']);
  if(pending)continue;
  if(d.name){let person=data.people.find(r=>r[0]===d.name);if(!person){person=[d.name,d.years||missing,d.education||missing,d.company||missing,'','','',d.notes||'',source];data.people.push(person);}else{if(person[1]===missing&&d.years)person[1]=d.years;if(person[2]===missing&&d.education)person[2]=d.education;if(d.company&&!person[3].includes(d.company))person[3]+='；'+d.company;}}
  const employers=[...new Set([d.company,...String(d.employers||'').split('\n')].map(s=>s.trim()).filter(Boolean))];
  if(d.name){const person=data.people.find(p=>p[0]===d.name);if(person)person[3]=[...new Set([...String(person[3]||'').split('；').filter(s=>s&&s!==missing),...employers])].join('；')||missing;}
  for(const employer of employers){let company=data.summary.find(r=>r[0]===employer);if(!company){company=[employer,0,0,'','',employer===d.company?(d.structure||missing):missing,d.name||'',d.notes||''];data.summary.push(company);}else{if(employer===d.company&&d.structure&&company[5]===missing)company[5]=d.structure;if(d.name&&!company[6].includes(d.name))company[6]+='；'+d.name;}}
  if(d.name)for(const employer of employers)data.detail.push([employer,d.name,d.years||missing,d.education||missing,employer===d.company?(d.role||missing):missing,missing,missing,missing,employer===d.company?'另見薪資紀錄':missing,employer===d.company?(d.structure||missing):missing,'新增原始文件／文字，人工確認',d.notes||'', '']);
  const monthly=number(d.monthly,'月'),annual=number(d.annual,'年');if(monthly!==''||annual!==''||d.structure)data.pay.push([d.company||'公司待確認',d.name||'姓名待確認','新增薪資紀錄',d.years||missing,d.education||missing,monthly,annual,'',d.structure||missing,'','','未明載','未明載',d.notes||'','新增原始文件／文字，人工確認',source,'']);
 }
 for(const r of data.summary){r[1]=new Set([...data.detail.filter(j=>j[0]===r[0]).map(j=>j[1]),...data.pay.filter(j=>j[0]===r[0]).map(j=>j[1])]).size;r[2]=data.pay.filter(p=>p[0]===r[0]).length;}
 const metrics=document.querySelectorAll('.metrics b');[data.people.length,data.summary.length,data.pay.length,data.detail.length].forEach((v,i)=>metrics[i].textContent=v);window.dispatchEvent(new Event('salary-records-updated'));
 const list=$('#new-records-list');list.replaceChildren();for(const r of records.slice().reverse()){const card=document.createElement('article'),title=document.createElement('h3'),p=document.createElement('p');card.className='unreadable-item';title.textContent=r.filename||'貼上文字';p.textContent=(r.pending?'待補讀':'已整理')+' · '+(r.draft?.name||'姓名待確認')+' · '+(r.draft?.company||'公司待確認');const view=document.createElement('button');view.type='button';view.textContent='查看保留原文';view.onclick=()=>{const detail=document.querySelector('#detail');document.querySelector('#detail-title').textContent=r.filename||'貼上文字';const fields=document.querySelector('#detail-fields');fields.replaceChildren();const raw=document.createElement('pre');raw.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.9;font:inherit';raw.textContent=r.text||r.reason||'此檔案未能擷取文字，已保留加密原始檔案。';fields.append(raw);detail.showModal();};card.append(title,p,view);list.append(card);}$('#new-records-count').textContent=records.length+' 筆';
}
async function reload(){const response=await window.salaryVaultSession.rpc({action:'imports-list'}),loaded=[];for(const r of response.records){const record=await decrypted(r.record);record.id=r.id;loaded.push(record);}records=loaded;merge();return records.length;}
function setBusy(value){busy=value;$('#import-save').disabled=value;$('#import-analyze').disabled=value;$('#import-file').disabled=value;$('#import-close').disabled=value;$('#refresh-data').disabled=value;}
$('#add-data').onclick=()=>{$('#import-dialog').showModal();};$('#import-close').onclick=()=>$('#import-dialog').close();
$('#import-file').onchange=async()=>{const file=$('#import-file').files[0];if(!file)return;selectedFile=null;fileBuffer=null;fileError='';submissionId='';if(file.size>4*1024*1024){notice('每份檔案上限 4 MB，請壓縮或拆分後上傳。',true);return;}selectedFile=file;setBusy(true);notice('正在讀取檔案…');try{$('#import-text').value=(await extract(file)).slice(0,80000);if($('#import-text').value.length>=80000)fileError='文字較長，已保留前 8 萬字，請確認內容。';}catch(e){$('#import-text').value='';fileError=e.message||'檔案無法讀取，可先存為待補讀。';}finally{setBusy(false);analyze();}};
$('#import-analyze').onclick=analyze;let timer;$('#import-text').addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(analyze,500);});
$('#import-save').onclick=async()=>{if(busy)return;const d=draft(),text=$('#import-text').value.trim();if(!selectedFile&&!text){notice('請先上傳檔案或貼上文字。',true);return;}for(const k of ['monthly','annual'])if(d[k]&&number(d[k],k==='monthly'?'月':'年')===''){notice('請確認'+(k==='monthly'?'月薪':'年薪')+'金額與單位，例如 54000、54k/月、89w/年。54/月尚未註明金額單位，請補上 k、w 或元；區間或不確定的金額請填到備註。',true);return;}
 setBusy(true);notice('正在加密並儲存…');try{const pending=!text&&!d.name&&!d.company;const record={draft:d,text,filename:selectedFile?.name||'貼上文字',mime:selectedFile?.type||'text/plain',createdAt:new Date().toISOString(),pending,reason:pending?fileError||'內容待補讀':d.notes};submissionId||=crypto.randomUUID();const payload={action:'imports-save',id:submissionId,record:await encrypted(record)};if(fileBuffer)payload.attachment=await encrypted(fileBuffer);const saved=await window.salaryVaultSession.rpc(payload);if(!saved.saved)throw Error('尚未確認儲存成功，請重試。');await reload();notice('已儲存並更新公司／人員資料。');$('#import-file').value='';$('#import-text').value='';fields.forEach(k=>$('#import-'+k).value='');$('#import-preview').hidden=true;selectedFile=null;fileBuffer=null;fileError='';submissionId='';}catch(e){notice((e.message||'儲存失敗')+'；請保留畫面內容後重試。',true);}finally{setBusy(false);}};
$('#refresh-data').onclick=async()=>{if(busy)return;setBusy(true);$('#refresh-notice').textContent='正在重新載入與整理…';try{const n=await reload();$('#refresh-notice').textContent='已重新整理，新增資料共 '+n+' 筆。';}catch(e){$('#refresh-notice').textContent=e.message||'重新整理失敗，請重試。';}finally{setBusy(false);}};
window.salaryRecordsReady.then(async value=>{data=value;base=structuredClone(value);try{await reload();}catch(e){$('#refresh-notice').textContent='新增資料尚未載入：'+e.message+'。請按「重新整理資料」重試。';}});
})();
