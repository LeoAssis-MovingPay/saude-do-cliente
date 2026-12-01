import { describe, expect, it } from 'vitest';
import { empresaPorNomeContido } from './cadastro.service';
import { COLUNAS_USUARIOS, lerAtivo, lerCsv, mapearColunas } from './csv';
import { lerSituacao } from './entrada.service';

describe('lerCsv', () => {
  it('lê o formato exportado (ponto e vírgula, aspas, NULL, BOM, CRLF)', () => {
    const { cabecalho, linhas } = lerCsv(
      '﻿nome;email;celular;customers_id;situacao\r\n"MARCO; AURELIO";a@b.com;NULL;135;0\r\nMONICA;m@x.com;11932210854;1;1\r\n',
    );
    expect(cabecalho).toEqual(['nome', 'email', 'celular', 'customers_id', 'situacao']);
    const { registros } = mapearColunas(cabecalho, linhas, COLUNAS_USUARIOS);
    expect(registros[0]?.valores).toEqual({
      nome: 'MARCO; AURELIO',
      email: 'a@b.com',
      empresa: '135',
      ativo: '0',
    });
    expect(registros[1]?.valores.telefone).toBe('11932210854');
    expect(registros[1]?.linha).toBe(3);
  });

  it('aceita vírgula como separador', () => {
    expect(lerCsv('id,nome\n1,Alfa').linhas).toEqual([['1', 'Alfa']]);
  });

  it('interpreta situação', () => {
    expect(lerAtivo('1')).toBe(true);
    expect(lerAtivo('0')).toBe(false);
    expect(lerAtivo('Inativo')).toBe(false);
    expect(lerAtivo(undefined)).toBe(true);
  });
});

describe('empresaPorNomeContido', () => {
  const empresas = [
    { id: 'e1', nome: 'EUROPAG' },
    { id: 'e2', nome: 'EUROPAG ( FLEX )' },
    { id: 'e3', nome: 'PAY' },
  ];
  it('acha a empresa pelo nome do grupo, preferindo o nome mais longo', () => {
    expect(empresaPorNomeContido('Europag | Suporte MovingPay', empresas)).toBe('e1');
    expect(empresaPorNomeContido('Suporte Europag (Flex)', empresas)).toBe('e2');
  });
  it('ignora nomes curtos demais e grupos sem pista', () => {
    expect(empresaPorNomeContido('Pay day', empresas)).toBeNull();
    expect(empresaPorNomeContido('Grupo qualquer', empresas)).toBeNull();
  });
});

describe('lerSituacao', () => {
  it('ausente não mexe; 0/inativo desativa; o resto ativa', () => {
    expect(lerSituacao(undefined)).toBeNull();
    expect(lerSituacao(null)).toBeNull();
    expect(lerSituacao(0)).toBe(false);
    expect(lerSituacao('0')).toBe(false);
    expect(lerSituacao('Inativo')).toBe(false);
    expect(lerSituacao(false)).toBe(false);
    expect(lerSituacao(1)).toBe(true);
    expect(lerSituacao('ativo')).toBe(true);
  });
});
