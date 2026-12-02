// Cache em memória com validade e "uma consulta por vez" por chave.
// Se dez pessoas abrem o painel ao mesmo tempo, a Meta recebe UMA consulta, e as outras esperam a mesma resposta.

interface Entrada<T> { ts: number; valor: T }

export class CacheTTL<T> {
  private dados = new Map<string, Entrada<T>>();
  private emAndamento = new Map<string, Promise<T>>();
  constructor(private maxChaves = 30) {}

  /** Último valor guardado (mesmo vencido), para mostrar "dado de HH:MM" quando a Meta falha. */
  ultimo(chave: string): Entrada<T> | undefined {
    return this.dados.get(chave);
  }

  /** Devolve o valor guardado se tiver menos de `ttlMs`; senão busca (uma vez só) e guarda. */
  async obter(chave: string, ttlMs: number, buscar: () => Promise<T>): Promise<{ valor: T; ts: number; doCache: boolean }> {
    const e = this.dados.get(chave);
    if (e && Date.now() - e.ts < ttlMs) return { valor: e.valor, ts: e.ts, doCache: true };
    let p = this.emAndamento.get(chave);
    if (!p) {
      p = buscar().finally(() => this.emAndamento.delete(chave));
      this.emAndamento.set(chave, p);
    }
    const valor = await p;
    const ts = Date.now();
    this.dados.set(chave, { ts, valor });
    // limite de memória: descarta as chaves mais antigas (ex.: muitos períodos personalizados)
    while (this.dados.size > this.maxChaves) {
      const maisVelha = [...this.dados.entries()].sort((a, b) => a[1].ts - b[1].ts)[0][0];
      this.dados.delete(maisVelha);
    }
    return { valor, ts, doCache: false };
  }
}
