import { ConfigJira, type NovaDsmm } from '@saude/contracts';
import { describe, expect, it } from 'vitest';
import { ClienteJira, descricaoDsmm, opcaoDoCliente } from './jira-cliente';

const dsmm: NovaDsmm = {
  tipo: 'bug',
  prioridade: 'alta',
  titulo: 'ALFA (6) - erro',
  contexto: 'linha 1\nlinha 2\n\noutro bloco',
  problema: 'quebra',
  como_replicar: '',
  evidencias: '',
  observacoes: '',
};
const cfg = ConfigJira.parse({ JIRA_EMAIL: 'a@b.c', JIRA_API_TOKEN: 't' });

describe('cliente do Jira', () => {
  it('acha a opção do campo Cliente pelo customers_id, com zeros e espaços', () => {
    const o = [{ value: '[00] INTERNO' }, { value: '[006] CLOUDWALK ' }, { value: '[0060] X' }];
    expect(opcaoDoCliente(o, '6')?.value).toBe('[006] CLOUDWALK ');
    expect(opcaoDoCliente(o, '7')).toBeNull();
    expect(opcaoDoCliente(o, null)).toBeNull();
  });

  it('descrição só com as seções preenchidas', () => {
    const t = JSON.stringify(descricaoDsmm(dsmm, 'Leo'));
    expect(t).toContain('Contexto');
    expect(t).toContain('hardBreak');
    expect(t).not.toContain('Como replicar');
    expect(t).toContain('Aberta por Leo');
  });

  it('cria mesmo se não der para descobrir o campo Cliente', async () => {
    const pedidos: { url: string; corpo: { fields: Record<string, unknown> } | null }[] = [];
    const buscar = (async (url: string, init: RequestInit) => {
      pedidos.push({ url, corpo: init.body ? JSON.parse(init.body as string) : null });
      if (init.method === 'GET') return new Response('<html>', { status: 403 });
      return new Response(JSON.stringify({ key: 'DSMM-1' }), { status: 201 });
    }) as unknown as typeof fetch;
    expect(await new ClienteJira(cfg, buscar).criarDsmm(dsmm, 'Leo', '6')).toBe('DSMM-1');
    expect(pedidos.at(-1)?.corpo?.fields).toMatchObject({
      issuetype: { name: 'Bug' },
      priority: { name: 'Alta' },
      project: { key: 'DSMM' },
    });
  });

  it('mostra o motivo que o Jira deu', async () => {
    const buscar = (async () =>
      new Response(JSON.stringify({ errors: { summary: 'obrigatório' } }), {
        status: 400,
      })) as unknown as typeof fetch;
    await expect(new ClienteJira(cfg, buscar).criarDsmm(dsmm, 'Leo', null)).rejects.toThrow('obrigatório');
  });
});
