#!/usr/bin/env python3
"""Mídia para a Meta (protocolo 05): sobe as imagens de uma tarefa MIDIA_META no MinIO
(via o CRM, sem credenciais no PC) e devolve links GET temporários de 24 h ao Agency Machine.

Reutilizável e automático: pega qualquer pacote 'tarefa' com título começando por 'MIDIA_META:'
em am-para-zay/, sobe as imagens de 'referencias', valida o 1º link externamente (HTTPS) e,
se ok, sobe o resto e grava um pacote 'status: concluida' com as entregas em zay-para-am/.
Não confirma conclusão se a disponibilização falhar. Só biblioteca padrão.

Config: receber-config.json (url, chave=AM_INTEGRACAO_KEY, pasta). Uso: python midia-zay.py
"""
import json, os, sys, time, pathlib, mimetypes, urllib.request, urllib.error, urllib.parse

AQUI = pathlib.Path(__file__).resolve().parent

def cfg():
    url = os.environ.get("ZAY_CRM_URL"); chave = os.environ.get("ZAY_AM_KEY"); pasta = os.environ.get("ZAY_INTEGRACAO_DIR")
    c = AQUI / "receber-config.json"
    if c.exists():
        d = json.loads(c.read_text(encoding="utf-8"))
        url = url or d.get("url"); chave = chave or d.get("chave"); pasta = pasta or d.get("pasta")
    if not url or not chave:
        sys.exit("Falta url e a chave da integração no receber-config.json.")
    raiz = pathlib.Path(pasta) if pasta else AQUI.parent
    if not (raiz / "am-para-zay").exists():
        sys.exit(f"Pasta da integração não encontrada: {raiz}")
    return url.rstrip("/"), chave, raiz

def agora():
    return time.strftime("%Y-%m-%dT%H:%M:%S-03:00", time.localtime())

def ctype(nome):
    t, _ = mimetypes.guess_type(nome)
    return t or "application/octet-stream"

def tarefas_midia(raiz):
    """Pacotes 'tarefa' com item MIDIA_META ainda não feitos."""
    feitas = set()
    log = raiz / "controle" / "midia-feitas.jsonl"
    if log.exists():
        for ln in log.read_text(encoding="utf-8").splitlines():
            if ln.strip(): feitas.add(json.loads(ln).get("id"))
    out = []
    for p in sorted((raiz / "am-para-zay").glob("*.json")):
        try:
            d = json.loads(p.read_bytes().decode("utf-8"))
        except Exception:
            continue
        if d.get("tipo") != "tarefa" or d.get("id") in feitas:
            continue
        for it in d.get("itens", []):
            tj = it.get("tarefa") or {}
            if it.get("tipo_item") == "tarefa" and str(tj.get("titulo", "")).startswith("MIDIA_META"):
                out.append((d, it, tj))
                break
    return out

def subir(url, chave, pkg_id, caminho):
    """Retorna (code, resp). code=0 se nem conectou."""
    nome = caminho.name
    data = caminho.read_bytes()
    req = urllib.request.Request(
        f"{url}/api/comercial/midia?nome={urllib.parse.quote(nome)}&prefix={urllib.parse.quote(pkg_id)}",
        data=data, method="POST",
        headers={"Content-Type": ctype(nome), "x-am-key": chave})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.status, json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        try: return e.code, json.loads(e.read().decode("utf-8"))
        except Exception: return e.code, {"ok": False, "erro": f"HTTP {e.code}"}
    except Exception as e:
        return 0, {"ok": False, "erro": str(e)}

# Códigos que significam "infra ainda não pronta" (pula, tenta no próximo ciclo; NÃO é falha da tarefa)
INFRA_NAO_PRONTA = {0, 404, 405, 502, 503, 504}

def validar_externo(link):
    """GET externo via HTTPS: confirma 200 e Content-Type de imagem."""
    try:
        req = urllib.request.Request(link, method="GET")
        with urllib.request.urlopen(req, timeout=60) as r:
            ct = r.headers.get("Content-Type", "")
            ok = r.status == 200 and (ct.startswith("image/") or ct.startswith("video/"))
            return ok, f"HTTP {r.status}, {ct}"
    except urllib.error.HTTPError as e:
        return False, f"HTTP {e.code}"
    except Exception as e:
        return False, str(e)

