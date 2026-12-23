import { describe, expect, it } from 'vitest';
import {
  REGRAS_PADRAO,
  RegrasSuporte,
  lerRegras,
  linkDaConversa,
  motivoParaPular,
  rotinaParada,
} from './index';

// quarta, 23/12/2026, 09:00 em Brasília
const agora = new Date('2026-12-23T12:00:00Z');
const ha = (min: number) => new Date(agora.getTime() - min * 60_000);
const rotina = (r: Partial<RegrasSuporte['rotina']>) => ({ ...REGRAS_PADRAO.rotina, ...r });
const pular = (r: Partial<RegrasSuporte['rotina']>, ultima: Date | null, pedido: Date | null = null) =>
  motivoParaPular(rotina(r), { agora, ultima, pedido });

describe('regras do Suporte', () => {
  it('padrão e leitura do que está salvo', () => {
    expect(REGRAS_PADRAO.demanda.espera_min).toBe(30);
    expect(lerRegras({ demanda: { espera_min: 45 } }).demanda).toMatchObject({
      espera_min: 45,
      promessas: true,
    });
    expect(lerRegras({ rotina: { intervalo_min: 7 } })).toEqual(REGRAS_PADRAO);
    expect(RegrasSuporte.safeParse({ rotina: { inicio_h: 18, fim_h: 8 } }).success).toBe(false);
  });

  it('link da conversa no endereço que o time usa', () => {
    const l = 'http://30.0.10.200:3000/app/accounts/1/conversations/124';
    const de = (v: string) => RegrasSuporte.parse({ links: { chatwoot: v } }).links.chatwoot;
    expect(linkDaConversa(l, de('https://chat.x.corp/app/accounts/1/dashboard'))).toBe(
      'https://chat.x.corp/app/accounts/1/conversations/124',
    );
    expect(de('chat.x.corp')).toBe('https://chat.x.corp');
    expect(linkDaConversa(l, REGRAS_PADRAO.links.chatwoot)).toBe(
      'https://chatwoot.movingpay.corp/app/accounts/1/conversations/124',
    );
    expect(lerRegras({ massa: { demandas: 5 } }).links.chatwoot).toContain('chatwoot.movingpay.corp');
    expect(linkDaConversa(l, '')).toBe(l);
    expect(
      linkDaConversa('http://30.0.10.200:3000/app/accounts/1/custom_view/1/conversations/120', 'https://c.x'),
    ).toBe('https://c.x/app/accounts/1/custom_view/1/conversations/120');
    expect(linkDaConversa('https://x.slack.com/archives/1', de('chat.x.corp'))).toContain('slack');
    expect(RegrasSuporte.safeParse({ links: { chatwoot: 'http://' } }).success).toBe(false);
  });

  it('intervalo com folga para o cron', () => {
    expect(pular({}, null)).toBeNull();
    expect(pular({}, ha(5))).toContain('intervalo');
    expect(pular({}, ha(9))).toBeNull();
    expect(pular({ intervalo_min: 5 }, ha(4))).toBeNull();
  });

  it('dia e hora de Brasília', () => {
    expect(pular({ inicio_h: 9, fim_h: 18, dias: [3] }, null)).toBeNull();
    expect(pular({ inicio_h: 10 }, null)).toContain('horário');
    expect(pular({ dias: [0, 6] }, null)).toContain('horário');
  });

  it('"Rodar agora" passa por cima de pausa e horário, uma vez só', () => {
    expect(pular({ ativa: false }, ha(60))).toContain('pausada');
    expect(pular({ ativa: false }, ha(60), ha(1))).toBeNull();
    expect(pular({ ativa: false }, ha(1), ha(2))).toContain('pausada');
  });

  it('parada só quando devia ter rodado', () => {
    expect(rotinaParada(rotina({}), agora, ha(40))).toBe(true);
    expect(rotinaParada(rotina({ intervalo_min: 60 }), agora, ha(40))).toBe(false);
    expect(rotinaParada(rotina({ inicio_h: 9 }), agora, ha(900))).toBe(false); // acabou de abrir
    expect(rotinaParada(rotina({ ativa: false }), agora, ha(900))).toBe(false);
  });
});
