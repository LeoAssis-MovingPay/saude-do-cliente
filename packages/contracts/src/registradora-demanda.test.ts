import { describe, expect, it } from 'vitest';
import { rascunhoDsmmMassa } from './dsmm';
import { mesmaPessoa } from './pessoas';
import { type DadosDemandaRegistradora, demandaDaRegistradora } from './registradora-demanda';
import { NovaDemanda } from './suporte';

const base: DadosDemandaRegistradora = {
  empresa: { nome: 'Loja Pay', customer_id: '147' },
  registradoras: ['CERC'],
  credencial: 'recusada',
  critico: 'A registradora está recusando a credencial deste cliente',
  nota: 0,
  urs: 100,
  paradas: 100,
  paradasPct: 100,
  parcelas: 500,
  parcelasComUr: 500,
  coberturaPct: 100,
  ultima_ur: null,
  lido_em: '2026-12-29T12:00:00Z',
  de: '2026-12-08',
  ate: '2026-12-26',
  motivos: [
    {
      codigo: 'loja_sem_cadastro',
      texto: 'Loja sem cadastro ativo na registradora',
      acao: 'Conferir o cadastro das lojas e reenviar',
      urs: 100,
      desde: '2026-12-08',
      lojas: 7,
      maior: 40,
      http: [],
    },
  ],
  bandeiras: [{ nome: 'Visa crédito', urs: 100, paradas: 100 }],
  dias: [{ dia: '2026-12-08', urs: 100, aceitas: 0 }],
  referencias: ['ref-1'],
};

describe('demanda da registradora', () => {
  it('sai pronta para a API, com motivo, lojas, bandeira e a consulta', () => {
    const d = demandaDaRegistradora(base);
    expect(NovaDemanda.safeParse(d).success).toBe(true);
    expect(d.titulo).toBe('Registradora (CERC): Credencial recusada, 100 URs paradas');
    expect(d.assunto).toBe('registradora-credencial-recusada');
    expect(d.prioridade).toBe('critica');
    expect(d.descricao).toContain('em 7 lojas (a mais atingida tem 40)');
    expect(d.contexto.evidencias).toContain('Visa crédito: 100 paradas de 100');
    expect(d.contexto.como_replicar).toContain('customerReference: "ref-1"');
  });
  it('com muitos motivos e dias continua dentro dos limites da API', () => {
    const m = base.motivos[0] as (typeof base.motivos)[number];
    const d = demandaDaRegistradora({
      ...base,
      motivos: Array.from({ length: 60 }, (_, i) => ({ ...m, texto: `${m.texto} ${i}` })),
      referencias: Array.from({ length: 30 }, (_, i) => `ref-${i}`),
    });
    expect(NovaDemanda.safeParse(d).success).toBe(true);
  });
});

describe('mesma pessoa', () => {
  it('aceita o nome do WhatsApp diferente do cadastro', () => {
    expect(mesmaPessoa('Thalita - Mais todos', 'Thalita Souza', ['Bruno Lima'])).toBe(true);
    expect(mesmaPessoa('LESLEY', 'Lesley')).toBe(true);
    expect(mesmaPessoa('José da Silva Neto', 'Jose Silva')).toBe(true);
  });
  it('na dúvida entre dois com o mesmo nome, não liga', () => {
    expect(mesmaPessoa('Ana', 'Ana Paula', ['Ana Lima'])).toBe(false);
    expect(mesmaPessoa('Bruno', 'Thalita Souza')).toBe(false);
    expect(mesmaPessoa(null, 'Thalita')).toBe(false);
  });
});

it('DSMM do problema em massa junta os clientes e fica com a maior prioridade', () => {
  const d = (empresa_nome: string, prioridade: 'alta' | 'media', ticket_chave: string | null) => ({
    titulo: `Repasse não caiu ${empresa_nome}`,
    empresa_nome,
    customer_id: '1',
    ticket_chave,
    prioridade,
    contexto: null,
  });
  const r = rascunhoDsmmMassa({
    rotulo: 'Repasse atrasado',
    demandas: [d('Alfa', 'media', 'SUP-1'), d('Beta', 'alta', null)],
  });
  expect(r.titulo).toBe('Repasse atrasado (2 clientes)');
  expect(r.prioridade).toBe('alta');
  expect(r.problema).toContain('- BETA (1): Repasse não caiu Beta');
  expect(r.observacoes).toContain('SUP-1');
});