def gravar_status(raiz, pacote, item, tarefa, entregas, status, motivo=None):
    ts = agora()
    st_pacote = {
        "versao_contrato": "1.1", "id": f"zay-{pacote['id']}-status-{int(time.time())}",
        "tipo": "status", "origem": "zay", "para": "agency-machine", "criado_em": ts,
        "negocio": pacote.get("negocio", "AutoSider"), "projeto": pacote.get("projeto"),
        "responde_a": pacote["id"],
        "itens": [{
            "id": f"zay-{item['id']}-st", "tipo_item": "status",
            "status": {
                "id_tarefa": item["id"], "status": status, "progresso_pct": 100 if status == "concluida" else 0,
                "etapa_atual": None, "mensagem": ("Imagens disponibilizadas por link temporário de 24 h." if status == "concluida" else "Falha ao disponibilizar as imagens."),
                "motivo": motivo, "id_execucao": tarefa.get("titulo"),
                "entregas": entregas, "custo_extra_brl": 0, "atualizado_em": ts,
            },
        }],
    }
    nome = f"{time.strftime('%Y-%m-%d')}-zay-status-{pacote['id']}-{time.strftime('%H%M%S')}.json"
    saida = raiz / "zay-para-am" / nome
    tmp = saida.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(st_pacote, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(saida)
    with (raiz / "controle" / "midia-feitas.jsonl").open("a", encoding="utf-8") as f:
        f.write(json.dumps({"id": pacote["id"], "status": status, "arquivos": len(entregas), "em": ts}, ensure_ascii=False) + "\n")
    return nome

def main():
    url, chave, raiz = cfg()
    tarefas = tarefas_midia(raiz)
    if not tarefas:
        print("Nenhuma tarefa MIDIA_META nova."); return
    for pacote, item, tarefa in tarefas:
        refs = [raiz / r for r in tarefa.get("referencias", [])]
        refs = [r for r in refs if r.exists()]
        print(f"== {pacote['id']}: {len(refs)} imagem(ns) ==")
        if not refs:
            gravar_status(raiz, pacote, item, tarefa, [], "falhou", "nenhuma referência encontrada")
            print("  falhou: nenhuma imagem encontrada."); continue
        entregas = []
        # 1) sobe a PRIMEIRA e valida o link externamente antes de seguir
        code0, r0 = subir(url, chave, pacote["id"], refs[0])
        if code0 in INFRA_NAO_PRONTA:
            print(f"  infra ainda não pronta (HTTP {code0}: {r0.get('erro')}). Pulo, tento no próximo ciclo."); continue
        if not r0.get("ok"):
            gravar_status(raiz, pacote, item, tarefa, [], "falhou", f"upload da 1ª falhou: {r0.get('erro')}")
            print("  falhou no upload da 1ª:", r0.get("erro")); continue
        okv, det = validar_externo(r0["url"])
        print(f"  {refs[0].name}: subiu | validação externa: {det}")
        if not okv:
            gravar_status(raiz, pacote, item, tarefa, [], "falhou", f"link não validou externamente: {det}")
            print("  falhou: link não acessível externamente."); continue
        entregas.append({"descricao": refs[0].name, "arquivo": r0["url"]})
        # 2) sobe as demais
        falhou = None
        for c in refs[1:]:
            _code, r = subir(url, chave, pacote["id"], c)
            if not r.get("ok"):
                falhou = f"{c.name}: {r.get('erro')}"; print("  falhou:", falhou); break
            entregas.append({"descricao": c.name, "arquivo": r["url"]})
            print(f"  {c.name}: subiu")
        if falhou:
            gravar_status(raiz, pacote, item, tarefa, entregas, "falhou", falhou)
            continue
        nome = gravar_status(raiz, pacote, item, tarefa, entregas, "concluida")
        print(f"  CONCLUIDA: {len(entregas)} links → zay-para-am/{nome}")

if __name__ == "__main__":
    main()
