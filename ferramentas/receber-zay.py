#!/usr/bin/env python3
"""Recebimento automático: lê os pacotes de am-para-zay/, manda pro CRM da ZAY
(que valida, deduplica e cadastra), e grava a confirmação + o log. Sem SQL manual.

Só usa a biblioteca padrão do Python (nada pra instalar).

Config (uma vez): um arquivo receber-config.json ao lado deste script, ou variáveis de ambiente:
  {
    "url": "https://rdtruck-crm-web.vmxvf6.easypanel.host",
    "chave": "A_CHAVE_DA_INTEGRACAO",            // = AM_INTEGRACAO_KEY do crm-web (credencial própria)
    "pasta": "C:/Users/herik/Documents/Integracao-ZAY-AgencyMachine"
  }
A chave NÃO vai pro repositório. Variáveis: ZAY_CRM_URL, ZAY_AM_KEY, ZAY_INTEGRACAO_DIR.

Uso:
  python receber-zay.py
"""
import json, os, sys, time, hashlib, pathlib, urllib.request, urllib.error

AQUI = pathlib.Path(__file__).resolve().parent

def config():
    url = os.environ.get("ZAY_CRM_URL"); chave = os.environ.get("ZAY_AM_KEY"); pasta = os.environ.get("ZAY_INTEGRACAO_DIR")
    cfg = AQUI / "receber-config.json"
    if cfg.exists():
        d = json.loads(cfg.read_text(encoding="utf-8"))
        url = url or d.get("url"); chave = chave or d.get("chave"); pasta = pasta or d.get("pasta")
    if not url or not chave:
        sys.exit("Falta a URL do CRM e a chave da integração. Veja o cabeçalho deste arquivo.")
    raiz = pathlib.Path(pasta) if pasta else AQUI.parent
    if not (raiz / "am-para-zay").exists():
        sys.exit(f"Pasta da integração não encontrada: {raiz} (defina 'pasta' no config).")
    return url.rstrip("/"), chave, raiz

def ja_lidos(log):
    ids, shas = set(), set()
    if log.exists():
        for ln in log.read_text(encoding="utf-8").splitlines():
            if ln.strip():
                d = json.loads(ln); ids.add(d.get("id")); shas.add(d.get("sha256"))
    return ids, shas

def agora():
    return time.strftime("%Y-%m-%dT%H:%M:%S-03:00", time.localtime())

def _parse(code, body):
    try:
        return code, json.loads(body)
    except Exception:
        dica = ""
        if code in (404, 405):
            dica = " — endpoint não encontrado (o deploy do recebimento já está no ar?)"
        elif code in (502, 503, 504):
            dica = " — servidor reiniciando (deploy em andamento?); tente em 1 min"
        return code, {"status": "erro", "erro": f"HTTP {code}, resposta não-JSON{dica}", "corpo": (body or "")[:200]}

def enviar(url, chave, nome, raw):
    req = urllib.request.Request(
        f"{url}/api/comercial/am/receber?arquivo=am-para-zay/{nome}",
        data=raw, method="POST",
        headers={"Content-Type": "application/json", "x-am-key": chave})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return _parse(r.status, r.read().decode("utf-8", "replace"))
    except urllib.error.HTTPError as e:
        return _parse(e.code, e.read().decode("utf-8", "replace"))
    except Exception as e:
        return 0, {"status": "erro", "erro": f"não consegui falar com o CRM: {e}"}

def main():
    url, chave, raiz = config()
    ENTRADA = raiz / "am-para-zay"
    SAIDA = raiz / "zay-para-am"
    LOG = raiz / "controle" / "lidos-pela-zay.jsonl"
    ids, shas = ja_lidos(LOG)
    arquivos = sorted(ENTRADA.glob("*.json"))
    if not arquivos:
        print("Nada novo em am-para-zay/."); return
    for p in arquivos:
        raw = p.read_bytes()
        sha = hashlib.sha256(raw).hexdigest()
        try:
            pid = json.loads(raw.decode("utf-8")).get("id")
        except Exception:
            pid = None
        if (pid and pid in ids) or sha in shas:
            print(f"- {p.name}: já lido, pulo."); continue
        status, resp = enviar(url, chave, p.name, raw)
        st = resp.get("status", "erro")
        print(f"- {p.name}: {st.upper()} [HTTP {status}]  (itens novos: {resp.get('itens_novos', '-')}, cruzamentos: {len(resp.get('cruzamentos', []))})")
        if resp.get("erro"):
            print("    ", resp["erro"])
        for e in resp.get("erros", [])[:10]:
            print("    erro:", e)
        if st in ("recebido", "duplicado", "rejeitado") and resp.get("confirmacao"):
            # grava a confirmação (vinda do CRM) em zay-para-am/
            hhmmss = time.strftime("%H%M%S")
            cnome = f"{time.strftime('%Y-%m-%d')}-zay-confirmacao-{(pid or 'sem-id')}-{hhmmss}.json"
            tmp = SAIDA / (cnome + ".tmp")
            tmp.write_text(json.dumps(resp["confirmacao"], ensure_ascii=False, indent=2), encoding="utf-8")
            tmp.replace(SAIDA / cnome)   # renomeia só quando completo (regra do contrato)
            # anota no log de leitura
            with LOG.open("a", encoding="utf-8") as f:
                f.write(json.dumps({"id": pid, "arquivo": f"am-para-zay/{p.name}", "sha256": sha,
                                    "status": st, "lido_em": agora()}, ensure_ascii=False) + "\n")
            print(f"    confirmação: zay-para-am/{cnome}")

if __name__ == "__main__":
    main()
