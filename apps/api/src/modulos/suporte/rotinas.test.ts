import { REGRAS_PADRAO } from '@saude/contracts';
import { describe, expect, it } from 'vitest';
import { type EntradaRotinas, rotinasSuporte } from './rotinas';

const agora = new Date('2026-12-23T12:00:00Z');
const ha = (min: number) => new Date(agora.getTime() - min * 60_000);
const base: EntradaRotinas = {
  agora,
  regras: REGRAS_PADRAO.rotina,
  foto: ha(5),
  logDemandas: { nivel: 'info', mensagem: 'ok', ocorrido_em: ha(5) },
  encerrar: { ...REGRAS_PADRAO.rotina, intervalo_min: 120 },
  revisao: ha(60),
  logEncerrar: null,
  jiraConfigurado: true,
  dsmmLidaEm: ha(3),
  dsmmErro: null,
};
const luzes = (m: Partial<EntradaRotinas>) =>
  rotinasSuporte({ ...base, ...m })
    .filter((r) => r.id !== 'encerrar')
    .map((r) => r.luz);
const encerrar = (m: Partial<EntradaRotinas>) =>
  rotinasSuporte({ ...base, ...m }).find((r) => r.id === 'encerrar')?.luz;

describe('luzes das rotinas do Suporte', () => {
  it('tudo em dia', () => expect(luzes({})).toEqual(['verde', 'verde']));
  it('nunca ligadas ficam cinza, não vermelhas', () =>
    expect(luzes({ foto: null, logDemandas: null, jiraConfigurado: false })).toEqual(['cinza', 'cinza']));
  it('parou de ler', () =>
    expect(luzes({ foto: ha(45), dsmmLidaEm: ha(45) })).toEqual(['vermelho', 'vermelho']));
  it('leitura em dia mas o Grok falhou', () =>
    expect(luzes({ logDemandas: { nivel: 'aviso', mensagem: 'grok fora', ocorrido_em: ha(4) } })[0]).toBe(
      'amarelo',
    ));
  it('falha antiga já superada não segura o amarelo', () =>
    expect(luzes({ logDemandas: { nivel: 'erro', mensagem: 'x', ocorrido_em: ha(20) } })[0]).toBe('verde'));
  it('pausada em Regras não é parada', () =>
    expect(luzes({ foto: ha(900), regras: { ...REGRAS_PADRAO.rotina, ativa: false } })[0]).toBe('cinza'));
  it('Jira fora é vermelho; uma chave com problema é amarelo', () => {
    expect(luzes({ dsmmErro: 'Jira respondeu 401', dsmmLidaEm: ha(90) })[1]).toBe('vermelho');
    expect(luzes({ dsmmErro: '1 de 5 sem leitura' })[1]).toBe('amarelo');
  });
  it('encerramento tem luz própria', () => {
    expect(encerrar({})).toBe('verde');
    expect(encerrar({ revisao: null })).toBe('cinza');
    expect(encerrar({ revisao: ha(400) })).toBe('vermelho');
    expect(encerrar({ logEncerrar: { nivel: 'aviso', mensagem: 'grok fora', ocorrido_em: ha(59) } })).toBe(
      'amarelo',
    );
  });
});
