"""J&T Express | Portal de Talentos para Franqueados."""
from __future__ import annotations

import csv
import hashlib
import hmac
import io
import json
import logging
import os
import re
import time
import uuid
import zipfile
from collections import defaultdict, deque
from functools import lru_cache
from pathlib import Path
from threading import Lock
from urllib.request import Request as URLRequest, urlopen

import psycopg
from psycopg.types.json import Jsonb
from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.security import HTTPBasic, HTTPBasicCredentials
from pydantic import BaseModel

ROOT = Path(__file__).resolve().parent
COF_REPO_VERSION = "1.0"
COF_REPO_SHA256 = "341456faa6c3de287c09efbe8c5b4450556a586a222475b07d92f6ecf080583a"
COF_REPO_NAMES = ("COF-1.0.pdf", "COF (Circular de Oferta de Franquia)_COF - 1.0.pdf")
DB_URL = os.getenv("DATABASE_URL", "").strip()
ADMIN_USER = os.getenv("ADMIN_USER", "").strip()
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "").strip()
MAX_FILE_BYTES = 8 * 1024 * 1024
CAPITAL = {"ate_50", "50_100", "100_200", "200_500", "acima_500"}
UF_VALIDAS = {"PA": "15", "AP": "16", "TO": "17"}
VEHICLES = {"HR", "3/4", "FIORINO"}
STATUS = {"novo", "em_analise", "contatado", "aprovado", "nao_aprovado"}
security = HTTPBasic(auto_error=False)
app = FastAPI(title="Portal de Talentos de Franqueados | J&T", docs_url=None, redoc_url=None)
logger = logging.getLogger('uvicorn.error')
rate = defaultdict(deque)
_schema_lock = Lock()
_schema_ready = False


@app.middleware("http")
async def security_headers(request: Request, call_next):
    if request.method == "POST":
        length = request.headers.get("content-length")
        if length and length.isdigit() and int(length) > MAX_FILE_BYTES + 500_000:
            return JSONResponse({"detail": "Solicitação acima do tamanho permitido."}, status_code=413)
        origin = request.headers.get("origin")
        if origin:
            from urllib.parse import urlsplit
            try:
                if urlsplit(origin).netloc.lower() != request.headers.get("host", "").lower():
                    return JSONResponse({"detail": "Origem não permitida."}, status_code=403)
            except ValueError:
                return JSONResponse({"detail": "Origem inválida."}, status_code=403)
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Cache-Control"] = "no-store"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; "
        "connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
    )
    return response


def conn():
    if not DB_URL:
        raise HTTPException(status_code=503, detail="Banco de dados não configurado no Render.")
    try:
        return psycopg.connect(DB_URL, connect_timeout=8)
    except psycopg.Error as exc:
        raise HTTPException(status_code=503, detail="Banco de dados indisponível temporariamente.") from exc


def ensure_schema(db):
    global _schema_ready
    if _schema_ready:
        return
    with _schema_lock:
        if _schema_ready:
            return
        _create_schema(db)
        register_repo_cof(db)
        db.commit()
        _schema_ready = True


