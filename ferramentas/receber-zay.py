#!/usr/bin/env python3
"""Recebimento automático: lê os pacotes de am-para-zay/, manda pro CRM da ZAY
(que valida, deduplica e cadastra), e grava a confirmação + o log. Sem SQL manual.

Só usa a biblioteca padrão do Python (nada pra instalar).

Config (uma vez): variáveis de ambiente, ou um arquivo receber-config.json nesta pasta:
  { "url": "https://rdtruck-crm-web.vmxvf6.easypanel.host", "chave": "A_CHAVE_DO_CRM" }
(a chave é a CRM_API_KEY do crm-web; não vai pro repositório)

Uso:
  python ferramentas/receber-zay.py
"""
import json, os, sys, time, hashlib, pathlib, urllib.request, urllib.error

RAIZ = pathlib.Path(__file__).resolve().parent.parent
ENTRADA = RAIZ / "am-para-zay"
SAIDA = RAIZ / "zay-para-am"
LOG = RAIZ / "controle" / "lidos-pela-zay.jsonl"

def config():
    url = os.environ.get("ZAY_CRM_URL"); chave = os.environ.get("ZAY_CRM_KEY")
    cfg = RAIZ / "ferramentas" / "receber-config.json"
    if (not url or not chave) and cfg.exists():
        d = json.loads(cfg.read_text(encoding="utf-8"))
        url = url or d.get("url"); chave = chave or d.get("chave")
    if not url or not chave:
        sys.exit("Falta configurar a URL do CRM e a chave. Veja o cabeçalho deste arquivo.")
    return url.rstrip("/"), chave

def ja_lidos():
    ids, shas = set(), set()
    if LOG.exists():
        for ln in LOG.read_text(encoding="utf-8").splitlines():
            if ln.strip():
                d = json.loads(ln); ids.add(d.get("id")); shas.add(d.get("sha256"))
    return ids, shas

def agora():
    return time.strftime("%Y-%m-%dT%H:%M:%S-03:00", time.localtime())

def enviar(url, chave, nome, raw):
    req = urllib.request.Request(
        f"{url}/api/comercial/am/receber?arquivo=am-para-zay/{nome}",
        data=raw, method="POST",
        headers={"Content-Type": "application/json", "x-crm-key": chave})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode("utf-8"))

def main():
    url, chave = config()
    ids, shas = ja_lidos()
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
        print(f"- {p.name}: {st.upper()}  (itens novos: {resp.get('itens_novos', '-')}, cruzamentos: {len(resp.get('cruzamentos', []))})")
        for e in resp.get("erros", [])[:10]:
            print("    erro:", e)
        if st in ("recebido", "duplicado", "rejeitado") and resp.get("confirmacao"):
            # grava a confirmação (vinda do CRM) em zay-para-am/
            hhmmss = time.strftime("%H%M%S")
            cnome = f"{time.strftime('%Y-%m-%d')}-zay-confirmacao-{hhmmss}.json"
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
