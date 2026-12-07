const $ = id => document.getElementById(id);
const selectCities = new Map();
const municipalityCache = {};
const stateNames = {PA:'Pará', AP:'Amapá', TO:'Tocantins'};
const form = $('talentForm');
function ufs(){return [...document.querySelectorAll('input[name="uf"]:checked')].map(el=>el.value)}
async function loadCities(uf){
 if(municipalityCache[uf])return;
 const response=await fetch('/api/municipios/'+uf);
 if(!response.ok)throw Error('Não foi possível consultar a lista de cidades do '+stateNames[uf]+'.');
 municipalityCache[uf]=await response.json();
}
let stateChangeVersion=0;
async function onStatesChange(){
 const version=++stateChangeVersion;
 const states=ufs();
 $('citySearch').textContent=''; $('cityPicker').hidden=!states.length;
 $('cityHint').textContent=states.length?'Carregando cidades do IBGE...':'Selecione um estado para começar.';
 // A UF ativa controla somente a lista exibida; a seleção global é preservada.
 render();
 if(states.length){
  const results=await Promise.allSettled(states.map(loadCities));
  if(version!==stateChangeVersion)return;
  const failures=results.filter(x=>x.status==='rejected');
  $('cityHint').textContent=failures.length?'Algumas cidades não foram carregadas. Altere o estado para tentar novamente.':'Use a busca para encontrar e selecionar seus municípios.';
 }
 render();
}
function render(preserveScroll=false){
 const previousScroll=$('cityResults').scrollTop;
 const states=ufs();const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR');const q=normalize($('citySearch').textContent.trim());
 const all=states.flatMap(uf=>municipalityCache[uf]||[]);
 $('clearCitySearch').hidden=!q;
 const filtered=all.filter(c=>normalize(c.nome).includes(q));
 const shown=filtered;
 $('cityResults').replaceChildren();
 if(!shown.length){const p=document.createElement('p');p.className='hint';p.textContent=all.length?'Nenhuma cidade encontrada.':'Aguardando seleção de estados.';$('cityResults').append(p)}
 for(const c of shown){
   const label=document.createElement('label');label.className='city-option';
   const input=document.createElement('input');input.type='checkbox';input.checked=selectCities.has(String(c.id));
   input.addEventListener('change',()=>{if(input.checked){if(!ufs().includes(c.uf)){input.checked=false;return}selectCities.set(String(c.id),c)}else{selectCities.delete(String(c.id))}render(true)});
   const name=document.createElement('span');name.textContent=c.nome;
   const small=document.createElement('small');small.textContent=c.uf;
   label.append(input,name,small);$('cityResults').append(label);
 }
 if(filtered.length>shown.length){const p=document.createElement('p');p.className='hint';p.textContent='Exibindo os primeiros 85 resultados. Digite parte do nome para refinar.';$('cityResults').append(p)}
 const activeCount=[...selectCities.values()].filter(c=>states.includes(c.uf)).length;
 $('cityCount').textContent=activeCount+' nesta UF • '+selectCities.size+' no total';
 for(const radio of document.querySelectorAll('input[name="uf"]')){const n=[...selectCities.values()].filter(c=>c.uf===radio.value).length;const label=radio.closest('.uf-box')?.querySelector('small');if(label)label.textContent=n?n+' cidade'+(n===1?'':'s')+' selecionada'+(n===1?'':'s'):'Selecionar cidades';}
 $('selectedWrap').hidden=!selectCities.size; $('selectedCities').replaceChildren();
 for(const c of selectCities.values()){
  const chip=document.createElement('span');chip.className='city-chip';
  const txt=document.createElement('span');txt.textContent=c.nome+' / '+c.uf;
  const btn=document.createElement('button');btn.type='button';btn.textContent='×';btn.setAttribute('aria-label','Remover '+c.nome);
  btn.onclick=()=>{selectCities.delete(String(c.id));render(true)};chip.append(txt,btn);$('selectedCities').append(chip);
 }
 if(preserveScroll)$('cityResults').scrollTop=previousScroll;
 updateProgress();
}
function vehicles(){return {'HR':Number($('vhr').value),'3/4':Number($('v34').value),'FIORINO':Number($('vfi').value)}}
function updateProgress(){const f=new FormData(form);let n=0; if(f.get('nome')&&f.get('email')&&f.get('telefone'))n++;if(selectCities.size)n++;if(f.get('capital')&&Object.values(vehicles()).some(v=>v>0))n++;if($('cofConfirm').checked&&$('consent').checked)n++;$('progress').className='progress-'+n}
for(const el of document.querySelectorAll('input[name="uf"]'))el.addEventListener('change',onStatesChange);
$('citySearch').addEventListener('input',()=>render());
$('citySearch').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();return}if(e.key==='Escape'){e.preventDefault();$('citySearch').textContent='';render()}});
$('citySearch').addEventListener('paste',e=>{e.preventDefault();const value=(e.clipboardData?.getData('text/plain')||'').replace(/\s+/g,' ').slice(0,100);$('citySearch').textContent=value;render()});
$('clearCitySearch').addEventListener('click',()=>{$('citySearch').textContent='';render();$('citySearch').focus()});
let cofId=null,cofAccess=false,submitting=false,readingId=null,totalPages=0,pagesRead=0,minSeconds=15;
let loaded=false,bottom=false,seconds=0,timer=null,busy=false;
function syncSubmit(){ $('submitBtn').disabled=submitting||!cofAccess||!$('cofConfirm').checked; }
function saved(){try{return sessionStorage.getItem('jt-cof:'+cofId)}catch{return null}}
function remember(){try{if(readingId)sessionStorage.setItem('jt-cof:'+cofId,readingId);else sessionStorage.removeItem('jt-cof:'+cofId)}catch{}}
function stopTimer(){if(timer!==null){clearInterval(timer);timer=null}}
function resetReader(){stopTimer();readingId=null;totalPages=0;pagesRead=0;loaded=false;bottom=false;seconds=0;cofAccess=false;$('cofReader').hidden=true;$('cofConfirm').checked=false;$('cofConfirm').disabled=true;$('cofPageImage').removeAttribute('src');syncSubmit()}
function syncReader(){
 $('cofPageLabel').textContent=cofAccess?'Leitura concluída':'Página '+Math.min(pagesRead+1,totalPages)+' de '+totalPages;
 $('cofPageCount').textContent=pagesRead+' / '+totalPages+' concluídas';
 $('cofProgress').max=totalPages||1;$('cofProgress').value=pagesRead;
 $('cofNext').textContent=pagesRead+1===totalPages?'Concluir leitura do COF':'Concluir página e avançar →';
 $('cofNext').disabled=busy||cofAccess||!loaded||!bottom||seconds>0;
 $('cofNext').hidden=cofAccess;$('cofRetry').hidden=cofAccess||loaded||busy;
 $('cofConfirm').disabled=!cofAccess;if(!cofAccess)$('cofConfirm').checked=false;
 if(cofAccess){$('cofPageHint').textContent='Todas as páginas foram concluídas. Confirme a leitura abaixo.';$('cofPageScroll').hidden=true;}
 else if(loaded)$('cofPageHint').textContent=seconds>0?'Tempo mínimo: '+seconds+' s. Leia até o final da página.':!bottom?'Role até o final da página para continuar.':'Confirme a leitura desta página para avançar.';
 syncSubmit();updateProgress();
}
function checkBottom(){const el=$('cofPageScroll');if(loaded&&el.scrollTop+el.clientHeight>=el.scrollHeight-4){bottom=true;syncReader()}}
async function postCof(path,payload,binary=false){
 const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),cache:'no-store'});
 if(!r.ok){const d=await r.json().catch(()=>null);const e=Error(typeof d?.detail==='string'?d.detail:'Não foi possível continuar a leitura.');e.status=r.status;throw e}
 return binary?await r.blob():await r.json();
}
function apply(d){readingId=d.leitura_id;totalPages=d.total_paginas;pagesRead=d.paginas_lidas;minSeconds=d.tempo_minimo;cofAccess=Boolean(d.concluida);remember();syncReader()}
function requestPage(){return {documento_id:cofId,leitura_id:readingId,pagina:pagesRead+1}}
async function loadPage(){
 if(!readingId||cofAccess)return;
 stopTimer();busy=true;loaded=false;bottom=false;seconds=minSeconds;
 $('cofPageScroll').hidden=false;$('cofPageImage').removeAttribute('src');$('cofPageHint').textContent='Carregando página...';syncReader();
 try{
  const blob=await postCof('/api/cof/leitura/pagina',requestPage(),true);
  const url=URL.createObjectURL(blob);const img=$('cofPageImage');
  await new Promise((resolve,reject)=>{img.onload=()=>{URL.revokeObjectURL(url);resolve()};img.onerror=()=>{URL.revokeObjectURL(url);reject(Error('Não foi possível exibir a página.'))};img.src=url});
  $('cofPageScroll').scrollTop=0;loaded=true;busy=false;seconds=minSeconds;checkBottom();syncReader();
  timer=setInterval(()=>{if(document.hidden||!document.hasFocus())return;if(seconds>0)seconds--;syncReader();if(seconds===0)stopTimer()},1000);
 }catch(e){busy=false;loaded=false;syncReader();$('cofPageHint').textContent=e.message;if(e.status===409){readingId=null;remember();$('cofReader').hidden=true;$('cofStatus').textContent=e.message;}}
}
async function startReader(){
 if(!cofId||busy)return;
 busy=true;$('cofView').disabled=true;$('cofRefresh').disabled=true;$('cofStatus').textContent='Preparando leitor...';
 try{
  const d=await postCof('/api/cof/leitura/iniciar',{documento_id:cofId,leitura_id:readingId||saved()});
  $('cofReader').hidden=false;$('cofStatus').textContent='Leia as páginas na ordem apresentada.';busy=false;apply(d);
  if(!cofAccess)await loadPage();
 }catch(e){busy=false;$('cofStatus').textContent=e.message;syncSubmit()}finally{$('cofView').disabled=false;$('cofRefresh').disabled=false}
}
$('cofNext').addEventListener('click',async()=>{
 if(busy||!loaded||!bottom||seconds>0||cofAccess)return;
 busy=true;syncReader();
 try{
  const d=await postCof('/api/cof/leitura/avancar',requestPage());
  busy=false;apply(d);
  if(!cofAccess)await loadPage();
 }catch(e){busy=false;syncReader();$('cofPageHint').textContent=e.message;if(e.status===409)await startReader()}
});
$('cofPageScroll').addEventListener('scroll',checkBottom);window.addEventListener('resize',checkBottom);
$('cofRetry').addEventListener('click',()=>{if(!busy)loadPage()});$('cofView').addEventListener('click',startReader);
async function refreshCof(){
 if(busy)return;
 try{
  const r=await fetch('/api/cof/status',{cache:'no-store'});if(!r.ok)throw Error('Não foi possível consultar o COF.');
  const d=await r.json();
  if(!d.disponivel){resetReader();cofId=null;$('cofView').hidden=true;$('cofDownload').hidden=true;$('cofStatus').textContent='A J&T ainda não disponibilizou o COF. O envio está bloqueado.';return}
  if(cofId!==d.id){resetReader();cofId=d.id;}
  $('cofDownload').href='/api/cof/documento?baixar=true&versao_id='+encodeURIComponent(cofId);
  $('cofView').hidden=false;$('cofDownload').hidden=false;
  $('cofView').textContent=saved()?'Continuar leitura do COF':'Iniciar leitura do COF';
  $('cofStatus').textContent='Versão '+d.versao+' • Leitura integral obrigatória.';
  syncSubmit();
 }catch(e){resetReader();$('cofStatus').textContent=e.message;}
}
$('cofConfirm').addEventListener('change',syncSubmit);$('cofRefresh').addEventListener('click',refreshCof);refreshCof();
form.addEventListener('input',updateProgress);form.addEventListener('change',updateProgress);
form.addEventListener('submit',async ev=>{
 ev.preventDefault();const msg=$('message');msg.textContent='';
 const fail=(message,field)=>{msg.textContent=message;if(field){field.scrollIntoView({behavior:'smooth',block:'center'});field.focus({preventScroll:true})}else msg.scrollIntoView({behavior:'smooth',block:'center'});};
 if(!form.checkValidity()){const invalid=form.querySelector(':invalid');fail('Preencha o campo obrigatório: '+(invalid?.closest('label')?.querySelector('span')?.textContent?.trim()||invalid?.name||'dados do cadastro')+'.',invalid);form.reportValidity();return}
 const uf=ufs()[0];if(!uf){fail('Selecione um estado de atuação.',document.querySelector('input[name="uf"]'));return}
 if(!selectCities.size){fail('Selecione pelo menos uma cidade em PA, AP ou TO.',$('citySearch'));return}
 const fleet=vehicles();if(Object.values(fleet).some(v=>!Number.isInteger(v)||v<0||v>999)||!Object.values(fleet).some(v=>v>0)){fail('Informe pelo menos um veículo disponível, com quantidade válida.',$('vhr'));return}
 if(!cofId||!cofAccess||!$('cofConfirm').checked){fail('Leia o COF da J&T e confirme a ciência do documento.',$('cofRefresh'));return;}
 const data=new FormData(form);data.delete('uf');data.set('cof_ciencia','sim');data.set('cof_documento_id',cofId);data.set('cof_leitura_id',readingId);data.set('cidades',JSON.stringify([...selectCities.values()]));data.set('veiculos',JSON.stringify(fleet));data.set('consentimento',$('consent').checked?'sim':'nao');data.set('site','');
 submitting=true;syncSubmit();$('submitBtn').textContent='Enviando cadastro...';
 try{const r=await fetch('/api/candidaturas',{method:'POST',body:data});const result=await r.json().catch(()=>null);if(!r.ok||!result?.protocolo){const detail=result?.detail;throw Error(typeof detail==='string'?detail:Array.isArray(detail)?detail.map(x=>x.msg).join('; '):'Não foi possível confirmar a gravação do cadastro (HTTP '+r.status+'). Tente novamente.');}$('protocol').textContent=result.protocolo;readingId=null;remember();form.hidden=true;$('successPanel').hidden=false;$('successPanel').scrollIntoView({behavior:'smooth'});
 }catch(e){fail(e.message||'Erro de conexão. Tente novamente.');refreshCof()}finally{submitting=false;syncSubmit();$('submitBtn').innerHTML='Enviar cadastro <span>→</span>'}
});
$('newForm').addEventListener('click',()=>{form.reset();selectCities.clear();$('citySearch').textContent='';$('successPanel').hidden=true;form.hidden=false;readingId=null;remember();resetReader();refreshCof();onStatesChange();window.scrollTo({top:0,behavior:'smooth'})});
