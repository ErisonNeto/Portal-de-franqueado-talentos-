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
let cofId=null,cofAccess=false,submitting=false,readingId=null,totalPages=0;
let loaded=0,busy=false,finishing=false,readerGeneration=0,urls=[],endReached=false;
function syncSubmit(){ $('submitBtn').disabled=submitting||!cofAccess||!$('cofConfirm').checked; }
function saved(){try{return sessionStorage.getItem('jt-cof-scroll:'+cofId)}catch{return null}}
function remember(){try{if(readingId)sessionStorage.setItem('jt-cof-scroll:'+cofId,readingId);else sessionStorage.removeItem('jt-cof-scroll:'+cofId)}catch{}}
function clearPages(){for(const url of urls)URL.revokeObjectURL(url);urls=[];$('cofPages').replaceChildren();$('cofEndConfirm').disabled=true;$('cofEndText').textContent='Aguarde o carregamento do COF.';}
function resetReader(){readerGeneration++;clearPages();readingId=null;totalPages=0;loaded=0;busy=false;finishing=false;endReached=false;cofAccess=false;$('cofReader').hidden=true;$('cofConfirm').checked=false;$('cofConfirm').disabled=true;syncSubmit()}
function apply(d){readingId=d.leitura_id;totalPages=d.total_paginas;cofAccess=Boolean(d.concluida);remember();$('cofConfirm').disabled=!cofAccess;if(cofAccess){$('cofEndConfirm').disabled=true;$('cofEndConfirm').textContent='Conclusão registrada';$('cofEndText').textContent='Documento concluído. Marque a declaração abaixo.';$('cofProgress').value=100;$('cofPageLabel').textContent='Final do documento alcançado';$('cofPageHint').textContent='Agora confirme a leitura abaixo.';$('cofRetry').hidden=true;}syncSubmit();updateProgress()}
async function postCof(path,payload,binary=false){
 const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),cache:'no-store'});
 if(!r.ok){const d=await r.json().catch(()=>null);const e=Error(typeof d?.detail==='string'?d.detail:'Não foi possível carregar o COF.');e.status=r.status;throw e}
 return binary?await r.blob():await r.json();
}
async function finishReader(){
 if(cofAccess||busy||finishing||!endReached||loaded!==totalPages||!readingId||totalPages<1)return;
 const g=readerGeneration;finishing=true;$('cofEndConfirm').disabled=true;
 $('cofPageHint').textContent='Registrando conclusão...';
 try{const d=await postCof('/api/cof/leitura/concluir',{documento_id:cofId,leitura_id:readingId,pagina:totalPages});if(g!==readerGeneration)return;apply(d)}
 catch(e){if(g!==readerGeneration)return;$('cofPageHint').textContent=e.message;$('cofRetry').hidden=false;$('cofEndConfirm').disabled=false;$('cofEndText').textContent='Não foi possível registrar. Clique para tentar novamente.';}
 finally{if(g===readerGeneration)finishing=false}
}
function atDocumentEnd(){
 const box=$('cofPageScroll'),marker=$('cofEnd');
 if($('cofReader').hidden||box.clientHeight<1||!totalPages)return false;
 const bounds=box.getBoundingClientRect(),end=marker.getBoundingClientRect();
 const max=Math.max(0,box.scrollHeight-box.clientHeight);
 // Browser zoom and fractional scroll offsets can leave a small residual distance.
 return end.top<bounds.bottom-4 && end.bottom>=bounds.top+4
     && (max-box.scrollTop<=32 || end.bottom<=bounds.bottom+32);
}
function checkScroll(){
 if(cofAccess||$('cofReader').hidden||!totalPages)return;
 const box=$('cofPageScroll'),max=Math.max(0,box.scrollHeight-box.clientHeight);
 const atEnd=atDocumentEnd();
 $('cofProgress').value=atEnd&&loaded===totalPages?100:Math.min(99,Math.max(0,max?Math.round(box.scrollTop/max*100):0));
 if(atEnd){endReached=true;if(loaded===totalPages&&!busy){$('cofEndConfirm').disabled=finishing;$('cofEndText').textContent='Final alcançado. Registrando sua conclusão.';finishReader()}}
}
function checkAfterLayout(){requestAnimationFrame(()=>requestAnimationFrame(checkScroll))}
async function renderPages(g){
 clearPages();loaded=0;endReached=false;
 const box=$('cofPageScroll');box.scrollTop=0;
 $('cofPageLabel').textContent='Circular de Oferta de Franquia';
 $('cofPageCount').textContent=totalPages+' páginas';
 $('cofProgress').value=0;
 $('cofRetry').hidden=true;$('cofEndConfirm').textContent='Registrar conclusão';$('cofPageHint').textContent='Carregando documento...';
 const slots=[];
 for(let p=1;p<=totalPages;p++){const wrapper=document.createElement('div');wrapper.className='cof-page';const label=document.createElement('span');label.className='cof-page-number';label.textContent='Página '+p+' de '+totalPages;const img=document.createElement('img');img.alt='Página '+p+' do COF';img.className='cof-page-placeholder';wrapper.append(label,img);$('cofPages').append(wrapper);slots.push(img)}
 let next=1,failed=false;
 async function worker(){
  while(next<=totalPages&&!failed&&g===readerGeneration){const p=next++;try{
   const blob=await postCof('/api/cof/leitura/pagina',{documento_id:cofId,leitura_id:readingId,pagina:p},true);
   if(g!==readerGeneration)return;
   const url=URL.createObjectURL(blob);urls.push(url);const img=slots[p-1];
   await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error('Falha ao exibir página '+p));img.src=url});
   if(g!==readerGeneration)return;img.classList.remove('cof-page-placeholder');loaded++;checkAfterLayout();
   $('cofPageHint').textContent=loaded===totalPages?'Role até o final do documento.':'Carregando '+loaded+' de '+totalPages+' páginas...';
  }catch(e){if(g!==readerGeneration)return;failed=true;$('cofPageHint').textContent=e.message;$('cofRetry').hidden=false}}
 }
 await Promise.all([worker(),worker(),worker()]);if(g!==readerGeneration)return;busy=false;
 if(!failed&&loaded===totalPages){$('cofEndText').textContent='Role até o final para registrar a conclusão.';$('cofPageHint').textContent='Role dentro do leitor até “Fim do documento”.';if(endReached&&atDocumentEnd()){finishReader()}checkAfterLayout()}
}
async function startReader(){
 if(!cofId||busy||finishing)return;
 if(cofAccess){$('cofReader').hidden=false;return}
 const g=++readerGeneration;busy=true;$('cofView').disabled=true;$('cofRetry').hidden=true;
 $('cofReader').hidden=false;$('cofPageHint').textContent='Preparando documento...';
 try{const d=await postCof('/api/cof/leitura/iniciar',{documento_id:cofId,leitura_id:readingId||saved()});if(g!==readerGeneration)return;apply(d);if(cofAccess){busy=false;return}await renderPages(g)}
 catch(e){if(g!==readerGeneration)return;busy=false;$('cofPageHint').textContent=e.message;$('cofRetry').hidden=false;if(e.status===409){readingId=null;remember()}}
 finally{if(g===readerGeneration)$('cofView').disabled=false}
}
$('cofPageScroll').addEventListener('scroll',checkScroll,{passive:true});window.addEventListener('resize',checkAfterLayout);$('cofEndConfirm').addEventListener('click',()=>{if(atDocumentEnd()&&loaded===totalPages){endReached=true;finishReader()}});if('IntersectionObserver' in window){const endObserver=new IntersectionObserver(()=>checkAfterLayout(),{root:$('cofPageScroll'),threshold:[0,0.1,0.5,1]});endObserver.observe($('cofEnd'));}if('ResizeObserver' in window){const ro=new ResizeObserver(checkAfterLayout);ro.observe($('cofPages'));ro.observe($('cofPageScroll'));}
$('cofRetry').addEventListener('click',()=>{if(loaded===totalPages&&endReached&&!busy)finishReader();else startReader()});$('cofView').addEventListener('click',startReader);
async function refreshCof(){
 if(busy||finishing)return;
 try{
  const r=await fetch('/api/cof/status',{cache:'no-store'});if(!r.ok)throw Error('Não foi possível consultar o COF.');
  const d=await r.json();
  if(!d.disponivel){resetReader();cofId=null;$('cofView').hidden=true;$('cofDownload').hidden=true;$('cofStatus').textContent='A J&T ainda não disponibilizou o COF. O envio está bloqueado.';return}
  if(cofId!==d.id){resetReader();cofId=d.id;}
  $('cofDownload').href='/api/cof/documento?baixar=true&versao_id='+encodeURIComponent(cofId);
  $('cofView').hidden=false;$('cofDownload').hidden=false;
  $('cofView').textContent='Ler COF';
  $('cofStatus').textContent='Versão '+d.versao+' • Role até o final do documento.';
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
 if(!cofId||!cofAccess||!$('cofConfirm').checked){fail('Role até o final do COF e confirme a ciência do documento.',$('cofRefresh'));return;}
 const data=new FormData(form);data.delete('uf');data.set('cof_ciencia','sim');data.set('cof_documento_id',cofId);data.set('cof_leitura_id',readingId);data.set('cidades',JSON.stringify([...selectCities.values()]));data.set('veiculos',JSON.stringify(fleet));data.set('consentimento',$('consent').checked?'sim':'nao');data.set('site','');
 submitting=true;syncSubmit();$('submitBtn').textContent='Enviando cadastro...';
 try{const r=await fetch('/api/candidaturas',{method:'POST',body:data});const result=await r.json().catch(()=>null);if(!r.ok||!result?.protocolo){const detail=result?.detail;throw Error(typeof detail==='string'?detail:Array.isArray(detail)?detail.map(x=>x.msg).join('; '):'Não foi possível confirmar a gravação do cadastro (HTTP '+r.status+'). Tente novamente.');}$('protocol').textContent=result.protocolo;readingId=null;remember();form.hidden=true;$('successPanel').hidden=false;$('successPanel').scrollIntoView({behavior:'smooth'});
 }catch(e){fail(e.message||'Erro de conexão. Tente novamente.');refreshCof()}finally{submitting=false;syncSubmit();$('submitBtn').innerHTML='Enviar cadastro <span>→</span>'}
});
$('newForm').addEventListener('click',()=>{form.reset();selectCities.clear();$('citySearch').textContent='';$('successPanel').hidden=true;form.hidden=false;readingId=null;remember();resetReader();refreshCof();onStatesChange();window.scrollTo({top:0,behavior:'smooth'})});
