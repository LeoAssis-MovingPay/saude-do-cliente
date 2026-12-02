import { describe, expect, it } from 'vitest';
import { empresasParaManter, nomeBase, paresHml } from './manter-empresas';

const CSV = `id;nome_fantasia;razao_social;situacao
44;VILEVE PAY;CONCRETIZE TECNOLOGIA EM COBRANCA SA;1
54;VILEVE PAY [HML];CONCRETIZE TECNOLOGIA EM COBRANCA SA [ HOMOLOGAÇÃO ];1
63;KEYPAY SOLUCOES DE PAGAMENTOS;KEYPAY SERVICOS TECNOLOGICOS LTDA;1
57;KEYPAY SOLUCOES DE PAGAMENTOS [HOMOLOG];KEYPAY SERVICOS TECNOLOGICOS LTDA;0
76;CODEPAY MEIOS DE PAGAMENTO LTDA;CODEPAY MEIOS DE PAGAMENTO LTDA;1
75;CODEPAY MEIOS DE PAGAMENTO LTDA [HML;CODEPAY MEIOS DE PAGAMENTO LTDA [HML];1
27;AKIREDE;AKIREDE LTDA;0
219;AKIREDE;AKIREDE SOLUCOES EM PAGAMENTOS LTDA;1
220;AKIREDE [HML];AKIREDE SOLUCOES EM PAGAMENTOS LTDA;1
130;FLYBANK [HML];FLYPAY SOLUCOES LTDA;0
131;FLYPAY;FLYPAY SOLUCOES LTDA;1
81;ZIGPAY;ZIG TECNOLOGIA S.A.;0
111;ZIGPAY [HML];ZIG TECNOLOGIA S.A.;1
113;MP PAGAMENTOS;MP PAGAMENTOS S/A;1
125;MP PAGAMENTOS;MP PAGAMENTOS S/A;1
114;MP PAGAMENTOS [HML];MP PAGAMENTOS S/A;1
60;MOVINGPAY [HML];MOVINGPAY SOLUCOES DE PAGAMENTOS LTDA [HOMOLOG];1
`;

describe('manter-empresas', () => {
  it('tira a marca de homologação do nome', () => {
    expect(nomeBase('CODEPAY MEIOS DE PAGAMENTO LTDA [HML')).toBe('CODEPAY MEIOS DE PAGAMENTO');
    expect(nomeBase('[HML] CASA DO CREDITO SA')).toBe('CASA DO CREDITO');
    expect(nomeBase('KEYPAY [HOMOLOG]')).toBe('KEYPAY');
  });

  it('fica só a ativa sem HML', () => {
    const { manter } = empresasParaManter(CSV);
    expect([...manter].sort()).toEqual(['113', '125', '131', '219', '44', '63', '76']);
  });

  it('acha a empresa real de cada [HML], só entre as que ficam', () => {
    const { pares, semPar } = paresHml(CSV);
    expect(Object.fromEntries(pares)).toEqual({
      '54': '44', // fantasia
      '57': '63', // inativa também passa, o que importa é a real ficar
      '75': '76', // [HML sem fechar
      '220': '219', // a AKIREDE inativa não conta
      '130': '131', // pela razão social
    });
    // ZIGPAY: a real está inativa; MP PAGAMENTOS: duas reais; MOVINGPAY: nenhuma
    expect(semPar.sort()).toEqual(['111', '114', '60']);
  });
});
