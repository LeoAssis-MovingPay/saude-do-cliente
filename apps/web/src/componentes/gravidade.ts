import type { Gravidade } from '@saude/contracts';
import { CONFIG_PADRAO } from '@saude/score-engine';

const C = CONFIG_PADRAO.atritos;

/** As quatro gravidades de atrito, da mais leve à mais grave, com cor e o efeito no score. */
export const GRAVIDADES: { valor: Gravidade; rotulo: string; fundo: string; texto: string; dica: string }[] =
  (
    [
      ['baixa', 'Baixa', '#f2f4f7', '#344054'],
      ['media', 'Média', '#fef0c7', '#7a2e0e'],
      ['alta', 'Alta', '#fee4e2', '#912018'],
      ['altissima', 'Altíssima', '#912018', '#ffffff'],
    ] as const
  ).map(([valor, rotulo, fundo, texto]) => ({
    valor,
    rotulo,
    fundo,
    texto,
    dica: `Tira ${C.pesos[valor]} pontos no dia e perde peso até sumir em ${C.diasAteZerar[valor]} dias.`,
  }));

export const nomeGravidade = (g: string) => GRAVIDADES.find((x) => x.valor === g)?.rotulo ?? g;

/** Estilo do selo da gravidade (lista de atritos, sugestões). */
export function estiloGravidade(g: string): React.CSSProperties {
  const x = GRAVIDADES.find((y) => y.valor === g);
  return {
    background: x?.fundo ?? '#f2f4f7',
    color: x?.texto ?? '#344054',
    borderRadius: 999,
    padding: '3px 10px',
    fontSize: 12,
    fontWeight: 600,
    whiteSpace: 'nowrap',
  };
}

/** Tipos de atrito (iguais no lançamento manual e na aprovação de sugestão). */
export const TIPOS_ATRITO = [
  { valor: 'operacional', rotulo: 'Operacional (repasse, conciliação, agenda)' },
  { valor: 'atendimento', rotulo: 'Atendimento (demora, retorno, cobrança)' },
  { valor: 'produto', rotulo: 'Produto / bug' },
  { valor: 'comercial', rotulo: 'Comercial (preço, contrato, ameaça de saída)' },
  { valor: 'relacionamento', rotulo: 'Relacionamento (escalou, reclamou com diretoria)' },
];
