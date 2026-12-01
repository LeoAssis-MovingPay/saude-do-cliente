import { normalizarNome } from '@saude/contracts';

/**
 * Leitor de CSV sem dependências: aceita ";" ou "," (detecta pelo cabeçalho), aspas, BOM e CRLF —
 * o formato que o Excel em português exporta.
 */
export function lerCsv(texto: string): { cabecalho: string[]; linhas: string[][] } {
  const limpo = texto.replace(/^﻿/, '');
  const primeira = limpo.split(/\r?\n/, 1)[0] ?? '';
  const sep = (primeira.match(/;/g)?.length ?? 0) >= (primeira.match(/,/g)?.length ?? 0) ? ';' : ',';

  const registros: string[][] = [];
  let campo = '';
  let registro: string[] = [];
  let entreAspas = false;
  for (let i = 0; i < limpo.length; i++) {
    const c = limpo[i];
    if (entreAspas) {
      if (c === '"' && limpo[i + 1] === '"') {
        campo += '"';
        i++;
      } else if (c === '"') entreAspas = false;
      else campo += c;
      continue;
    }
    if (c === '"') entreAspas = true;
    else if (c === sep) {
      registro.push(campo);
      campo = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && limpo[i + 1] === '\n') i++;
      registro.push(campo);
      registros.push(registro);
      registro = [];
      campo = '';
    } else campo += c;
  }
  if (campo !== '' || registro.length) {
    registro.push(campo);
    registros.push(registro);
  }
  const naoVazios = registros.filter((r) => r.some((v) => v.trim() !== ''));
  const [cab = [], ...linhas] = naoVazios;
  return { cabecalho: cab.map((h) => normalizarNome(h).replace(/ /g, '_')), linhas };
}

/**
 * Converte linhas em objetos usando apelidos de coluna. Ex.: `{ nome: ['nome', 'razao_social'] }`
 * aceita tanto "Nome" quanto "Razão social" no cabeçalho.
 */
export function mapearColunas<K extends string>(
  cabecalho: string[],
  linhas: string[][],
  apelidos: Record<K, string[]>,
): { registros: { linha: number; valores: Partial<Record<K, string>> }[]; faltando: K[]; reconhecidas: K[] } {
  const indice = {} as Record<K, number>;
  const reconhecidas: K[] = [];
  const faltando: K[] = [];
  for (const chave of Object.keys(apelidos) as K[]) {
    const i = cabecalho.findIndex((h) => apelidos[chave].includes(h));
    if (i >= 0) {
      indice[chave] = i;
      reconhecidas.push(chave);
    } else faltando.push(chave);
  }
  const registros = linhas.map((l, n) => {
    const valores: Partial<Record<K, string>> = {};
    for (const chave of reconhecidas) {
      const v = l[indice[chave]]?.trim();
      // exportações de banco trazem "NULL" literal
      if (v && v.toUpperCase() !== 'NULL') valores[chave] = v;
    }
    return { linha: n + 2, valores }; // +2: cabeçalho é a linha 1
  });
  return { registros, faltando, reconhecidas };
}

export const COLUNAS_EMPRESAS = {
  customer_id: ['customer_id', 'customers_id', 'id_cliente', 'codigo', 'id'],
  nome: ['nome', 'empresa', 'razao_social', 'nome_fantasia', 'cliente', 'subadquirente'],
  cnpj: ['cnpj', 'documento'],
  responsavel: ['responsavel', 'responsavel_conta', 'gerente', 'cs'],
  jira_organizacao: ['jira_organizacao', 'organizacao_jira', 'organizacao', 'jira'],
  ativo: ['situacao', 'ativo', 'status'],
};

export const COLUNAS_USUARIOS = {
  empresa: ['empresa', 'customer_id', 'customers_id', 'cliente', 'subadquirente', 'empresa_nome'],
  nome: ['nome', 'usuario', 'contato', 'nome_contato'],
  area: ['area', 'setor', 'cargo', 'funcao', 'departamento'],
  telefone: ['telefone', 'whatsapp', 'celular', 'fone', 'numero'],
  email: ['email', 'e_mail'],
  jira_account_id: ['jira_account_id', 'conta_jira', 'jira'],
  chatwoot_contact_id: ['chatwoot_contact_id', 'chatwoot_id', 'id_chatwoot'],
  ativo: ['situacao', 'ativo', 'status'],
};

/** "1", "ativo", "sim", "true" → true; "0", "inativo", "nao", "false" → false; vazio → true. */
export function lerAtivo(v: string | undefined): boolean {
  if (!v) return true;
  return !['0', 'inativo', 'nao', 'não', 'false', 'n'].includes(v.trim().toLowerCase());
}
