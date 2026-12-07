# Portal de Talentos — Franqueados J&T Express

Portal para cadastramento de interessados em atuar como franqueados nas cidades do Pará (PA), Amapá (AP) e Tocantins (TO).

O projeto mantém a identidade dos dashboards regionais J&T: vermelho #d71920, fundo cinza-claro, cards brancos arredondados e interface responsiva.

## Funcionalidades previstas
- Cadastro de contato, cidades/estados de atuação, faixa de capital de giro e frota (HR, 3/4 e Fiorino).
- Consulta obrigatória do COF oficial versionado no GitHub, download em PDF e registro de ciência.
- Área administrativa protegida para pesquisar candidaturas, alterar status e exportar Excel (.xlsx) e CSV.
- FastAPI + PostgreSQL Render (schema isolado `portal_talentos`).

## Executar
```sh
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000
```

Variáveis de ambiente: `DATABASE_URL`, `ADMIN_USER`, `ADMIN_PASSWORD`. Não grave senhas no GitHub.

**Banco temporário:** o banco Render `jt-central-reunioes-test` expira em **31/12/2026**. Faça backup e migre antes dessa data.

## Render
Runtime Python; build `pip install -r requirements.txt`; start `uvicorn main:app --host 0.0.0.0 --port $PORT`. O serviço exige `DATABASE_URL` para receber cadastros; sem ela, retorna 503 e não finge persistência.

Anexos são armazenados no próprio PostgreSQL (bytea) e podem afetar a cota de espaço. Não use o disco efêmero do Render. Para produção, adicione antimalware, autenticação corporativa, retenção LGPD e proteção anti-spam distribuída.

### Exportação administrativa
O botão **Exportar Excel** usa os filtros de estado, etapa e busca. O arquivo contém todos os cadastros correspondentes, com abas `Cadastros` e `Cidades de atuação`. Versão, hash, horário de acesso e ciência constam no Excel. Anexos legados ficam preservados. O formulário público não possui exportação, e todos os endpoints administrativos exigem autenticação. O endpoint `/health` valida a conexão real ao PostgreSQL.

### Regra de abrangência
Cada cadastro permite múltiplos municípios de PA, AP e TO. O formulário exibe um estado por vez, preservando as seleções anteriores ao trocar de estado. A API valida cada município em sua respectiva UF, e todos são gravados em um único cadastro e exportados no Excel. O protocolo só é emitido após o commit no PostgreSQL.

A nomenclatura pública é COF (Circular de Oferta de Franquia). Os campos internos legados `kof_*` permanecem para preservar a compatibilidade com os anexos já armazenados, sem migração destrutiva.

## COF oficial
O PDF oficial 1.0 deve ser adicionado à raiz do GitHub como `COF-1.0.pdf` (também aceita o nome original). Na inicialização o portal verifica o SHA-256 e as 32 páginas, registra apenas metadados no PostgreSQL e serve o PDF a partir do arquivo do deploy. Cadastros, sessões de leitura e confirmações continuam no PostgreSQL. Documentos históricos não são apagados. Este repositório é público; publique apenas documentos aprovados para divulgação. Novos cadastros não exigem upload e são bloqueados até o acesso ao documento vigente e declaração de ciência. A declaração é autodeclarada, não prova leitura integral nem assinatura de contrato.

### Leitura integral do COF
O leitor apresenta todas as páginas em rolagem contínua, sem cronômetro e sem avanço manual. Ao chegar ao fim com todas as páginas carregadas, o portal registra a conclusão e libera a declaração de ciência. O servidor valida a versão, a sessão e a disponibilização de todas as páginas. Cada cadastro consome uma sessão concluída uma única vez. Baixar o PDF não libera o envio. A rolagem é aferida pelo navegador e não comprova leitura efetiva.
