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
async function onStatesChange(){
 const states=ufs(); $('cityPicker').hidden=!states.length;
 $('cityHint').textContent=states.length?'Carregando cidades do IBGE...':'Selecione um estado para começar.';
 for(const [id,c] of selectCities){if(!states.includes(c.uf))selectCities.delete(id)}
 if(states.length){
  const results=await Promise.allSettled(states.map(loadCities));
  const failures=results.filter(x=>x.status==='rejected');
  $('cityHint').textContent=failures.length?'Algumas cidades não foram carregadas. Altere o estado para tentar novamente.':'Use a busca para encontrar e selecionar seus municípios.';
 }
 render();
}
function render(){
 const states=ufs();const q=$('citySearch').value.trim().toLocaleLowerCase('pt-BR');
 const all=states.flatMap(uf=>municipalityCache[uf]||[]);
 const filtered=all.filter(c=>c.nome.toLocaleLowerCase('pt-BR').includes(q));
 const shown=filtered.slice(0,85);
 $('cityResults').replaceChildren();
 if(!shown.length){const p=document.createElement('p');p.className='hint';p.textContent=all.length?'Nenhuma cidade encontrada.':'Aguardando seleção de estados.';$('cityResults').append(p)}
 for(const c of shown){
   const label=document.createElement('label');label.className='city-option';
   const input=document.createElement('input');input.type='checkbox';input.checked=selectCities.has(String(c.id));
   input.addEventListener('change',()=>{if(input.checked){if(selectCities.size>=120){input.checked=false;$('cityHint').textContent='Limite de 120 cidades por cadastro.';return}selectCities.set(String(c.id),c)}else{selectCities.delete(String(c.id))}render()});
   const name=document.createElement('span');name.textContent=c.nome;
   const small=document.createElement('small');small.textContent=c.uf;
   label.append(input,name,small);$('cityResults').append(label);
 }
 if(filtered.length>shown.length){const p=document.createElement('p');p.className='hint';p.textContent='Exibindo os primeiros 85 resultados. Digite parte do nome para refinar.';$('cityResults').append(p)}
 $('cityCount').textContent=selectCities.size+' selecionada'+(selectCities.size===1?'':'s');
 $('selectedWrap').hidden=!selectCities.size; $('selectedCities').replaceChildren();
 for(const c of selectCities.values()){
  const chip=document.createElement('span');chip.className='city-chip';
  const txt=document.createElement('span');txt.textContent=c.nome+' / '+c.uf;
  const btn=document.createElement('button');btn.type='button';btn.textContent='×';btn.setAttribute('aria-label','Remover '+c.nome);
  btn.onclick=()=>{selectCities.delete(String(c.id));render()};chip.append(txt,btn);$('selectedCities').append(chip);
 }
 updateProgress();
}
function vehicles(){return {'HR':Number($('vhr').value),'3/4':Number($('v34').value),'FIORINO':Number($('vfi').value)}}
function updateProgress(){const f=new FormData(form);let n=0; if(f.get('nome')&&f.get('email')&&f.get('telefone'))n++;if(selectCities.size)n++;if(f.get('capital')&&Object.values(vehicles()).some(v=>v>0))n++;if($('kof').files.length&&$('consent').checked)n++;$('progress').style.width=(n*25)+'%'}
for(const el of document.querySelectorAll('input[name="uf"]'))el.addEventListener('change',onStatesChange);
$('citySearch').addEventListener('input',render);
$('kof').addEventListener('change',()=>{$('fileLabel').textContent=$('kof').files[0]?.name||'Clique para selecionar seu KOF';updateProgress()});
form.addEventListener('input',updateProgress);form.addEventListener('change',updateProgress);
form.addEventListener('submit',async ev=>{
 ev.preventDefault();const msg=$('message');msg.textContent='';
 if(!form.checkValidity()){msg.textContent='Preencha os campos obrigatórios e confira o e-mail informado.';form.reportValidity();return}
 if(!selectCities.size){msg.textContent='Selecione pelo menos uma cidade de atuação.';return}
 const fleet=vehicles();if(Object.values(fleet).some(v=>!Number.isInteger(v)||v<0||v>999)||!Object.values(fleet).some(v=>v>0)){msg.textContent='Informe pelo menos um veículo disponível, com quantidade válida.';return}
 const file=$('kof').files[0];if(!file||file.size>8*1024*1024||!['pdf','docx','xlsx'].includes(file.name.split('.').pop().toLowerCase())){msg.textContent='O KOF deve ser PDF, DOCX ou XLSX com até 8 MB.';return}
 const data=new FormData(form);data.set('cidades',JSON.stringify([...selectCities.values()]));data.set('veiculos',JSON.stringify(fleet));data.set('consentimento',$('consent').checked?'sim':'nao');data.set('site','');
 $('submitBtn').disabled=true;$('submitBtn').textContent='Enviando cadastro...';
 try{const r=await fetch('/api/candidaturas',{method:'POST',body:data});const result=await r.json();if(!r.ok)throw Error(typeof result.detail==='string'?result.detail:'Não foi possível enviar o cadastro.');$('protocol').textContent=result.protocolo;form.hidden=true;$('successPanel').hidden=false;$('successPanel').scrollIntoView({behavior:'smooth'});
 }catch(e){msg.textContent=e.message||'Erro de conexão. Tente novamente.'}finally{$('submitBtn').disabled=false;$('submitBtn').innerHTML='Enviar cadastro <span>→</span>'}
});
$('newForm').addEventListener('click',()=>{form.reset();selectCities.clear();$('citySearch').value='';$('successPanel').hidden=true;form.hidden=false;$('fileLabel').textContent='Clique para selecionar seu KOF';onStatesChange();window.scrollTo({top:0,behavior:'smooth'})});