def _create_schema(db):
    with db.cursor() as cur:
        cur.execute("CREATE SCHEMA IF NOT EXISTS portal_talentos")
        cur.execute("""CREATE TABLE IF NOT EXISTS portal_talentos.candidatos (
            id UUID PRIMARY KEY,
            criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            nome VARCHAR(160) NOT NULL,
            email VARCHAR(200) NOT NULL,
            telefone VARCHAR(30) NOT NULL,
            empresa VARCHAR(160),
            cidades JSONB NOT NULL,
            capital_faixa VARCHAR(25) NOT NULL,
            veiculos JSONB NOT NULL,
            observacoes TEXT,
            consentimento_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            status VARCHAR(20) NOT NULL DEFAULT 'novo',
            kof_nome VARCHAR(200) NOT NULL,
            kof_mime VARCHAR(100) NOT NULL,
            kof_sha256 CHAR(64) NOT NULL,
            kof_conteudo BYTEA NOT NULL
        )""")
        cur.execute("CREATE INDEX IF NOT EXISTS idx_talentos_criado ON portal_talentos.candidatos(criado_em DESC)")
        cur.execute("CREATE INDEX IF NOT EXISTS idx_talentos_status ON portal_talentos.candidatos(status)")
        cur.execute("""CREATE TABLE IF NOT EXISTS portal_talentos.cof_documentos (
            id UUID PRIMARY KEY, versao VARCHAR(60) NOT NULL, nome VARCHAR(200) NOT NULL,
            sha256 CHAR(64) NOT NULL, conteudo BYTEA NOT NULL,
            publicado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(), ativo BOOLEAN NOT NULL DEFAULT FALSE
        )""")
        cur.execute("ALTER TABLE portal_talentos.cof_documentos ADD COLUMN IF NOT EXISTS arquivo_repo VARCHAR(200)")
        cur.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_cof_ativo ON portal_talentos.cof_documentos(ativo) WHERE ativo")
        cur.execute("""ALTER TABLE portal_talentos.candidatos
            ALTER COLUMN kof_nome DROP NOT NULL,
            ALTER COLUMN kof_mime DROP NOT NULL,
            ALTER COLUMN kof_sha256 DROP NOT NULL,
            ALTER COLUMN kof_conteudo DROP NOT NULL,
            ADD COLUMN IF NOT EXISTS cof_documento_id UUID REFERENCES portal_talentos.cof_documentos(id),
            ADD COLUMN IF NOT EXISTS cof_versao VARCHAR(60),
            ADD COLUMN IF NOT EXISTS cof_sha256 CHAR(64),
            ADD COLUMN IF NOT EXISTS cof_acessado_em TIMESTAMPTZ,
            ADD COLUMN IF NOT EXISTS cof_ciencia_em TIMESTAMPTZ,
            ADD COLUMN IF NOT EXISTS cof_paginas_lidas INTEGER,
            ADD COLUMN IF NOT EXISTS cof_total_paginas INTEGER,
            ADD COLUMN IF NOT EXISTS cof_leitura_concluida_em TIMESTAMPTZ""")
        cur.execute("""CREATE TABLE IF NOT EXISTS portal_talentos.cof_leituras (
            id UUID PRIMARY KEY,
            documento_id UUID NOT NULL REFERENCES portal_talentos.cof_documentos(id),
            total_paginas INTEGER NOT NULL CHECK (total_paginas > 0),
            paginas_lidas INTEGER NOT NULL DEFAULT 0 CHECK (paginas_lidas >= 0 AND paginas_lidas <= total_paginas),
            iniciada_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            pagina_aberta_em TIMESTAMPTZ,
            concluida_em TIMESTAMPTZ,
            utilizada_em TIMESTAMPTZ
        )""")
        cur.execute("""ALTER TABLE portal_talentos.cof_leituras
            ADD COLUMN IF NOT EXISTS paginas_disponibilizadas INTEGER[] NOT NULL DEFAULT '{}'""")


@lru_cache(maxsize=1)
def repository_cof():
    for name in COF_REPO_NAMES:
        path = ROOT / name
        if not path.is_file():
            continue
        data = path.read_bytes()
        if hashlib.sha256(data).hexdigest() == COF_REPO_SHA256 and data.startswith(b"%PDF-"):
            return name, data
    return None


def register_repo_cof(db):
    source = repository_cof()
    with db.cursor() as cur:
        cur.execute("SELECT pg_advisory_xact_lock(60271207)")
        if source is None:
            # Keep any previously published legacy PDF active until the repository file arrives.
            cur.execute("UPDATE portal_talentos.cof_documentos SET ativo=FALSE WHERE ativo AND arquivo_repo IS NOT NULL")
            logger.warning("COF oficial ausente no repositorio ou SHA-256 divergente.")
            return
        name, data = source
        if pdf_count(data) != 32:
            raise RuntimeError("COF 1.0: numero de paginas inesperado")
        doc_id = uuid.uuid5(uuid.NAMESPACE_URL, "jt-cof:" + COF_REPO_SHA256)
        cur.execute("UPDATE portal_talentos.cof_documentos SET ativo=FALSE WHERE ativo AND id<>%s", (doc_id,))
        cur.execute("""INSERT INTO portal_talentos.cof_documentos
                       (id,versao,nome,sha256,conteudo,arquivo_repo,ativo)
                       VALUES (%s,%s,%s,%s,%s,%s,TRUE)
                       ON CONFLICT (id) DO UPDATE SET ativo=TRUE,arquivo_repo=EXCLUDED.arquivo_repo""",
                    (doc_id, COF_REPO_VERSION, name, COF_REPO_SHA256, b"", name))


def document_bytes(row):
    content, filename, digest = row
    if filename is None:
        return bytes(content)
    source = repository_cof()
    if source is None or digest != COF_REPO_SHA256:
        raise HTTPException(503, "Arquivo oficial do COF indisponível.")
    return source[1]


