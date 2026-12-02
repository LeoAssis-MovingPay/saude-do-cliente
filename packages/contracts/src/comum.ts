import { z } from 'zod';

/** Data e hora ISO 8601 com fuso. Ex.: 2026-11-28T17:42:10-03:00 */
export const DataHora = z.string().datetime({ offset: true });

const E164 = /^\+[1-9]\d{7,14}$/;

/**
 * Normaliza telefone para E.164. Aceita formatos comuns no Brasil:
 * "(11) 99999-0001", "11999990001", "011999990001", "5511999990001", "+55 11 99999-0001",
 * "5511999990001@s.whatsapp.net". Celular brasileiro antigo, sem o 9º dígito
 * (+55 + DDD + 8 dígitos começando em 6-9), ganha o 9 depois do DDD: o WhatsApp às vezes
 * entrega o número assim e a planilha traz com o 9, e sem isso o mesmo celular vira duas chaves.
 * Devolve null se não der para entender.
 */
export function normalizarTelefone(bruto: string | null | undefined, ddiPadrao = '55'): string | null {
  if (!bruto) return null;
  const semJid = String(bruto).split('@')[0] ?? '';
  const comMais = semJid.trim().startsWith('+');
  let digitos = semJid.replace(/\D/g, '');
  if (!digitos) return null;
  if (!comMais) {
    if (digitos.startsWith('00') && digitos.length >= 12)
      digitos = digitos.slice(2); // discagem internacional
    else digitos = digitos.replace(/^0+/, ''); // "0" de longa distância: 011 99999-0001
  }
  let e164: string;
  if (comMais) e164 = digitos;
  else if (digitos.length === 10 || digitos.length === 11)
    e164 = ddiPadrao + digitos; // DDD + número
  else if (digitos.length === 12 || digitos.length === 13)
    e164 = digitos; // já com 55
  else return null;
  // número brasileiro tem 12 ou 13 dígitos com o 55; fora disso é lixo (ex.: 15 dígitos vindos de @lid)
  if (e164.startsWith('55') && e164.length !== 12 && e164.length !== 13) return null;
  // 9º dígito: +55 DD [6-9]XXXXXXX → +55 DD 9 [6-9]XXXXXXX
  if (/^55[1-9]\d[6-9]\d{7}$/.test(e164)) e164 = `${e164.slice(0, 4)}9${e164.slice(4)}`;
  const r = `+${e164}`;
  return E164.test(r) ? r : null;
}

/** Telefone. Aceita os formatos de `normalizarTelefone` e entrega sempre E.164, ex.: +5511999990001. */
export const Telefone = z.string().transform((v, ctx) => {
  const t = normalizarTelefone(v);
  if (!t) {
    ctx.addIssue({ code: 'custom', message: 'telefone inválido; use E.164, ex.: +5511999990001' });
    return z.NEVER;
  }
  return t;
});

/** Confiança de uma classificação feita pelo Grok, de 0 a 1. */
export const Confianca = z.number().min(0).max(1);

export const Faixa = z.enum(['risco', 'atencao', 'saudavel']);
export type Faixa = z.infer<typeof Faixa>;

/** Faixa como aparece no painel e no lookup: as três do score ou "sem_dados" (nada para medir; score null). */
export const FaixaSaude = z.enum(['risco', 'atencao', 'saudavel', 'sem_dados']);
export type FaixaSaude = z.infer<typeof FaixaSaude>;

export const Gravidade = z.enum(['baixa', 'media', 'alta', 'altissima']);
export type Gravidade = z.infer<typeof Gravidade>;

export const PrioridadeChatwoot = z.enum(['none', 'low', 'medium', 'high', 'urgent']);
export type PrioridadeChatwoot = z.infer<typeof PrioridadeChatwoot>;

/** Converte o remoteJid da Evolution (5511999990001@s.whatsapp.net) em E.164. */
export function telefoneDeJid(jid: string): string | null {
  const m = /^(\d{8,15})@s\.whatsapp\.net$/.exec(jid);
  return m ? `+${m[1]}` : null;
}

/** Resumo devolvido por toda rota de ingestão. */
export const ResumoIngestao = z.object({
  lote_id: z.string(),
  aceitos: z.number().int(),
  duplicados: z.number().int(),
  rejeitados: z.array(z.object({ chave: z.string(), erro: z.string() })),
  telefones_sem_vinculo: z.array(Telefone),
});
export type ResumoIngestao = z.infer<typeof ResumoIngestao>;
