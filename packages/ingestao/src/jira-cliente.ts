import {
  type ConfigJira,
  type NovaDsmm,
  PRIORIDADE_NO_JIRA,
  SECOES_DSMM,
  TIPOS_DSMM,
} from '@saude/contracts';

export class ErroJira extends Error {
  constructor(
    readonly status: number,
    mensagem: string,
  ) {
    super(mensagem);
  }
}

export interface StatusDsmmLido {
  chave: string;
  status: string;
  categoria: string | null;
  resolucao: string | null;
}

/** Texto simples → documento do Jira (ADF): parágrafo por bloco, quebra de linha dentro dele. */
function paragrafos(texto: string) {
  return texto
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((bloco) => ({
      type: 'paragraph',
      content: bloco
        .split('\n')
        .flatMap((linha, i) => [
          ...(i ? [{ type: 'hardBreak' }] : []),
          ...(linha ? [{ type: 'text', text: linha }] : []),
        ]),
    }));
}

/** Descrição no modelo das DSMMs: título da seção em negrito e o texto embaixo. Seção vazia não aparece. */
export function descricaoDsmm(d: NovaDsmm, autor: string) {
  const content: unknown[] = [];
  for (const [campo, titulo] of SECOES_DSMM) {
    if (!d[campo].trim()) continue;
    content.push({
      type: 'paragraph',
      content: [{ type: 'text', text: titulo, marks: [{ type: 'strong' }] }],
    });
    content.push(...paragrafos(d[campo]));
  }
  content.push({
    type: 'paragraph',
    content: [{ type: 'text', text: `Aberta por ${autor} pelo painel do Suporte.`, marks: [{ type: 'em' }] }],
  });
  return { type: 'doc', version: 1, content };
}

/** Opção "[006] CLOUDWALK" do campo Cliente que corresponde ao customers_id 6. */
export function opcaoDoCliente<T extends { value?: string }>(
  opcoes: T[],
  customerId: string | null,
): T | null {
  if (!customerId || !/^\d+$/.test(customerId)) return null;
  const n = Number(customerId);
  return (
    opcoes.find((o) => {
      const m = /^\s*\[\s*0*(\d+)\s*\]/.exec(o.value ?? '');
      return m && Number(m[1]) === n;
    }) ?? null
  );
}

interface CampoMeta {
  fieldId: string;
  name: string;
  schema?: { type?: string };
  allowedValues?: { id: string; value?: string }[];
}

/** O pouco do Jira que o painel usa: criar DSMM, ligar ao SUP e ler status. */
export class ClienteJira {
  constructor(
    private readonly cfg: ConfigJira,
    private readonly buscar: typeof fetch = fetch,
  ) {}

  get configurado() {
    return !!(this.cfg.JIRA_EMAIL && this.cfg.JIRA_API_TOKEN);
  }

  private async pedir<T>(metodo: string, caminho: string, corpo?: unknown): Promise<T> {
    if (!this.configurado) throw new ErroJira(0, 'Jira não configurado');
    const credencial = Buffer.from(`${this.cfg.JIRA_EMAIL}:${this.cfg.JIRA_API_TOKEN}`).toString('base64');
    let r: Response;
    try {
      r = await this.buscar(`${this.cfg.JIRA_URL.replace(/\/+$/, '')}/rest/api/3${caminho}`, {
        method: metodo,
        headers: {
          authorization: `Basic ${credencial}`,
          accept: 'application/json',
          ...(corpo ? { 'content-type': 'application/json' } : {}),
        },
        body: corpo ? JSON.stringify(corpo) : undefined,
        signal: AbortSignal.timeout(15_000),
      });
    } catch (e) {
      throw new ErroJira(0, `Jira não respondeu (${(e as Error).name})`);
    }
    const texto = await r.text();
    if (!r.ok) {
      let detalhe = '';
      try {
        const j = JSON.parse(texto) as { errorMessages?: string[]; errors?: Record<string, string> };
        detalhe = [...(j.errorMessages ?? []), ...Object.values(j.errors ?? {})].join(' · ');
      } catch {
        // resposta sem JSON (proxy, HTML): só o código basta
      }
      throw new ErroJira(r.status, detalhe || `Jira respondeu ${r.status}`);
    }
    return (texto ? JSON.parse(texto) : {}) as T;
  }

  /** Campo "Cliente" da DSMM, se der para descobrir; criar a DSMM não depende disso. */
  private async campoCliente(tipo: string, customerId: string | null): Promise<Record<string, unknown>> {
    if (!customerId) return {};
    try {
      const p = encodeURIComponent(this.cfg.JIRA_PROJETO_DEV);
      const tipos = await this.pedir<{ issueTypes: { id: string; name: string }[] }>(
        'GET',
        `/issue/createmeta/${p}/issuetypes`,
      );
      const id = tipos.issueTypes.find((t) => t.name === tipo)?.id;
      if (!id) return {};
      const meta = await this.pedir<{ fields: CampoMeta[] }>(
        'GET',
        `/issue/createmeta/${p}/issuetypes/${id}?maxResults=100`,
      );
      const campo = meta.fields.find((f) => f.name === 'Cliente' && f.allowedValues?.length);
      const opcao = campo && opcaoDoCliente(campo.allowedValues ?? [], customerId);
      if (!campo || !opcao) return {};
      const valor = { id: opcao.id };
      return { [campo.fieldId]: campo.schema?.type === 'array' ? [valor] : valor };
    } catch {
      return {};
    }
  }

  async criarDsmm(d: NovaDsmm, autor: string, customerId: string | null): Promise<string> {
    const tipo = TIPOS_DSMM[d.tipo];
    const r = await this.pedir<{ key: string }>('POST', '/issue', {
      fields: {
        project: { key: this.cfg.JIRA_PROJETO_DEV },
        issuetype: { name: tipo },
        summary: d.titulo,
        priority: { name: PRIORIDADE_NO_JIRA[d.prioridade] },
        description: descricaoDsmm(d, autor),
        ...(await this.campoCliente(tipo, customerId)),
      },
    });
    return r.key;
  }

  async ligar(chave: string, outra: string) {
    await this.pedir('POST', '/issueLink', {
      type: { name: 'Relates' },
      inwardIssue: { key: chave },
      outwardIssue: { key: outra },
    });
  }

  /** null: a chave não existe (ou o token não enxerga). */
  async status(chave: string): Promise<StatusDsmmLido | null> {
    try {
      const r = await this.pedir<{
        key: string;
        fields: {
          status: { name: string; statusCategory?: { key?: string } };
          resolution?: { name?: string } | null;
        };
      }>('GET', `/issue/${encodeURIComponent(chave)}?fields=status,resolution`);
      return {
        chave,
        status: r.fields.status.name,
        categoria: r.fields.status.statusCategory?.key ?? null,
        resolucao: r.fields.resolution?.name ?? null,
      };
    } catch (e) {
      if (e instanceof ErroJira && e.status === 404) return null;
      throw e;
    }
  }
}