def admin(credentials: HTTPBasicCredentials | None = Depends(security)):
    if not ADMIN_USER or not ADMIN_PASSWORD:
        raise HTTPException(status_code=503, detail="Acesso administrativo não configurado.")
    if not credentials or not (
        hmac.compare_digest(credentials.username.encode(), ADMIN_USER.encode())
        and hmac.compare_digest(credentials.password.encode(), ADMIN_PASSWORD.encode())
    ):
        raise HTTPException(401, "Autenticação necessária",
                            headers={"WWW-Authenticate": 'Basic realm="Administracao J&T"'})
    return True


def check_file(name: str, data: bytes) -> str:
    extension = Path(name).suffix.lower()
    if not data or len(data) > MAX_FILE_BYTES or extension not in {".pdf", ".docx", ".xlsx"}:
        raise HTTPException(422, "COF obrigatório: PDF, DOCX ou XLSX de até 8 MB.")
    if extension == ".pdf":
        if not data.startswith(b"%PDF-"):
            raise HTTPException(422, "O conteúdo não corresponde a um PDF válido.")
        return "application/pdf"
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            expected = "word/document.xml" if extension == ".docx" else "xl/workbook.xml"
            names = archive.namelist()
            if expected not in names or any("vbaProject.bin" in x for x in names):
                raise ValueError("Estrutura inválida")
            if len(names) > 1200 or sum(info.file_size for info in archive.infolist()) > 40 * 1024 * 1024:
                raise ValueError("Arquivo expandido excessivo")
    except (ValueError, zipfile.BadZipFile, OSError) as exc:
        raise HTTPException(422, "O arquivo COF não é um DOCX/XLSX válido.") from exc
    return ("application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            if extension == ".docx" else "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")


def check_cities(raw: str):
    try:
        selected = json.loads(raw)
    except (ValueError, TypeError):
        raise HTTPException(422, "Selecione pelo menos uma cidade válida.")
    if not isinstance(selected, list) or not (1 <= len(selected) <= 400):
        raise HTTPException(422, "Selecione pelo menos uma cidade em PA, AP ou TO.")
    unique = set()
    result = []
    for c in selected:
        if not isinstance(c, dict):
            raise HTTPException(422, "Cidade inválida.")
        uf, cod, name = c.get("uf"), str(c.get("id", "")), c.get("nome")
        if (not isinstance(uf, str) or uf not in UF_VALIDAS or not re.fullmatch(r"\d{7}", cod)
                or not cod.startswith(UF_VALIDAS[uf]) or not isinstance(name, str)
                or not (2 <= len(name.strip()) <= 90)):
            raise HTTPException(422, "Município inválido para o estado informado.")
        if cod not in unique:
            unique.add(cod)
            result.append({"uf": uf, "id": cod, "nome": name.strip()})
    try:
        official = {
            uf: {city["id"]: city for city in ibge_municipios(uf)}
            for uf in {city["uf"] for city in result}
        }
    except (OSError, ValueError, KeyError) as exc:
        raise HTTPException(503, "Não foi possível validar os municípios agora. Tente novamente.") from exc
    if any(c["id"] not in official[c["uf"]] for c in result):
        raise HTTPException(422, "Selecione municípios válidos de PA, AP ou TO.")
    return [official[c["uf"]][c["id"]] for c in result]


def check_vehicles(raw: str):
    try:
        v = json.loads(raw)
    except (ValueError, TypeError):
        raise HTTPException(422, "Informe os veículos disponíveis.")
    if not isinstance(v, dict) or set(v) != VEHICLES:
        raise HTTPException(422, "Tipos de veículo inválidos.")
    if any(type(v[t]) is not int or not (0 <= v[t] <= 999) for t in VEHICLES) or not any(v.values()):
        raise HTTPException(422, "Informe ao menos um veículo e quantidades válidas.")
    return v


@app.get("/")
def index():
    return FileResponse(ROOT / "static" / "index.html", media_type="text/html")


@app.get("/static/{asset}")
def assets(asset: str):
    if asset not in {"portal.css", "portal.js", "admin.js"}:
        raise HTTPException(404)
    return FileResponse(ROOT / "static" / asset)


@app.get("/health")
def health():
    with conn() as db:
        ensure_schema(db)
        with db.cursor() as cur:
            cur.execute("SELECT 1")
            cur.fetchone()
    return {"status": "online", "banco_configurado": True, "banco_conectado": True}


@lru_cache(maxsize=3)
def ibge_municipios(uf: str):
    url = "https://servicodados.ibge.gov.br/api/v1/localidades/estados/" + UF_VALIDAS[uf] + "/municipios"
    with urlopen(URLRequest(url, headers={"User-Agent": "JT-Portal-Talentos/1.0", "Accept": "application/json"}), timeout=9) as r:
        items = json.loads(r.read(2_000_000))
    return sorted([{"id": str(item["id"]), "nome": item["nome"], "uf": uf} for item in items],
                  key=lambda x: x["nome"])


@app.get("/api/municipios/{uf}")
def municipalities(uf: str):
    if uf not in UF_VALIDAS:
        raise HTTPException(404)
    try:
        return ibge_municipios(uf)
    except (OSError, ValueError, KeyError) as exc:
        raise HTTPException(503, "Não foi possível consultar o IBGE agora. Tente novamente.") from exc



_pdf_lock = Lock()


def pdf_count(data):
    import pypdfium2 as pdfium
    with _pdf_lock:
        doc = pdfium.PdfDocument(data)
        try:
            return len(doc)
        finally:
            doc.close()


def pdf_image(data, number):
    import pypdfium2 as pdfium
    with _pdf_lock:
        doc = pdfium.PdfDocument(data)
        try:
            page = doc[number - 1]
            try:
                bitmap = page.render(scale=2.0)
                try:
                    output = io.BytesIO()
                    bitmap.to_pil().convert("RGB").save(output, format="JPEG", quality=90)
                    return output.getvalue()
                finally:
                    bitmap.close()
            finally:
                page.close()
        finally:
            doc.close()


class CofStart(BaseModel):
    documento_id: uuid.UUID
    leitura_id: uuid.UUID | None = None


class CofPage(BaseModel):
    documento_id: uuid.UUID
    leitura_id: uuid.UUID
    pagina: int


def require_active(cur, document_id):
    cur.execute("SELECT id FROM portal_talentos.cof_documentos WHERE ativo FOR SHARE")
    row = cur.fetchone()
    if not row or row[0] != document_id:
        raise HTTPException(409, "O COF foi atualizado. Inicie a leitura da versão vigente.")


def read_session(cur, document_id, reading_id):
    cur.execute("""SELECT total_paginas, paginas_lidas, iniciada_em, pagina_aberta_em, concluida_em
                   FROM portal_talentos.cof_leituras
                   WHERE id=%s AND documento_id=%s AND utilizada_em IS NULL
                   AND iniciada_em > NOW() - INTERVAL '7 days' FOR UPDATE""",
                (reading_id, document_id))
    return cur.fetchone()


def read_payload(rid, row):
    return {"leitura_id": str(rid), "total_paginas": row[0], "paginas_lidas": row[1],
            "concluida": row[0] == row[1] and row[4] is not None}


@app.post("/api/cof/leitura/iniciar")
def cof_start(payload: CofStart):
    with conn() as db:
        ensure_schema(db)
        with db.cursor() as cur:
            require_active(cur, payload.documento_id)
            if payload.leitura_id:
                row = read_session(cur, payload.documento_id, payload.leitura_id)
                if row:
                    return read_payload(payload.leitura_id, row)
            cur.execute("SELECT conteudo, arquivo_repo, sha256 FROM portal_talentos.cof_documentos WHERE id=%s", (payload.documento_id,))
            try:
                total = pdf_count(document_bytes(cur.fetchone()))
                if not 1 <= total <= 300:
                    raise ValueError("invalid page count")
            except Exception as exc:
                raise HTTPException(503, "Não foi possível abrir o COF.") from exc
            rid = uuid.uuid4()
            cur.execute("""INSERT INTO portal_talentos.cof_leituras (id, documento_id, total_paginas)
                           VALUES (%s,%s,%s)
                           RETURNING total_paginas,paginas_lidas,iniciada_em,pagina_aberta_em,concluida_em""",
                        (rid, payload.documento_id, total))
            row = cur.fetchone()
        db.commit()
    return read_payload(rid, row)


@app.post("/api/cof/leitura/pagina")
def cof_page(payload: CofPage):
    with conn() as db:
        ensure_schema(db)
        with db.cursor() as cur:
            require_active(cur, payload.documento_id)
            row = read_session(cur, payload.documento_id, payload.leitura_id)
            if not row or not 1 <= payload.pagina <= row[0]:
                raise HTTPException(409, "Sessão inválida ou página fora do documento.")
            cur.execute("SELECT conteudo, arquivo_repo, sha256 FROM portal_talentos.cof_documentos WHERE id=%s", (payload.documento_id,))
            try:
                image = pdf_image(document_bytes(cur.fetchone()), payload.pagina)
            except Exception as exc:
                raise HTTPException(503, "Não foi possível carregar a página.") from exc
            cur.execute("""UPDATE portal_talentos.cof_leituras
                           SET paginas_disponibilizadas=CASE WHEN %s=ANY(paginas_disponibilizadas)
                               THEN paginas_disponibilizadas ELSE array_append(paginas_disponibilizadas,%s) END,
                               pagina_aberta_em=COALESCE(pagina_aberta_em,clock_timestamp()) WHERE id=%s""",
                        (payload.pagina,payload.pagina,payload.leitura_id))
        db.commit()
    return Response(image, media_type="image/jpeg")


@app.post("/api/cof/leitura/concluir")
def cof_finish(payload: CofPage):
    with conn() as db:
        ensure_schema(db)
        with db.cursor() as cur:
            require_active(cur, payload.documento_id)
            row = read_session(cur, payload.documento_id, payload.leitura_id)
            if not row or payload.pagina != row[0]:
                raise HTTPException(409, "Sessão inválida ou documento não concluído.")
            if row[4] is not None and row[1] == row[0]:
                return read_payload(payload.leitura_id, row)
            cur.execute("""SELECT paginas_disponibilizadas FROM portal_talentos.cof_leituras
                           WHERE id=%s""", (payload.leitura_id,))
            provided = cur.fetchone()[0]
            if set(provided) != set(range(1, row[0]+1)):
                raise HTTPException(422, "Aguarde todas as páginas do COF carregarem e role até o final.")
            cur.execute("""UPDATE portal_talentos.cof_leituras SET paginas_lidas=total_paginas,
                           concluida_em=clock_timestamp() WHERE id=%s
                           RETURNING total_paginas,paginas_lidas,iniciada_em,pagina_aberta_em,concluida_em""",
                        (payload.leitura_id,))
            row = cur.fetchone()
        db.commit()
    return read_payload(payload.leitura_id, row)


@app.get("/api/cof/status")
def cof_status(request: Request):
    with conn() as db:
        ensure_schema(db)
        with db.cursor() as cur:
            cur.execute("SELECT id, versao, nome, sha256, arquivo_repo FROM portal_talentos.cof_documentos WHERE ativo")
            row = cur.fetchone()
    if not row:
        return {"disponivel": False, "consultado": False}
    return {"disponivel": True, "id": str(row[0]), "versao": row[1], "nome": row[2],
            "sha256": row[3], "origem": "GitHub" if row[4] else "PostgreSQL (legado)"}


@app.get("/api/cof/documento")
def cof_document(request: Request, baixar: bool = False, versao_id: uuid.UUID | None = None):
    with conn() as db:
        ensure_schema(db)
        with db.cursor() as cur:
            cur.execute("SELECT id, conteudo, arquivo_repo, sha256 FROM portal_talentos.cof_documentos WHERE ativo")
            row = cur.fetchone()
    if not row:
        raise HTTPException(503, "O COF ainda não foi disponibilizado pela J&T.")
    if versao_id is not None and row[0] != versao_id:
        raise HTTPException(409, "O COF foi atualizado. Consulte a nova versão.")
    return Response(document_bytes(row[1:]), media_type="application/pdf",
                    headers={"Content-Disposition": ("attachment" if baixar else "inline") + '; filename="COF-JT-Express.pdf"'})


@app.post("/api/candidaturas", status_code=201)
def save(request: Request, nome: str = Form(...), email: str = Form(...),
               telefone: str = Form(...), empresa: str = Form(""), cidades: str = Form(...),
               capital: str = Form(...), veiculos: str = Form(...),
               observacoes: str = Form(""), consentimento: str = Form(...),
               site: str = Form(""), cof_ciencia: str = Form(""),
               cof_documento_id: str = Form(""), cof_leitura_id: uuid.UUID | None = Form(None)):
    if site.strip():
        raise HTTPException(422, "Cadastro inválido.")
    now = time.monotonic()
    ip = request.client.host if request.client else "unknown"
    window = rate[ip]
    while window and now - window[0] > 3600:
        window.popleft()
    if len(window) >= 8:
        raise HTTPException(429, "Limite temporário de cadastros atingido. Tente mais tarde.")
    nome, email, telefone, empresa, observacoes = (
        s.strip() for s in (nome, email, telefone, empresa, observacoes))
    if (not (3 <= len(nome) <= 160)
            or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email) or len(email) > 200):
        raise HTTPException(422, "Preencha nome e e-mail válidos.")
    if not (10 <= len(re.sub(r"\D", "", telefone)) <= 13) or len(telefone) > 30:
        raise HTTPException(422, "Informe um telefone válido com DDD.")
    if len(empresa) > 160 or len(observacoes) > 2000:
        raise HTTPException(422, "Texto acima do limite permitido.")
    if capital not in CAPITAL or consentimento != "sim":
        raise HTTPException(422, "Selecione a faixa de capital de giro e aceite o tratamento dos dados.")
    municipios = check_cities(cidades)
    frota = check_vehicles(veiculos)
    if cof_ciencia != "sim" or not cof_documento_id or cof_leitura_id is None:
        raise HTTPException(422, "Consulte o COF da J&T e confirme a leitura antes de concluir.")
    identifier = uuid.uuid4()
    try:
        with conn() as db:
            ensure_schema(db)
            with db.cursor() as cur:
                cur.execute("SELECT id, versao, sha256 FROM portal_talentos.cof_documentos WHERE ativo FOR SHARE")
                doc = cur.fetchone()
                if not doc:
                    raise HTTPException(503, "O COF ainda não foi disponibilizado pela J&T.")
                reading = read_session(cur, doc[0], cof_leitura_id)
                if str(doc[0]) != cof_documento_id or not reading or reading[0] != reading[1] or reading[4] is None:
                    raise HTTPException(422, "Conclua todas as páginas do COF antes de enviar.")
                accessed = reading[2]
                cur.execute("""INSERT INTO portal_talentos.candidatos
                    (id, nome, email, telefone, empresa, cidades, capital_faixa, veiculos,
                     observacoes, cof_documento_id, cof_versao, cof_sha256, cof_acessado_em, cof_ciencia_em,
                     cof_paginas_lidas, cof_total_paginas, cof_leitura_concluida_em)
                    VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,NOW(),%s,%s,%s)""",
                    (identifier, nome, email.lower(), telefone, empresa, Jsonb(municipios), capital,
                     Jsonb(frota), observacoes, doc[0], doc[1], doc[2], accessed, reading[1], reading[0], reading[4]))
                cur.execute("UPDATE portal_talentos.cof_leituras SET utilizada_em=NOW() WHERE id=%s", (cof_leitura_id,))
            db.commit()
    except psycopg.Error as exc:
        logger.error('Falha na transação do Portal de Talentos; SQLSTATE=%s', exc.sqlstate or 'unknown')
        raise HTTPException(503, 'O banco não confirmou o cadastro. Nenhum protocolo foi emitido. Tente novamente.') from exc
    window.append(now)
    return {"protocolo": str(identifier), "mensagem": "Cadastro recebido com sucesso."}


