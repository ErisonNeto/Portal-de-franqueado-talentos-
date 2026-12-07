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
let cofId=null, cofAccess=false, submitting=false, cofRequest=0;
function syncSubmit(){ $('submitBtn').disabled=submitting||!cofAccess||!$('cofConfirm').checked; }
async function refreshCof(){
 const seq=++cofRequest;
 try{
   const r=await fetch('/api/cof/status',{cache:'no-store'});if(!r.ok)throw Error('Não foi possível consultar o COF. Tente novamente.');
   const d=await r.json();if(seq!==cofRequest)return;
   if(!d.disponivel){cofId=null;cofAccess=false;$('cofConfirm').checked=false;$('cofConfirm').disabled=true;$('cofView').hidden=true;$('cofDownload').hidden=true;$('cofStatus').textContent='A J&T ainda não disponibilizou o COF. O envio ficará bloqueado até a publicação.';syncSubmit();return;}
   if(cofId!==d.id)$('cofConfirm').checked=false;
   cofId=d.id;cofAccess=Boolean(d.consultado);
   $('cofView').href='/api/cof/documento?versao_id='+encodeURIComponent(cofId);
   $('cofDownload').href='/api/cof/documento?baixar=true&versao_id='+encodeURIComponent(cofId);
   $('cofView').hidden=false;$('cofDownload').hidden=false;
   $('cofConfirm').disabled=!cofAccess;if(!cofAccess)$('cofConfirm').checked=false;
   $('cofStatus').textContent='Versão '+d.versao+' • '+(cofAccess?'Documento disponibilizado. Após concluir a leitura, confirme abaixo.':'Abra ou baixe o PDF para consultar o COF.');
   syncSubmit();updateProgress();
 }catch(e){if(seq!==cofRequest)return;cofAccess=false;$('cofConfirm').checked=false;$('cofConfirm').disabled=true;$('cofStatus').textContent=e.message;syncSubmit();}
}
$('cofConfirm').addEventListener('change',syncSubmit);
$('cofRefresh').addEventListener('click',refreshCof);
for(const id of ['cofView','cofDownload'])$(id).addEventListener('click',()=>{setTimeout(refreshCof,1000);setTimeout(refreshCof,4500)});
window.addEventListener('focus',refreshCof);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshCof()});
refreshCof();
form.addEventListener('input',updateProgress);form.addEventListener('change',updateProgress);
form.addEventListener('submit',async ev=>{
 ev.preventDefault();const msg=$('message');msg.textContent='';
 const fail=(message,field)=>{msg.textContent=message;if(field){field.scrollIntoView({behavior:'smooth',block:'center'});field.focus({preventScroll:true})}else msg.scrollIntoView({behavior:'smooth',block:'center'});};
 if(!form.checkValidity()){const invalid=form.querySelector(':invalid');fail('Preencha o campo obrigatório: '+(invalid?.closest('label')?.querySelector('span')?.textContent?.trim()||invalid?.name||'dados do cadastro')+'.',invalid);form.reportValidity();return}
 const uf=ufs()[0];if(!uf){fail('Selecione um estado de atuação.',document.querySelector('input[name="uf"]'));return}
 if(!selectCities.size){fail('Selecione pelo menos uma cidade em PA, AP ou TO.',$('citySearch'));return}
 const fleet=vehicles();if(Object.values(fleet).some(v=>!Number.isInteger(v)||v<0||v>999)||!Object.values(fleet).some(v=>v>0)){fail('Informe pelo menos um veículo disponível, com quantidade válida.',$('vhr'));return}
 if(!cofId||!cofAccess||!$('cofConfirm').checked){fail('Leia o COF da J&T e confirme a ciência do documento.',$('cofRefresh'));return;}
 const data=new FormData(form);data.delete('uf');data.set('cof_ciencia','sim');data.set('cof_documento_id',cofId);data.set('cidades',JSON.stringify([...selectCities.values()]));data.set('veiculos',JSON.stringify(fleet));data.set('consentimento',$('consent').checked?'sim':'nao');data.set('site','');
 submitting=true;syncSubmit();$('submitBtn').textContent='Enviando cadastro...';
 try{const r=await fetch('/api/candidaturas',{method:'POST',body:data});const result=await r.json().catch(()=>null);if(!r.ok||!result?.protocolo){const detail=result?.detail;throw Error(typeof detail==='string'?detail:Array.isArray(detail)?detail.map(x=>x.msg).join('; '):'Não foi possível confirmar a gravação do cadastro (HTTP '+r.status+'). Tente novamente.');}$('protocol').textContent=result.protocolo;form.hidden=true;$('successPanel').hidden=false;$('successPanel').scrollIntoView({behavior:'smooth'});
 }catch(e){fail(e.message||'Erro de conexão. Tente novamente.');refreshCof()}finally{submitting=false;syncSubmit();$('submitBtn').innerHTML='Enviar cadastro <span>→</span>'}
});
$('newForm').addEventListener('click',()=>{form.reset();selectCities.clear();$('citySearch').textContent='';$('successPanel').hidden=true;form.hidden=false;$('cofConfirm').checked=false;syncSubmit();refreshCof();onStatesChange();window.scrollTo({top:0,behavior:'smooth'})});
