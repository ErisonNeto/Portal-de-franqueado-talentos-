const $=id=>document.getElementById(id);let offset=0;const LIMIT=50;
const capital={'ate_50':'Até R$ 50 mil','50_100':'R$ 50–100 mil','100_200':'R$ 100–200 mil','200_500':'R$ 200–500 mil','acima_500':'Acima de R$ 500 mil'};
const statuses={'novo':'Novo','em_analise':'Em análise','contatado':'Contatado','aprovado':'Aprovado','nao_aprovado':'Não aprovado'};
function cell(content){const td=document.createElement('td');if(content instanceof Node)td.append(content);else td.textContent=String(content??'');return td}
function text(tag,value){const e=document.createElement(tag);e.textContent=value;return e}
async function load(){
 $('adminMessage').textContent='Consultando cadastros...';$('adminMessage').className='hint';
 const params=new URLSearchParams({limit:LIMIT,offset,uf:$('uf').value,status:$('status').value,busca:$('search').value.trim()});
 try{
 const r=await fetch('/api/admin/candidaturas?'+params);
 if(!r.ok)throw Error('Não foi possível consultar os cadastros. Confira a conexão e suas permissões.');
 const data=await r.json();
 $('total').textContent=data.total;$('shown').textContent=data.registros.length;
 $('pagination').textContent=data.total?(offset+1)+'–'+(offset+data.registros.length)+' de '+data.total:'Nenhum cadastro';
 $('prev').disabled=offset===0;$('next').disabled=offset+LIMIT>=data.total;
 $('rows').replaceChildren();
 if(!data.registros.length){const tr=document.createElement('tr');const td=cell('Nenhum cadastro encontrado para estes filtros.');td.colSpan=6;tr.append(td);$('rows').append(tr)}
 for(const c of data.registros){
  const tr=document.createElement('tr');
  const who=document.createElement('div');
  who.append(text('strong',c.nome),text('small',c.email),text('small',c.telefone));
  if(c.empresa)who.append(text('small',c.empresa));
  who.append(text('small',new Date(c.criado_em).toLocaleString('pt-BR')));tr.append(cell(who));
  const city=document.createElement('div');city.append(text('strong',c.cidades.map(x=>x.nome+'/'+x.uf).join(', ')));tr.append(cell(city));
  tr.append(cell(capital[c.capital]||c.capital));
  tr.append(cell('HR '+(c.veiculos.HR||0)+' · 3/4 '+(c.veiculos['3/4']||0)+' · Fiorino '+(c.veiculos.FIORINO||0)));
  const info=document.createElement('div');if(c.cof_ciencia_em){info.append(text('strong','Ciência registrada'),text('small','Versão '+c.cof_versao),text('small',c.cof_paginas_lidas!=null?c.cof_paginas_lidas+'/'+c.cof_total_paginas+' páginas disponibilizadas · fim alcançado':'Registro anterior ao leitor integral'),text('small',new Date(c.cof_ciencia_em).toLocaleString('pt-BR',{timeZone:'America/Belem'})));}else if(c.kof_nome){const link=document.createElement('a');link.href='/api/admin/candidaturas/'+encodeURIComponent(c.id)+'/cof';link.textContent='Anexo legado ↓';info.append(text('small','Sem registro de ciência'),link)}else{info.append(text('small','Sem registro de ciência'))}tr.append(cell(info));
  const select=document.createElement('select');select.setAttribute('aria-label','Alterar etapa de '+c.nome);
  for(const [v,l] of Object.entries(statuses)){const op=document.createElement('option');op.value=v;op.textContent=l;op.selected=v===c.status;select.append(op)}
  select.addEventListener('change',async()=>{select.disabled=true;try{const r=await fetch('/api/admin/candidaturas/'+c.id+'/status',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:select.value})});if(!r.ok)throw Error('Falha ao alterar status.');$('adminMessage').textContent='Etapa atualizada.';}catch(e){$('adminMessage').textContent=e.message;select.value=c.status}finally{select.disabled=false}});
  tr.append(cell(select));$('rows').append(tr);
 }
 $('adminMessage').textContent='';
 }catch(e){$('adminMessage').textContent=e.message;$('adminMessage').className='hint error';$('rows').replaceChildren();const tr=document.createElement('tr');const td=cell('Erro de conexão com o servidor.');td.colSpan=6;tr.append(td);$('rows').append(tr)}
}
$('filterBtn').onclick=()=>{offset=0;load()};
$('search').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();offset=0;load()}});
$('prev').onclick=()=>{offset=Math.max(0,offset-LIMIT);load()};
$('next').onclick=()=>{offset+=LIMIT;load()};
load();

$('exportExcel').addEventListener('click',function(){
 const p=new URLSearchParams({uf:$('uf').value,status:$('status').value,busca:$('search').value.trim()});
 this.href='/api/admin/exportar.xlsx?'+p.toString();
});

async function loadCofAdmin(){
 try{const r=await fetch('/api/cof/status',{cache:'no-store'});if(!r.ok)throw Error('Não foi possível consultar o COF.');const d=await r.json();$('cofAdminStatus').textContent=d.disponivel?'Versão vigente: '+d.versao+' • '+d.nome:'Nenhum COF publicado. Os novos cadastros estão bloqueados.';}catch(e){$('cofAdminStatus').textContent=e.message;}
}
$('cofAdminForm').addEventListener('submit',async e=>{
 e.preventDefault();const f=e.currentTarget;const d=new FormData(f);const button=$('cofPublish');const msg=$('cofAdminMessage');button.disabled=true;msg.textContent='Publicando documento...';
 try{const r=await fetch('/api/admin/cof',{method:'POST',body:d});const out=await r.json();if(!r.ok)throw Error(typeof out.detail==='string'?out.detail:'Não foi possível publicar o COF.');msg.textContent='COF versão '+out.versao+' publicado. SHA-256: '+out.sha256;f.reset();await loadCofAdmin();}
 catch(err){msg.textContent=err.message;}finally{button.disabled=false;}
});
loadCofAdmin();