@app.get("/admin")
def admin_page(_: bool = Depends(admin)):
    return FileResponse(ROOT / "static" / "admin.html", media_type="text/html")


@app.get("/api/admin/candidaturas")
def list_candidates(status: str = "", uf: str = "", busca: str = "", limit: int = 100,
                    offset: int = 0, _: bool = Depends(admin)):
    if (status and status not in STATUS) or (uf and uf not in UF_VALIDAS):
        raise HTTPException(422, "Filtro inválido")
    limit, offset = max(1, min(limit, 200)), max(0, min(offset, 100000))
    where, params = ["1=1"], []
    if status:
        where.append("status = %s")
        params.append(status)
    if uf:
        where.append("cidades @> %s")
        params.append(Jsonb([{"uf": uf}]))
    if busca.strip():
        where.append("(nome ILIKE %s OR email ILIKE %s OR EXISTS (SELECT 1 FROM "
                     "jsonb_array_elements(cidades) AS c WHERE c->>'nome' ILIKE %s))")
        params.extend(["%" + busca.strip()[:80] + "%"] * 3)
    query = " WHERE " + " AND ".join(where)
    with conn() as db:
        ensure_schema(db)
        with db.cursor() as cur:
            cur.execute("SELECT count(*) FROM portal_talentos.candidatos" + query, params)
            total = cur.fetchone()[0]
            cur.execute("""SELECT id, criado_em, nome, email, telefone, empresa, cidades,
                                  capital_faixa, veiculos, observacoes, status, kof_nome, cof_versao, cof_sha256, cof_acessado_em, cof_ciencia_em, cof_paginas_lidas, cof_total_paginas, cof_leitura_concluida_em
                           FROM portal_talentos.candidatos""" + query
                        + " ORDER BY criado_em DESC LIMIT %s OFFSET %s", params + [limit, offset])
            result = [dict(zip(["id", "criado_em", "nome", "email", "telefone", "empresa", "cidades",
                                "capital", "veiculos", "observacoes", "status", "kof_nome", "cof_versao", "cof_sha256", "cof_acessado_em", "cof_ciencia_em", "cof_paginas_lidas", "cof_total_paginas", "cof_leitura_concluida_em"], row))
                      for row in cur.fetchall()]
    return {"total": total, "registros": result}


