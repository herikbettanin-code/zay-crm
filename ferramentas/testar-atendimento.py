#!/usr/bin/env python3
"""Testa a INTELIGÊNCIA do atendimento comercial sem precisar do chip.
Usa /api/wa/simular (não manda WhatsApp e não grava no CRM): só mostra a resposta
que a ZAY daria para cada cenário. Serve para validar o tom e as regras antes do piloto.

Config: receber-config.json (ao lado) OU variáveis de ambiente.
  url   = https://rdtruck-crm-web.vmxvf6.easypanel.host
  chave = o AUTONOMIA_SECRET do crm-web (a mesma senha do painel)
Só usa a biblioteca padrão do Python.

Uso:  python testar-atendimento.py
"""
import json, os, sys, pathlib, urllib.request, urllib.error, urllib.parse

AQUI = pathlib.Path(__file__).resolve().parent

def cfg():
    url = os.environ.get("ZAY_CRM_URL"); chave = os.environ.get("ZAY_PAINEL_KEY")
    c = AQUI / "receber-config.json"
    if c.exists():
        d = json.loads(c.read_text(encoding="utf-8"))
        url = url or d.get("url"); chave = chave or d.get("chave_painel") or d.get("senha_painel")
    if not url or not chave:
        sys.exit("Falta url e a senha do painel (AUTONOMIA_SECRET). Veja o cabeçalho.")
    return url.rstrip("/"), chave

def simular(url, chave, nome, mensagem, historico):
    body = json.dumps({"nome": nome, "mensagem": mensagem, "historico": historico or []}).encode("utf-8")
    req = urllib.request.Request(f"{url}/api/wa/simular?k={urllib.parse.quote(chave)}",
                                 data=body, method="POST",
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return {"ok": False, "erro": f"HTTP {e.code}: {e.read().decode('utf-8')[:200]}"}

def main():
    url, chave = cfg()
    cenarios = json.loads((AQUI / "cenarios-atendimento.json").read_text(encoding="utf-8"))
    print(f"Testando {len(cenarios)} cenários em {url}\n" + "=" * 60)
    for i, c in enumerate(cenarios, 1):
        print(f"\n[{i}] {c.get('titulo','')}")
        print(f"    Cliente: {c.get('mensagem')}")
        r = simular(url, chave, c.get("nome"), c.get("mensagem"), c.get("historico"))
        if r.get("ok"):
            print(f"    ZAY: {r.get('resposta')}")
        else:
            print(f"    ERRO: {r.get('erro')}")
    print("\n" + "=" * 60)
    print("Revise: tom natural, UMA pergunta por vez, NUNCA inventa preço/prazo,")
    print("volta ao atendimento quando tentam desviar, e avisa que vai chamar o vendedor quando tiver o essencial.")

if __name__ == "__main__":
    main()