class StatusPayload(BaseModel):
    status: str


@app.post("/api/admin/candidaturas/{candidate_id}/status")
def update_status(candidate_id: uuid.UUID, payload: StatusPayload, _: bool = Depends(admin)):
    if payload.status not in STATUS:
        raise HTTPException(422, "Status inválido")
    with conn() as db:
        ensure_schema(db)
        with db.cursor() as cur:
            cur.execute("UPDATE portal_talentos.candidatos SET status=%s WHERE id=%s RETURNING id",
                        (payload.status, candidate_id))
            exists = cur.fetchone()
        db.commit()
    if not exists:
        raise HTTPException(404, "Cadastro não encontrado")
    return {"ok": True}


@app.get("/api/admin/candidaturas/{candidate_id}/kof", include_in_schema=False)
@app.get("/api/admin/candidaturas/{candidate_id}/cof")
def download(candidate_id: uuid.UUID, _: bool = Depends(admin)):
    with conn() as db:
        ensure_schema(db)
        with db.cursor() as cur:
            cur.execute("SELECT kof_nome, kof_conteudo FROM portal_talentos.candidatos WHERE id=%s", (candidate_id,))
            row = cur.fetchone()
    if not row or row[1] is None:
        raise HTTPException(404, "Anexo legado não encontrado.")
    name = re.sub(r"[^A-Za-z0-9._-]", "_", row[0]) or "COF.pdf"
    return Response(bytes(row[1]), media_type="application/octet-stream",
                    headers={"Content-Disposition": f'attachment; filename="{name}"'})


@app.get("/api/admin/exportar.csv")
def export_csv(_: bool = Depends(admin)):
    buffer = io.StringIO()
    writer = csv.writer(buffer, delimiter=";")
    writer.writerow(["Data", "Nome", "E-mail", "Telefone", "Empresa", "Cidades",
                     "Capital de giro", "HR", "3/4", "Fiorino", "Status", "COF versão", "COF SHA-256", "COF acesso", "COF ciência", "Anexo legado", "Observações", "Páginas lidas", "Total de páginas", "Leitura concluída"])
    with conn() as db:
        ensure_schema(db)
        with db.cursor() as cur:
            cur.execute("""SELECT criado_em, nome, email, telefone, empresa, cidades, capital_faixa,
                                  veiculos, status, kof_nome, observacoes, cof_versao, cof_sha256, cof_acessado_em, cof_ciencia_em, cof_paginas_lidas, cof_total_paginas, cof_leitura_concluida_em
                           FROM portal_talentos.candidatos ORDER BY criado_em DESC LIMIT 10000""")
            for d, n, e, t, emp, cities, cap, v, st, kof, obs, cv, ch, ca, cc, pl, pt, lc in cur:
                def clean(x):
                    s = str(x or "")
                    return "'" + s if s[:1] in "=+-@\t\r" else s
                writer.writerow([d.isoformat(), clean(n), clean(e), clean(t), clean(emp),
                                 clean(", ".join(c["nome"]+"/"+c["uf"] for c in cities)), cap,
                                 v.get("HR", 0), v.get("3/4", 0), v.get("FIORINO", 0),
                                 st, clean(cv), clean(ch), ca.isoformat() if ca else "", cc.isoformat() if cc else "", clean(kof), clean(obs), pl if pl is not None else "", pt if pt is not None else "", lc.isoformat() if lc else ""])
    data = "\ufeff" + buffer.getvalue()
    return Response(data, media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="franqueados_jt.csv"'})


@app.get("/api/admin/exportar.xlsx")
def export_excel(status: str = "", uf: str = "", busca: str = "", _: bool = Depends(admin)):
    """Export all matching registrations; never expose raw COF bytes in the workbook."""
    from datetime import timezone, timedelta
    from openpyxl import Workbook
    from openpyxl.cell import WriteOnlyCell
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter
    from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE

    if (status and status not in STATUS) or (uf and uf not in UF_VALIDAS):
        raise HTTPException(422, "Filtro inválido.")
    where, params = ["1=1"], []
    if status:
        where.append("status = %s")
        params.append(status)
    if uf:
        where.append("cidades @> %s")
        params.append(Jsonb([{"uf": uf}]))
    if busca.strip():
        where.append("(nome ILIKE %s OR email ILIKE %s OR EXISTS (SELECT 1 FROM "
                     "jsonb_array_elements(cidades) AS c WHERE c->>'nome' ILIKE %s))")
        params.extend(["%" + busca.strip()[:80] + "%"] * 3)

    capital_labels = {"ate_50": "Até R$ 50 mil", "50_100": "R$ 50 mil a R$ 100 mil",
                      "100_200": "R$ 100 mil a R$ 200 mil", "200_500": "R$ 200 mil a R$ 500 mil",
                      "acima_500": "Acima de R$ 500 mil"}
    status_labels = {"novo": "Novo", "em_analise": "Em análise", "contatado": "Contatado",
                     "aprovado": "Aprovado", "nao_aprovado": "Não aprovado"}
    local_tz = timezone(timedelta(hours=-3))

    wb = Workbook(write_only=True)
    wb.properties.title = "Portal de Talentos — J&T Express"
    wb.properties.creator = "J&T Express | Gestão de Talentos"
    ws = wb.create_sheet("Cadastros")
    cities_ws = wb.create_sheet("Cidades de atuação")

    def setup(sheet, headers, widths):
        sheet.freeze_panes = "A2"
        for i, width in enumerate(widths, 1):
            sheet.column_dimensions[get_column_letter(i)].width = width
        cells = []
        for title in headers:
            cell = WriteOnlyCell(sheet, value=title)
            cell.fill = PatternFill("solid", fgColor="D71920")
            cell.font = Font(bold=True, color="FFFFFF")
            cell.alignment = Alignment(vertical="center", wrap_text=True)
            cells.append(cell)
        sheet.row_dimensions[1].height = 30
        sheet.append(cells)

    def write_row(sheet, values):
        cells = []
        for value in values:
            if isinstance(value, str):
                # Force text cells, including inputs that look like Excel formulas.
                cell = WriteOnlyCell(sheet, value=ILLEGAL_CHARACTERS_RE.sub("", value))
                cell.data_type = "s"
            else:
                cell = WriteOnlyCell(sheet, value=value)
                if hasattr(value, "strftime"):
                    cell.number_format = "dd/mm/yyyy hh:mm"
            cells.append(cell)
        sheet.append(cells)

    headings = ["Protocolo", "Data de cadastro (BRT)", "Nome", "E-mail", "Telefone / WhatsApp",
                "Empresa / Razão social", "Estados", "Cidades de atuação", "Capital de giro",
                "HR", "Caminhão 3/4", "Fiorino", "Total de veículos", "Status",
                "COF versão", "COF SHA-256", "COF acesso (BRT)", "COF ciência (BRT)", "Anexo legado", "Observações", "Consentimento (BRT)", "Páginas lidas", "Total de páginas", "Leitura concluída (BRT)"]
    city_headers = ["Protocolo", "Nome", "UF", "Município", "Código IBGE"]
    setup(ws, headings, [39, 23, 31, 36, 24, 33, 15, 65, 31, 10, 15, 12, 18, 19, 18, 68, 23, 23, 38, 60, 23, 15, 18, 26])
    setup(cities_ws, city_headers, [39, 34, 9, 35, 17])
    count = city_count = 0
    with conn() as db:
        ensure_schema(db)
        # Server-side cursor bounds memory and exports every matching record.
        with db.cursor(name="talentos_exportacao") as cur:
            cur.itersize = 500
            cur.execute("""SELECT id, criado_em, nome, email, telefone, empresa, cidades,
                                  capital_faixa, veiculos, status, kof_nome, observacoes, consentimento_em, cof_versao, cof_sha256, cof_acessado_em, cof_ciencia_em, cof_paginas_lidas, cof_total_paginas, cof_leitura_concluida_em
                           FROM portal_talentos.candidatos""" + " WHERE " + " AND ".join(where)
                        + " ORDER BY criado_em DESC, id", params)
            for pid, d, n, e, t, emp, cities, cap, v, st, kof, obs, consent, cv, ch, ca, cc, pl, pt, lc in cur:
                hr, truck, fiorino = (int(v.get(k, 0)) for k in ("HR", "3/4", "FIORINO"))
                count += 1
                write_row(ws, [str(pid), d.astimezone(local_tz).replace(tzinfo=None), n, e, t, emp or "",
                               ", ".join(sorted({c["uf"] for c in cities})),
                               ", ".join(c["nome"]+"/"+c["uf"] for c in cities),
                               capital_labels.get(cap, cap), hr, truck, fiorino, hr + truck + fiorino,
                               status_labels.get(st, st), cv or "", ch or "", ca.astimezone(local_tz).replace(tzinfo=None) if ca else None, cc.astimezone(local_tz).replace(tzinfo=None) if cc else None, kof or "", obs or "",
                               consent.astimezone(local_tz).replace(tzinfo=None), pl, pt, lc.astimezone(local_tz).replace(tzinfo=None) if lc else None])
                for city in cities:
                    city_count += 1
                    write_row(cities_ws, [str(pid), n, city["uf"], city["nome"], str(city["id"])])
    ws.auto_filter.ref = "A1:X" + str(count + 1)
    cities_ws.auto_filter.ref = "A1:E" + str(city_count + 1)
    buffer = io.BytesIO()
    wb.save(buffer)
    return Response(buffer.getvalue(),
                    media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="franqueados_jt.xlsx"'})
